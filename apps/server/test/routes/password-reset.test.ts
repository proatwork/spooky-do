import { afterEach, describe, expect, it } from "vitest";
import { setEmailSender } from "../../src/ports/email";
import { fakeEmailSender } from "../support/fake-email";
import { call, createUser, json, nextIp, ORIGIN, signIn, signInRequest } from "../support/fixtures";

let restore: (() => void) | undefined;
afterEach(() => restore?.());

function requestReset(email: string) {
  return call(
    new Request(`${ORIGIN}/api/auth/request-password-reset`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "cf-connecting-ip": nextIp() },
      body: JSON.stringify({ email, redirectTo: "/reset-password" }),
    }),
  );
}

describe("password reset (User Story 7, FR-022)", () => {
  it("answers EMAIL_NOT_CONFIGURED when email isn't set up", async () => {
    const res = await requestReset("anyone@acme.com");
    expect(res.status).toBe(409);
    expect(await json(res)).toEqual({
      code: "EMAIL_NOT_CONFIGURED",
      message: "Password reset by email isn't available here. Ask your administrator to reset it.",
    });
  });

  it("with email configured, responds the same for known and unknown emails and sends one email", async () => {
    const sender = fakeEmailSender();
    restore = setEmailSender(sender);
    const u = await createUser();
    const known = await requestReset(u.email);
    const unknown = await requestReset("ghost@acme.com");
    expect(known.status).toBe(unknown.status);
    expect(await json(known)).toEqual(await json(unknown));
    expect(sender.sent.map((m) => m.to)).toEqual([u.email]);
    expect(sender.sent[0]?.text).toContain("expires in 1 hour");
  });

  it("resets with the emailed token and ends other sessions", async () => {
    const sender = fakeEmailSender();
    restore = setEmailSender(sender);
    const u = await createUser();
    const before = await signIn(u.email);
    await requestReset(u.email);
    const link = sender.sent[0]?.text.match(/https?:\/\/\S+/)?.[0] as string;
    const token = new URL(link).pathname.split("/").pop() as string;
    const res = await call(
      new Request(`${ORIGIN}/api/auth/reset-password`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: ORIGIN },
        body: JSON.stringify({ token, newPassword: "a fresh new passphrase" }),
      }),
    );
    expect(res.status).toBe(200);
    expect(
      (await call(new Request(`${ORIGIN}/api/me`, { headers: { cookie: before } }))).status,
    ).toBe(401);
    expect((await call(signInRequest(u.email, "a fresh new passphrase", nextIp()))).status).toBe(
      200,
    );
  });
});
