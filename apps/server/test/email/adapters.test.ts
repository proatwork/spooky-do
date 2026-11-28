/**
 * Resend and Postmark adapters (feature 007 research R1, R6; provider-notes.md): what each sends,
 * and how each answer maps to sent, permanent or temporary. Only `fetch` is faked.
 */
import { EMAIL_RETRY_DELAYS_S } from "@ppm/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POSTMARK_API_URL } from "../../src/email/postmark";
import { RESEND_API_URL } from "../../src/email/resend";
import {
  EmailSendError,
  emailSenderFor,
  type OutboundEmail,
  type ProviderConfig,
} from "../../src/ports/email";

const MESSAGE: OutboundEmail = {
  to: "bo@example.com",
  from: { name: 'PPM "Digest"', address: "digest@example.com" },
  subject: "3 updates in PPM since yesterday",
  text: "Here's what you haven't read yet.",
  html: "<p>Here's what you haven't read yet.</p>",
  headers: {
    "List-Unsubscribe": "<https://pm.example.com/api/unsubscribe/tok>",
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  },
  idempotencyKey: "delivery-1",
};

const RESEND: ProviderConfig = { provider: "resend", apiKey: "re_key", messageStream: null };
const POSTMARK: ProviderConfig = { provider: "postmark", apiKey: "pm-token", messageStream: null };

interface Captured {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
}

function answer(status: number, body: unknown, headers: Record<string, string> = {}) {
  const calls: Captured[] = [];
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    calls.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
    });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), {
      status,
      headers,
    });
  });
  return { calls, spy };
}

async function failure(config: ProviderConfig): Promise<EmailSendError> {
  try {
    await emailSenderFor(config).send(MESSAGE);
  } catch (e) {
    if (e instanceof EmailSendError) return e;
    throw e;
  }
  throw new Error("expected the send to fail");
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Resend", () => {
  it("sends the message with the delivery ID as the idempotency key", async () => {
    const { calls } = answer(200, { id: "re-msg-1" });
    await expect(emailSenderFor(RESEND).send(MESSAGE)).resolves.toEqual({
      messageId: "re-msg-1",
    });
    const call = calls[0] as Captured;
    expect(call.url).toBe(`${RESEND_API_URL}/emails`);
    expect(call.headers.get("authorization")).toBe("Bearer re_key");
    expect(call.headers.get("idempotency-key")).toBe("delivery-1");
    expect(call.body).toEqual({
      from: '"PPM \\"Digest\\"" <digest@example.com>',
      to: ["bo@example.com"],
      subject: MESSAGE.subject,
      text: MESSAGE.text,
      html: MESSAGE.html,
      headers: MESSAGE.headers,
    });
  });

  it("uses EMAIL_API_BASE_URL when given", async () => {
    const { calls } = answer(200, { id: "x" });
    await emailSenderFor({ ...RESEND, baseUrl: "http://localhost:8799" }).send(MESSAGE);
    expect(calls[0]?.url).toBe("http://localhost:8799/emails");
  });

  it("treats a repeat of an accepted delivery as sent (research R6)", async () => {
    answer(409, { name: "invalid_idempotent_request", message: "Same key, different body" });
    await expect(emailSenderFor(RESEND).send(MESSAGE)).resolves.toEqual({ messageId: null });
  });

  it.each([
    [400, "validation_error", "Invalid `to` field."],
    [401, "missing_api_key", "Missing API key"],
    [403, "validation_error", "The example.com domain is not verified."],
    [422, "invalid_parameter", "Bad parameter"],
  ])("refuses for good on %i %s (FR-029)", async (status, name, message) => {
    answer(status, { name, message, statusCode: status });
    const e = await failure(RESEND);
    expect(e.permanent).toBe(true);
    expect(e.reason).toBe(message);
  });

  it.each([
    [429, "rate_limit_exceeded", { "retry-after": "2" }, 2],
    [429, "rate_limit_exceeded", {}, undefined],
    [500, "application_error", {}, undefined],
    [503, "service_unavailable", { "retry-after": "30" }, 30],
    [409, "concurrent_idempotent_requests", {}, undefined],
  ])("retries later on %i %s", async (status, name, headers, retryAfterS) => {
    answer(status, { name, message: "later" }, headers);
    const e = await failure(RESEND);
    expect(e.permanent).toBe(false);
    expect(e.retryAfterS).toBe(retryAfterS);
  });

  it("waits the longest delay when a quota is used up", async () => {
    answer(429, { name: "daily_quota_exceeded", message: "Daily quota reached" });
    const e = await failure(RESEND);
    expect(e.permanent).toBe(false);
    expect(e.retryAfterS).toBe(EMAIL_RETRY_DELAYS_S.at(-1));
  });

  it("explains an answer that isn't JSON", async () => {
    answer(502, "<html>Bad gateway</html>");
    const e = await failure(RESEND);
    expect(e).toMatchObject({ permanent: false, reason: "Resend answered 502." });
  });

  it("cuts long reasons to what the log keeps", async () => {
    answer(400, { name: "validation_error", message: "x".repeat(800) });
    expect((await failure(RESEND)).reason).toHaveLength(500);
  });
});

