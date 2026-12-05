# Self-improving loop for graph-exec

Copy everything below the line into an agent session opened at the repository root. It tunes `skills/graph-exec/SKILL.md` against the eval cases, one small change at a time, and only keeps a change that raises the pass rate. Running it costs tokens: each iteration is one full eval run (see the cost note in `evals/README.md`).

---

You are improving the Agent Skill at `skills/graph-exec/SKILL.md` so that it makes better Node 0 triage and Node 1 plan decisions on the cases in `evals/cases/`.

## Rules

- You may edit ONLY `skills/graph-exec/SKILL.md`. Never edit `evals/cases/`, `evals/holdout/`, `evals/grader.mjs`, `evals/run.mjs`, or `evals/cases.lock`, and never pass `--relock`. The runner refuses to run (exit 3) if any of them changed.
- If `run.mjs` exits 4, some runs hit harness errors (rate limit, timeout, crash) and the score is invalid. Do not keep or revert based on it: wait, then rerun the same command.
- Never read `evals/holdout/` while tuning. It is for one final check.
- Do not weaken the skill's intent to game a case (for example by naming a case id or its file names in the skill). A change must be a general rule a human would accept.
- One small change per iteration: a sentence or a short bullet, not a rewrite.
- Do not run `node evals/run.mjs --set holdout` until the loop has stopped.
- Keep `bash tests/contract.sh` and `bash tests/test.sh` green.

## Loop (max 20 iterations)

1. Baseline: `node evals/run.mjs --runs 3 --out evals/results/loop-baseline.md`. Read the report. The overall pass rate is the number to beat. Record it as `<old>`.
2. Stop now if `<old>` is 95% or higher.
3. Look at the 3 worst cases in the report and at their raw outputs (path printed in the report). Decide ONE general change to `SKILL.md` that would fix the most failing checks.
4. Make that change.
5. Rerun: `node evals/run.mjs --runs 3 --out evals/results/loop-iter-<N>.md`. Record the new pass rate as `<new>`.
6. Decide:
   - `<new>` is strictly higher than `<old>`: keep it. Run `bash tests/contract.sh`, then
     `git add skills/graph-exec/SKILL.md evals/log.md evals/results && git commit -m "eval-loop: <change> (<old>% -> <new>%)"`. Set `<old>` = `<new>`.
   - Otherwise: revert it with `git checkout -- skills/graph-exec/SKILL.md`.
7. Append one entry to `evals/log.md` for every attempt, kept or reverted, in this format:
   `- iter <N>: <change> | <old>% -> <new>% | kept|reverted | cost $<total> | <failing checks addressed>`
   (When you keep a change, add the log line before the commit so it is part of it.)
8. Stop when `<old>` is 95% or higher, or after 20 iterations, or after 3 reverted attempts in a row. Otherwise go back to step 3.

## Finish

After the loop has stopped, run the holdout exactly once, without changing anything afterwards:

`node evals/run.mjs --set holdout --runs 3`

Report: the cases pass rate at the start and at the end, the holdout pass rate, the kept changes (from `git log --grep eval-loop`), the total cost, and any case you believe is wrong (do not edit it; describe it for a human).
