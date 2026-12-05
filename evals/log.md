# Eval loop log

- manual | Mistakes v1: 4 bullets (triage cost, abort/re-check, skipped merge, merge chained nodes) | baseline 91.5% -> 57.4% | reworded: bullets restating Node 0 / right-size rules pushed graph cases to "direct"
- manual | Mistakes v2: bullets 1 and 4 reworded to defer to Node 0 | 91.5% -> 77.9% | reverted to the skipped-merge bullet only (the others duplicate existing rules)
- manual | Mistakes v3: skipped-merge bullet only | 91.5% -> 84.9% (5-run recheck of the 3 cases that moved: 64.4% -> 68.9%) | kept: within run-to-run noise; rust-bridge-port passes 1/5 with or without it
- manual 2026-12-05 | Node 0: count *substantial* nodes, not files; explicit graph requests need confirmed cost. Tiny-parallel cases (four-modules, bulk-tests-six, four-view-states, shared-types-interface, holdout cli-subcommand-registry) flipped to direct; plugin-registry rescaled to 4 real plugins | 84.9% -> 83.1% (Haiku) | kept: the score fell because the old expectations rewarded the 30x shape
- harness | runner graded only the last assistant message; Sonnet answered in JSON and then ended with a prose turn | Sonnet 82.7% -> 100% (1 run) | fixed: grade the text of every assistant message, last JSON wins
- manual | owned_files must list exact paths, no globs (the gate matches exact paths); rust-bridge-port lists its scripts and their sizes; layered-feature and holdout workspace-rename flipped to direct (no 3-wide wave, mechanical) | 83.1% -> 89.2% | kept
- manual | Size excludes mechanical edits; any risk:high part must be audited | 89.2% -> 89.2%, holdout 92.6% | audit wording replaced next: Haiku and Sonnet sent small business-logic fixes to a graph
- manual | audit only when the task changes auth/money/production-data rules; test-guided bug fixes stay direct | 91.9%, holdout 100%, Sonnet 91.9% | kept; public-sdk-signature failed for both models (dropped "public API")
- manual | add published SDK/library breaking changes to the audit rule | 91.9% -> 98.6%, holdout 100% (first attempt hit a 429 and was discarded) | kept; flaky: big-sounding-http-retry 2/3, rust-bridge-port 2/3. Runner now exits 4 and skips history on any run error
