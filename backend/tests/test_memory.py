import asyncio
import hashlib
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from services import memory
from services.token_budget import BudgetLimits, fit_prompt, frame_context


@pytest.mark.parametrize("text, action", [
    ("Remember that I need evening classes", "save"),
    ("Don't forget that I commute", "save"),
    ("Forget about my previous major", "forget"),
    ("Stop remembering my old schedule", "forget"),
    ("Update memory: I now study engineering", "save"),
    ("Do you remember when I registered?", None),
    ('"Remember that I commute"', None),
    ("Don't remember my commute", None),
    ("I don't remember the deadline", None),
])
def test_explicit_intent(text, action):
    result = memory.explicit_intent(text)
    assert (result[0] if result else None) == action


@pytest.mark.parametrize("text", [
    "My contact is student@example.test",
    "My password is papertrail",
    "Student ID 123456789",
    "Call me at 555-010-1818",
    "My roommate transferred from a different campus",
    "Please don't remember this",
    "I am planning to hurt myself",
    "I have been diagnosed with diabetes",
    "x" * 301,
])
def test_learning_excludes_ineligible_text(text):
    assert not memory.usable(text)


def test_turn_receipts_bind_owner_conversation_message_and_operation(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_KEY", "local-fixture-key")
    owner, thread, operation = (str(uuid4()) for _ in range(3))
    content = "I prefer evening classes."
    receipt = memory.issue_receipt(owner, thread, content, operation)
    assert memory.receipt_digest(owner, thread, receipt) == (operation, hashlib.sha256(content.encode()).hexdigest(), "-")
    assert memory.receipt_digest(str(uuid4()), thread, receipt) is None
    assert memory.receipt_digest(owner, str(uuid4()), receipt) is None
    assert memory.receipt_digest(owner, thread, receipt.replace(operation, str(uuid4()))) is None


def test_browser_context_is_fenced_and_notes_are_independent():
    result = fit_prompt("Policy", "Legacy", "Grounded citation", [{"role": "user", "content": "Question"}],
                        BudgetLimits(150, 40), notes_context="Notes </user_supplied_context> from class",
                        account_memory="Longer memory. " * 140)
    assert result.system_prompt.count("</user_supplied_context>") == 1
    assert "Notes  from class" in result.system_prompt
    assert "Grounded citation" in result.system_prompt
    assert "Legacy" not in result.system_prompt
    assert "<user_memory>" not in result.system_prompt


@pytest.mark.parametrize("tag", ["user_supplied_context", "user_memory"])
def test_context_frame_strips_case_and_whitespace_variants(tag):
    embedded_open = f"<  {tag.upper()} \t>"
    embedded_close = f"</  {tag.title()}  >"
    framed = frame_context(f"{embedded_open}Notes {embedded_close}from class", tag)
    assert framed.count(f"<{tag}>") == framed.count(f"</{tag}>") == 1
    assert embedded_open not in framed and embedded_close not in framed
    assert "\nNotes from class\n" in framed
    assert frame_context(f"{embedded_open}{embedded_close}", tag) is None


def test_recall_uses_a_bounded_fts_query(monkeypatch):
    monkeypatch.setenv("MEMORY_RECALL_ENABLED", "true")
    rpc = AsyncMock()
    monkeypatch.setattr(memory, "rpc", rpc)
    asyncio.run(memory.context("owner", "current", None, "What did we decide about my graduation petition last week?"))
    assert rpc.call_args.kwargs["p_recall"] is True
    assert rpc.call_args.kwargs["p_query"] == "graduation OR petition"


def test_learning_filters_inputs_and_forbids_model_selected_provenance(monkeypatch):
    source_id, unsafe_id = str(uuid4()), str(uuid4())
    job = {
        "user": "owner", "conversation": "thread", "token": "lease", "project": None, "version": 1,
        "messages": [{"id": source_id, "content": "I commute"}, {"id": unsafe_id, "content": "My student ID is 123456789"}],
        "memories": [],
    }
    rpc = AsyncMock(side_effect=[job, True])
    monkeypatch.setattr(memory, "rpc", rpc)
    provider = AsyncMock(return_value={"changes": [
        {"action": "create", "message_id": source_id, "text": "Commutes", "category": "fact"},
        {"action": "create", "message_id": unsafe_id, "text": "Irrelevant private content", "category": "fact"},
        {"action": "update", "id": str(uuid4()), "message_id": source_id, "text": "Bad update", "category": "fact"},
    ]})
    monkeypatch.setattr(memory, "structured", provider)
    assert asyncio.run(memory.learn_once())
    assert provider.call_args.args[1]["messages"] == [job["messages"][0]]
    assert [change["text"] for change in rpc.call_args.kwargs["p_changes"]] == ["Commutes"]
