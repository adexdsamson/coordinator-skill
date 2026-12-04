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
| `SKILL.md` | The coordinator rules, workflow, model table and stuck-session handling |
| `references/briefs.md` | Checklists for builder and QA-gate briefs |
| `references/qa-stack.md` | Isolated-stack and teardown rules for QA gates |
| `references/ledger-and-profile.md` | Ledger format and the per-project profile template |
| `scripts/guard.js` | PreToolUse hook. It blocks the coordinator from editing files outside `.coordinator/` and from git writes |
| `scripts/check-pr.js` | Checks a PR's state, base, head SHA, mergeability, reviews and CI before a merge |
| `docs/COORDINATOR_PROMPT.md` | The same rules as one standalone prompt, for tools without skills |

## Install

```powershell
git clone https://github.com/adexdsamson/coordinator-skill "$HOME\.claude\skills\coordinator"
```

Then start a session in your project and type `/coordinator` (optionally followed by the first task). The skill doesn't trigger by itself, so builder and QA-gate sessions never pick it up by accident.

Requires Node.js (for the hook and `check-pr.js`) and the GitHub CLI (`gh`), signed in.

## The guard hook

The hook is declared in `SKILL.md`'s frontmatter, so it applies only to the session that ran `/coordinator`, until `/clear` or `/resume`. Other sessions are unaffected. On Windows it runs in Git Bash.
