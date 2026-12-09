"""Check a running SJSUSS backend. Only the chat turn consumes model quota."""
import argparse
import json

import httpx


def check(base_url, question):
    with httpx.Client(base_url=base_url, timeout=120) as client:
        health = client.get("/")
        health.raise_for_status()
        if health.json().get("status") != "ok":
            raise RuntimeError("Unexpected health response")
        session = client.post("/api/guest/session")
        session.raise_for_status()
        client.headers["Authorization"] = "Bearer " + session.json()["token"]
        for method, path, data in [
            ("POST", "/api/resume/export", {"format": "tex", "name": "Deployment test"}),
            ("GET", "/api/admin/kb/status", None),
        ]:
            if client.request(method, path, json=data).status_code != 403:
                raise RuntimeError(f"Expected guest access to be denied at {path}")
        directory = client.get("/api/faculty-hours")
        directory.raise_for_status()
        if not directory.json().get("faculty"):
            raise RuntimeError("Faculty directory is empty")
        print("Health, guest session, access controls and faculty directory passed.", flush=True)
        response = client.post("/api/chat", json={"messages": [{"role": "user", "content": question}]})
        response.raise_for_status()
        frames = [json.loads(line[6:]) for line in response.iter_lines() if line.startswith("data: {")]
        if (any(f.get("error") for f in frames) or not any(f.get("done") for f in frames)
                or not any(f.get("token") or f.get("replace") for f in frames)):
            raise RuntimeError("The chat stream did not complete with an answer")
        print("Guest chat returned text and a completed stream. Request ID:",
              response.headers.get("X-Request-Id", "unavailable"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url")
    parser.add_argument("--question", default="Where can visitors buy a parking permit at SJSU?")
    args = parser.parse_args()
    check(args.url, args.question)
