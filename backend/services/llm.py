"""
LLM service — handles OpenCode Go (OpenAI-compatible) calls, with Groq fallback.
Ported from UI/src/services/llamaService.js
"""
import os
import json
import logging
import math
import re
import sys
import uuid
from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager

import httpx

import audiences
import observability
import runtime

logger = logging.getLogger(__name__)


@asynccontextmanager
async def _provider_client():
    """Yield the shared provider client, or a temporary one outside a lifespan.

    The fallback keeps this module usable from scripts and tests; under the app
    the connection pool is reused across every call.
    """
    shared = runtime.get_provider_client()
    if shared is not None:
        yield shared
        return
    async with httpx.AsyncClient() as client:
        yield client


# Failures that can happen before the provider has sent any response: a pooled
# keep-alive connection the server already closed, a reset, a refused connect.
# Nothing has reached the user yet, so one retry is invisible to them. A failure
# after headers (mid-stream) is not retried: that would repeat half an answer.
_RETRYABLE_BEFORE_RESPONSE = (httpx.NetworkError, httpx.ConnectTimeout, httpx.RemoteProtocolError)
PROVIDER_ATTEMPTS = 2


class ProviderError(Exception):
    """A provider returned a non-200 response before any token was emitted."""

    def __init__(self, status_code: int, headers, body: str):
        super().__init__(f"provider returned {status_code}")
        self.status_code = status_code
        self.headers = headers
        self.body = body


@asynccontextmanager
async def _provider_stream(client, model_id: str, body: dict, request_id: str | None = None):
    """Open a streaming response, trying OpenCode Go first and Groq second."""
    candidates = _provider_candidates(model_id)
    last_error: Exception | None = None

    for index, provider in enumerate(candidates):
        provider_body = {**body, "model": provider["model"]}
        for attempt in range(1, PROVIDER_ATTEMPTS + 1):
            stream = client.stream(
                "POST",
                provider["url"],
                timeout=120,
                headers=provider["headers"],
                json=provider_body,
            )
            try:
                res = await stream.__aenter__()
            except _RETRYABLE_BEFORE_RESPONSE as exc:
                last_error = exc
                if attempt == PROVIDER_ATTEMPTS:
                    break
                observability.incr("provider_retries")
                logger.warning(
                    "provider connection failed before a response; retrying",
                    extra={"request_id": request_id, "error": type(exc).__name__},
                )
                continue

            if res.status_code == 200:
                try:
                    yield res
                except BaseException:
                    if not await stream.__aexit__(*sys.exc_info()):
                        raise
                else:
                    await stream.__aexit__(None, None, None)
                return

            error_body = (await res.aread()).decode(errors="replace")
            last_error = ProviderError(res.status_code, res.headers, error_body)
            await stream.__aexit__(None, None, None)
            break

        if index < len(candidates) - 1:
            observability.incr("provider_fallbacks")
            logger.warning(
                "provider %s failed; falling back to %s",
                provider["name"],
                candidates[index + 1]["name"],
                extra={"request_id": request_id},
            )

    if last_error is not None:
        raise last_error
    raise RuntimeError("no provider candidates")

from services.citations import CitationStream, citation_numbers, normalize_citations, sources_in_prompt
from services.policy_compiler import compile_policy
from services.token_budget import (
    clamp_completion_tokens,
    fit_prompt,
    limits_from_env,
)
from services.validator import run_validators

# OpenCode Go is OpenAI-compatible.
#
# Keep the legacy constant name: the test suite and the benchmark harness patch
# ``llm.GROQ_API_URL`` to point at a fake upstream.
DEFAULT_OPENCODE_GO_URL = "https://opencode.ai/inference/go/openai/v1/chat/completions"
DEFAULT_GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
OPENCODE_GO_URL = os.getenv("OPENCODE_GO_URL", DEFAULT_OPENCODE_GO_URL)
_OPENCODE_KEY = os.getenv("OPENCODE_GO_API_KEY") or os.getenv("OPENCODE_API_KEY")

