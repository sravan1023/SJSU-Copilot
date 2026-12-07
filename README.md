# SJSU Copilot

A campus assistant for San José State University. Ask it a question about SJSU, such as a deadline, a class, parking or your degree, and it answers from SJSU's own public web pages, with links to where each answer came from.

> This is a student capstone project. It is not an official SJSU service, and it only uses information that SJSU publishes publicly. Always confirm anything important, like your own records, in MySJSU.

## What it does

**Chat.** Ask in plain language and get a short answer with its sources. Students, alumni, faculty and visitors each get suggestions suited to them.

**Registration Info.** Upcoming registration dates and deadlines, a class search by term, and a final-exam lookup by class number. Watch dates across terms, keep their official source links, and export selected deadlines as all-day calendar events. The watchlist is saved in this browser.

**Schedule Planner.** Open Registration Info and choose Schedule Planner to compare two weekly schedules, check meeting conflicts, and export your preferred plan to a calendar. Plans stay in this browser. For a demo without credentials, run `npm run dev` from `UI/` and open `/planner-demo`. It uses a labeled Fall 2026 sample.

**Degree Progress.** Mark the courses you've finished, are taking and plan to take, and see what's left for your program and what to take next.

**Job Board.** A live dashboard for internship, co-op and new-grad roles, read from Rishith's jobs board. The For you view surfaces fresh matches, All roles has search and filters, and My applications tracks Saved → Applied → Interviewing → Offer in this browser. Open a role for its employer link, then ask Copilot to draft a cover letter, resume bullets or interview prep from the posting. Copilot links out; it never applies for you.

**Resume.** One master resume edited in a three-pane workspace — section rail, section forms, and the compiled Jake's Resume PDF beside them. It autosaves as you type and recompiles the preview after a short pause; a **Check** tab scores it the way applicant software reads it. Upload a PDF or paste text; the browser extracts it locally, and only the edited sections are saved to your account. Export the compiled PDF or the `.tex` source, or tailor the resume to a saved role with Copilot. Copilot suggests changes; it never edits or sends the resume. The template is resumezip's Jake's Resume port (MIT), compiled to PDF in the browser with Typst. The `.tex` export remains available for Overleaf.

**Projects.** Group related chats, like an internship search or a single class, and keep notes beside them. Each project's notes open in the same block editor, and the Ask panel answers from them in place.

**Notes.** A home for everything you've written: a General scratchpad, your own notes, and folders that keep notes for the same class or subject together. Each note opens into a block editor with a table of contents. The Ask panel answers from the note you're reading — or from all your notes on the home page — and shows which notes it used. Notes and folders stay in this browser; Copilot reads them only when you ask, and never writes to them.

**Your settings.** Choose how answers read (tone, length, format) and watch a sample answer change as you do.

## Trying it

- **With an SJSU email:** sign up with your @sjsu.edu address to keep your chats, projects and settings.
- **As a guest:** start chatting right away. Guest chats aren't saved.

## Good to know

- Answers can be wrong or out of date. The sources are linked so you can check them.
- It can't see your personal records, such as grades, holds or your registration appointment.
- If a message suggests someone may be in crisis, it shows SJSU's support contacts first.

## Credits

- The notebook editor is built with [BlockNote](https://github.com/TypeCellOS/BlockNote) (`@blocknote/core`, `@blocknote/react`, `@blocknote/shadcn`), licensed under MPL-2.0.
- The notebook page chrome and home list (navbar, title, table-of-contents rail, search palette, folder list) are translated from [Zotion](https://github.com/adityaphasu/notion-clone) by Aditya Phasu, licensed under MIT. It was ported from Next.js/Convex/Clerk to this Vite/Supabase app; only the UI patterns were reused.
