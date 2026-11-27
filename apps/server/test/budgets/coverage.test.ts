/**
 * Every endpoint row in contracts/http-api.md has a query-budget assertion somewhere in the suite
 * (constitution X). A new contract row without one fails here.
 */
import { expect, it } from "vitest";
import contract from "../../../../specs/001-setup-signin-workspaces/contracts/http-api.md?raw";

/** The Workers test runtime has no filesystem, so Vite inlines the sources. */
const TEST_SOURCES = Object.values(
  import.meta.glob<string>("../**/*.test.ts", { query: "?raw", import: "default", eager: true }),
);
/** better-auth routes whose budgets are asserted by path in sign-in tests or not asserted at all. */
const NOT_OURS = new Set([
  "/auth/callback/{provider}",
  "/auth/request-password-reset",
  "/auth/reset-password",
  "/auth/sign-in/social",
  "/auth/callback/{provider}?state=<test-state>",
]);

/** Endpoints whose budget tests build the URL through a helper rather than a literal path. */
const INDIRECT: Record<string, RegExp> = {
  "/auth/sign-in/email": /expectBudget\(counter, \d+, \(\) =>\s*callWith\(signInRequest\(/,
  "/avatars/{key}": /expectBudget\(counter, \d+, \(\) =>\s*callWith\(get\(image/,
};

function contractPaths(): string[] {
  const md = contract;
  const paths: string[] = [];
  for (const line of md.split("\n")) {
    const first = line.split("|")[1] ?? "";
    let base = "";
    for (const m of first.matchAll(
      /`(?:(?:GET|POST|PUT|PATCH|DELETE)(?:\s*\/\s*(?:GET|POST|PUT|PATCH|DELETE))?\s+)?(\/[^`\s]*)`/g,
    )) {
      let path = (m[1] as string).split("?")[0] as string;
      if (path.startsWith("/") && !path.startsWith("/api") && base && !path.includes("/", 1))
        path = `${base}${path}`;
      if (path.split("/").length > 2) base = path.slice(0, path.lastIndexOf("/"));
      paths.push(path);
    }
  }
  return [...new Set(paths)].filter((p) => !NOT_OURS.has(p) && !p.startsWith("/ws/"));
}

function pattern(path: string): RegExp {
  const parts = path.split(/\{[^}]+\}/).map((s) => s.replace(/[.*+?^$()|[\]\\]/g, "\\$&"));
  return new RegExp(`/api${parts.join("[^/\"'`?]+")}(?=["'\`?])`);
}

it("asserts a query budget for every contract endpoint", () => {
  const budgetFiles = TEST_SOURCES.filter((src) => src.includes("expectBudget("));
  const paths = contractPaths();
  expect(paths.length).toBeGreaterThan(30);
  const uncovered = paths.filter(
    (p) => !budgetFiles.some((src) => (INDIRECT[p] ?? pattern(p)).test(src)),
  );
  expect(uncovered, "contract endpoints without an expectBudget test").toEqual([]);
});
