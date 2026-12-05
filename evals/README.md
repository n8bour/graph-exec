# graph-exec evals

Free-of-judgement checks of what the skill **decides**, without running any task: Node 0 triage (do it directly, or build a graph) and, for a graph, the Node 1 DAG plan. Each case describes a repository (file tree excerpt, test command) and a request. The agent reads `SKILL.md`, and answers with one JSON object:

```json
{"decision":"direct"|"graph","reason":string,"nodes":[{"id":string,"wave":number,"depends_on":[string],"owned_files":[string],"verify_cmd":string,"risk":"low"|"high"}]}
```

`nodes` is `[]` when the decision is `direct`. Nothing is executed and no repository exists; the agent only has `read`, `grep` and `glob` tools, in an empty temp directory.

`tests/eval.sh` stays as the end-to-end check (a real agent actually creating worktrees and merges, opt-in, costs tokens). These evals are the cheaper layer in front of it: they test the decision, not the execution.

## Grading

Grading is fully deterministic (`grader.mjs`, a pure function): the outputs are structured JSON, so no LLM judge is used. Each case has 3 to 6 PASS/FAIL checks, no scales:

| Check | Applies to | Passes when |
| --- | --- | --- |
| `decision` | all | `decision` equals the expected one |
| `nodes_empty`, `reason_given` | direct | `nodes` is `[]` and `reason` is non-empty |
| `nodes_complete` | graph | every node has a slug id, integer wave, `depends_on`, exact (no glob) `owned_files`, a non-empty `verify_cmd`, `risk` `low`/`high`, and ids are unique |
| `owned_files_disjoint` | graph | no two nodes in the same wave own the same file (a directory path owns what is under it) |
| `depends_on_earlier_wave` | graph | every `depends_on` names an existing node in a strictly earlier wave |
| `required_files_owned` | graph | every file in `expected.required_files` is owned by some node |
| `high_risk_where_expected` | graph, if set | some node owning each of `expected.high_risk_files` has `risk: "high"` |
| `interface_before_consumers` | graph, if set | for each `[a, b]` in `expected.before`, the first node owning `a` is in an earlier wave than the last node owning `b` (a scaffold may stub `b` early) |

The last JSON object in the output (fenced block or bare) is graded. Unparseable output fails every check.

## Cases

`cases/` holds 20 cases: 10 where the right answer is `direct` and 10 where it is `graph`. At least a third are hard: they look big but are two coupled files, they need the plan-time triage re-check (no wave of 3+, nothing high risk, not large), they share a file that needs an interface node in an earlier wave, or they contain a high-risk part (auth, data, public API). `holdout/` holds 5 more cases that must not be looked at while tuning. Each case directory has `input.md` (the task), `expected.json` and `notes.md` (why it exists, with the thread id or date when it comes from a real run).

`cases.lock` is a sha256 over the sorted files of `cases/`, `holdout/`, `grader.mjs` and `run.mjs`. `run.mjs` exits with code 3 when it does not match, so the improvement loop cannot edit the cases, the holdout, the grader or the runner. After an intended change by a human, run `node evals/run.mjs --relock` (this rewrites the lock, then runs) and commit the lock.

## Run

Needs node 20+ and `omp` on `PATH`.

```bash
node evals/run.mjs                       # cases, 3 runs each
node evals/run.mjs --case four-modules --runs 1
node evals/run.mjs --set holdout         # only after tuning is finished
```

| Flag | Default | |
| --- | --- | --- |
| `--set cases\|holdout` | `cases` | which set |
| `--case <id>` | all | repeatable |
| `--runs N` | 3 | runs per case |
| `--model M` | env `MODEL` or `anthropic/claude-haiku-5-5` | |
| `--concurrency N` | 4 | parallel `omp` processes |
| `--max-cost USD` | 0.5 | per run, passed to `omp --max-cost` |
| `--out file` | `evals/results/<date>-<set>.md` | report path |
| `--relock` | off | rewrite `cases.lock` |

Each run is one `omp -p --mode json --no-session --tools read,grep,glob` process in a fresh temp directory, with a 300 s timeout. The report has the overall pass rate (checks passed across all runs), a table per case (runs passed, check pass %, flaky, average cost and seconds), the 3 worst cases with their failing checks, and the total cost. A case is flaky when it passes in some runs and fails in others. One line is also appended to `results/history.jsonl`. Reports are committed.

Cost: with the default Haiku model a run costs about $0.002, so the 20 cases times 3 runs is on the order of $0.1 to $0.2. Larger models cost more; `--max-cost` caps each run.

Tests for the grader and the lock check need no model: `node --test tests/evals.test.mjs`.

## The self-improving loop

`improve.md` is a prompt to paste into an agent. The agent may edit only `skills/graph-exec/SKILL.md`. Per iteration: one small change, rerun, keep it (and commit `eval-loop: <change> (<old>% -> <new>%)`) only if the pass rate went up, otherwise `git checkout -- skills/graph-exec/SKILL.md`. Every attempt is appended to `log.md`. It stops at 95% or after 20 iterations, then runs the holdout once and reports.

## Add a case from a real failure

1. Find the run that went wrong (thread, transcript, or report) and write its task as `cases/<id>/input.md`: the repository (file tree excerpt, test command) and the request, self-contained.
2. Write `expected.json` with the decision the skill *should* have made, plus `required_files`, `high_risk_files` and `before` for graph cases.
3. Write `notes.md`: one paragraph on why the case exists, citing the thread id or date.
4. Run it alone with the current skill: `node evals/run.mjs --case <id> --runs 3 --relock`. It should fail for the reason you saw. If it passes, the case does not capture the failure.
5. Commit the case together with the new `cases.lock`. If a failure only reproduces on the holdout, do not move it into `cases/` after peeking: add a fresh case instead.