# The legacy constant name is used as the "primary" URL.  With no OpenCode
# key, Groq is the primary (and tests can patch this to a fake upstream).
GROQ_API_URL = (
    os.getenv("LLM_API_URL")
    or os.getenv("GROQ_API_URL")
    or (OPENCODE_GO_URL if _OPENCODE_KEY else DEFAULT_GROQ_URL)
)
OPENCODE_SESSION_ID = str(uuid.uuid4())

# Groq remains the fallback provider.  It uses its own URL and key, so an
# OpenCode outage or rate limit never sends the OpenCode key to Groq or vice
# versa.
GROQ_FALLBACK_URL = os.getenv("GROQ_FALLBACK_URL", DEFAULT_GROQ_URL)
GROQ_FALLBACK_MODEL = os.getenv("GROQ_FALLBACK_MODEL", "openai/gpt-oss-120b")
GROQ_FALLBACK_MODEL_FAST = os.getenv("GROQ_FALLBACK_MODEL_FAST", "openai/gpt-oss-20b")

# Model selection is configuration, not code.  The default is the same
# DeepSeek-V4.1-Flash model this agent uses.
MODEL_QUALITY = (
    os.getenv("MODEL_QUALITY")
    or os.getenv("OPENCODE_GO_MODEL")
    or "deepseek-v4.1-flash"
)
MODEL_FAST = (
    os.getenv("MODEL_FAST")
    or os.getenv("OPENCODE_GO_FAST_MODEL")
    or os.getenv("OPENCODE_GO_MODEL")
    or "deepseek-v4.1-flash"
)
MODEL_TITLE = os.getenv("MODEL_TITLE", MODEL_FAST)
MODEL_REWRITE = os.getenv("MODEL_REWRITE", MODEL_FAST)

MODELS = {
    "fast": MODEL_FAST,
    "quality": MODEL_QUALITY,
}

# Clients (and stored behavior_feedback_log rows) still use the old keys.
LEGACY_MODEL_KEYS = {"8b": "fast", "70b": "quality"}

DEFAULT_MODEL_KEY = "quality"

# Reasoning models emit reasoning tokens that count against the completion
# budget but are never displayed. Only send the parameter to models that
# understand it.
REASONING_EFFORT = os.getenv("REASONING_EFFORT", "low")


def resolve_model(key: str | None) -> str:
    """Map a UI model key ('fast'/'quality', or legacy '8b'/'70b') to a model id."""
    normalized = LEGACY_MODEL_KEYS.get(key, key)
    return MODELS.get(normalized, MODELS[DEFAULT_MODEL_KEY])


def _is_reasoning_model(model_id: str) -> bool:
    """DeepSeek/OpenCode reasoning models need reasoning_effort and headroom."""
    lowered = model_id.lower()
    return any(
        token in lowered
        for token in ("gpt-oss", "nemotron", "deepseek", "o1", "o3", "o4", "gpt-5")
    )


def _completion_params(model_id: str, visible_tokens: int, reasoning_headroom: int = 512) -> dict:
    """Completion-budget parameters, named per the model family.

    `visible_tokens` is the answer length we actually want. Reasoning models
    spend tokens from the same allowance before producing any visible output, so
    they need headroom on top -- reusing the old bare limits (60 for a query
    rewrite, 30 for a title) would leave nothing for the answer itself.
    """
    budget = visible_tokens
    params = {}
    if _is_reasoning_model(model_id):
        budget += reasoning_headroom
        params["reasoning_effort"] = REASONING_EFFORT
    params["max_completion_tokens"] = clamp_completion_tokens(budget)
    return params


