import { env } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { CONFIG_RECHECK_MS, getAuth } from "../../src/auth/instance";
import { setClock } from "../../src/ports/clock";
import { getDb } from "../../src/repositories/db";
import { testConfig } from "../support/fixtures";
import { countingD1 } from "../support/query-budget";

let restore: (() => void) | undefined;
afterEach(() => restore?.());

async function bump() {
  await getDb(env.DB)
    .k.updateTable("deployment_settings")
    .set((eb) => ({ config_version: eb("config_version", "+", 1) }))
    .execute();
}

describe("auth instance cache (R2, R3)", () => {
  it("reuses the instance without touching D1 within the recheck window", async () => {
    const counter = countingD1(env.DB);
    const first = await getAuth(counter.db, testConfig());
    counter.reset();
    expect(await getAuth(counter.db, testConfig())).toBe(first);
    expect(counter.count()).toBe(0);
  });

  it("keeps the instance after a recheck when config_version didn't change", async () => {
    let now = Date.now();
    restore = setClock({ now: () => now });
    const counter = countingD1(env.DB);
    const first = await getAuth(counter.db, testConfig());
    now += CONFIG_RECHECK_MS + 1;
    expect(await getAuth(counter.db, testConfig())).toBe(first);
    await new Promise((r) => setTimeout(r, 50)); // background recheck
    expect(await getAuth(counter.db, testConfig())).toBe(first);
  });

  it("picks up a config change within the recheck window, with no redeploy", async () => {
    let now = Date.now();
    restore = setClock({ now: () => now });
    const counter = countingD1(env.DB);
    const first = await getAuth(counter.db, testConfig());
    await bump();
    now += CONFIG_RECHECK_MS + 1;
    await getAuth(counter.db, testConfig()); // triggers the background recheck
    await new Promise((r) => setTimeout(r, 50));
    const next = await getAuth(counter.db, testConfig());
    expect(next).not.toBe(first);
  });
});
