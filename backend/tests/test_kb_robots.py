"""Offline tests for the robots cache's per-hop request guard."""
import socket
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch

import httpx

from kb.robots import MAX_REDIRECTS, USER_AGENT, RobotsCache


ORIGIN = "https://seed.test"
START = ORIGIN + "/robots.txt"
MIRROR = "https://mirror.test/rules"


def redirect(location):
    return httpx.Response(302, headers={"Location": location})


class RobotsRedirectTests(IsolatedAsyncioTestCase):
    async def fetch(self, routes, seed=ORIGIN, *, blocked_ip=None):
        requests = []

        def respond(request):
            requests.append(request)
            return routes[str(request.url)]

        def resolve(host, port):
            address = blocked_ip if host == "blocked.test" else "8.8.8.8"
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (address, 0))]

        with patch("socket.getaddrinfo", side_effect=resolve):
            async with httpx.AsyncClient(
                transport=httpx.MockTransport(respond), follow_redirects=True
            ) as client:
                rules = await RobotsCache(client).for_url(seed)
        for request in requests:
            self.assertEqual(request.headers["User-Agent"], USER_AGENT)
        return rules, [str(request.url) for request in requests]

    async def test_denied_seed_never_reaches_transport(self):
        rules, requested = await self.fetch({}, "https://blocked.test", blocked_ip="127.0.0.1")
        self.assertFalse(rules.reachable)
        self.assertEqual(requested, [])

    async def test_denied_later_hop_never_reaches_transport(self):
        routes = {START: redirect(MIRROR), MIRROR: redirect("https://blocked.test/rules")}
        for address in ("127.0.0.1", "10.0.0.1", "169.254.1.1"):
            with self.subTest(address=address):
                rules, requested = await self.fetch(routes, blocked_ip=address)
                self.assertFalse(rules.allows(ORIGIN))
                self.assertEqual(requested, [START, MIRROR])

    async def test_relative_and_cross_host_redirects_keep_original_host_rules(self):
        rules, requested = await self.fetch({
            START: redirect("/rules"),
            ORIGIN + "/rules": redirect(MIRROR),
            MIRROR: httpx.Response(200, text="User-agent: *\nDisallow: /secret\nCrawl-delay: 7"),
        })
        self.assertEqual(requested, [START, ORIGIN + "/rules", MIRROR])
        self.assertEqual(rules.host, "seed.test")
        self.assertEqual(rules.crawl_delay, 7)
        self.assertTrue(rules.allows(ORIGIN + "/public"))
        self.assertFalse(rules.allows(ORIGIN + "/secret"))

    async def test_unusable_redirect_skips_the_host(self):
        for response in (httpx.Response(302), redirect(""), redirect("ftp://mirror.test/rules")):
            with self.subTest(headers=response.headers):
                rules, requested = await self.fetch({START: response})
                self.assertFalse(rules.reachable)
                self.assertEqual(requested, [START])

    async def test_redirect_limit_allows_exact_budget_but_no_further_request(self):
        urls = [START] + [f"{ORIGIN}/rules/{n}" for n in range(MAX_REDIRECTS)]
        routes = {url: redirect(target) for url, target in zip(urls, urls[1:])}
        rules, requested = await self.fetch({**routes, urls[-1]: httpx.Response(404)})
        self.assertEqual(requested, urls)
        self.assertTrue(rules.allows(ORIGIN))
        self.assertEqual(rules.status, 404)

        rules, requested = await self.fetch({**routes, urls[-1]: redirect(START)})
        self.assertEqual(requested, urls)
        self.assertFalse(rules.reachable)
