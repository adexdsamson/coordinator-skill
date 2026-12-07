// Usage: node check-pr.js <owner/name> <N> <tested-sha> <target-branch>
//        node check-pr.js <owner/name> <N> --merged
// Prints one `OK:` line and exits 0, or one `REFUSE:` line and exits 1.
const { execFileSync } = require("child_process");

const FIELDS = "state,isDraft,baseRefName,headRefOid,mergeable,mergeStateStatus,reviewDecision,statusCheckRollup,url";
const PENDING = ["", "PENDING", "QUEUED", "IN_PROGRESS", "EXPECTED", "WAITING", "REQUESTED"];
const PASSED = ["SUCCESS", "NEUTRAL", "SKIPPED"];

// Returns { ok: true, line } or { ok: false, line } for a PR as `gh pr view --json` returns it.
function evaluate(pr, { n, sha, base }) {
  const refuse = (why) => ({ ok: false, line: `REFUSE: ${why}` });

  if (sha === "--merged") {
    if (pr.state !== "MERGED") return refuse(`PR #${n} is ${pr.state}, not MERGED`);
    return { ok: true, line: `OK: ${pr.url} is MERGED` };
  }

  if (!base) return refuse("missing <target-branch>");
  if (!/^[0-9a-f]{7,40}$/i.test(sha)) return refuse(`tested SHA "${sha}" must be 7 to 40 hex characters`);
  if (pr.state !== "OPEN") return refuse(`PR #${n} is ${pr.state}`);
  if (pr.isDraft) return refuse(`PR #${n} is a draft`);
  if (pr.baseRefName !== base) return refuse(`base is ${pr.baseRefName}, expected ${base}`);
  if (!String(pr.headRefOid || "").toLowerCase().startsWith(sha.toLowerCase())) {
    return refuse(`head ${String(pr.headRefOid).slice(0, 10)} is not the QA-tested ${sha}`);
  }

  if (pr.mergeable === "UNKNOWN") return refuse("GitHub is still computing mergeability; run again in a minute");
  if (pr.mergeable !== "MERGEABLE") return refuse(`mergeable is ${pr.mergeable}`);
  if (pr.reviewDecision === "CHANGES_REQUESTED") return refuse("changes requested on the PR");
  if (pr.reviewDecision === "REVIEW_REQUIRED") return refuse("an approving review is required and missing");

  // Checks first: a failing or running check names itself, which says more than BLOCKED or UNSTABLE.
  const checks = pr.statusCheckRollup || [];
  const result = (c) => String(c.conclusion || c.state || c.status || "").toUpperCase();
  const pending = checks.filter((c) => PENDING.includes(result(c)) || (c.status && c.status !== "COMPLETED" && !c.conclusion));
  const failed = checks.filter((c) => !pending.includes(c) && !PASSED.includes(result(c)));
  const name = (c) => c.name || c.context || "unnamed check";
  if (failed.length) return refuse(`CI failed: ${failed.map(name).join(", ")}`);
  if (pending.length) return refuse(`CI still running: ${pending.map(name).join(", ")}`);

  // mergeable only says "no conflicts". mergeStateStatus also covers branch protection.
  switch (pr.mergeStateStatus) {
    case "CLEAN":
    case "HAS_HOOKS":
      break;
    case "UNKNOWN":
    case undefined:
    case null:
    case "":
      return refuse("GitHub is still computing the merge state; run again in a minute");
    case "BEHIND":
      return refuse(`the branch is behind ${base} and protection requires it up to date; a QA gate must re-test after the update`);
    case "BLOCKED":
      return refuse("branch protection blocks the merge (a required review, check or signature is missing)");
    case "DIRTY":
      return refuse("the PR has merge conflicts");
    case "DRAFT":
      return refuse(`PR #${n} is a draft`);
    case "UNSTABLE":
      return refuse("a non-required status check is failing");
    default:
      return refuse(`merge state is ${pr.mergeStateStatus}`);
  }

  return { ok: true, line: `OK: ${pr.url} → ${base} at ${String(pr.headRefOid).slice(0, 10)}${checks.length ? ", CI green" : ", no CI ran"}` };
}

function main(argv) {
  const [repo, n, sha, base] = argv;
  const out = (r) => { console.log(r.line); process.exit(r.ok ? 0 : 1); };
  if (!repo || !n || !sha) out({ ok: false, line: "REFUSE: usage: check-pr <owner/name> <N> <tested-sha> <target-branch> | --merged" });
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) out({ ok: false, line: `REFUSE: repo "${repo}" must be owner/name` });
  if (!/^\d+$/.test(n)) out({ ok: false, line: `REFUSE: PR number "${n}" must be a whole number` });

  let pr;
  try {
    pr = JSON.parse(execFileSync("gh", ["pr", "view", n, "--repo", repo, "--json", FIELDS], { encoding: "utf8" }));
  } catch (e) {
    out({ ok: false, line: `REFUSE: gh pr view failed: ${String(e.stderr || e.message).trim().split("\n")[0]}` });
  }
  out(evaluate(pr, { n, sha, base }));
}

module.exports = { evaluate };

if (require.main === module) main(process.argv.slice(2));
