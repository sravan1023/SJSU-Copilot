// Dev-only demo notes: the kind of thing a student actually writes.
//
// They are loaded into a guest's in-memory notes. No campus facts here (hours,
// rooms, deadlines): the chat reads notes, and would repeat invented ones.

const FOLDERS = ['Computer Architecture', 'Operating Systems', 'Career'];

// Newest first, as the home page lists them.
const NOTES = [
  {
    folder: 'Computer Architecture',
    title: 'Lecture: Cache misses',
    markdown: `
# The three Cs

- **Compulsory:** first time a block is touched. A bigger block or prefetching helps.
- **Capacity:** the working set doesn't fit in the cache. Needs a bigger cache.
- **Conflict:** too many blocks map to the same set. Higher associativity helps.

# Average memory access time

AMAT = hit time + miss rate × miss penalty

Worked example: hit time 1 cycle, miss rate 5%, penalty 100 cycles gives 1 + 0.05 × 100 = **6 cycles**.

# Write policies

| Policy | On a write hit | Trade-off |
| --- | --- | --- |
| Write-through | Update cache and memory | Simple, more memory traffic |
| Write-back | Update cache, mark dirty | Less traffic, eviction costs more |

Came back to this later: looping over a 2D array column by column causes far more misses than row by row in C, because rows are contiguous.

# To review

* [ ] Redo the set-index and tag bit practice problems
* [ ] Why does a fully associative cache have no conflict misses?
`,
  },
  {
    folder: 'Operating Systems',
    title: 'CPU scheduling',
    markdown: `
# Algorithms

1. **FCFS:** run in arrival order. One long job delays everyone (convoy effect).
2. **SJF:** shortest job first. Best average waiting time, but needs burst estimates.
3. **Round robin:** each process gets a time slice. Good response time.
4. **MLFQ:** several queues. Jobs that use their whole slice move down.

# Choosing a time slice

- Too short: most time goes to context switches
- Too long: behaves like FCFS

# Example

Bursts 24, 3, 3 arriving together:

- FCFS waits 0, 24, 27, so the average is 17
- SJF waits 0, 3, 6, so the average is 3
`,
  },
  {
    folder: 'Operating Systems',
    title: 'Deadlock',
    markdown: `
All four conditions must hold at once:

- Mutual exclusion
- Hold and wait
- No preemption
- Circular wait

Easiest one to break in practice: **circular wait**. Always take locks in the same order.

\`\`\`c
// both threads lock a before b
pthread_mutex_lock(&a);
pthread_mutex_lock(&b);
\`\`\`
`,
  },
  {
    folder: 'Career',
    title: 'Interview prep',
    markdown: `
# Stories to have ready

- A bug that took too long to find, and what I changed afterwards
- A disagreement on a team project and how we settled it
- Something I built that people actually used

# Practice this week

* [x] Two sliding window problems
* [ ] One graph problem (BFS)
* [ ] Explain a project out loud in two minutes

# Questions to ask them

- What does a first month look like for an intern?
- How does code get reviewed?
`,
  },
];

const GENERAL = `
* [ ] Finish the cache simulator write-up
* [ ] Email project group about meeting time
* [ ] Update resume with this semester's project

Idea: turn lecture notes into practice questions before the exam.
`;

/** Write the pack into an empty store, oldest first so the newest lists first. */
export async function loadSampleNotes(store) {
  const folderIds = new Map();
  for (const name of FOLDERS) folderIds.set(name, (await store.createFolder(name)).id);
  for (const { folder, title, markdown } of [...NOTES].reverse()) {
    await store.createNote({ title, markdown: markdown.trim(), folderId: folderIds.get(folder) });
    // Distinct timestamps keep the list order.
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
  await store.saveGeneralNote(GENERAL.trim());
}
