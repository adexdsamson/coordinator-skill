# coordinator skill

A Claude Code skill that runs a session as a project **coordinator**. The coordinator plans the work, briefs builder and QA-gate sessions, and keeps a ledger of where every task stands. It never writes code itself.

## The flow

1. A **builder** session makes the change and commits it on its own branch. It doesn't push.
2. A fresh **QA gate** session tests that branch on an isolated stack. On PASS it pushes the branch and opens the PR.
3. The coordinator checks the PR with `scripts/check-pr.js`, and merges only after the user approves that PR.

Task state lives in `.coordinator/ledger.md`: `queued → building → in-qa → awaiting-merge → merged`, plus `needs-user` and `dropped`.

## What's in the repo

| Path | Purpose |
|---|---|
| `skills/coordinator/SKILL.md` | The coordinator rules, workflow, model table and stuck-session handling |
| `skills/coordinator/references/briefs.md` | Checklists for builder and QA-gate briefs |
| `skills/coordinator/references/qa-stack.md` | Isolated-stack and teardown rules for QA gates |
| `skills/coordinator/references/ledger-and-profile.md` | Ledger format and the per-project profile template |
| `skills/coordinator/scripts/guard.js` | PreToolUse hook. File tools may write only in `.coordinator/`; shell commands must be on a read-only allowlist |
| `skills/coordinator/scripts/check-pr.js` | Checks a PR's state, draft flag, base, head SHA, mergeability, merge state (branch protection), reviews and CI before a merge |
| `test/` | Tests for both scripts: `node --test test/*.test.js` |
| `docs/COORDINATOR_PROMPT.md` | The same rules as one standalone prompt, for tools without skills |
| `.claude-plugin/` | The plugin manifest and the marketplace that lists it |

## Install

This repo is a Claude Code plugin marketplace that contains one plugin, `coordinator`.

In a Claude Code session:

```
/plugin marketplace add adexdsamson/coordinator-skill
/plugin install coordinator@coordinator-skill
```

Or from a terminal:

```powershell
claude plugin marketplace add adexdsamson/coordinator-skill
```
```powershell
claude plugin install coordinator@coordinator-skill
```

Both install at user scope, so the skill is available in every project. Add `--scope project` to the terminal command to install it for one repo only. Restart Claude Code (or run `/reload-plugins`) after installing.

To update later, run `claude plugin marketplace update coordinator-skill`, then restart.

The repo is private, so whoever installs it needs read access to it and git signed in to GitHub (for example with `gh auth login`).

### Use

Start a session in your project and type `/coordinator:coordinator`, optionally followed by the first task. `/coordinator` also works when no other command has that name. The skill never triggers by itself, so builder and QA-gate sessions don't pick it up by accident.

### Without the plugin system

Copy `skills/coordinator` to `~/.claude/skills/coordinator`. The skill and its hook work the same way, and you invoke it as `/coordinator`.

### Requirements

Node.js (for the hook and `check-pr.js`) and the GitHub CLI (`gh`), signed in.

## The guard hook

The hook is declared in `SKILL.md`'s frontmatter, so it applies only to the session that ran `/coordinator`, until `/clear` or `/resume`. Other sessions are unaffected. On Windows it runs in Git Bash. The hook looks for `guard.js` in the plugin folder, then the skill folder, then `~/.claude/skills/coordinator`. If it finds none, it blocks the call instead of letting it through.

What it allows:

- **File tools** (Edit, Write, MultiEdit, NotebookEdit): paths inside a `.coordinator/` folder, and `.git/info/exclude`. Paths are resolved first, so `.coordinator/../src/x` is blocked.
- **Shell** (Bash, PowerShell): every command in the line, including after `;`, `&&`, `|` and inside `$( )` or backticks, must be on the allowlist:
  - git reads (`status`, `log`, `diff`, `show`, `fetch`, `branch` and `tag` listing, `remote -v`, `config --get`), plus `worktree list|remove|prune`. Global options such as `git -C <path>` are understood.
  - `gh` reads, `gh api` GET calls and `gh pr merge`, but not `--admin`, `--auto` or `--delete-branch`.
  - `node` running `check-pr.js` only.
  - read-only file and text commands (`ls`, `cat`, `grep`, `find` without `-exec` or `-delete`, `Get-Content`, `Select-Object` and the like), `mkdir` inside `.coordinator/`, and `unlink` or a non-recursive `rmdir` for worktree cleanup.
  - read-only container commands (`docker ps`, `compose ls` and the like).
- **Redirects** (`>`, `>>`) may write only into `.coordinator/`, `.git/info/exclude` or a null device.

Everything else is blocked, including `bash -c`, `eval`, `xargs`, heredocs, PowerShell's `&` call operator and .NET method calls. That makes a false block possible. The coordinator relays it like any other refusal.
