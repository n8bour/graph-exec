# graph-exec

An [Agent Skill](https://agentskills.io) that runs multi-file engineering tasks
as a **directed acyclic graph (DAG) of isolated workers**, each in its own git
worktree. A shell script, not a model, decides whether each piece of work
passes, and every node has a hard retry cap.

It works in any coding agent that loads `SKILL.md` skills and can run bash:
Claude Code, Codex, Antigravity, pi, omp, Cursor, OpenCode, and others. All
isolation and verification happen in plain git and bash, so nothing depends on
one harness's features.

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
    U["User request"] --> T{"Node 0 · Triage<br/>≤ 2 coupled files or under 5 min?"}
    T -- yes --> D["Edit directly, no graph"]
    T -- no --> P["Node 1 · Plan and contract<br/>nodes with owned_files, verify_cmd, risk"]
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
| `risk` | `high` sends the node to the semantic audit after the gate |

## How it saves tokens

These are design mechanisms. They have not been benchmarked yet.

- **Triage first.** Small tasks skip the graph entirely, because planning and
  starting workers cost more than they save on a 2-file change.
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

Each harness reads skills from its own folders:

| Harness | Global folder | Project folder | Invoke |
| --- | --- | --- | --- |
| Claude Code | `~/.claude/skills/` | `.claude/skills/` | `/graph-exec` |
| Codex | `~/.agents/skills/` | `.agents/skills/` | `$graph-exec` |
| Antigravity (App, CLI, IDE) | `~/.gemini/config/skills/` | `.agents/skills/` | `/graph-exec` |
| pi | `~/.pi/agent/skills/` or `~/.agents/skills/` | `.pi/skills/` or `.agents/skills/` | `/skill:graph-exec` |
| omp | `~/.omp/agent/skills/` | `.omp/skills/` | `/skill:graph-exec` |
| Cursor | `~/.cursor/skills/` or `~/.agents/skills/` | `.cursor/skills/` or `.agents/skills/` | `/graph-exec` |
| OpenCode | `~/.config/opencode/skills/` or `~/.agents/skills/` | `.opencode/skills/` or `.agents/skills/` | Ask for it by name |

Codex also still reads the older `~/.codex/skills/`. All of them also pick the
skill up on their own when a request matches its description.

### One harness

Clone straight into that harness's folder, for example Claude Code:

```bash
git clone https://github.com/n8bour/graph-exec ~/.claude/skills/graph-exec
```

### Several harnesses from one copy

Clone once into the shared `~/.agents/skills/` folder (Codex, pi, Cursor,
OpenCode), then link it into the others. `git pull` in the clone updates every
harness.

macOS / Linux:

```bash
git clone https://github.com/n8bour/graph-exec ~/.agents/skills/graph-exec
for d in ~/.claude/skills ~/.gemini/config/skills ~/.omp/agent/skills; do
  mkdir -p "$d" && ln -s ~/.agents/skills/graph-exec "$d/graph-exec"
done
```

Windows (PowerShell; junctions need no admin rights):

```powershell
git clone https://github.com/n8bour/graph-exec "$HOME\.agents\skills\graph-exec"
foreach ($d in "$HOME\.claude\skills", "$HOME\.gemini\config\skills", "$HOME\.omp\agent\skills") {
  New-Item -ItemType Directory -Force $d | Out-Null
  New-Item -ItemType Junction -Path "$d\graph-exec" -Target "$HOME\.agents\skills\graph-exec" | Out-Null
}
```

Drop any line for a harness you don't use.

### One project only

```bash
git clone https://github.com/n8bour/graph-exec .agents/skills/graph-exec
```

`.agents/skills/` covers Codex, Antigravity, pi, Cursor, and OpenCode. Claude
Code needs `.claude/skills/graph-exec` instead, omp `.omp/skills/graph-exec`.
Add the path to `.gitignore` if the skill should not be committed with the
project.

### Any other harness

If it supports Agent Skills, put the folder in its skills directory. If not,
tell the agent: `Read <path>/graph-exec/SKILL.md and follow it for this task.`

## Usage

```text
/graph-exec add CSV export to the reports page, with API and UI tests
```

Use your harness's invocation from the table above, or describe a multi-step
feature, refactor, or bugfix and ask for it to be done as a graph/DAG workflow.

## Scripts

Both scripts run from anywhere inside the target repository.

### `scripts/node.sh`

```bash
bash scripts/node.sh start  <id> [base]  # branch graph/<id> + worktree at base (default HEAD); prints path
bash scripts/node.sh path   <id>         # print the worktree path
bash scripts/node.sh commit <id>         # git add -A + commit in the worktree, hooks skipped
bash scripts/node.sh drop   <id>         # remove worktree, delete branch
```

Worktrees go to `$GRAPH_EXEC_WORKTREES`, default
`<repo-parent>/.graph-exec-<repo-name>/<id>`: outside the repository, so they
never show up in its `git status`. Exit 2 means misuse (invalid id, unknown
base, node already exists, or missing worktree).

### `scripts/gate.sh`

```bash
bash scripts/gate.sh \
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
bash tests/test.sh
```

30 cases against a throwaway repository:

- Gate: pass, setup failure, verify failure (with output tail), out-of-scope
  edits, renames with one or both paths owned, no changes, unknown ref, and
  missing arguments.
- Full node flow: two parallel nodes, a stray edit caught by the gate, a retry
  in the same worktree, merges, and drops.
- Cleanup: no leftover worktrees or `graph/*` branches, and a clean main
  checkout.

## Layout

```text
graph-exec/
├── SKILL.md           # the skill harnesses load
├── scripts/
│   ├── node.sh        # branch + worktree per node
│   └── gate.sh        # zero-token gate
├── tests/test.sh      # script tests
├── README.md
└── LICENSE
```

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
