# Eval loop log

- manual | Mistakes v1: 4 bullets (triage cost, abort/re-check, skipped merge, merge chained nodes) | baseline 91.5% -> 57.4% | reworded: bullets restating Node 0 / right-size rules pushed graph cases to "direct"
- manual | Mistakes v2: bullets 1 and 4 reworded to defer to Node 0 | 91.5% -> 77.9% | reverted to the skipped-merge bullet only (the others duplicate existing rules)
- manual | Mistakes v3: skipped-merge bullet only | 91.5% -> 84.9% (5-run recheck of the 3 cases that moved: 64.4% -> 68.9%) | kept: within run-to-run noise; rust-bridge-port passes 1/5 with or without it