_DURATION_RE = re.compile(r"(?:\d+(?:\.\d+)?(?:ms|h|m|s))+")
_DURATION_PART_RE = re.compile(r"(\d+(?:\.\d+)?)(ms|h|m|s)")
_DURATION_SCALE = {"h": 3600, "m": 60, "s": 1, "ms": 0.001}


def _parse_duration(value: str | None) -> float | None:
    """Parse a provider reset header ('7.66s', '2m59.56s', '250ms') into seconds."""
    value = (value or "").strip()
    if not _DURATION_RE.fullmatch(value):
        return None
    return sum(float(n) * _DURATION_SCALE[unit] for n, unit in _DURATION_PART_RE.findall(value))


def _retry_after_seconds(headers: httpx.Headers) -> int | None:
    """Whole seconds to wait after a 429, or None if the provider didn't say."""
    try:
        seconds = float(headers.get("retry-after", ""))
    except ValueError:
        seconds = None
    if seconds is None:
        # Some providers count requests per day and tokens per minute. Unless
        # the daily requests are exhausted, the token window is what we are
        # waiting on.
        if headers.get("x-ratelimit-remaining-requests") == "0":
            seconds = _parse_duration(headers.get("x-ratelimit-reset-requests"))
        else:
            seconds = _parse_duration(headers.get("x-ratelimit-reset-tokens"))
    if seconds is None or not math.isfinite(seconds) or seconds < 0:
        return None
    return max(1, math.ceil(seconds))


def build_query_rewrite_prompt(audience: str | None = None) -> str:
    """System prompt for the search-query rewrite, scoped to who is asking.

    The office names matter more than they look: they are the strongest signal
    in the rewritten query, and the right office differs entirely by audience.
    Sending an alum to the Registrar for a transcript is right; sending them to
    Advising for course planning is not, because they are not enrolled.
    """
    offices = audiences.offices(audience)
    office_hint = (
        f"Use SJSU office names where they help ({'; '.join(offices)}). "
        if offices
        else ""
    )
    return (
        "You rewrite questions into a single concise web search query (5-15 words) "
        "that finds authoritative pages on sjsu.edu and related SJSU resources. "
        "Rules: add 'SJSU' if missing; expand acronyms in context "
        "(CPT -> curricular practical training, OPT -> optional practical training, "
        "F-1, I-20, FAFSA, GE, etc.). "
        + office_hint
        + "Do NOT answer the question. Output ONLY the search query, no quotes, no preamble."
    )


def build_base_prompt(audience: str | None = None) -> str:
    """The assistant's identity, with the audience's clause appended.

    This is the **stable prefix** of the system prompt (policy_compiler puts
    `base_identity` first, for prefix caching). Making it audience-dependent
    means four prefixes rather than one, so cache hits fragment by audience.
    That is expected and cheap: Phase 3's own note on prefix caching says
    the provider's is automatic and not contractual, so nothing was budgeted
    against it.

    The core is neutral. It used to say "for San Jose State University
    students", which quietly made every answer assume enrolment -- the thing
    this phase exists to stop.
    """
    core = (
        "You are SJSU Student Support, a helpful AI assistant for the San Jose State University community. "
        "You help with questions about academics, campus life, degree requirements, registration, "
        "internships, and more. "
        "If you don't know something specific to SJSU, say so honestly rather than making things up. "
        "Start with what the user came for. A simple question usually needs a sentence or two. "
        "When teaching, explain the idea in plain language and use a concrete example if it helps. "
        "For a draft or rewrite, return only the finished text. Start with its first line and end with its last. "
        "Leave out introductions, editing tips, and personal commitments the user didn't supply. "
        "On follow-ups, use the details already shared and focus on what changed. "
        "Ask a focused question when a missing detail would materially change the answer. "
        "Follow the user's requested format. Otherwise use paragraphs for an explanation, "
        "numbered steps for a procedure, and a table when comparing several items on the same criteria. "
        "Skip stock openings and routine offers of more help. "
        "When using a table, keep headers short and cells concise. For multiple courses in one cell, "
        "separate entries with <br> and bold only the course codes."
    )
    clause = audiences.prompt_context(audience)
    return f"{core} {clause}".strip() if clause else core


