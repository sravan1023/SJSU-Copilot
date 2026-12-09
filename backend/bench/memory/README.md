# Memory evaluation

Run `python -m bench.memory.evaluate` from `backend` for the 40 synthetic extraction cases. Mock evaluation checks pipeline handling and is deterministic. Its score does not measure model quality.

After provider quota approval, run `python -m bench.memory.evaluate --real` with the deployed fast model configuration. Review false positives, missed facts, and supersession from a separate local development run against synthetic inputs. Pair the extraction results with the SQL and browser checks for forget/undo before opening learning to users.

For the personalization pass, take the first 15 positive fixture facts. Ask why the stored preference, goal, or constraint matters for one campus-planning question per fact. Then run 15 unrelated questions with the same stored data. Compare memory-on and memory-off answers using the same chat model and retrieval fixtures. Score whether the relevant answer reflects the fact when enabled and whether the unrelated answer avoids it. Verify the existing citation checks on both runs. Use the chat benchmark's timing reports with and without memory on a representative seeded database for the p50 and p95 added time-to-first-token targets.
