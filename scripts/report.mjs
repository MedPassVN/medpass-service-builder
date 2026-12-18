import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const MARKER = "<!-- medpass-builder-ci -->";
const BODY_BUDGET = 60_000;
const CHECK_BUDGET = 15_000;

const LABELS = {
  install: "npm ci",
  typecheck: "tsc --noEmit",
  lint: "npm run lint",
  test: "npm test",
  "test-dst": "npm test (TZ=America/New_York, IAP grant)",
  "test-deploy": "npm run test:deploy",
  build: "npm run build",
};

export function stripAnsi(text) {
  return text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r(?!\n)/g, "\n");
}

export function excerpt(name, rawLog, budget = CHECK_BUDGET) {
  const log = stripAnsi(rawLog).trimEnd();
  if (name === "test" || name === "test-dst") {
    const start = log.search(/^.*Failed Tests? \d+/m);
    const section = start >= 0 ? log.slice(start) : log;
    return start >= 0 ? head(section, budget) : tail(section, budget);
  }
  if (name === "typecheck" || name === "lint") return head(log, budget);
  return tail(log, budget);
}

function head(text, budget) {
  if (text.length <= budget) return text;
  const cut = text.slice(0, budget);
  const kept = cut.slice(0, Math.max(cut.lastIndexOf("\n"), 0));
  const dropped = text.slice(kept.length).split("\n").length - 1;
  return `${kept}\n… (${dropped} more lines)`;
}

function tail(text, budget) {
  if (text.length <= budget) return text;
  const cut = text.slice(-budget);
  const kept = cut.slice(cut.indexOf("\n") + 1);
  const dropped = text.slice(0, text.length - kept.length).split("\n").length - 1;
  return `… (${dropped} earlier lines)\n${kept}`;
}

export function fence(text) {
  const longest = Math.max(2, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  return "`".repeat(longest + 1);
}

export function readResults(logDir) {
  const listFile = join(logDir, "checks.txt");
  if (!existsSync(listFile)) return [];
  return readFileSync(listFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((name) => {
      const exitFile = join(logDir, `${name}.exit`);
      const logFile = join(logDir, `${name}.log`);
      const exit = existsSync(exitFile) ? readFileSync(exitFile, "utf8").trim() : "";
      return {
        name,
        passed: exit === "0",
        exit: exit || "did not finish",
        log: existsSync(logFile) ? readFileSync(logFile, "utf8") : "",
      };
    });
}

export function commentBody({ results, sha, runUrl }) {
  const failed = results.filter((r) => !r.passed);
  const lines = [
    MARKER,
    "### ❌ builder-ci thất bại",
    "",
    `Commit \`${sha}\` · [run](${runUrl}) (log trên run không công khai; trích đoạn bên dưới).`,
    "",
  ];
  if (results.length === 0) {
    lines.push("Không lấy được mã nguồn hoặc không dựng được môi trường, chưa check nào chạy.");
    return lines.join("\n");
  }
  lines.push("| Check | Kết quả |", "|---|---|");
  for (const r of results) lines.push(`| \`${r.name}\` | ${r.passed ? "✅" : `❌ ${r.exit === "did not finish" ? "không chạy xong" : `exit ${r.exit}`}`} |`);
  lines.push("");

  const budget = Math.min(CHECK_BUDGET, Math.floor(BODY_BUDGET / Math.max(failed.length, 1)) - 200);
  for (const r of failed) {
    const text = excerpt(r.name, r.log, budget) || "(không có output)";
    const f = fence(text);
    lines.push(
      `<details${failed.length === 1 ? " open" : ""}><summary><code>${LABELS[r.name] ?? r.name}</code></summary>`,
      "",
      `${f}text`,
      text,
      f,
      "",
      "</details>",
      "",
    );
  }
  return lines.join("\n");
}

async function github(method, path, body) {
  const res = await fetch(`https://api.github.com/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.GH_TOKEN}`,
      accept: "application/vnd.github+json",
      "x-github-api-version": "2022-11-28",
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path.split("/").slice(3).join("/")} failed: HTTP ${res.status}`);
  return res.json();
}

export function pickPullRequest(pulls) {
  const merged = pulls.find((p) => p.merged_at);
  return (merged ?? pulls[0])?.number ?? null;
}

async function main() {
  const { SOURCE_REPO, COMMIT_SHA, PR_NUMBER, LOG_DIR, RUN_URL } = process.env;
  const results = readResults(LOG_DIR);
  const failed = results.filter((r) => !r.passed);
  const ok = results.length > 0 && failed.length === 0;

  const description = ok
    ? `${results.length} checks passed`
    : results.length === 0
      ? "Source fetch or setup failed"
      : `Failed: ${failed.map((r) => r.name).join(", ")}`;
  await github("POST", `repos/${SOURCE_REPO}/statuses/${COMMIT_SHA}`, {
    state: ok ? "success" : "failure",
    context: "builder-ci",
    description: description.slice(0, 140),
    target_url: RUN_URL,
  });
  if (ok) {
    console.log("Reported success.");
    return;
  }

  const pr = PR_NUMBER || pickPullRequest(await github("GET", `repos/${SOURCE_REPO}/commits/${COMMIT_SHA}/pulls`));
  if (!pr) {
    console.log("Reported failure.");
    return;
  }
  await github("POST", `repos/${SOURCE_REPO}/issues/${pr}/comments`, {
    body: commentBody({ results, sha: COMMIT_SHA, runUrl: RUN_URL }),
  });
  console.log("Reported failure.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`::error::${err.message}`);
    process.exit(1);
  });
}