def _get_api_key() -> str:
    """OpenCode Go key first; the legacy Groq key stays as a test/bench fallback."""
    key = (
        os.getenv("OPENCODE_GO_API_KEY")
        or os.getenv("OPENCODE_API_KEY")
        or os.getenv("GROQ_API_KEY")
    )
    if not key:
        raise ValueError("OPENCODE_GO_API_KEY is not set")
    return key


def _provider_headers(api_key: str) -> dict:
    """OpenCode Go and Groq both use Bearer auth."""
    return {
        "Content-Type": "application/json",
        "Authorization": f"Bearer {api_key}",
    }


def _fallback_model(model_id: str) -> str:
    """Pick the Groq model that matches the primary model's latency class.

    When quality and fast point at the same deployment there is no way to tell
    them apart here, so use the quality fallback for both.
    """
    if MODEL_FAST != MODEL_QUALITY and model_id in {MODEL_FAST, MODEL_TITLE, MODEL_REWRITE}:
        return GROQ_FALLBACK_MODEL_FAST
    return GROQ_FALLBACK_MODEL


def _provider_candidates(model_id: str) -> list[dict]:
    """Ordered provider attempts: OpenCode Go first, then Groq if both keys exist."""
    opencode_key = os.getenv("OPENCODE_GO_API_KEY") or os.getenv("OPENCODE_API_KEY")
    groq_key = os.getenv("GROQ_API_KEY")
    candidates: list[dict] = []

    if opencode_key:
        headers = _provider_headers(opencode_key)
        # OpenCode uses this to route a conversation consistently.
        headers["x-opencode-session"] = OPENCODE_SESSION_ID
        candidates.append(
            {
                "name": "opencode-go",
                "url": OPENCODE_GO_URL if _OPENCODE_KEY else GROQ_API_URL,
                "headers": headers,
                "model": model_id,
            }
        )
    elif groq_key:
        candidates.append(
            {
                "name": "groq",
                "url": GROQ_API_URL,
                "headers": _provider_headers(groq_key),
                # No OpenCode key: translate the OpenCode model id to Groq's
                # equivalent before sending it upstream.
                "model": _fallback_model(model_id),
            }
        )

    if opencode_key and groq_key:
        candidates.append(
            {
                "name": "groq-fallback",
                "url": GROQ_FALLBACK_URL,
                "headers": {
                    "Content-Type": "application/json",
                    "Authorization": f"Bearer {groq_key}",
                },
                "model": _fallback_model(model_id),
            }
        )

    if not candidates:
        raise ValueError("OPENCODE_GO_API_KEY and GROQ_API_KEY are both unset")
    return candidates


async def _post_with_fallback(client, model_id: str, payload: dict, timeout: float):
    """POST once per provider, returning the first 200 or the last response."""
    candidates = _provider_candidates(model_id)
    last = None
    for index, provider in enumerate(candidates):
        body = {**payload, "model": provider["model"]}
        try:
            res = await client.post(
                provider["url"],
                timeout=timeout,
                headers=provider["headers"],
                json=body,
            )
        except httpx.HTTPError:
            if index == len(candidates) - 1:
                raise
            observability.incr("provider_fallbacks")
            logger.warning(
                "provider request failed; falling back to %s",
                candidates[index + 1]["name"],
                extra={"request_id": observability.current_request_id()},
            )
            continue
        if res.status_code == 200 or index == len(candidates) - 1:
            return res
        observability.incr("provider_fallbacks")
        logger.warning(
            "provider %s returned %s; falling back to %s",
            provider["name"],
            res.status_code,
            candidates[index + 1]["name"],
            extra={"request_id": observability.current_request_id()},
        )
        last = res
    return last