describe("Postmark", () => {
  it("sends on the outbound stream by default, with headers as Name/Value pairs", async () => {
    const { calls } = answer(200, {
      To: "bo@example.com",
      MessageID: "pm-msg-1",
      ErrorCode: 0,
      Message: "OK",
    });
    await expect(emailSenderFor(POSTMARK).send(MESSAGE)).resolves.toEqual({
      messageId: "pm-msg-1",
    });
    const call = calls[0] as Captured;
    expect(call.url).toBe(`${POSTMARK_API_URL}/email`);
    expect(call.headers.get("x-postmark-server-token")).toBe("pm-token");
    expect(call.headers.get("accept")).toBe("application/json");
    expect(call.body).toMatchObject({
      From: '"PPM \\"Digest\\"" <digest@example.com>',
      To: "bo@example.com",
      Subject: MESSAGE.subject,
      TextBody: MESSAGE.text,
      HtmlBody: MESSAGE.html,
      MessageStream: "outbound",
      Headers: [
        { Name: "List-Unsubscribe", Value: "<https://pm.example.com/api/unsubscribe/tok>" },
        { Name: "List-Unsubscribe-Post", Value: "List-Unsubscribe=One-Click" },
      ],
    });
  });

  it("sends on the admin's stream when one is named", async () => {
    const { calls } = answer(200, { MessageID: "m", ErrorCode: 0 });
    await emailSenderFor({ ...POSTMARK, messageStream: "digests" }).send(MESSAGE);
    expect(calls[0]?.body.MessageStream).toBe("digests");
  });

  it.each([
    [
      401,
      10,
      "The Server Token you provided in the X-Postmark-Server-Token request header was invalid.",
    ],
    [422, 300, "Invalid 'To' address: 'bo@'."],
    [422, 406, "You tried to send to recipient(s) that have been marked as inactive."],
    [422, 400, "The 'From' address you supplied is not a Sender Signature on your account."],
  ])("refuses for good on %i code %i (FR-029)", async (status, code, message) => {
    answer(status, { ErrorCode: code, Message: message });
    const e = await failure(POSTMARK);
    expect(e.permanent).toBe(true);
    expect(e.reason).toBe(message);
  });

  it("treats a 200 with an error code as a refusal", async () => {
    answer(200, { ErrorCode: 300, Message: "Invalid email request" });
    expect((await failure(POSTMARK)).permanent).toBe(true);
  });

  it.each([429, 500, 503])("retries later on %i", async (status) => {
    answer(status, { ErrorCode: 0, Message: "later" });
    expect((await failure(POSTMARK)).permanent).toBe(false);
  });
});

describe("network failures", () => {
  it("are temporary, and say so without the address or key", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    const e = await failure(RESEND);
    expect(e).toMatchObject({ permanent: false, reason: "Couldn't reach the email provider." });
  });

  it("count a timeout as temporary", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(
      new DOMException("The operation timed out.", "TimeoutError"),
    );
    const e = await failure(POSTMARK);
    expect(e).toMatchObject({
      permanent: false,
      reason: "The email provider didn't answer in time.",
    });
  });

  it("log nothing about the message (FR-034)", async () => {
    const logs = [
      vi.spyOn(console, "log"),
      vi.spyOn(console, "error"),
      vi.spyOn(console, "warn"),
      vi.spyOn(console, "info"),
    ];
    answer(400, { name: "validation_error", message: "bad" });
    await failure(RESEND);
    answer(200, { id: "ok" });
    await emailSenderFor(RESEND).send(MESSAGE);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });
});
