/**
 * Catches provider "Test" callbacks on the real `/api/auth/callback/{provider}` path (research
 * R3), ahead of better-auth. Only states with the test prefix are handled here; every other
 * callback passes through to better-auth untouched.
 */
import { createMiddleware } from "hono/factory";
import { finishProviderTest, TEST_STATE_PREFIX } from "../auth/provider-test";
import type { AppEnv } from "../http/context";
import { t } from "../i18n";
import { getProvider } from "../repositories/providers";

const CALLBACK_PREFIX = "/api/auth/callback/";
/** The admin page listens for this message type from the popup. */
export const TEST_RESULT_MESSAGE = "ppm-provider-test";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
}

export const testCallbackInterceptor = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.req.path.startsWith(CALLBACK_PREFIX)) return next();
  const state = c.req.query("state");
  if (!state?.startsWith(TEST_STATE_PREFIX)) return next();
  const origin = new URL(c.req.url).origin;
  const outcome = await finishProviderTest({
    d1: c.env.DB,
    secretsKey: c.var.config.secretsKey,
    state,
    code: c.req.query("code") ?? null,
    providerError: c.req.query("error_description") ?? c.req.query("error") ?? null,
    origin,
    row: (provider) => getProvider(c.env.DB, provider),
  });
  const payload = JSON.stringify({ type: TEST_RESULT_MESSAGE, ...outcome }).replace(
    /</g,
    "\\u003c",
  );
  const html = `<!doctype html><meta charset="utf-8"><title>${escapeHtml(t("providerTest.popupTitle"))}</title>
<p>${escapeHtml(outcome.message)}</p>
<script>if (window.opener) { window.opener.postMessage(${payload}, ${JSON.stringify(origin)}); window.close(); }</script>`;
  return c.html(html, outcome.ok ? 200 : 400, { "cache-control": "no-store" });
});
