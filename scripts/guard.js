// PreToolUse guard for the coordinator session. Exit 2 blocks the call and shows stderr to Claude.
let raw = "";
process.stdin.on("data", (d) => (raw += d)).on("end", () => {
  const block = (why) => { process.stderr.write(`Coordinator guard: ${why}`); process.exit(2); };
  let call;
  try { call = JSON.parse(raw || "{}"); } catch { block("could not read the tool call, so it is blocked."); }
  const { tool_name: tool = "", tool_input: input = {} } = call;

  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) {
    const path = String(input.file_path || input.notebook_path || "");
    if (!/[\\/]\.coordinator[\\/]/.test(path)) {
      block("the coordinator writes only inside .coordinator/. Start a builder for this change.");
    }
  }

  if (/^(Bash|PowerShell)$/.test(tool)) {
    const cmd = String(input.command || "");
    if (/\bgit\s+(commit|push|merge|rebase|reset|checkout|switch|cherry-pick|stash|revert|tag)\b/.test(cmd)
        || /\bgit\s+worktree\s+add\b/.test(cmd)) {
      block("git writes belong to builders and QA gates. The coordinator only reads git, merges with `gh pr merge` after approval, and removes worktrees.");
    }
  }
  process.exit(0);
});
