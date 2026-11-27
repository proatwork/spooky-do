/**
 * Test fixtures (no database mocking: constitution XI). Users go through better-auth's real
 * server API; workspace rows are inserted directly so tests stay fast and explicit.
 */
import { env, exports } from "cloudflare:workers";
import { withCreationApproval } from "../../src/auth/gate";
import { type Auth, getAuth } from "../../src/auth/instance";
import { readConfig } from "../../src/env";
import { newId } from "../../src/lib/ids";
import { getDb } from "../../src/repositories/db";

export const ORIGIN = "https://ppm.test";
export const PASSWORD = "correct horse battery";

export function testConfig() {
  return readConfig(env as unknown as Record<string, unknown>);
}

export function auth(d1: D1Database = env.DB): Promise<Auth> {
  return getAuth(d1, testConfig());
}

export interface TestUser {
  id: string;
  email: string;
  name: string;
  cookie: string;
}

let seq = 0;
let ipSeq = 0;

/** A distinct client IP per call, so better-auth's per-IP rate limiter doesn't trip in tests. */
export function nextIp(): string {
  ipSeq++;
  return `10.${(ipSeq >> 16) & 255}.${(ipSeq >> 8) & 255}.${ipSeq & 255}`;
}

export async function createUser(
  opts: {
    email?: string;
    name?: string;
    role?: "user" | "deployment_admin";
    password?: string;
    /** Real password accounts come from the claim or an invitation, which verify the email. */
    emailVerified?: boolean;
  } = {},
): Promise<Omit<TestUser, "cookie">> {
  seq++;
  const email = opts.email ?? `user${seq}-${newId().slice(0, 6).toLowerCase()}@acme.com`;
  const name = opts.name ?? `User ${seq}`;
  const a = await auth();
  const res = await withCreationApproval({ kind: "claim" }, () =>
    a.api.createUser({
      body: { email, name, password: opts.password ?? PASSWORD, role: opts.role ?? "user" },
    }),
  );
  if (opts.emailVerified !== false) {
    await getDb(env.DB)
      .k.updateTable("user")
      .set({ emailVerified: 1 })
      .where("id", "=", res.user.id)
      .execute();
  }
  return { id: res.user.id, email, name };
}

/** Signs in through the real HTTP route and returns the session cookie. */
export async function signIn(email: string, password = PASSWORD): Promise<string> {
  const res = await exports.default.fetch(
    new Request(`${ORIGIN}/api/auth/sign-in/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "cf-connecting-ip": nextIp() },
      body: JSON.stringify({ email, password }),
    }),
  );
  if (res.status !== 200) throw new Error(`sign-in failed: ${res.status} ${await res.text()}`);
  return sessionCookie(res);
}

export function sessionCookie(res: Response): string {
  const cookies = res.headers.getSetCookie();
  const session = cookies.find((c) => c.includes("session_token="));
  if (!session) throw new Error(`no session cookie in: ${cookies.join(" | ")}`);
  return session.split(";")[0] as string;
}

export async function signedInUser(opts: Parameters<typeof createUser>[0] = {}): Promise<TestUser> {
  const user = await createUser(opts);
  return { ...user, cookie: await signIn(user.email, opts.password) };
}

export async function createWorkspace(
  opts: { name?: string; archived?: boolean; autoJoin?: boolean } = {},
): Promise<{ id: string; name: string }> {
  const id = newId();
  const name = opts.name ?? `Workspace ${++seq}`;
  await getDb(env.DB)
    .k.insertInto("organization")
    .values({
      id,
      name,
      slug: `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${id.slice(0, 6).toLowerCase()}`,
      createdAt: new Date().toISOString(),
      archivedAt: opts.archived ? Date.now() : null,
      autoJoinEnabled: opts.autoJoin ? 1 : 0,
    })
    .execute();
  return { id, name };
}

export async function addMember(
  workspaceId: string,
  userId: string,
  role: "admin" | "member" | "viewer",
) {
  await getDb(env.DB)
    .k.insertInto("member")
    .values({
      id: newId(),
      organizationId: workspaceId,
      userId,
      role,
      createdAt: new Date().toISOString(),
    })
    .execute();
}

/** Builds a same-origin request to the Worker. */
export function req(
  path: string,
  opts: {
    method?: string;
    cookie?: string;
    body?: unknown;
    origin?: string | null;
    headers?: Record<string, string>;
  } = {},
): Request {
  const headers = new Headers(opts.headers);
  if (opts.cookie) headers.set("cookie", opts.cookie);
  if (opts.origin !== null) headers.set("origin", opts.origin ?? ORIGIN);
  let body: BodyInit | undefined;
  if (opts.body !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(opts.body);
  }
  // Redirects are part of what tests assert (OAuth callbacks), so never follow them.
  return new Request(`${ORIGIN}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body,
    redirect: "manual",
  });
}

export function call(request: Request): Promise<Response> {
  return exports.default.fetch(request);
}

/** Calls the app with overridden bindings, e.g. a query-counting DB or a different SETUP_CODE. */
export async function callWith(
  request: Request,
  bindings: Partial<Record<string, unknown>>,
): Promise<Response> {
  const { app } = await import("../../src/index");
  return app.fetch(
    request,
    { ...env, ...bindings } as never,
    {
      waitUntil: () => {},
      passThroughOnException: () => {},
      props: {},
    } as never,
  );
}

export async function json<T = Record<string, unknown>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

/** A raw email sign-in from a given client IP. */
export function signInRequest(email: string, password: string, ip: string): Request {
  return new Request(`${ORIGIN}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, "cf-connecting-ip": ip },
    body: JSON.stringify({ email, password }),
  });
}

/** An invitation row inserted directly, for acceptance and lifecycle tests. */
export async function createInvitationRow(opts: {
  workspaceId: string;
  inviterId: string;
  email: string;
  role?: "admin" | "member" | "viewer";
  status?: "pending" | "accepting" | "accepted" | "canceled";
  expiresInMs?: number;
  acceptingAt?: number | null;
}): Promise<string> {
  const id = newId();
  await getDb(env.DB)
    .k.insertInto("invitation")
    .values({
      id,
      organizationId: opts.workspaceId,
      email: opts.email,
      role: opts.role ?? "member",
      status: opts.status ?? "pending",
      expiresAt: new Date(Date.now() + (opts.expiresInMs ?? 7 * 24 * 3600 * 1000)).toISOString(),
      createdAt: new Date().toISOString(),
      inviterId: opts.inviterId,
      acceptingAt: opts.acceptingAt ?? null,
    })
    .execute();
  return id;
}

export async function setDomains(domains: string[], require = false): Promise<void> {
  await getDb(env.DB)
    .k.updateTable("deployment_settings")
    .set({ company_domains: JSON.stringify(domains), require_company_domains: require ? 1 : 0 })
    .where("id", "=", 1)
    .execute();
}