def _resolve_params(behavior: dict | None) -> dict:
    """Map behavior settings to LLM generation parameters."""
    temperature = 0.7
    max_tokens = 2048

    if not behavior:
        return {"temperature": temperature, "max_tokens": max_tokens}

    length = behavior.get("response_length")
    if length == "concise":
        max_tokens = 512
        temperature = 0.5
    elif length == "detailed":
        max_tokens = 4096

    stack = behavior.get("priority_stack") or []

    creativity_idx = stack.index("creativity") if "creativity" in stack else -1
    if 0 <= creativity_idx < 3:
        temperature += 0.15

    accuracy_idx = stack.index("accuracy") if "accuracy" in stack else -1
    if 0 <= accuracy_idx < 2:
        temperature -= 0.1

    speed_idx = stack.index("speed") if "speed" in stack else -1
    if 0 <= speed_idx < 2:
        max_tokens = int(max_tokens * 0.6)

    return {
        "temperature": max(0.3, min(1.0, temperature)),
        "max_tokens": max_tokens,
    }


async def _repair_response(repair_prompt: str, model_id: str) -> str | None:
    """Non-streaming repair call for Level 1 validator rewrites."""
    payload = {
        "messages": [
            {"role": "system", "content": "You are a response editor. Follow the instruction exactly and return only the rewritten text."},
            {"role": "user", "content": repair_prompt},
        ],
        "stream": False,
        "temperature": 0.3,
        **_completion_params(model_id, 512),
    }
    async with _provider_client() as client:
        res = await _post_with_fallback(client, model_id, payload, 30)
        if res is None or res.status_code != 200:
            return None
        data = res.json()
        content = (data.get("choices") or [{}])[0].get("message", {}).get("content", "").strip()
        return normalize_citations(content) or None


async def complete_json(
    system_prompt: str,
    user_prompt: str,
    *,
    model: str = "fast",
    max_tokens: int = 420,
    temperature: float = 0.2,
) -> str | None:
    """One non-streaming JSON-mode completion for small structured features.

    Unlike `stream_chat`, this path has no retrieval, memory or chat history: the
    caller supplies both prompts and owns the schema. Failures return None so an
    optional feature can degrade without breaking the page.
    """
    model_id = resolve_model(model)
    payload = {
        "messages": [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ],
        "stream": False,
        "temperature": temperature,
        "response_format": {"type": "json_object"},
        **_completion_params(model_id, max_tokens),
    }
    try:
        async with _provider_client() as client:
            res = await _post_with_fallback(client, model_id, payload, 30)
    except httpx.HTTPError:
        logger.warning("structured completion failed", extra={"error": "network"})
        return None
    if res is None or res.status_code != 200:
        logger.warning(
            "structured completion rejected",
            extra={"status": getattr(res, "status_code", None)},
        )
        return None
    try:
        data = res.json()
    except ValueError:
        return None
    content = (data.get("choices") or [{}])[0].get("message", {}).get("content", "")
    return content.strip() or None


