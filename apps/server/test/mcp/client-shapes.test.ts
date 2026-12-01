/**
 * Feature 013: the client shapes real MCP clients use (advisor review before T031): Claude Code's
 * loopback redirects on any port, a desktop app's custom scheme, a token request without
 * `resource`, the `pnpm dev` origin, and how refresh moves the 30-day expiry.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { addMember, call, createWorkspace, json, req, signedInUser } from "../support/fixtures";
import { callTool, connectClient, pkcePair } from "../support/mcp";
import { createProject, createTask, team } from "../support/projects";

const DEV_ORIGIN = "http://localhost:8787";

async function member() {
  const user = await signedInUser();
  const w = await createWorkspace();
  await addMember(w.id, user.id, "member");
  return user;
}

async function register(origin: string, redirect: string): Promise<Response> {
  return call(
    new Request(`${origin}/api/auth/oauth2/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        redirect_uris: [redirect],
        token_endpoint_auth_method: "none",
        client_name: "Client",
        grant_types: ["authorization_code", "refresh_token"],
        response_types: ["code"],
      }),
    }),
  );
}

/** The flow up to the tokens, at any origin and redirect; `resource` optional. */
async function flow(opts: {
  origin: string;
  cookie: string;
  redirect: string;
  authorizeRedirect?: string;
  resource?: boolean;
}) {
  const reg = await register(opts.origin, opts.redirect);
  const body = await reg.json();
  if (reg.status !== 201) return { step: "register", status: reg.status, body };
  const clientId = (body as { client_id: string }).client_id;
  const { verifier, challenge } = await pkcePair();
  const resource = `${opts.origin}/mcp`;
  const q = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: opts.authorizeRedirect ?? opts.redirect,
    scope: "ppm offline_access",
    state: "1.0",
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(opts.resource === false ? {} : { resource }),
  });
  const auth = await call(
    new Request(`${opts.origin}/api/auth/oauth2/authorize?${q}`, {
      headers: { cookie: opts.cookie },
      redirect: "manual",
    }),
  );
  const location = auth.headers.get("location") ?? "";
  if (auth.status !== 302 || !location.includes("/oauth/consent")) {
    return { step: "authorize", status: auth.status, location };
  }
  const query = new URL(location, opts.origin).search.slice(1);
  const allowed = await call(
    new Request(`${opts.origin}/api/auth/oauth2/consent`, {
      method: "POST",
      headers: { cookie: opts.cookie, "content-type": "application/json", origin: opts.origin },
      body: JSON.stringify({ accept: true, oauth_query: query }),
    }),
  );
  const url = ((await allowed.json()) as { url?: string }).url ?? "";
  const code = new URL(url).searchParams.get("code") ?? "";
  const token = await call(
    new Request(`${opts.origin}/api/auth/oauth2/token`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: opts.authorizeRedirect ?? opts.redirect,
        client_id: clientId,
        code_verifier: verifier,
        ...(opts.resource === false ? {} : { resource }),
      }),
    }),
  );
  return {
    step: "token",
    status: token.status,
    body: (await token.json()) as Record<string, string>,
    clientId,
  };
}

function tools(origin: string, token: string) {
  return call(
    new Request(`${origin}/mcp`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }),
    }),
  );
}

describe("real client shapes", () => {
  it("accepts Claude Code's loopback redirect on another port", async () => {
    const user = await member();
    const result = await flow({
      origin: "https://ppm.test",
      cookie: user.cookie,
      redirect: "http://127.0.0.1:33418/callback",
      authorizeRedirect: "http://127.0.0.1:51234/callback",
    });
    expect(result, JSON.stringify(result)).toMatchObject({ step: "token", status: 200 });
    const res = await tools(
      "https://ppm.test",
      (result.body as Record<string, string>).access_token ?? "",
    );
    expect(res.status).toBe(200);
  });

  it("accepts a desktop app's custom-scheme redirect", async () => {
    const user = await member();
    const result = await flow({
      origin: "https://ppm.test",
      cookie: user.cookie,
      redirect: "cursor://anysphere.cursor-retrieval/oauth/callback",
    });
    expect(result, JSON.stringify(result)).toMatchObject({ step: "token", status: 200 });
  });

  it("works at the pnpm dev origin", async () => {
    const user = await member();
    const result = await flow({
      origin: DEV_ORIGIN,
      cookie: user.cookie,
      redirect: "http://localhost:33418/callback",
    });
    expect(result, JSON.stringify(result)).toMatchObject({ step: "token", status: 200 });
    const res = await tools(DEV_ORIGIN, (result.body as Record<string, string>).access_token ?? "");
    expect(res.status).toBe(200);
  });

  it("challenges a token issued without resource (clients must send it)", async () => {
    const user = await member();
    const result = await flow({
      origin: "https://ppm.test",
      cookie: user.cookie,
      redirect: "https://claude.ai/api/mcp/auth_callback",
      resource: false,
    });
    const token = (result.body as Record<string, string> | undefined)?.access_token ?? "";
    const res = await tools("https://ppm.test", token);
    // MCP clients must send `resource` (RFC 8707, MCP authorization spec); without it the token
    // has no audience for /mcp, so the call is challenged (docs/mcp.md, "For operators").
    expect(res.status).toBe(401);
  });

  it("moves the refresh token's expiry forward on use", async () => {
    const user = await member();
    const result = await flow({
      origin: "https://ppm.test",
      cookie: user.cookie,
      redirect: "https://claude.ai/api/mcp/auth_callback",
    });
    const body = result.body as Record<string, string>;
    const expiry = async () =>
      (
        await env.DB.prepare(
          `select max("expiresAt") as e from "oauthRefreshToken" where "clientId" = ?`,
        )
          .bind(result.clientId)
          .first<{ e: string }>()
      )?.e;
    const first = await expiry();
    await new Promise((r) => setTimeout(r, 1100));
    const refreshed = await call(
      new Request("https://ppm.test/api/auth/oauth2/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: body.refresh_token ?? "",
          client_id: result.clientId ?? "",
          resource: "https://ppm.test/mcp",
        }),
      }),
    );
    expect(refreshed.status).toBe(200);
    const second = await expiry();
    expect(Date.parse(String(second))).toBeGreaterThan(Date.parse(String(first)));
  });
});

describe("files (FR-010)", () => {
  it("never shows an AI client where a Dropbox link points", async () => {
    const t = await team();
    const { project } = await createProject(t);
    const task = await createTask(t, project.key, { title: "Links" });
    const link = await call(
      req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/attachments/links`, {
        method: "POST",
        cookie: t.member.cookie,
        body: { url: "https://www.dropbox.com/scl/fi/abc/plan.pdf?dl=0" },
      }),
    );
    expect(link.status, await link.clone().text()).toBe(201);
    const inApp = await json<{ files: { url: string | null }[] }>(
      await call(
        req(`/api/workspaces/${t.workspaceId}/tasks/${task.ref}/attachments`, {
          cookie: t.member.cookie,
        }),
      ),
    );
    expect(inApp.files[0]?.url).toContain("dropbox.com");
    const { accessToken } = await connectClient(t.member.cookie);
    const res = await callTool(accessToken, "list_task_files", {
      workspaceId: t.workspaceId,
      ref: task.ref,
    });
    const files = (res.structuredContent as { files: { url: string | null; name: string }[] })
      .files;
    expect(files).toHaveLength(1);
    expect(files[0]?.url).toBeNull();
    expect(res.content[0]?.text).not.toContain("dropbox.com");
  });
});
