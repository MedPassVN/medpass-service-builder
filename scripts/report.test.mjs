import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { commentBody, excerpt, fence, pickPullRequest, readResults, stripAnsi, MARKER } from "./report.mjs";

test("stripAnsi removes colour codes", () => {
  assert.equal(stripAnsi("\x1b[31mFAIL\x1b[39m x"), "FAIL x");
});

test("test excerpt starts at vitest's failure section", () => {
  const log = ["✓ a.test.ts", "✓ b.test.ts", "⎯⎯⎯ Failed Tests 1 ⎯⎯⎯", "FAIL c.test.ts > breaks", "AssertionError"].join("\n");
  assert.equal(excerpt("test", log), "⎯⎯⎯ Failed Tests 1 ⎯⎯⎯\nFAIL c.test.ts > breaks\nAssertionError");
});

test("build excerpt keeps the end and says how much was dropped", () => {
  const log = Array.from({ length: 1000 }, (_, i) => `line ${i}`).join("\n");
  const out = excerpt("build", log, 100);
  assert.match(out, /^… \(\d+ earlier lines\)\n/);
  assert.ok(out.endsWith("line 999"));
  assert.ok(out.length < 140);
});

test("typecheck excerpt keeps the start", () => {
  const log = Array.from({ length: 1000 }, (_, i) => `error ${i}`).join("\n");
  const out = excerpt("typecheck", log, 100);
  assert.ok(out.startsWith("error 0\n"));
  assert.match(out, /… \(\d+ more lines\)$/);
});

test("fence is longer than any backtick run in the log", () => {
  assert.equal(fence("plain"), "```");
  assert.equal(fence("a ```` b"), "`````");
});

test("comment carries the marker, full hash and only failing logs", () => {
  const dir = mkdtempSync(join(tmpdir(), "svc-ci-"));
  writeFileSync(join(dir, "checks.txt"), "install\nlint\nbuild\n");
  writeFileSync(join(dir, "install.exit"), "0\n");
  writeFileSync(join(dir, "lint.exit"), "0\n");
  writeFileSync(join(dir, "lint.log"), "LINT-OUTPUT");
  writeFileSync(join(dir, "build.exit"), "1\n");
  writeFileSync(join(dir, "build.log"), "Type error: nope ```");
  const sha = "a".repeat(40);
  const body = commentBody({ results: readResults(dir), sha, runUrl: "https://example.test/run" });
  assert.ok(body.startsWith(MARKER));
  assert.ok(body.includes(`\`${sha}\``));
  assert.ok(body.includes("Type error: nope"));
  assert.ok(!body.includes("LINT-OUTPUT"));
  assert.ok(body.includes("````text"));
  assert.ok(body.length < 65_536);
});

test("a check that never finished counts as failed", () => {
  const dir = mkdtempSync(join(tmpdir(), "svc-ci-"));
  writeFileSync(join(dir, "checks.txt"), "install\n");
  const [r] = readResults(dir);
  assert.equal(r.passed, false);
  assert.equal(r.exit, "did not finish");
});

test("no results means setup failed", () => {
  const body = commentBody({ results: [], sha: "b".repeat(40), runUrl: "u" });
  assert.match(body, /chưa check nào chạy/);
});

test("many huge failures stay under GitHub's comment limit", () => {
  const dir = mkdtempSync(join(tmpdir(), "svc-ci-"));
  const names = ["typecheck", "lint", "test", "test-dst", "test-deploy", "build"];
  writeFileSync(join(dir, "checks.txt"), names.join("\n"));
  for (const n of names) {
    writeFileSync(join(dir, `${n}.exit`), "1");
    writeFileSync(join(dir, `${n}.log`), "x".repeat(80) + "\n".repeat(1) + ("y".repeat(79) + "\n").repeat(5000));
  }
  const body = commentBody({ results: readResults(dir), sha: "c".repeat(40), runUrl: "u" });
  assert.ok(body.length < 65_536, `body is ${body.length}`);
});

test("a commit without a PR input reports to the PR it was merged from", () => {
  assert.equal(pickPullRequest([{ number: 5, merged_at: null }, { number: 7, merged_at: "2026-12-18T00:00:00Z" }]), 7);
  assert.equal(pickPullRequest([{ number: 5, merged_at: null }]), 5);
  assert.equal(pickPullRequest([]), null);
});
