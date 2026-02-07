# Worker Visibility Design

How oompa workers appear in claude-web-view.

## Two different conversation models

### Web-view interactive (long-lived, resumable)

A user opens the web UI, creates a conversation, sends messages. Each message resumes the same Claude/Codex session. Full multi-turn context is preserved.

```
User message 1  → claude -p --session-id <uuid>  → response streamed
User message 2  → claude -p --resume <uuid>      → response streamed (has context of msg 1)
User message 3  → claude -p --resume <uuid>      → response streamed (has context of msg 1+2)
```

Claude writes a single JSONL file: `~/.claude/projects/{cwd}/{uuid}.jsonl` containing the full conversation with tool uses, sub-agents, content blocks.

### Oompa workers (one-shot per iteration, fresh context)

Oompa spawns N workers. Each worker runs M iterations. Each iteration is a **fresh one-shot invocation** — no context from previous iterations.

```
Worker w0, iteration 1  → claude -p --session-id <uuid-a>  → done, worktree cleaned
Worker w0, iteration 2  → claude -p --session-id <uuid-b>  → done, worktree cleaned
Worker w0, iteration 3  → claude -p --session-id <uuid-c>  → done, worktree cleaned
```

Each iteration produces its own JSONL file (one session ID per iteration, since there's no resume). The worker creates a fresh git worktree per iteration and destroys it after.

## ID hierarchy

```
Swarm run (swarmId)
 ├── Worker w0 (workerId)
 │    ├── Iteration 1 (session-id = uuid, one JSONL file)
 │    ├── Iteration 2 (session-id = uuid, one JSONL file)
 │    └── Iteration 3 (session-id = uuid, one JSONL file)
 ├── Worker w1 (workerId)
 │    ├── Iteration 1
 │    └── Iteration 2
 └── Worker w2 (workerId)
      └── Iteration 1
```

- **swarmId**: One per `./swarm.bb` invocation. Groups all workers from the same run.
- **workerId**: One per worker within a swarm (`w0`, `w1`, `claude-0`, etc.).
- **session-id**: One per iteration. The filename of the JSONL file.

All three are encoded in the `[oompa]` tag on the first user message of each iteration.

## How claude-web-view discovers conversations

The server reads JSONL files from two directories:

| Source | Directory | Writer |
|--------|-----------|--------|
| Claude Code | `~/.claude/projects/{encoded-cwd}/{session-id}.jsonl` | Claude CLI (native) |
| Codex | `~/.claude-web-view/codex/{encoded-cwd}/{session-id}.jsonl` | `codex-persist` CLI |

A file poller runs every 5 seconds. New files or files with updated mtime get parsed. The session ID is the filename (without `.jsonl`). The working directory is read from the `cwd` field or decoded from the parent directory name.

Each file becomes a `Conversation` object with fields:
- `isWorker: boolean` — true if `[oompa]` tag detected
- `swarmId: string | null` — from `[oompa:<swarmId>:...]`
- `workerId: string | null` — from `[oompa:...:<workerId>]`

## The [oompa] tag protocol

### Format

```
[oompa:<swarm-id>:<worker-id>] <prompt text>
```

Only on the **first user message** of each session. Stripped for display.

### Examples

```
[oompa:a1b2c3:w0] Implement the auth module
[oompa:a1b2c3:w1] Write tests for the auth module
[oompa:run-42:claude-0] Plan the architecture
```

### Detection regex (implemented in jsonl.ts)

```
/^\[oompa(?::([^:\]]+)(?::([^\]]+))?)?\]/
```

Backwards compatible:
- `[oompa]` → swarmId=null, workerId=null
- `[oompa:abc123]` → swarmId="abc123", workerId=null
- `[oompa:abc123:w0]` → swarmId="abc123", workerId="w0"

### What this enables in the UI

- **Group by swarm**: All conversations with the same swarmId cluster together
- **Label workers**: Show `w0`, `w1` etc. in the sidebar
- **Swarm overview**: Expandable swarm item (3/5 workers done, etc.)

## The two persistence paths

```
CLAUDE WORKERS (self-persist):
  echo "[oompa:$SWARM:$WORKER] $PROMPT" | claude -p --session-id <uuid>
       │
       └──→ Claude writes ~/.claude/projects/{cwd}/{uuid}.jsonl
                │
                └──→ File poller reads it → full tool stream, sub-agents, everything

CODEX WORKERS (codex-persist):
  codex-persist write <uuid> <cwd> user "[oompa:$SWARM:$WORKER] $PROMPT"
  codex exec --full-auto -C <cwd> -- "$PROMPT"
  codex-persist write <uuid> <cwd> assistant "$RESPONSE"
       │
       └──→ Writes ~/.claude-web-view/codex/{cwd}/{uuid}.jsonl
                │
                └──→ File poller reads it → user/assistant summary only
```

## What oompa should do

### Per swarm run

Generate a swarm ID once. Pass it to all workers.

```bash
SWARM_ID=$(date +%s | shasum | head -c 8)   # or uuidgen, or a slug
```

### Per iteration — Claude workers

Each iteration is a fresh one-shot. New session ID each time.

```bash
SESSION_ID=$(uuidgen | tr '[:upper:]' '[:lower:]')

echo "[oompa:$SWARM_ID:$WORKER_ID] $PROMPT" | \
  claude -p \
    --session-id "$SESSION_ID" \
    --dangerously-skip-permissions \
    --model opus
```

Claude writes its own JSONL. No codex-persist needed. Full tool stream preserved.

### Per iteration — Codex workers

Each iteration is a fresh one-shot. New session ID each time.

```bash
SESSION_ID=$(uuidgen | tr '[:upper:]' '[:lower:]')

# Write user message (tagged)
codex-persist write "$SESSION_ID" "$CWD" user "[oompa:$SWARM_ID:$WORKER_ID] $PROMPT"

# Run codex
RESPONSE=$(codex exec --full-auto -C "$CWD" -- "$PROMPT" 2>&1)

# Write assistant response
codex-persist write "$SESSION_ID" "$CWD" assistant "$RESPONSE"
```

## What codex-persist is (and isn't)

**Is:**
- A CLI + Node.js library for writing JSONL in the format claude-web-view reads
- Needed for Codex workers (Codex doesn't self-persist in compatible format)
- The single source of truth for the persistence directory path and encoding

**Isn't:**
- Needed for Claude workers (Claude self-persists when given `--session-id`)
- A wrapper around the agent CLI (it doesn't spawn agents)
- A reader (the read side is in `server/src/adapters/jsonl.ts`)

## Complete lifecycle example

```
SWARM RUN (swarmId = "f8a2c1")
│
├── Worker w0 (Claude, 3 iterations)
│   ├── Iter 1: SESSION=uuid-a
│   │   echo "[oompa:f8a2c1:w0] Plan arch" | claude -p --session-id uuid-a
│   │   └──→ ~/.claude/projects/{cwd}/uuid-a.jsonl (full tool stream)
│   ├── Iter 2: SESSION=uuid-b
│   │   echo "[oompa:f8a2c1:w0] Implement phase 1" | claude -p --session-id uuid-b
│   │   └──→ ~/.claude/projects/{cwd}/uuid-b.jsonl (full tool stream)
│   └── Iter 3: SESSION=uuid-c
│       echo "[oompa:f8a2c1:w0] Run tests" | claude -p --session-id uuid-c
│       └──→ ~/.claude/projects/{cwd}/uuid-c.jsonl (full tool stream)
│
├── Worker w1 (Codex, 2 iterations)
│   ├── Iter 1: SESSION=uuid-d
│   │   codex-persist write uuid-d $CWD user "[oompa:f8a2c1:w1] Build API"
│   │   codex exec ... → response
│   │   codex-persist write uuid-d $CWD assistant "$response"
│   │   └──→ ~/.claude-web-view/codex/{cwd}/uuid-d.jsonl
│   └── Iter 2: SESSION=uuid-e
│       codex-persist write uuid-e $CWD user "[oompa:f8a2c1:w1] Add error handling"
│       codex exec ... → response
│       codex-persist write uuid-e $CWD assistant "$response"
│       └──→ ~/.claude-web-view/codex/{cwd}/uuid-e.jsonl
│
WEB VIEW SEES:
  Swarm "f8a2c1":
    [w0] 3 conversations (each a Claude session with full tool stream)
    [w1] 2 conversations (each a Codex summary)
```

## What's been implemented (web-view side)

- [x] `codex-persist` package extracted to `~/git/codex-persist`, installed on PATH
- [x] `ConversationSchema` has `swarmId` and `workerId` fields
- [x] `jsonl.ts` detection regex parses `[oompa:<swarmId>:<workerId>]`
- [x] `Conversation` class stores and broadcasts `swarmId`, `workerId`
- [x] All three construction paths (initial load, poll update, poll new) propagate the fields
- [x] Client stubs default to `null` (user-created conversations)

## What oompa needs to change

- [ ] Generate `swarmId` once per swarm run, pass to all workers
- [ ] Claude harness: add `--session-id <uuid>` to `claude -p` command
- [ ] Claude harness: remove `persist-message!` calls (Claude self-persists)
- [ ] Both harnesses: new session ID per iteration (not per worker)
- [ ] Tag format: `[oompa:<swarmId>:<workerId>]` on first user message of each iteration
- [ ] Codex harness: keep `codex-persist` calls (unchanged)
