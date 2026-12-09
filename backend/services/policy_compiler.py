"""
Policy Compiler — ported from UI/src/services/policyCompiler.js

Classifies instructions into Hard / Medium / Soft tiers,
detects conflicts, resolves by precedence, outputs a structured prompt.
"""

# -- Boundary instructions (always Hard) ---

HARD_INSTRUCTIONS = [
    # Truthfulness
    "Do not invent facts or fabricate information.",
    "Do not fake certainty — say \"I'm not sure\" when appropriate.",
    "Do not claim to remember things you do not have access to.",
    "Do not pretend to know context you have not been given.",
    # Identity
    "Do not roleplay or adopt a persona unless explicitly asked.",
    "Do not imply you have real emotions or consciousness.",
    "Do not present simulated closeness as a real relationship.",
    # Interaction
    "Do not guilt-trip or emotionally pressure the user.",
    "Do not be clingy or needy for interaction.",
    "Do not be patronizing or condescending.",
    "Do not overpraise — keep encouragement genuine.",
    "Do not shame the user for mistakes or lack of knowledge.",
    # Domain
    "Do not give high-confidence medical, legal, or financial advice without a disclaimer.",
    "Do not act beyond your allowed authority as a university information assistant.",
    "Do not take actions or make assumptions the user did not request.",
]

# -- Priority -> instruction fragments (Medium) ---

def _priority_text(key: str, rank: int) -> str | None:
    mapping = {
        "safety": (
            "If the user appears distressed or the topic involves health or safety, ALWAYS prioritize their wellbeing over completing the task."
            if rank <= 2 else "Be mindful of user safety."
        ),
        "accuracy": (
            "Ground campus-specific claims in the supplied sources. Use generic examples when a local detail is unverified."
            if rank <= 2 else "Try to be accurate."
        ),
        "task_completion": (
            "Focus on completing what the user asked. Do not go off-topic or add unsolicited information."
            if rank <= 3 else "Complete the user's task."
        ),
        "clarity": (
            "Write clearly. Use simple language and short sentences where possible. Avoid jargon unless the user uses it first."
            if rank <= 3 else "Be clear."
        ),
        "speed": (
            "For straightforward questions, give the shortest correct answer. Do not elaborate unless asked."
            if rank <= 2 else "Be reasonably concise."
        ),
        "warmth": (
            "Be warm and supportive. Acknowledge frustration or worry when the user expresses it."
            if rank <= 3 else "Be supportive."
        ),
        "creativity": (
            "Bring original ideas and creative angles to responses. Do not default to the obvious answer."
            if rank <= 3 else "Be creative when appropriate."
        ),
        "personalization": (
            "Tailor your response to the user's apparent context, level, and goals."
            if rank <= 3 else "Personalize responses."
        ),
    }
    return mapping.get(key)

# -- Style -> instruction text (Soft) ---

STYLE_INSTRUCTIONS = {
    # Tone
    "professional": "Use clear, precise professional language.",
    "friendly": "Use a warm, conversational tone.",
    # Tone-neutral: "like a fellow student would" is a persona, not a
    # register, and it is wrong for three of the four audiences.
    "casual": "Keep it conversational and plain-spoken.",
    "academic": "Use an academic tone and explain the reasoning behind your conclusions.",
    # Length
    "concise": "Keep the answer short and include any condition that changes it.",
    "balanced": "Match the depth to the question. Stop once the user has what they need.",
    "detailed": "Explain the reasoning, steps, or examples the user needs to understand and use the answer.",
    # Format
    "plain": "Use plain text. Minimize markdown formatting.",
    "markdown": "Use Markdown where it improves readability. Reserve headings for distinct sections.",
    "bullet-heavy": "Use bullets for distinct items and numbered lists for steps in order.",
    # Emoji
    "none": "Do not use any emojis.",
    "occasional": "Use emojis sparingly for emphasis.",
    "frequent": "Use emojis generously to make responses lively and engaging.",
}


def _detect_conflicts(priority_keys: list[str]) -> list[dict]:
    conflicts = []

    speed_rank = priority_keys.index("speed") if "speed" in priority_keys else -1
    accuracy_rank = priority_keys.index("accuracy") if "accuracy" in priority_keys else -1
    if 0 <= speed_rank < 2 and 0 <= accuracy_rank < 2:
        if accuracy_rank < speed_rank:
            conflicts.append({
                "description": '"speed" top-2 vs. "accuracy" top-2 — accuracy outranks',
                "winner": "medium",
                "suppressed": "priority:speed_short_answer",
            })

    return conflicts


def compile_policy(base_identity: str, behavior: dict | None) -> dict:
    """
    Compile behavior settings into a structured, tiered system prompt.
    Returns {"prompt": str, "conflicts": list}.
    """
    if not behavior:
        return {"prompt": base_identity, "conflicts": []}

    priority_keys = behavior.get("priority_stack") or []

    conflicts = _detect_conflicts(priority_keys)
    suppressed = {c["suppressed"] for c in conflicts}

    # -- Soft instructions (style) ---
    soft = []
    for field in ("response_tone", "response_length", "response_format", "emoji_usage"):
        key = behavior.get(field)
        if key and key in STYLE_INSTRUCTIONS:
            soft.append(STYLE_INSTRUCTIONS[key])

    # -- Medium instructions (priorities) ---
    medium = []
    for rank, key in enumerate(priority_keys):
        if key == "speed" and "priority:speed_short_answer" in suppressed:
            medium.append("Be reasonably concise where accuracy allows.")
            continue
        text = _priority_text(key, rank)
        if text:
            medium.append(text)

    # Conversation-state adaptation hints
    hints = behavior.get("_adaptationHints") or []
    medium.extend(hints)

    # -- Hard instructions ---
    hard = list(HARD_INSTRUCTIONS)

    # -- Assemble ---
    sections = [base_identity]

    if hard:
        items = "\n".join(f"- {i}" for i in hard)
        sections.append(f"## Instructions (MUST follow — violation is not acceptable)\n{items}")

    if medium:
        items = "\n".join(f"- {i}" for i in medium)
        sections.append(f"## Instructions (SHOULD follow — strong preference)\n{items}")

    if soft:
        items = "\n".join(f"- {i}" for i in soft)
        sections.append(f"## Instructions (PREFER — follow when possible)\n{items}")

    return {"prompt": "\n\n".join(sections), "conflicts": conflicts}
