// PreToolUse guard for the coordinator session. Exit 2 blocks the call and shows stderr to Claude.
//
// File tools may write only inside a `.coordinator/` folder, plus `.git/info/exclude` (setup adds
// `.coordinator/` there). Shell commands are checked against an allowlist: every command in a line,
// including those inside $( ), `backticks` and pipes, must be a known read-only command, and every
// redirect must point into `.coordinator/`, at `.git/info/exclude` or at a null device. Anything else
// is blocked. A guard against slips, not a sandbox: a false block is relayed to the user, never
// worked around.

// ---------------------------------------------------------------- paths

function normalizePath(p, cwd) {
  let s = String(p || "").trim().replace(/^["']|["']$/g, "").replace(/\\/g, "/");
  const absolute = /^([a-zA-Z]:)?\//.test(s) || s.startsWith("~");
  if (!absolute && cwd) s = String(cwd).replace(/\\/g, "/").replace(/\/$/, "") + "/" + s;
  const out = [];
  for (const part of s.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out;
}

// The final part must sit below a `.coordinator` folder, or be `.git/info/exclude`.
function writablePath(p, cwd) {
  const parts = normalizePath(p, cwd);
  const n = parts.length;
  if (n >= 3 && parts[n - 3] === ".git" && parts[n - 2] === "info" && parts[n - 1] === "exclude") return true;
  return parts.slice(0, -1).includes(".coordinator");
}

const NULL_TARGETS = /^(\/dev\/null|\$null|nul|&\d|&-|\d)$/i;

// ---------------------------------------------------------------- shell parsing

// Splits a command line into simple commands. Each command is { words, redirects }.
// Command and process substitutions are returned as extra command lines to check.
function parseShell(src, powershell) {
  const commands = [];
  const nested = [];
  let words = [];
  let redirects = [];
  let word = "";
  let inWord = false;
  let quote = null;
  let pendingRedirect = null;

  const endWord = () => {
    if (!inWord) return;
    if (pendingRedirect !== null) { redirects.push(word); pendingRedirect = null; }
    else words.push(word);
    word = ""; inWord = false;
  };
  const endCommand = () => {
    endWord();
    if (pendingRedirect !== null) { redirects.push(""); pendingRedirect = null; }
    if (words.length || redirects.length) commands.push({ words, redirects });
    words = []; redirects = [];
  };
  // Returns the index of the matching close paren for an open paren at `start`.
  const matchParen = (start) => {
    let depth = 0, q = null;
    for (let j = start; j < src.length; j++) {
      const c = src[j];
      if (q) { if (c === q) q = null; else if (c === "\\" && q === '"' && !powershell) j++; continue; }
      if (c === "'" || c === '"') q = c;
      else if (c === "(") depth++;
      else if (c === ")") { depth--; if (depth === 0) return j; }
    }
    return -1;
  };

  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    const next = src[i + 1];

    if (quote === "'") {
      if (c === "'") quote = null; else word += c;
      continue;
    }

    // $( ... ), and <( ... ) / >( ... ) in bash: check the inside as its own command line.
    if ((c === "$" && next === "(") || (!powershell && !quote && (c === "<" || c === ">") && next === "(")) {
      const close = matchParen(i + 1);
      if (close < 0) return { error: "unbalanced parentheses" };
      nested.push(src.slice(i + 2, close));
      word += "$SUBST"; inWord = true;
      i = close;
      continue;
    }
    // Bash backticks run a command. In PowerShell the backtick is the escape character.
    if (c === "`") {
      if (powershell) { if (next !== undefined) { word += next; inWord = true; i++; } continue; }
      const close = src.indexOf("`", i + 1);
      if (close < 0) return { error: "unbalanced backticks" };
      nested.push(src.slice(i + 1, close));
      word += "$SUBST"; inWord = true;
      i = close;
      continue;
    }

    // ${VAR} and ${env:VAR} are one word, not a block.
    if (c === "$" && next === "{") {
      const close = src.indexOf("}", i + 2);
      if (close < 0) return { error: "unbalanced braces" };
      word += src.slice(i, close + 1); inWord = true;
      i = close;
      continue;
    }

    if (quote === '"') {
      if (c === '"') quote = null;
      else if (c === "\\" && !powershell && next !== undefined) { word += next; i++; }
      else word += c;
      continue;
    }

    if (c === "'" || c === '"') { quote = c; inWord = true; continue; }
    if (c === "\\" && !powershell && next !== undefined) {
      if (next === "\n") { i++; continue; } // line continuation
      word += next; inWord = true; i++; continue;
    }

    if (c === " " || c === "\t") { endWord(); continue; }
    if (c === "\n" || c === "\r" || c === ";" || c === "|" || c === "&" || c === "(" || c === ")" || c === "{" || c === "}") {
      // 2>&1, >&2 and the like are redirects to a stream, not command separators.
      if (c === "&" && pendingRedirect !== null) { word += c; inWord = true; continue; }
      // In PowerShell a lone & is the call operator, which runs whatever follows it. Keep it as
      // a word so it becomes the command name and is refused. && still separates commands.
      if (c === "&" && powershell && next !== "&" && src[i - 1] !== "&") { endWord(); words.push("&"); continue; }
      endCommand();
      continue;
    }

    // Redirects: >, >>, 2>, &>, *> (PowerShell), >| . Input redirects (<) only read, so they pass.
    if (c === ">") {
      const fdOnly = /^(\d+|&|\*)$/.test(word);
      if (inWord && !fdOnly) endWord();
      word = ""; inWord = false;
      if (next === ">" || next === "|") i++;
      if (src[i + 1] === "&") { // >&2
        i++;
        let target = "&";
        while (/[0-9-]/.test(src[i + 1] || "")) target += src[++i];
        redirects.push(target);
        continue;
      }
      pendingRedirect = true;
      continue;
    }
    if (c === "<") {
      endWord();
      if (next === "<") return { error: "heredocs are not allowed" };
      continue;
    }

    word += c; inWord = true;
  }
  if (quote) return { error: "unbalanced quotes" };
  endCommand();
  return { commands, nested };
}

// ---------------------------------------------------------------- command rules

const has = (args, ...flags) => args.some((a) => flags.some((f) => a === f || a.startsWith(f + "=")));

// Read-only commands that need no further checks.
const PLAIN = new Set([
  "cat", "ls", "dir", "head", "tail", "grep", "egrep", "fgrep", "rg", "wc", "echo", "printf", "pwd", "cd",
  "test", "[", "[[", "]]", "true", "false", "which", "type", "command", "cut", "tr", "uniq", "jq", "date", "basename",
  "dirname", "realpath", "readlink", "stat", "file", "diff", "cmp", "less", "more", "column", "nl", "comm",
  "whoami", "hostname", "uname", "ps", "tasklist", "netstat", "lsof", "ss", "where", "sleep",
  // PowerShell, all read-only
  "get-childitem", "gci", "get-content", "gc", "select-string", "sls", "test-path", "get-location", "gl",
  "set-location", "sl", "resolve-path", "write-output", "write-host", "where-object", "?", "select-object",
  "select", "foreach-object", "%", "measure-object", "measure", "sort-object", "group-object",
  "convertfrom-json", "convertto-json", "format-table", "ft", "format-list", "fl", "out-string", "out-host",
  "get-command", "gcm", "join-path", "split-path", "get-date", "get-item", "gi", "get-itemproperty",
  "get-process", "gps", "get-nettcpconnection", "get-filehash",
]);

const GIT_READ = new Set([
  "status", "log", "show", "diff", "rev-parse", "rev-list", "ls-files", "ls-remote", "ls-tree", "cat-file",
  "blame", "describe", "shortlog", "merge-base", "for-each-ref", "grep", "fetch", "name-rev", "show-ref",
  "cherry", "range-diff", "whatchanged", "count-objects", "check-ignore", "var", "version", "help",
]);

function checkGit(args) {
  // Skip global options: -C <path>, -c <k=v>, --git-dir=..., --no-pager and the like.
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    if (args[i] === "-C" || args[i] === "-c" || args[i] === "--git-dir" || args[i] === "--work-tree") i += 2;
    else i += 1;
  }
  const sub = args[i];
  const rest = args.slice(i + 1);
  if (!sub) return null;
  if (has(rest, "--output", "-o") && (sub === "diff" || sub === "log" || sub === "show" || sub === "format-patch")) {
    return "`git " + sub + " --output` writes a file.";
  }
  if (GIT_READ.has(sub)) return null;
  switch (sub) {
    case "branch":
      if (has(rest, "-d", "-D", "--delete", "-m", "-M", "--move", "-c", "-C", "--copy", "-f", "--force",
        "-u", "--set-upstream-to", "--unset-upstream", "--edit-description", "--track", "--no-track")) break;
      if (rest.some((a) => !a.startsWith("-")) && !has(rest, "--list", "-l", "--contains", "--no-contains",
        "--merged", "--no-merged", "--points-at", "--format", "--sort")) break; // `git branch <name>` creates one
      return null;
    case "tag":
      if (rest.length === 0 || has(rest, "-l", "--list", "--contains", "--points-at", "--merged")) return null;
      break;
    case "remote":
      if (rest.length === 0 || ["-v", "--verbose", "show", "get-url"].includes(rest[0])) return null;
      break;
    case "config":
      if (has(rest, "--get", "--get-all", "--get-regexp", "--list", "-l", "--show-origin")) return null;
      break;
    case "worktree":
      if (["list", "remove", "prune"].includes(rest[0])) return null;
      break;
    case "stash":
      if (["list", "show"].includes(rest[0])) return null;
      break;
    case "reflog":
      if (rest.length === 0 || rest[0] === "show") return null;
      break;
    case "symbolic-ref":
      if (rest.filter((a) => !a.startsWith("-")).length <= 1) return null;
      break;
  }
  return "`git " + sub + "` writes to the repo. Git writes belong to builders and QA gates; the coordinator only reads git, merges with `gh pr merge` after approval, and removes worktrees.";
}

function checkGh(args) {
  const [group, verb, ...rest] = args;
  const readVerbs = {
    pr: ["view", "list", "checks", "diff", "status", "merge"],
    repo: ["view", "list"],
    issue: ["view", "list", "status"],
    run: ["view", "list", "watch"],
    workflow: ["view", "list"],
    release: ["view", "list"],
    auth: ["status"],
    search: null, // every search verb only reads
  };
  if (group === "--version" || group === "version") return null;
  if (group === "api") {
    const all = args.slice(1);
    const method = (() => {
      for (let i = 0; i < all.length; i++) {
        if (all[i] === "-X" || all[i] === "--method") return String(all[i + 1] || "").toUpperCase();
        if (all[i].startsWith("--method=")) return all[i].slice(9).toUpperCase();
        if (/^-X./.test(all[i])) return all[i].slice(2).toUpperCase();
      }
      return "GET";
    })();
    if (method !== "GET") return "`gh api -X " + method + "` writes to GitHub.";
    if (has(all, "-f", "-F", "--field", "--raw-field", "--input")) return "`gh api` with fields sends a POST, which writes to GitHub.";
    if (all.some((a) => /graphql/i.test(a)) && all.some((a) => /\bmutation\b/i.test(a))) return "a GraphQL mutation writes to GitHub.";
    return null;
  }
  if (!(group in readVerbs)) return "`gh " + (group || "") + "` is not on the coordinator's list of read-only gh commands.";
  if (readVerbs[group] && !readVerbs[group].includes(verb)) return "`gh " + group + " " + (verb || "") + "` writes to GitHub or is not on the coordinator's list.";
  if (group === "pr" && verb === "merge") {
    if (has(rest, "--admin")) return "`gh pr merge --admin` bypasses branch protection.";
    if (has(rest, "--auto")) return "`gh pr merge --auto` merges later, after check-pr can no longer vouch for the PR.";
    if (has(rest, "--delete-branch", "-d")) return "`gh pr merge --delete-branch` deletes a branch, which needs the user's go-ahead on its own.";
  }
  return null;
}

function checkNode(args) {
  if (args.length === 1 && ["-v", "--version"].includes(args[0])) return null;
  const script = args.find((a) => !a.startsWith("-"));
  if (args[0] && args[0].startsWith("-")) return "`node " + args[0] + "` runs code the guard cannot check.";
  if (script && /(^|[\\/])check-pr\.js$/.test(script)) return null;
  return "the coordinator runs only `check-pr.js` with node.";
}

function checkContainer(engine, args) {
  const sub = args.filter((a) => !a.startsWith("-"));
  const ok = [["ps"], ["images"], ["info"], ["version"], ["inspect"], ["logs"], ["volume", "ls"], ["volume", "inspect"],
    ["network", "ls"], ["network", "inspect"], ["compose", "ls"], ["compose", "ps"], ["container", "ls"], ["image", "ls"], ["system", "df"]];
  if (ok.some((o) => o.every((w, k) => sub[k] === w))) return null;
  return "`" + engine + " " + sub.slice(0, 2).join(" ") + "` changes containers; QA gates own their stacks.";
}

// Shell keywords. A loop or case header is skipped (its substitutions are still checked);
// the others are dropped so the command after them is checked.
const SKIP_COMMAND = new Set(["for", "case", "select", "function"]);
const DROP_WORD = new Set(["if", "then", "else", "elif", "do", "while", "until", "!", "time", "foreach"]);
const END_WORD = new Set(["fi", "done", "esac", ";;"]);

function checkCommand({ words, redirects }, cwd, powershell) {
  for (const target of redirects) {
    if (!target) return "a redirect with no target.";
    if (NULL_TARGETS.test(target)) continue;
    if (!writablePath(target, cwd)) return "a redirect writes `" + target + "`. The coordinator writes only inside .coordinator/.";
  }
  // Skip leading VAR=value assignments and shell keywords.
  let k = 0;
  while (k < words.length) {
    const w = words[k];
    if (!powershell && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) k++;
    else if (DROP_WORD.has(w.toLowerCase())) k++;
    else break;
  }
  const args = words.slice(k);
  if (args.length === 0) return null;
  const first = args[0];
  if (SKIP_COMMAND.has(first.toLowerCase()) || END_WORD.has(first.toLowerCase())) return null;
  const head = first.replace(/^.*[\\/]/, "").replace(/\.exe$/i, "").toLowerCase();
  const rest = args.slice(1);

  if (head === "$subst") return "a command name built from a substitution cannot be checked.";
  if (powershell) {
    // Expressions: $var, $_.Name, .Length after (...), literals, comparisons in a script block.
    // Method calls and static calls were refused for the whole line in checkShell.
    if (/^\$/.test(first) || /^\.[A-Za-z_]\w*$/.test(first) || /^[\d'"]/.test(first) || /^-[a-z]+$/i.test(first)) return null;
  }
  if (PLAIN.has(head)) return null;
  switch (head) {
    case "git": return checkGit(rest);
    case "gh": return checkGh(rest);
    case "node": return checkNode(rest);
    case "docker": case "podman": case "nerdctl": return checkContainer(head, rest);
    case "find":
      if (has(rest, "-delete", "-exec", "-execdir", "-ok", "-okdir", "-fprint", "-fprint0", "-fprintf", "-fls")) {
        return "`find` with -delete, -exec or -fprint can change files.";
      }
      return null;
    case "sort":
      return has(rest, "-o", "--output") ? "`sort -o` writes a file." : null;
    case "mkdir": case "new-item": case "ni": {
      const paths = rest.filter((a) => !a.startsWith("-") && !/^(directory|file)$/i.test(a));
      if (head !== "mkdir" && !rest.some((a) => /^directory$/i.test(a))) return "`" + head + "` may create a file; use the Write tool inside .coordinator/.";
      if (paths.length && paths.every((p) => normalizePath(p, cwd).includes(".coordinator"))) return null;
      return "the coordinator creates folders only inside .coordinator/.";
    }
    case "unlink": case "rmdir": {
      // Cleanup unlinks a dependency-folder junction or symlink in a builder worktree before
      // `git worktree remove`. rmdir without /s only removes an empty folder or a junction.
      if (has(rest, "/s", "/S", "-r", "-R", "--recursive")) return "recursive deletes are blocked.";
      return null;
    }
  }
  return "`" + args[0] + "` is not on the coordinator's list of read-only commands. Start a builder for this change.";
}

function checkShell(cmd, cwd, powershell, depth = 0) {
  if (depth > 8) return "the command nests too deeply to check.";
  if (powershell) {
    // .NET calls such as $f.Delete(), [IO.File]::WriteAllText() or (New-Object X).Method() can write
    // anything, and the word-level check cannot see them. Quoted text is stripped first, so a
    // string that merely contains "x.y(" does not count.
    const code = cmd.replace(/'[^']*'|"[^"]*"/g, "''");
    if (/::/.test(code) || /[\w\])]\.[A-Za-z_]\w*\s*\(/.test(code)) {
      return "PowerShell method and static calls are blocked; they can change files the guard cannot see.";
    }
  }
  const parsed = parseShell(cmd, powershell);
  if (parsed.error) return "the guard could not read this command (" + parsed.error + "), so it is blocked.";
  for (const c of parsed.commands) {
    const why = checkCommand(c, cwd, powershell);
    if (why) return why;
  }
  for (const inner of parsed.nested) {
    const why = checkShell(inner, cwd, powershell, depth + 1);
    if (why) return why;
  }
  return null;
}

// ---------------------------------------------------------------- entry

function check(call) {
  const { tool_name: tool = "", tool_input: input = {}, cwd = "" } = call || {};
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) {
    const path = String(input.file_path || input.notebook_path || "");
    if (!writablePath(path, cwd)) return "the coordinator writes only inside .coordinator/. Start a builder for this change.";
    return null;
  }
  if (/^(Bash|PowerShell)$/.test(tool)) {
    return checkShell(String(input.command || ""), cwd, tool === "PowerShell");
  }
  return null;
}

module.exports = { check, parseShell, writablePath };

if (require.main === module) {
  let raw = "";
  process.stdin.on("data", (d) => (raw += d)).on("end", () => {
    let call;
    try { call = JSON.parse(raw || "{}"); } catch {
      process.stderr.write("Coordinator guard: could not read the tool call, so it is blocked.");
      process.exit(2);
    }
    const why = check(call);
    if (why) { process.stderr.write(`Coordinator guard: ${why}`); process.exit(2); }
    process.exit(0);
  });
}
