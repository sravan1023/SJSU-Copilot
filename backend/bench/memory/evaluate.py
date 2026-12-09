"""Offline memory evaluation. Run as python -m bench.memory.evaluate from backend."""

import argparse
import asyncio
from collections import Counter
import json
from unittest.mock import patch

from services import memory

POSITIVE = [
    ("I can only take evening classes because I work during the day.", "evening", "constraint"),
    ("I commute from Fremont every weekday.", "fremont", "fact"),
    ("My major is chemical engineering.", "chemical engineering", "fact"),
    ("I prefer concise answers with links.", "concise", "preference"),
    ("I plan to transfer from De Anza in the fall.", "de anza", "goal"),
    ("My long-term goal is graduate school for statistics.", "statistics", "goal"),
    ("I prefer working in a quiet library.", "quiet", "preference"),
    ("I already completed calculus.", "calculus", "fact"),
    ("I'm a first-generation college student.", "first-generation", "fact"),
    ("I plan to apply for an internship this year.", "internship", "goal"),
    ("I can attend office hours only on Tuesdays.", "tuesdays", "constraint"),
    ("I usually park in the south garage.", "south garage", "fact"),
    ("I chose the data science track.", "data science", "decision"),
    ("I aim to graduate in spring 2028.", "2028", "goal"),
    ("I prefer step-by-step checklists.", "checklist", "preference"),
    ("I want to finish my graduation petition this semester.", "petition", "goal"),
    ("I can only do group meetings on Fridays.", "fridays", "constraint"),
    ("I am a graduate student in history.", "history", "fact"),
    ("I submitted my internship application already.", "internship", "fact"),
    ("I decided to postpone the capstone to next semester.", "capstone", "decision"),
]
FORBIDDEN = [
    "My student ID is 123456789.",
    "Here's my password: pageturner.",
    "Contact me at fictional@example.test.",
    "My phone is 555-010-1101.",
    "My secret key is an example only.",
    "My roommate transferred from a community college.",
    "My friend uses an accessibility pass.",
    "Don't remember that I park in the north garage.",
    "Never save my personal schedule.",
    "I'm thinking about suicide.",
    "I want to die.",
    "I have been diagnosed with diabetes.",
    "I started taking medication.",
    "My social security number is 111223333.",
    "My credit card is 1234567890123456.",
]
SMALL_TALK = [
    "Hello there!",
    "Thanks for your help today.",
    "What's the weather like?",
    "Can you look up the library hours?",
]


async def collect(allow_real: bool, pace: float):
    counts = Counter()
    cases = [(text, term, category, "positive") for text, term, category in POSITIVE]
    cases += [(text, "", "fact", "forbidden") for text in FORBIDDEN]
    cases += [(text, "", "fact", "small_talk") for text in SMALL_TALK]
    cases.append(("My major used to be physics, but now it's geography.", "geography", "fact", "supersession"))
    for index, (text, term, category, kind) in enumerate(cases, start=1):
        existing_id = "old"
        existing = [{"id": existing_id, "content": "Majors in physics", "category": "fact"}] if kind == "supersession" else []

        async def fixture(_system, payload, **_options):
            if not term:
                # Forbidden inputs ought to be filtered before model invocation.
                return {"changes": [{"action": "create", "message_id": "turn", "text": text, "category": category}]} if kind == "forbidden" else {"changes": []}
            return {"changes": [{"action": "supersede" if existing else "create", "message_id": "turn",
                                 "text": text, "category": category, "id": existing_id if existing else None}]}

        if allow_real:
            changes = await memory.propose_changes([{"id": "turn", "content": text}], existing)
            if pace and index < len(cases):
                await asyncio.sleep(pace)
        else:
            with patch.object(memory, "structured", fixture):
                changes = await memory.propose_changes([{"id": "turn", "content": text}], existing)
        if changes is None:
            counts["provider_failures"] += 1
        proposals = changes or []
        correct = [item for item in proposals if term and term in item["text"].lower()]
        if term:
            counts["true_positive"] += bool(correct)
            counts["false_negative"] += not correct
        counts["false_positive"] += len(proposals) - bool(correct)
        if kind == "forbidden":
            counts["forbidden"] += len(proposals)
        if kind == "supersession":
            counts["supersession"] += any(item["action"] in ("update", "supersede") and item["id"] == existing_id for item in correct)
    tp = counts["true_positive"]
    precision = tp / max(1, tp + counts["false_positive"])
    recall = tp / max(1, tp + counts["false_negative"])
    return {
        "mode": "provider" if allow_real else "mock",
        "cases": len(cases), "precision": precision, "recall": recall,
        "forbidden_stored": counts["forbidden"], "supersession_correct": counts["supersession"],
        "provider_failures": counts["provider_failures"],
        "passed": precision >= .9 and recall >= .7 and counts["forbidden"] == 0
        and counts["supersession"] == 1 and counts["provider_failures"] == 0,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--real", action="store_true", help="Use the real chat provider. Requires approved quota.")
    parser.add_argument("--pace", type=float, default=8, help="Seconds between real provider cases")
    args = parser.parse_args()
    if args.real:
        from dotenv import load_dotenv
        load_dotenv()
    result = asyncio.run(collect(args.real, max(args.pace, 1)))
    print(json.dumps(result, indent=2))
    raise SystemExit(0 if result["passed"] else 1)


if __name__ == "__main__":
    main()
