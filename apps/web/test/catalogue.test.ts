/**
 * Feature 002 FR-008a: the product name comes from one value, `{{appName}}`. No catalogue string
 * may contain it literally, or a deployment's APP_NAME wouldn't rename it.
 */
import "../src/i18n";
import { describe, expect, it } from "vitest";
import server from "../../server/src/i18n/en.json";
import { i18next } from "../src/i18n";
import web from "../src/i18n/en.json";

const LITERAL_NAME = /\bPPM\b/;

function strings(value: unknown, path = ""): [string, string][] {
  if (typeof value === "string") return [[path, value]];
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => strings(v, path ? `${path}.${k}` : k));
  }
  return [];
}

describe("translation catalogues", () => {
  it("never contain the product name literally", () => {
    const offenders = [...strings(web), ...strings(server)].filter(([, v]) => LITERAL_NAME.test(v));
    expect(offenders).toEqual([]);
  });

  it("fall back to the default name when the Worker didn't serve the page", async () => {
    const { DEFAULT_APP_NAME } = await import("@ppm/shared");
    expect(DEFAULT_APP_NAME).toBe("PPM");
    expect(document.title).not.toBe("");
  });

  it("fill {{appName}} from <html data-app-name>", () => {
    expect(i18next.t("app.name")).toBe(document.documentElement.dataset.appName);
  });
});
