import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { countingD1 } from "./query-budget";

describe("query-budget counter", () => {
  it("counts each statement execution, each exec and each batch as one round trip", async () => {
    const c = countingD1(env.DB);
    await c.db.prepare("select 1").first();
    await c.db.prepare("select ?").bind(1).all();
    await c.db.prepare("select 1").raw();
    await c.db.prepare("select 1").run();
    expect(c.count()).toBe(4);
    await c.db.batch([c.db.prepare("select 1"), c.db.prepare("select 2")]);
    expect(c.count()).toBe(5);
    await c.db.exec("select 1");
    expect(c.count()).toBe(6);
    c.reset();
    expect(c.count()).toBe(0);
  });

  it("doesn't count preparing or binding", () => {
    const c = countingD1(env.DB);
    c.db.prepare("select ?").bind(1);
    expect(c.count()).toBe(0);
  });
});
