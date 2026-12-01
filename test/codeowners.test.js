// .forgejo/CODEOWNERS, read as Forgejo reads it (INFRA-404).
//
// Forgejo splits each line with its own tokenizer before it compiles the
// rule. The tokenizer takes a backslash as an escape character and drops it,
// so a dot with a backslash before it becomes a bare dot, which matches any
// character. The rule for dot-rc files then matches a path such as
// test/search.test.js, and the forge asks for the owner's review on a PR
// that needs none. A reader that takes each rule as a plain regular
// expression does not see this, so this file copies the tokenizer. Static,
// no network, no secrets.
import { test, expect, describe } from "bun:test";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TEXT = readFileSync(join(ROOT, ".forgejo", "CODEOWNERS"), "utf8");

/** One line as Forgejo's TokenizeCodeOwnersLine splits it (models/issues/pull.go). */
function tokens(line) {
  const out = [];
  let token = "";
  let escape = false;
  for (const char of line.trim().replaceAll("\t", " ")) {
    if (escape) {
      token += char;
      escape = false;
    } else if (char === "\\") escape = true;
    else if (char === "#") break;
    else if (char === " ") {
      if (token) out.push(token);
      token = "";
    } else token += char;
  }
  if (token) out.push(token);
  return out;
}

/** The rules of a CODEOWNERS text: the source line, and the pattern as Forgejo compiles it. */
function rules(text) {
  return text
    .split("\n")
    .map((line, i) => ({ line: i + 1, raw: line, t: tokens(line) }))
    .filter((r) => r.t.length > 0)
    .map((r) => ({
      line: r.line,
      raw: r.raw,
      pattern: r.t[0],
      owners: r.t.slice(1),
      re: new RegExp(`^${r.t[0]}$`),
    }));
}

const owned = (text, path) => rules(text).some((r) => r.re.test(path));

describe("CODEOWNERS", () => {
  test("no rule holds a backslash", () => {
    const bad = rules(TEXT).filter((r) => r.raw.includes("\\"));
    expect(bad.map((r) => `line ${r.line}: ${r.raw}`)).toEqual([]);
  });

  // A dot with no brackets matches any character. The only dot that a rule
  // needs with no brackets is the one in ".*".
  test("each dot is a literal [.] or a part of .*", () => {
    const bare = (pattern) => pattern.replaceAll("[.]", "").replaceAll(".*", "").includes(".");
    const bad = rules(TEXT).filter((r) => bare(r.pattern));
    expect(bad.map((r) => `line ${r.line}: ${r.raw}`)).toEqual([]);
  });

  // Forgejo drops a rule whose owner it does not know, so a wrong handle
  // removes the hold with no error.
  test("each rule names the owner, and only the owner", () => {
    const bad = rules(TEXT).filter((r) => r.owners.join(" ") !== "@bkennedy");
    expect(bad.map((r) => `line ${r.line}: ${r.raw}`)).toEqual([]);
  });

  // This reader is not Forgejo. Forgejo takes a leading "!" as "every path
  // but this one", and its Go regexp refuses "(?=" and "(?!", so it drops
  // that rule. The reader here would take all three as written. None is in
  // use, so none is allowed.
  test("no rule is negative, and none holds a (? group", () => {
    const bad = rules(TEXT).filter((r) => r.pattern.startsWith("!") || r.pattern.includes("(?"));
    expect(bad.map((r) => `line ${r.line}: ${r.raw}`)).toEqual([]);
  });

  // Forgejo uses the first CODEOWNERS file that exists, and .forgejo/ is the
  // last place where it looks. A file in an earlier place replaces the list.
  test("no other CODEOWNERS file exists", () => {
    const shadows = ["CODEOWNERS", "docs/CODEOWNERS", ".gitea/CODEOWNERS"];
    expect(shadows.filter((p) => existsSync(join(ROOT, p)))).toEqual([]);
  });

  // Some paths that must reach the owner. This is a sample, not one path for
  // each rule: two rules often hold the same path, so the loss of one rule
  // does not always fail here.
  const OWNED = [
    ".forgejo/workflows/test.yml",
    ".forgejo/CODEOWNERS",
    "CODEOWNERS",
    "docs/CODEOWNERS",
    ".gitea/CODEOWNERS",
    ".gitea/workflows/test.yml",
    "scripts/forgejo-review.mjs",
    "AGENTS.md",
    "CLAUDE.md",
    ".claude/settings.json",
    ".agent/memory/.gitkeep",
    "package.json",
    "bun.lock",
    "bunfig.toml",
    "bin/ghostty-font",
    "src/ranking.js",
    "src/text.js",
    "prettier.config.js",
    "test/vitest.config.ts",
    "tsconfig.json",
    "test/jsconfig.json",
    "test/.npmrc",
    "test/.env",
    "test/.gitattributes",
    "test/.vscode/tasks.json",
    ".npmrc",
    ".prettierrc",
    ".prettierrc.json",
    ".env",
    ".env.local",
    ".gitattributes",
    ".vscode/tasks.json",
  ];
  for (const path of OWNED) {
    test(`owns ${path}`, () => {
      expect(owned(TEXT, path)).toBe(true);
    });
  }

  // Tests and docs. Each of the last three names matched a rule while the
  // rules had a backslash before the dot. No such file exists today.
  const FREE = [
    "README.md",
    ".gitignore",
    ".prettierignore",
    "test/ranking.test.js",
    "test/text.test.js",
    "test/codeowners.test.js",
    "docs/usage.md",
    "test/search.test.js",
    "test/reconfigure.test.js",
    "docs/venv-notes.md",
  ];
  for (const path of FREE) {
    test(`does not own ${path}`, () => {
      expect(owned(TEXT, path)).toBe(false);
    });
  }
});

describe("canary: the reader drops a backslash as Forgejo does", () => {
  test("a dot with a backslash matches any character", () => {
    const old = "^(.*/)?\\.[^/]+rc(\\.[^/]+)?$ @bkennedy\n";
    expect(owned(old, "test/search.test.js")).toBe(true);
    expect(owned(old.replaceAll("\\.", "[.]"), "test/search.test.js")).toBe(false);
    expect(owned(old.replaceAll("\\.", "[.]"), ".prettierrc.json")).toBe(true);
  });

  test("a # ends the line, and a tab splits a rule from its owner", () => {
    expect(tokens("^a$\t@x # note")).toEqual(["^a$", "@x"]);
  });
});
