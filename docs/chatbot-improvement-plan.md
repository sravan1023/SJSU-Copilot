# SJSU Chatbot Improvement Plan

Start with course planning. A student asking whether two classes are manageable while working 20 hours a week needs course requirements, firsthand perspectives on workload, and advice that reflects their schedule.

## 1. Expand the chatbot’s knowledge

- Index more official SJSU pages in Supabase with pgvector, starting with prerequisites, degree requirements, and academic policies. Use current official sources for information that changes by term.
- Surface relevant r/SJSU threads and Rate My Professors profiles when students ask about workload, exams, or teaching style. Start with links and summarize posts where their use is permitted.
- Ground requirements in official SJSU sources. Attribute firsthand experiences to students, match them to the course, instructor, and term when possible, and show where accounts differ.

## 2. Improve the chatbot’s responses

- Lead with a direct answer in plain language. For decisions, explain the tradeoffs and cite the sources that support the advice.
- Carry relevant details across turns. If a student asks whether swapping one class for an elective changes the plan, account for the work schedule they already shared.
- Try a stronger model in the existing quality slot using the same sources and conversation history. Compare how well each model handles follow-ups, explains its advice, and identifies details it cannot confirm.
