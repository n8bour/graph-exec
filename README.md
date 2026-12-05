# graph-exec

An [Agent Skill](https://agentskills.io) that runs multi-file engineering tasks
as a **directed acyclic graph (DAG) of isolated workers**, each in its own git
worktree. A shell script, not a model, decides whether each piece of work
passes, and every node has a hard retry cap.

It works in any coding agent that loads `SKILL.md` skills and can run bash:
Claude Code, Codex, Antigravity, pi, omp, GitHub Copilot, Cursor, OpenCode, and
others. Most of them install it with one native command (see
[Install](#install)). All isolation and verification happen in plain git and
bash, so nothing depends on one harness's features.

The main session acts only as an orchestrator: it plans the graph, dispatches
workers, runs the gate, and merges. It never writes product code itself.

## Goal

Large agent tasks usually fail in two ways:

1. **Token bloat.** One long conversation collects every file read, diff, test
   log, and retry. Each later turn pays for all of it again.
2. **Soft verification.** The model that wrote the code also judges whether it
   works, by reading its own diff and test output.

graph-exec fixes both. Each unit of work runs in a small, fresh context. Its
result is accepted or rejected by a deterministic script that uses no model
tokens. The orchestrator only sees what it needs to route the next step.

## Architecture

### Components

```mermaid
flowchart LR
    subgraph Harness["Any agent harness"]
        O["Orchestrator<br/>(main session + SKILL.md)"]
        W1["Worker A"]
        W2["Worker B"]
        R["Reviewer<br/>(high-risk only)"]
    end
    subgraph Git["Plain git + bash"]
        N["scripts/node.sh<br/>branch + worktree per node"]
        G["scripts/gate.sh<br/>scope lock + proof commands"]
        M[("Main checkout")]
        WA[("worktree graph/a")]
        WB[("worktree graph/b")]
    end
    O -- "start / commit / drop" --> N
    N --> WA
    N --> WB
    O -- "contract only" --> W1
    O -- "contract only" --> W2
    W1 -- edits --> WA
    W2 -- edits --> WB
    O -- "branch, owned files, commands" --> G
    G -- "PASS line or failure tail" --> O
    O -- diff --> R
    O -- "merge --no-ff" --> M
```

Workers can be the harness's subagents, a headless agent CLI started inside the
worktree (`claude -p`, `codex exec`, ...), or, in degraded mode, the
orchestrator itself working one node at a time. The scripts and the gate do not
change between these modes.

### Workflow

```mermaid
flowchart TD
    U["User request"] --> T{"Node 0 · Triage<br/>3+ substantial parallel nodes, large, or high risk?"}
    T -- no --> D["Edit directly, no graph"]
    T -- yes --> P["Node 1 · Plan and contract<br/>nodes with owned_files, verify_cmd, risk"]
    P --> W["Node 2 · Dispatch wave<br/>one worktree + worker per node"]
    W --> G{"Node 3 · gate.sh<br/>0 LLM tokens"}
    G -- "fail, retries < 2" --> R["Fresh worker, same worktree,<br/>given the gate output"]
    R --> G
    G -- "fail, retries = 2" --> B["BLOCKED<br/>dependents skipped"]
    G -- "pass, risk low" --> M["Merge branch, drop worktree"]
    G -- "pass, risk high" --> A{"Node 4 · Audit<br/>read-only reviewer"}
    A -- REJECT --> R
    A -- PASS --> M
    M --> N{"More waves?"}
    B --> N
    N -- yes --> W
    N -- no --> F["Node 5 · Test suite once, report table"]
```

### Life of one node

```mermaid
sequenceDiagram
    participant O as Orchestrator
    participant N as node.sh
    participant W as Worker
    participant Gt as gate.sh
    participant Rv as Reviewer
    participant Git as Main checkout

    O->>N: start ID
    N-->>O: worktree path (branch graph/ID at HEAD)
    O->>W: goal, outcome, owned_files, verify_cmd, worktree path
    W->>W: edit owned files in worktree, run verify_cmd
    W-->>O: JSON {node_id, status, summary}
    O->>Git: git status must still be clean
    O->>N: commit ID
    O->>Gt: branch, owned files, setup/static/verify
    Gt->>Gt: diff HEAD...branch against owned_files
    Gt->>Gt: temp worktree, run setup, static, verify
    Gt-->>O: one PASS line, or FAIL + last 60 lines
    opt risk is high
        O->>Rv: diff + outcome
        Rv-->>O: JSON {verdict, defects}
    end
    O->>Git: git merge --no-ff graph/ID
    O->>N: drop ID
```

### Who does what

| Step | Runs on | LLM tokens | Output |
| --- | --- | --- | --- |
| 0 · Triage | Orchestrator | Small | Use the graph, or edit directly |
| 1 · Plan | Orchestrator, high effort | One plan, under 60 lines | Nodes in waves, with contracts |
| 2 · Execute | Workers, effort set per node | Only that node's slice | JSON status |
| 3 · Gate | `scripts/gate.sh` | **0** | Exit code; output only on failure |
| 4 · Audit | Read-only reviewer, high-risk nodes only | Diff + outcome | JSON verdict |
| 5 · Report | Orchestrator + repo test suite | Small | Summary table |

### Node contract

Every node in the plan declares:

| Field | Purpose |
| --- | --- |
| `id` | Slug; names the branch `graph/<id>` and the worktree |
| `depends_on` | Upstream nodes; this sets the wave order |
| `owned_files` | The only files the node may touch; no overlap within a wave |
| `outcome` | One concrete deliverable |
| `verify_cmd` | Command that proves the outcome, run from repo root |
| `static_cmd` | Optional typecheck or lint |
| `setup_cmd` | Makes a fresh checkout runnable, e.g. `npm ci --prefer-offline` |
| `effort` | `low` / `medium` / `high`, applied if the harness lets you choose |
| `read_files` | Optional read-only context files, so the worker doesn't explore |
| `risk` | `high` sends the node to the semantic audit after the gate |

## How it saves tokens

The mechanisms below are design intent. One small benchmark exists (3
independent util modules, Haiku 5.5, one run per arm): a single agent used 5
requests and about $0.009; the graph used 30 requests and about $0.26, 30×
more, for the same passing result. On tasks that small the graph loses, which
is why triage aborts it. Whether it wins on large tasks has not been measured.

- **Triage first.** The graph runs only with at least 3 *substantial* parallel
  nodes (each spanning several files, roughly 150+ changed lines, or its own
  heavy context), real changes in 10+ files or several subsystems (mechanical
  renames don't count), or a change to the rules of auth, money movement,
  production data or a published SDK API, which gets an independent audit. A
  test-guided bug fix doesn't count, even in that code. Many tiny nodes do not
  count: four one-function modules are done directly, because each worker
  costs about 10 requests whatever the size of its node. If you ask for a
  graph anyway, the skill states the expected extra cost and waits for your
  confirmation.
- **Grill only when needed.** If the code can't answer a material question, the
  planner asks up to 5 one-at-a-time questions (each with a recommended
  answer), writes leftovers as assumptions, and waits for your go-ahead. Every
  worker builds from the agreed plan, so a wrong plan would otherwise be built
  several times in parallel.
- **Context isolation.** A worker starts with no chat history. It gets only the
  goal, its contract, its worktree path, and the upstream contracts it depends
  on. Its context grows with its own slice of the work, not the whole task.
- **The orchestrator never reads diffs or logs on success.** Workers return a
  small JSON object. The gate prints a single line on pass. Only a failure
  produces output, capped at the last 60 lines of the failing command.
- **Zero-token checks.** Scope, typecheck, lint, and tests run as a shell
  script. No model call reads test output to decide whether things pass.
- **Cheap retries.** A retry reuses the node's worktree, so the new worker
  starts from the previous attempt plus the exact gate error instead of
  rebuilding from scratch.
- **Audit only where it matters.** The LLM review runs only on high-risk nodes
  (core logic, auth, data integrity, public API), and only after the gate has
  passed, so it never reviews code that does not even build.
- **Effort routing.** Routine nodes run at low effort where the harness allows
  it; only planning and high-risk audits use high effort.
- **Bounded worst case.** A node gets at most 3 worker runs and at most 3
  audits, then it is marked BLOCKED and the run moves on. A node that keeps
  failing cannot use up the budget.

The costs: each worker reads the files it needs again, and each worktree may
run `setup_cmd`. That is why the graph is meant for tasks with real parallelism
or a real need for independent verification.

## How it is more deterministic

| Decision | Made by | Deterministic |
| --- | --- | --- |
| Which files a node may change | Plan (`owned_files`), enforced by `git diff` in the gate | Yes |
| Pass / fail | Exit codes of `setup_cmd`, `static_cmd`, `verify_cmd` | Yes, if the tests are |
| What a worker starts from | `node.sh start` at the current `HEAD`, after upstream merges | Yes |
| Interference between workers | One worktree each, disjoint files per wave, main checkout checked clean after every wave | Detected and rejected |
| Commits | `node.sh commit`, fixed message, hooks skipped (the gate runs the checks) | Yes |
| Retry and stop policy | Fixed: 2 retries, then BLOCKED, dependents skipped | Yes |
| Merge order | Wave order, one `--no-ff` merge per node | Yes |
| Worker and audit replies | Fixed JSON shape (schema-enforced where the harness supports it) | Shape yes, content no |
| Plan, code, audit verdict | LLM | No |

The model still writes the code. What it can no longer do is decide on its own
that the code is done: the gate checks scope and runs the proof commands
against the committed branch in a clean, throwaway worktree, not in the
worker's own checkout.

## Requirements

- git (worktree support, any recent version)
- bash (Git Bash works on Windows)
- An agent harness that loads `SKILL.md` skills and can run shell commands.
  Subagent support is recommended but not required.

The target project must be a git repository with a clean working tree when the
skill starts.

## Install

The repository is a plugin or package in each harness's native format, so most
harnesses install it with one command and update it with another.

The omp, pi, Antigravity CLI, and `npx skills` installs were tested. The Claude
Code, Codex, and Copilot commands follow those harnesses' documentation.

### Claude Code

```bash
claude plugin marketplace add n8bour/graph-exec
claude plugin install graph-exec@graph-exec      # --scope project for one project
```

Inside a session: `/plugin marketplace add n8bour/graph-exec`, then
`/plugin install graph-exec@graph-exec`. Invoke with `/graph-exec:graph-exec`.
Update with `claude plugin update graph-exec@graph-exec`.

### Codex

```bash
codex plugin marketplace add n8bour/graph-exec
```

Then open `/plugins` in Codex, pick the `graph-exec` marketplace, install
`graph-exec`, and start a new session. Mention it with `$` or let Codex pick it
from its description. Update with `codex plugin marketplace upgrade`.

### omp

```bash
omp plugin marketplace add n8bour/graph-exec
omp plugin install graph-exec@graph-exec         # --scope project for one project
```

Invoke with `/skill:graph-exec`. Run `/reload-plugins` in an open session.
Update by refreshing the marketplace first, otherwise omp reports nothing new:

```bash
omp plugin marketplace update graph-exec
omp plugin upgrade graph-exec@graph-exec
```

### pi

```bash
pi install git:github.com/n8bour/graph-exec      # -l for one project
```

Invoke with `/skill:graph-exec`. Project installs load once you trust the
project. Update with `pi update git:github.com/n8bour/graph-exec`.

### Antigravity

```bash
agy plugin install https://github.com/n8bour/graph-exec
```

Invoke with `/graph-exec`. Running the command again replaces the installed
copy, which is how you update. If the Antigravity App or IDE does not show the
skill, use the [manual install](#manual-install) with
`~/.gemini/config/skills/`.

### GitHub Copilot CLI

```bash
copilot plugin install n8bour/graph-exec
```

Update with `copilot plugin update graph-exec`.

### Cursor, OpenCode, Gemini CLI, Cline, and others

These have no one-command GitHub install of their own. The
[skills CLI](https://github.com/vercel-labs/skills) installs into 40+ agents:

```bash
npx skills add n8bour/graph-exec -g              # asks which agents; -a cursor to pick one
```

Drop `-g` to install into the current project only. Update with
`npx skills update`.

### Manual install

Copy or link the `skills/graph-exec` folder into the harness's skills folder:

| Harness | Global folder | Project folder |
| --- | --- | --- |
| Claude Code | `~/.claude/skills/` | `.claude/skills/` |
| Codex | `~/.agents/skills/` | `.agents/skills/` |
| Antigravity (App, CLI, IDE) | `~/.gemini/config/skills/` | `.agents/skills/` |
| pi | `~/.pi/agent/skills/` or `~/.agents/skills/` | `.pi/skills/` or `.agents/skills/` |
| omp | `~/.omp/agent/skills/` or `~/.agents/skills/` | `.omp/skills/` |
| Cursor | `~/.cursor/skills/` or `~/.agents/skills/` | `.cursor/skills/` or `.agents/skills/` |
| OpenCode | `~/.config/opencode/skills/` or `~/.agents/skills/` | `.opencode/skills/` or `.agents/skills/` |

One clone, linked into every harness you use, so `git pull` updates all of them.

macOS / Linux:

```bash
git clone https://github.com/n8bour/graph-exec ~/.local/share/graph-exec
for d in ~/.agents/skills ~/.claude/skills ~/.gemini/config/skills; do
  mkdir -p "$d" && ln -s ~/.local/share/graph-exec/skills/graph-exec "$d/graph-exec"
done
```

Windows (PowerShell; junctions need no admin rights):

```powershell
git clone https://github.com/n8bour/graph-exec "$env:LOCALAPPDATA\graph-exec"
foreach ($d in "$HOME\.agents\skills", "$HOME\.claude\skills", "$HOME\.gemini\config\skills") {
  New-Item -ItemType Directory -Force $d | Out-Null
  New-Item -ItemType Junction -Path "$d\graph-exec" -Target "$env:LOCALAPPDATA\graph-exec\skills\graph-exec" | Out-Null
}
```

`~/.agents/skills/` covers Codex, pi, omp, Cursor, and OpenCode. Drop any folder
you don't need.

Any other harness: if it supports Agent Skills, put `skills/graph-exec` in its
skills folder. If not, tell the agent:
`Read <path>/skills/graph-exec/SKILL.md and follow it for this task.`

## Usage

```text
/graph-exec add CSV export to the reports page, with API and UI tests
```

Use your harness's invocation from [Install](#install), or describe a
multi-step feature, refactor, or bugfix and ask for it to be done as a
graph/DAG workflow. Every harness also picks the skill up on its own when a
request matches its description.

## Scripts

Both scripts live in `skills/graph-exec/scripts/` (`<skill_dir>/scripts/` once
installed) and run from anywhere inside the target repository.

### `node.sh`

```bash
bash <skill_dir>/scripts/node.sh start  <id> [base]  # branch graph/<id> + worktree at base (default HEAD); prints path
bash <skill_dir>/scripts/node.sh path   <id>         # print the worktree path
bash <skill_dir>/scripts/node.sh commit <id>         # git add -A + commit in the worktree, hooks skipped
bash <skill_dir>/scripts/node.sh drop   <id>         # remove worktree, delete branch
```

Worktrees go to `$GRAPH_EXEC_WORKTREES`, default
`<repo-parent>/.graph-exec-<repo-name>/<id>`: outside the repository, so they
never show up in its `git status`. Exit 2 means misuse (invalid id, unknown
base, node already exists, or missing worktree).

### `gate.sh`

```bash
bash <skill_dir>/scripts/gate.sh \
  --branch graph/<id> --owned "src/a.ts,src/b.ts" \
  --verify "npm test -- a" [--setup "npm ci"] [--static "npm run typecheck"] [--base HEAD]
```

Steps, in order:

1. Check that both refs exist.
2. **Scope lock:** every file changed in `base...branch` (since the fork point)
   must be in `--owned`. Renames count as both the old and the new path.
   Backslashes and leading `./` are normalized.
3. Check out the branch in a temporary worktree.
4. Run `--setup`, `--static`, then `--verify` there. Output is captured and
   only the last 60 lines are shown, and only if a step fails.
5. Remove the temporary worktree. The caller's checkout and HEAD are never
   touched.

| Exit | Meaning | Skill's response |
| --- | --- | --- |
| 0 | Pass | Audit if high risk, otherwise merge |
| 1 | Fail: out of scope, no changes, or a step failed | Counts as a retry |
| 2 | Misuse: bad arguments or unknown ref | Fix the call; not a retry |

Cleanup runs explicitly before each exit instead of through an `EXIT` trap,
because Git for Windows bash was observed skipping the trap and leaving
worktrees behind.

## Tests

```bash
bash tests/test.sh       # scripts, free
bash tests/contract.sh   # SKILL.md vs scripts vs manifests, free
bash tests/eval.sh       # real agent run, costs tokens (opt-in)
```

30 cases against a throwaway repository:

- Gate: pass, setup failure, verify failure (with output tail), out-of-scope
  edits, renames with one or both paths owned, no changes, unknown ref, and
  missing arguments.
- Full node flow: two parallel nodes, a stray edit caught by the gate, a retry
  in the same worktree, merges, and drops.
- Cleanup: no leftover worktrees or `graph/*` branches, and a clean main
  checkout.

`contract.sh` fails if `SKILL.md` calls a script flag or subcommand that does
not exist, an embedded JSON contract stops parsing, a manifest is invalid, the
two version fields disagree, or the triage/abort text is removed.

`eval.sh` runs a headless omp agent (default Haiku, `MAX_COST` capped). `small`
checks that a one-file fix creates no worktrees, branches, or merges (4
requests, about $0.003 in one run). `tiny` checks that four tiny independent
modules are done directly, with no graph (the 30× case). `graph` gives the same
modules with the user confirming a graph anyway, and checks that they run as a
graph and leave no leftovers (25 requests, about $0.024 in one run). It does
not run by default.

## Evals

`evals/` checks what the skill decides, without running any task: triage (direct or graph) and the plan (waves, disjoint `owned_files`, dependencies, `verify_cmd`, risk). 20 cases plus 5 held out; each case has a few PASS/FAIL checks graded by a script, not a model.

```bash
node evals/run.mjs                    # 3 runs per case, report in evals/results/
node evals/run.mjs --set holdout      # only after tuning
node --test tests/evals.test.mjs      # grader and lock tests, free
```

The report gives the pass rate, flaky cases, and cost per case. Running it costs tokens (cents with the default Haiku model). `evals/improve.md` is a prompt for a self-improving loop: an agent edits only `SKILL.md`, one small change per iteration, and keeps it only if the pass rate goes up; `evals/cases.lock` stops it from editing the cases, the grader, or the runner. `tests/eval.sh` remains the end-to-end check that a real agent creates (or skips) the worktrees. Details: [evals/README.md](evals/README.md).

## Layout

```text
graph-exec/
├── skills/graph-exec/           # the skill itself
│   ├── SKILL.md
│   └── scripts/
│       ├── node.sh              # branch + worktree per node
│       └── gate.sh              # zero-token gate
├── .claude-plugin/              # Claude Code plugin + marketplace (also read by omp, Codex, Copilot)
├── .agents/plugins/             # Codex marketplace
├── .antigravity-plugin/         # Antigravity plugin manifest
├── plugin.json                  # Agent Plugins 1.0 manifest (Copilot, VS Code, Codex)
├── package.json                 # pi package manifest
├── evals/                       # decision evals: cases, holdout, grader, runner, improve loop
├── tests/test.sh                # script tests (also contract.sh, eval.sh, evals.test.mjs)
├── README.md
└── LICENSE
```

## Releasing

- Claude Code, Codex, Copilot, and `npx skills` track the git commit, so pushing
  is enough.
- Bump `version` in `package.json` (read by omp) and
  `.antigravity-plugin/plugin.json` for each release.
- Listing on the [pi package gallery](https://pi.dev/packages) needs
  `npm publish`; `package.json` already carries the `pi-package` keyword.

## Limitations

- Nodes in the same wave cannot share a file. Shared files need an earlier
  interface node or a dependency between the nodes.
- Shared generated files such as lockfiles have to belong to a single node.
- `setup_cmd` runs in each worktree and again in each gate call, so slow
  installs add wall time.
- Workers must stay inside their worktree. Escapes are detected after each
  wave (the main checkout must stay clean), not prevented.
- A green gate is only as good as `verify_cmd`. The high-risk audit checks
  whether the proving test is genuine, but low-risk nodes rely on the command
  alone.
- Without subagents or a headless agent CLI, the skill runs in degraded mode:
  same gates, but one shared context and no parallelism.

## License

MIT
