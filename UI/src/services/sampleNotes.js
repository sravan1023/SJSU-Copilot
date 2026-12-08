// Dev-only sample notes for exercising the client-side notes RAG.
//
// They are loaded into a guest's in-memory notes. The facts are chosen so that
// a correct answer can only come from the notes, which makes the RAG path easy
// to verify by asking questions in a new chat.

import { createFolder, createStandaloneNotebook } from './notebookStore';

function note(title, folderId, markdown, minutesAgo) {
  const date = new Date(Date.now() - minutesAgo * 60_000).toISOString();
  return {
    ...createStandaloneNotebook(title, folderId),
    markdown: markdown.trim(),
    createdAt: date,
    updatedAt: date,
  };
}

function buildSampleNotes() {
  const cmpe = createFolder('CMPE 295B');
  const internships = createFolder('Internship search');
  const campus = createFolder('Campus life');

  return {
    folders: [cmpe, internships, campus],
    notebooks: [
      note(
        'RAG smoke test',
        cmpe.id,
        `# RAG smoke test

If the assistant can read this note, it should answer these facts:
- The demo password is GOLDEN SPARTAN 42.
- The final report deadline is December 9, 2026 at 11:59 PM.
- The advisor's office is ENG 485.
- The Cisco interview is December 8, 2026 at 10 AM.`,
        1
      ),
      note(
        'Final report and demo',
        cmpe.id,
        `# CMPE 295B final deliverables

The final report is due December 9, 2026 at 11:59 PM.
The live demo is December 10, 2026 in the Student Union Theater.
The demo password is GOLDEN SPARTAN 42.
Team members: Rishi, Maya, Daniel, and Priya.
The report must include the RAG evaluation table, the privacy boundary, and the architecture diagram.
Advisor office hours: Tuesday 2-4 PM in ENG 485.`,
        2
      ),
      note(
        'RAG evaluation plan',
        cmpe.id,
        `# RAG evaluation plan

We compare keyword retrieval against the notes-only baseline.
The smoke-test question is: "When is the final report due?"
Expected answer: December 9, 2026 at 11:59 PM.
Metrics: hit rate, answer faithfulness, and latency.
The notebook budget is 3000 characters, with 1500 characters per notebook.
If the notes do not contain the answer, the assistant must say so instead of inventing a deadline.`,
        3
      ),
      note(
        'Demo script',
        cmpe.id,
        `# Demo script

Open with the parking question, then show the notes RAG.
Ask "What is the demo password?" and point to the GOLDEN SPARTAN 42 answer.
Show the folder CMPE 295B and the note Final report and demo.
Close with the privacy boundary: notes are private to the person who wrote them and the assistant reads them only when asked.`,
        4
      ),
      note(
        'Applications',
        internships.id,
        `# Internship applications

Applied to Adobe on November 18, 2026 for a machine learning internship.
Applied to NVIDIA on November 21, 2026 for a retrieval systems internship.
Cisco interview scheduled for December 8, 2026 at 10 AM.
Google application is still a draft; submit by December 15, 2026.
Recruiter contact: alex.chen@example.com.`,
        5
      ),
      note(
        'Interview notes',
        internships.id,
        `# Interview notes

NVIDIA interview focus: hybrid retrieval, chunking, and evaluation.
Cisco interview focus: networking basics and the OSI model.
Adobe take-home: build a small search demo in 48 hours.`,
        6
      ),
      note(
        'Parking and library',
        campus.id,
        `# Parking and library

The South Garage fills up by 8:30 AM on weekdays.
Library hours during finals: 7 AM to 2 AM.
The MLK Library fourth floor is the quiet study floor.
The student union food court closes at 9 PM.`,
        7
      ),
    ],
    generalNotes: `To-do: finish the CMPE 295B report, record the demo, and send the internship follow-up.
Remember: the demo password is GOLDEN SPARTAN 42.`,
  };
}

/** Write the pack into an empty store, oldest first so the newest lists first. */
export async function loadSampleNotes(store) {
  const sample = buildSampleNotes();
  const folderIds = new Map();
  for (const folder of sample.folders) {
    folderIds.set(folder.id, (await store.createFolder(folder.name)).id);
  }
  for (const { title, markdown, folderId } of [...sample.notebooks].reverse()) {
    await store.createNote({ title, markdown, folderId: folderIds.get(folderId) ?? null });
  }
  await store.saveGeneralNote(sample.generalNotes);
}
