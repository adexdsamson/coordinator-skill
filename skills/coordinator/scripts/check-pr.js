// Usage: node check-pr.js <owner/name> <N> <tested-sha> <target-branch>
//        node check-pr.js <owner/name> <N> --merged
const { execFileSync } = require("child_process");
const [repo, n, sha, base] = process.argv.slice(2);
const refuse = (why) => { console.log(`REFUSE: ${why}`); process.exit(1); };
if (!repo || !n || !sha) refuse("usage: check-pr <owner/name> <N> <tested-sha> <target-branch> | --merged");

const fields = "state,baseRefName,headRefOid,mergeable,reviewDecision,statusCheckRollup,url";
let pr;
try {
  pr = JSON.parse(execFileSync("gh", ["pr", "view", n, "--repo", repo, "--json", fields], { encoding: "utf8" }));
} catch (e) {
  refuse(`gh pr view failed: ${String(e.stderr || e.message).trim().split("\n")[0]}`);
}

if (sha === "--merged") {
  if (pr.state !== "MERGED") refuse(`PR #${n} is ${pr.state}, not MERGED`);
  console.log(`OK: ${pr.url} is MERGED`);
  process.exit(0);
}

if (!base) refuse("missing <target-branch>");
if (pr.state !== "OPEN") refuse(`PR #${n} is ${pr.state}`);
if (pr.baseRefName !== base) refuse(`base is ${pr.baseRefName}, expected ${base}`);
if (!pr.headRefOid.startsWith(sha)) refuse(`head ${pr.headRefOid.slice(0, 10)} is not the QA-tested ${sha}`);
if (pr.mergeable === "UNKNOWN") refuse("GitHub is still computing mergeability; run again in a minute");
if (pr.mergeable !== "MERGEABLE") refuse(`mergeable is ${pr.mergeable}`);
if (pr.reviewDecision === "CHANGES_REQUESTED") refuse("changes requested on the PR");

const checks = pr.statusCheckRollup || [];
const result = (c) => c.conclusion || c.state || c.status || "";
const pending = checks.filter((c) => ["", "PENDING", "QUEUED", "IN_PROGRESS", "EXPECTED", "WAITING"].includes(result(c)));
const failed = checks.filter((c) => !pending.includes(c) && !["SUCCESS", "NEUTRAL", "SKIPPED"].includes(result(c)));
if (failed.length) refuse(`CI failed: ${failed.map((c) => c.name || c.context).join(", ")}`);
if (pending.length) refuse(`CI still running: ${pending.map((c) => c.name || c.context).join(", ")}`);

console.log(`OK: ${pr.url} → ${base} at ${pr.headRefOid.slice(0, 10)}${checks.length ? ", CI green" : ", no CI ran"}`);
