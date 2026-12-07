// node --test test/
const test = require("node:test");
const assert = require("node:assert");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { check } = require("../skills/coordinator/scripts/guard.js");

const CWD = "C:/repo";
const bash = (command) => check({ tool_name: "Bash", tool_input: { command }, cwd: CWD });
const ps = (command) => check({ tool_name: "PowerShell", tool_input: { command }, cwd: CWD });
const edit = (file_path) => check({ tool_name: "Edit", tool_input: { file_path }, cwd: CWD });

const allowed = (fn, cmds) => cmds.forEach((c) => assert.strictEqual(fn(c), null, `should allow: ${c}`));
const blocked = (fn, cmds) => cmds.forEach((c) => assert.ok(fn(c), `should block: ${c}`));

test("file tools: .coordinator and .git/info/exclude only", () => {
  allowed(edit, ["C:/repo/.coordinator/ledger.md", ".coordinator/profile.md", "C:\\repo\\.git\\info\\exclude"]);
  blocked(edit, [
    "C:/repo/src/app.ts",
    "C:/repo/.coordinator/../src/app.ts",
    "C:/repo/.coordinator",
    "C:/repo/.git/config",
    "",
  ]);
});

test("bash: read-only commands the coordinator uses", () => {
  allowed(bash, [
    "git status",
    "git log --oneline -20",
    "git -C ../web log -5",
    "git branch -r",
    "git branch --show-current",
    "git remote -v",
    "git worktree list",
    "git worktree remove --force ../web-feat",
    "git fetch origin",
    "git config --get remote.origin.url",
    "gh pr view 12 --repo o/r --json state,url --jq '.state | ascii_downcase'",
    "gh pr checks 12 --repo o/r",
    "gh pr merge 12 --repo o/r --squash",
    "gh api repos/o/r/pulls/12",
    "gh search prs --author @me",
    'node "C:/Users/me/.claude/plugins/cache/coordinator/scripts/check-pr.js" o/r 12 abc1234 main',
    "ls -la && cat README.md | head -20",
    "git log --format=%H -1 2>/dev/null || echo none",
    "echo \"$(git rev-parse HEAD)\"",
    "mkdir -p .coordinator",
    "echo '.coordinator/' >> .git/info/exclude",
    "printf 'x\\n' > .coordinator/notes.md",
    "for f in .coordinator/*.md; do wc -l \"$f\"; done",
    "if [ -f .coordinator/ledger.md ]; then cat .coordinator/ledger.md; fi",
    "echo ${HOME}",
    "docker ps --format '{{.Names}}'",
    "docker compose ls",
    "find . -name package.json -not -path '*/node_modules/*'",
    "git log 2>&1 | grep fix",
    "unlink ../web-feat/node_modules",
  ]);
});

test("bash: writes and escapes are blocked", () => {
  blocked(bash, [
    "git commit -m x",
    "git -C ../web commit -m x",
    "git -c user.name=x push origin main",
    "git push",
    "git checkout -b x",
    "git switch main",
    "git restore src/a.ts",
    "git clean -fd",
    "git add .",
    "git branch -D feat/x",
    "git branch new-branch",
    "git tag v1.0",
    "git remote add up url",
    "git config user.name x",
    "git worktree add ../x",
    "git stash",
    "git diff --output=src/a.ts",
    "git reset --hard",
    "gh pr create --fill",
    "gh pr merge 12 --admin",
    "gh pr merge 12 --auto",
    "gh pr merge 12 --delete-branch",
    "gh pr close 12",
    "gh pr comment 12 -b hi",
    "gh api -X DELETE repos/o/r/git/refs/heads/x",
    "gh api repos/o/r/issues -f title=x",
    "echo x > src/a.ts",
    "echo x >> src/a.ts",
    "cat a > .coordinator/../src/a.ts",
    "sed -i 's/a/b/' src/a.ts",
    "rm -rf src",
    "rmdir /s /q node_modules",
    "tee src/a.ts",
    "cp a b",
    "mv a b",
    "npm install",
    "node -e \"require('fs').writeFileSync('a','b')\"",
    "node build.js",
    "bash -c 'git push'",
    "sh -c 'echo hi'",
    "xargs rm",
    "eval git push",
    "echo $(git push)",
    "echo `git commit -m x`",
    "ls; git push",
    "ls && git push",
    "ls | xargs rm",
    "cat <<EOF > src/a.ts",
    "find . -name '*.tmp' -delete",
    "find . -exec rm {} +",
    "sort -o src/a.ts a",
    "mkdir src/new",
    "docker rm -f db",
    "docker compose down -v",
    "python -c 'open(\"a\",\"w\")'",
    "$CMD push",
    "echo \"unterminated",
  ]);
});

test("powershell: read-only commands pass", () => {
  allowed(ps, [
    "Get-ChildItem -Force",
    "Get-Content .coordinator\\ledger.md | Select-String building",
    "git status; git log -5",
    "gh pr view 12 --json state | ConvertFrom-Json | Select-Object state",
    "Get-ChildItem | Where-Object { $_.Length -gt 100 } | ForEach-Object { $_.Name }",
    "(Get-Content README.md).Length",
    "New-Item -ItemType Directory -Force .coordinator",
    "Write-Output \"`n\"",
    "if (Test-Path .coordinator) { Get-Content .coordinator\\ledger.md }",
    "Get-Process node 2>$null",
  ]);
});

test("powershell: writes and escapes are blocked", () => {
  blocked(ps, [
    "Set-Content src\\a.ts x",
    "Add-Content src\\a.ts x",
    "Out-File src\\a.ts",
    "'x' | Out-File src\\a.ts",
    "Remove-Item -Recurse src",
    "Copy-Item a b",
    "New-Item src\\a.ts",
    "echo x > src\\a.ts",
    "& git push",
    "& $cmd",
    "Invoke-Expression 'git push'",
    "iex 'git push'",
    "[IO.File]::WriteAllText('a','b')",
    "(Get-Item a).Delete()",
    "$f = Get-Item a; $f.MoveTo('b')",
    "Start-Process git -ArgumentList push",
    "cmd /c rmdir /s node_modules",
    "powershell -c 'git push'",
    "git commit -m x",
    "echo $(git push)",
  ]);
});

test("other tools pass untouched", () => {
  assert.strictEqual(check({ tool_name: "Read", tool_input: { file_path: "C:/repo/src/a.ts" } }), null);
});

test("hook entry: exit 2 with a reason on block, exit 0 on allow, exit 2 on bad input", () => {
  const script = path.join(__dirname, "../skills/coordinator/scripts/guard.js");
  const run = (input) => spawnSync(process.execPath, [script], { input, encoding: "utf8" });

  let r = run(JSON.stringify({ tool_name: "Bash", tool_input: { command: "git push" }, cwd: CWD }));
  assert.strictEqual(r.status, 2);
  assert.match(r.stderr, /^Coordinator guard: /);

  r = run(JSON.stringify({ tool_name: "Bash", tool_input: { command: "git status" }, cwd: CWD }));
  assert.strictEqual(r.status, 0);

  r = run("not json");
  assert.strictEqual(r.status, 2);
});