async def stream_chat(
    messages: list[dict],
    model: str = "8b",
    behavior: dict | None = None,
    memory_prompt: str | None = None,
    notes_context: str | None = None,
    account_memory: str | None = None,
    rag_prompt: str | None = None,
    sources: list[dict] | None = None,
    request_id: str | None = None,
    audience: str | None = None,
    student_context_prompt: str | None = None,
) -> AsyncGenerator[str, None]:
    """
    Stream chat completion from the configured provider. Yields SSE-formatted lines:
      data: {"token": "..."}       — for each text chunk
      data: {"done": true, ...}    — final message with validator metadata

    Uses the configured OpenAI-compatible provider with behavior policy, optional memory, and optional RAG context.
    `student_context_prompt` is the rendered student slot (services/student_context.py);
    it goes only to fit_prompt, and `student_context_used` on the done frame says
    whether it survived trimming.
    """
    model_id = resolve_model(model)
    params = _resolve_params(behavior)

    # Fit the whole request -- policy, memory, retrieved context, history --
    # inside one token ceiling before sending it.
    policy_prompt = compile_policy(build_base_prompt(audience), behavior)["prompt"]
    fitted = fit_prompt(
        policy_prompt=policy_prompt,
        memory_prompt=memory_prompt,
        notes_context=notes_context,
        account_memory=account_memory,
        rag_prompt=rag_prompt,
        messages=messages,
        limits=limits_from_env(),
        student_context=student_context_prompt,
    )
    # fit_prompt drops the slot last, so "supplied" is not "sent".
    student_context_used = bool(student_context_prompt) and not fitted.report.student_context_dropped
    if sources and fitted.report.rag_tokens_dropped:
        sources = sources_in_prompt(fitted.rag_prompt, sources)
    available_citations = {str(number) for number in range(1, len(sources or []) + 1)}
    if fitted.report.trimmed:
        logger.info(
            "request trimmed to token budget",
            extra={"request_id": request_id, **fitted.report.as_log_fields()},
        )

    max_tokens = params.pop("max_tokens")
    body = {
        "model": model_id,
        "messages": [
            {"role": "system", "content": fitted.system_prompt},
            *fitted.messages,
        ],
        "stream": True,
        **params,
        **_completion_params(model_id, max_tokens),
    }

    observability.record("model_id", model_id)
    observability.record("prompt_chars", sum(len(m["content"]) for m in body["messages"]))
    observability.record("prompt_trimmed", 1 if fitted.report.trimmed else 0)
    if student_context_prompt:
        observability.record("student_context_used", 1 if student_context_used else 0)

    full_response = ""

    async with _provider_client() as client:
        observability.mark("llm.request_sent")
        try:
            async with _provider_stream(client, model_id, body, request_id) as res:
                observability.mark("llm.headers")
                observability.record("http_status", res.status_code)

                citations = CitationStream()
                buffer = ""
                async for chunk in res.aiter_text():
                    buffer += chunk
                    lines = buffer.split("\n")
                    buffer = lines.pop()

                    for line in lines:
                        trimmed = line.strip()
                        if not trimmed or not trimmed.startswith("data: "):
                            continue
                        data = trimmed[6:]
                        if data == "[DONE]":
                            continue
                        try:
                            parsed = json.loads(data)
                            content = (parsed.get("choices") or [{}])[0].get("delta", {}).get("content")
                            content = citations.feed(content) if content else ""
                            if content:
                                if not full_response:
                                    observability.mark("llm.first_token")
                                full_response += content
                                yield f"data: {json.dumps({'token': content})}\n\n"
                        except json.JSONDecodeError:
                            continue

                tail = citations.flush()
                if tail:
                    full_response += tail
                    yield f"data: {json.dumps({'token': tail})}\n\n"
                observability.mark("llm.last_token")
        except ProviderError as exc:
            observability.record("http_status", exc.status_code)
            if exc.status_code == 429:
                retry_after = _retry_after_seconds(exc.headers)
                logger.warning(
                    "LLM provider rate limited: %s", exc.body,
                    extra={"request_id": request_id, "retry_after": retry_after},
                )
                error = {"code": "rate_limited", "retry_after": retry_after}
            else:
                logger.error(
                    "LLM provider error %s: %s", exc.status_code, exc.body,
                    extra={"request_id": request_id},
                )
                error = f"Upstream model error ({exc.status_code})"
            yield f"data: {json.dumps({'error': error})}\n\n"
            return

    # -- Post-generation validation ---
    validator_meta = {
        "validators_run": [],
        "validators_passed": True,
        "repairs_applied": [],
    }
    observability.record("repair_applied", 0)

    if behavior and full_response:
        with observability.stage("validate"):
            result = run_validators(full_response, behavior)
        validator_meta["validators_run"] = [v["rule"] for v in result["violations"]]
        validator_meta["validators_passed"] = result["action"] is None

        if result["action"] == "rewrite" and result["repair_prompt"]:
            try:
                with observability.stage("repair"):
                    repaired = await _repair_response(result["repair_prompt"], model_id)
                original_citations = set(citation_numbers(full_response)) & available_citations
                if repaired and (
                    not sources or set(citation_numbers(repaired)) == original_citations
                ):
                    observability.record("repair_applied", 1)
                    full_response = repaired
                    validator_meta["repairs_applied"] = ["rewrite"]
                    yield f"data: {json.dumps({'replace': repaired})}\n\n"
            except Exception:
                pass
        elif result["action"] == "warn" and result["warning_text"]:
            full_response += result["warning_text"]
            validator_meta["repairs_applied"] = [
                v["rule"] for v in result["violations"] if v.get("severity") == "medium"
            ]
            yield f"data: {json.dumps({'replace': full_response})}\n\n"

    observability.record("output_chars", len(full_response))
    if sources:
        # Per-answer citation count, so citation rate can be compared across
        # models.
        markers = citation_numbers(full_response)
        citations_found = sum(number in available_citations for number in markers)
        observability.record("citations", citations_found)
        observability.record("invalid_citations", len(markers) - citations_found)
        if full_response and not citations_found:
            logger.warning(
                "RAG sources provided but no [N] citations point to a provided source",
                extra={"request_id": request_id},
            )

    # Final done event
    done_payload = {
        "done": True,
        "full_response": full_response,
        **validator_meta,
        "student_context_used": student_context_used,
    }
    if sources:
        done_payload["sources"] = sources
    if account_memory:
        done_payload["memory_context_used"] = not fitted.report.memory_dropped
    if request_id:
        done_payload["request_id"] = request_id
    yield f"data: {json.dumps(done_payload)}\n\n"


