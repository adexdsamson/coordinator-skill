// node --test test/
const test = require("node:test");
const assert = require("node:assert");
const { evaluate } = require("../skills/coordinator/scripts/check-pr.js");

const SHA = "3f2a9c1d0e5b7a8c9d0e1f2a3b4c5d6e7f8a9b0c";
const good = () => ({
  state: "OPEN",
  isDraft: false,
  baseRefName: "main",
  headRefOid: SHA,
  mergeable: "MERGEABLE",
  mergeStateStatus: "CLEAN",
  reviewDecision: "APPROVED",
  statusCheckRollup: [
    { __typename: "CheckRun", name: "test", status: "COMPLETED", conclusion: "SUCCESS" },
    { __typename: "StatusContext", context: "lint", state: "SUCCESS" },
  ],
  url: "https://github.com/o/r/pull/12",
});
const args = { n: "12", sha: "3f2a9c1", base: "main" };
const run = (patch, a = args) => evaluate({ ...good(), ...patch }, a);
const refuses = (patch, re, a) => {
  const r = run(patch, a);
  assert.strictEqual(r.ok, false, `expected REFUSE for ${JSON.stringify(patch)}`);
  assert.match(r.line, re);
};

test("a clean PR passes", () => {
  const r = run({});
  assert.strictEqual(r.ok, true);
  assert.match(r.line, /^OK: .* CI green$/);
});

test("no CI is allowed but said out loud", () => {
  assert.match(run({ statusCheckRollup: [] }).line, /no CI ran$/);
});

test("HAS_HOOKS counts as clean; no review decision is fine", () => {
  assert.strictEqual(run({ mergeStateStatus: "HAS_HOOKS", reviewDecision: "" }).ok, true);
  assert.strictEqual(run({ reviewDecision: null }).ok, true);
});

test("the tested SHA must be real and match the head", () => {
  refuses({}, /7 to 40 hex/, { ...args, sha: "3" });
  refuses({}, /7 to 40 hex/, { ...args, sha: "not-a-sha" });
  refuses({ headRefOid: "aaaaaaa" + SHA.slice(7) }, /not the QA-tested/);
  assert.strictEqual(run({}, { ...args, sha: SHA.toUpperCase() }).ok, true);
});

test("state, draft and base", () => {
  refuses({ state: "CLOSED" }, /is CLOSED/);
  refuses({ isDraft: true }, /draft/);
  refuses({ baseRefName: "develop" }, /expected main/);
  refuses({}, /missing <target-branch>/, { ...args, base: undefined });
});

test("reviews", () => {
  refuses({ reviewDecision: "CHANGES_REQUESTED" }, /changes requested/);
  refuses({ reviewDecision: "REVIEW_REQUIRED" }, /review is required/);
});

test("merge state covers branch protection", () => {
  refuses({ mergeable: "UNKNOWN" }, /still computing mergeability/);
  refuses({ mergeable: "CONFLICTING" }, /CONFLICTING/);
  refuses({ mergeStateStatus: "BLOCKED" }, /branch protection/);
  refuses({ mergeStateStatus: "BEHIND" }, /behind main/);
  refuses({ mergeStateStatus: "DIRTY" }, /conflicts/);
  refuses({ mergeStateStatus: "UNSTABLE" }, /non-required/);
  refuses({ mergeStateStatus: "UNKNOWN" }, /merge state/);
  refuses({ mergeStateStatus: undefined }, /merge state/);
});

test("CI: failing and running checks are named", () => {
  refuses({ statusCheckRollup: [{ name: "e2e", status: "COMPLETED", conclusion: "FAILURE" }] }, /CI failed: e2e/);
  refuses({ statusCheckRollup: [{ name: "e2e", status: "COMPLETED", conclusion: "TIMED_OUT" }] }, /CI failed: e2e/);
  refuses({ statusCheckRollup: [{ context: "ci/x", state: "ERROR" }] }, /CI failed: ci\/x/);
  refuses({ statusCheckRollup: [{ name: "build", status: "IN_PROGRESS", conclusion: "" }] }, /still running: build/);
  refuses({ statusCheckRollup: [{ context: "ci/y", state: "PENDING" }] }, /still running: ci\/y/);
  // A failing check is reported before the BLOCKED state it causes.
  refuses({ mergeStateStatus: "BLOCKED", statusCheckRollup: [{ name: "lint", status: "COMPLETED", conclusion: "FAILURE" }] }, /CI failed: lint/);
});

test("--merged", () => {
  assert.strictEqual(evaluate({ ...good(), state: "MERGED" }, { n: "12", sha: "--merged" }).ok, true);
  assert.match(evaluate(good(), { n: "12", sha: "--merged" }).line, /not MERGED/);
});
