import { describe, expect, it } from "vitest";
import { call, ORIGIN } from "../support/fixtures";

function formPost(origin: string) {
  // The only kind of cookie-carrying cross-site write a browser sends without a CORS preflight.
  return new Request(`${ORIGIN}/api/health`, {
    method: "POST",
    headers: { origin, "content-type": "application/x-www-form-urlencoded" },
    body: "a=1",
  });
}

describe("CSRF (R17)", () => {
  it("refuses a cross-origin form POST to a non-auth route", async () => {
    expect((await call(formPost("https://evil.example"))).status).toBe(403);
  });

  it("lets same-origin form POSTs through to routing", async () => {
    // No POST /api/health route: the request got past CSRF and reached the 404 fallback.
    expect((await call(formPost(ORIGIN))).status).toBe(404);
  });
});