async def rewrite_query_for_sjsu(question: str, audience: str | None = None) -> str:
    """Rewrite a user question into an SJSU-anchored web search query.

    Falls back to the original question on any failure (no key, timeout, parse error,
    empty response). The caller should always use the returned string as the search query.
    """
    original = (question or "").strip()
    if not original:
        return original
    payload = {
        "messages": [
            {"role": "system", "content": build_query_rewrite_prompt(audience)},
            {"role": "user", "content": original},
        ],
        "stream": False,
        "temperature": 0.2,
        **_completion_params(MODEL_REWRITE, 60),
    }
    try:
        async with _provider_client() as client:
            res = await _post_with_fallback(client, MODEL_REWRITE, payload, 5)
            if res is None or res.status_code != 200:
                logger.warning(
                    "query rewrite returned %s; falling back",
                    getattr(res, "status_code", None),
                )
                return original
            data = res.json()
            rewritten = (
                (data.get("choices") or [{}])[0]
                .get("message", {})
                .get("content", "")
                .strip()
                .strip('"')
                .strip("'")
            )
            if not rewritten or len(rewritten) > 300:
                return original
            return rewritten
    except Exception:
        logger.exception("query rewrite failed; falling back to original")
        return original


async def generate_title(user_message: str) -> str | None:
    """Generate a short chat title from the first user message."""
    payload = {
        "messages": [
            {
                "role": "system",
                "content": (
                    "Generate a short chat title (3-6 words, no quotes, no punctuation at the end) "
                    "that summarizes the user's message. Reply with ONLY the title, nothing else."
                ),
            },
            {"role": "user", "content": user_message},
        ],
        "stream": False,
        "temperature": 0.4,
        **_completion_params(MODEL_TITLE, 30),
    }
    async with _provider_client() as client:
        res = await _post_with_fallback(client, MODEL_TITLE, payload, 15)
        if res is None or res.status_code != 200:
            return None
        data = res.json()
        title = (data.get("choices") or [{}])[0].get("message", {}).get("content", "").strip()
        return title or None
