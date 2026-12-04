# Briefs

Read this before you start a builder or a QA gate. A brief is the only context the session gets, so it must stand on its own.

Open every brief with: "You are a builder (or QA gate) working for a coordinator session. Don't invoke the coordinator skill." The skill's guard hook would block that session's own edits.

## Briefing a builder

Include:

- **The task**, with the user's decisions word for word where they matter.
- **Where to work:** the repo path, the branch name and its base, and "fresh worktree; don't switch branches in the main clone".
- **The required workflow command** (for example a GSD command), from the profile.
- **Any contract another session depends on:** endpoints, fields, error codes, null-versus-empty meaning, versioning.
- **The checks to run:** lint, typecheck, the relevant tests, and any contract or SDK gates.
- **Known failures:** "show they also fail on the target branch".
- **When blocked:** "if you need a decision only the user can make, stop and end your turn with `BLOCKED:` and the exact question. Don't guess, and don't keep going around it."
- **How to finish:** "commit, don't push; end with `DONE:` and the branch, tip SHA, worktree path and results; leave the worktree for QA".

A builder that is fixing a QA FAIL gets the FAIL report word for word, and works on the same branch and worktree.

## Briefing a QA gate

Include:

- **Targets:** each branch and tip SHA. Builder worktrees are read-only.
- **Merge check:** fetch, confirm a clean merge into the current target branch, and test the merged result. FAIL on any conflict.
- **Environment:** the isolated-stack rules in `qa-stack.md` (paste them in; the QA gate can't read this skill).
- **Static checks**, plus showing the new tests **fail on the target branch** (proof they catch the bug).
- **Human-style checks against the real stack:**
  - If there is a browser client, run the client and the API on **different origins**, because CORS and header bugs only show up there.
  - Cover every supported locale.
  - Test both the happy path and the error paths (rate limits, validation, permissions).
- **On PASS:**
  - Push exactly the tested SHA, then open a PR to the target branch.
  - Link dependent PRs to each other and state the merge order.
  - Add the attribution footer, if the project uses one.
  - **Never merge.**
- **On FAIL:** push nothing, and report the exact steps and output.
- **Teardown:** always.
- **Final message:** starts with `PASS:` or `FAIL:`, then PR links, the tested SHA, results, and confirmation that teardown is done.
