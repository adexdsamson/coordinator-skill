# Ledger and project profile

## The ledger: `.coordinator/ledger.md`

The coordinator's only working state. One row per task, one state per row. Write the row **before** you reply to the user about it, so a context compaction or a crash loses nothing.

```
| Task | State | Repo | Branch | Role | Builder | QA | Tested SHA | PR | Round | Note |
|---|---|---|---|---|---|---|---|---|---|---|
| Add CSV export | in-qa | owner/web | feat/csv-export | medium | local_… | local_… | 3f2a9c1 | | 1 | |
```

States: `queued` → `building` → `in-qa` → `awaiting-merge` → `merged`, plus `needs-user` from any state and `dropped` when the user cancels.

- **Round** counts QA gates run on the task. The 2nd FAIL sends it to `needs-user`.
- **Builder / QA** hold the `local_…` session ids, so you can message them after a compaction.
- GitHub wins on PR facts. If a row disagrees with `gh pr view`, fix the row.
- Keep finished rows for the session. When a new coordinator starts, move them to the profile's "Recently merged" line and clear them.
- The ledger is working state, not memory. Don't copy it into the memory store.

## The profile

Store it in the project's memory store. If there is none, use `.coordinator/profile.md`. Fill it in during Discovery and keep it current.

```
Project name / purpose:
Repos (path → owner/name → role):
Stack + check commands (lint / typecheck / test / migrate):
Target branch for PRs:            Protected branches:
Merge policy:                     CI status:
Limits (builders / QA gates):     Model overrides:
Required workflow (e.g. GSD):     Memory store:
Container engine + CLI path:      Off-limits containers/ports:
Domain constraints (regulatory, residency, money, security):
Session roles in use:
Recently merged:
Open follow-ups:
```

Project memory holds only this profile and project-specific overrides. If an older memory note contradicts the coordinator skill (for example long-lived QA sessions on `e2e/*`, or workers opening PRs), the skill wins: tell the user the note is stale.
