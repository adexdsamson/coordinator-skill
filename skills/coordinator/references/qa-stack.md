# Isolated QA stack rules

Paste these into every QA gate brief, adapted to the project's container engine. Each gate gets its own stack so two gates, or a gate and the user's own dev stack, never collide.

- Check the engine is running first, and stop if it isn't.
- **Don't reuse the repo's shared compose file** if it pins container names or common ports. Write a compose file per gate in a temp folder:
  - services the app needs (database, cache, queue), pinned to the versions the repo uses;
  - bind to `127.0.0.1` on free ports;
  - **no fixed container names**;
  - a unique project name per gate;
  - the engine's default network if custom networks misbehave.
- **Teardown, every time, PASS or FAIL:**
  - stop every server you started;
  - take the stack down **with its volumes**;
  - remove the images you built;
  - remove your worktrees;
  - delete the temp folder;
  - verify that no container, volume or listening port with the gate's name is left.
- **Never prune shared caches**, and never touch containers you didn't create.
- **Seed scripts:** if the repo's seed or demo script is broken, work around it in the throwaway copy only, record the exact error, and report it as a follow-up.
