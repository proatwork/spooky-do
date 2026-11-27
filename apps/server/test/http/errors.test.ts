import { ERROR_CODES } from "@ppm/shared";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { AppError, onError, validationError } from "../../src/http/errors";
import en from "../../src/i18n/en.json";

function appThrowing(err: unknown) {
  const app = new Hono();
  app.onError(onError);
  app.get("/", () => {
    throw err;
  });
  return app;
}

describe("error responses", () => {
  it("has a catalog sentence for every error code", () => {
    for (const code of ERROR_CODES) {
      expect(en.errors[code as keyof typeof en.errors], code).toBeTruthy();
    }
  });

  it("renders AppError with code, message, details and status", async () => {
    const res = await appThrowing(
      new AppError("RATE_LIMITED", { retryAfterSeconds: 900 }, { minutes: 15 }),
    ).request("/");
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({
      code: "RATE_LIMITED",
      message: "Too many attempts. Try again in 15 minutes.",
      details: { retryAfterSeconds: 900 },
    });
  });

  it("maps HTTPException statuses to codes", async () => {
    const res = await appThrowing(new HTTPException(404)).request("/");
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe("NOT_FOUND");
  });

  it("hides unexpected errors behind INTERNAL_ERROR", async () => {
    const res = await appThrowing(new Error("secret internals")).request("/");
    expect(res.status).toBe(500);
    const body = (await res.json()) as { code: string };
    expect(body.code).toBe("INTERNAL_ERROR");
    expect(JSON.stringify(body)).not.toContain("secret internals");
  });

  it("maps zod failures to VALIDATION_FAILED with issues, and short passwords to PASSWORD_TOO_SHORT", () => {
    const a = z.object({ name: z.string().min(1) }).safeParse({ name: "" });
    const errA = validationError(a.error as z.ZodError);
    expect(errA.code).toBe("VALIDATION_FAILED");
    expect(errA.details?.issues).toHaveLength(1);
    const b = z
      .object({ p: z.string().min(12, { error: "PASSWORD_TOO_SHORT" }) })
      .safeParse({ p: "x" });
    expect(validationError(b.error as z.ZodError).code).toBe("PASSWORD_TOO_SHORT");
  });
});
