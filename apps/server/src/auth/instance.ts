/**
 * The better-auth instance (research R2, R3). Building it runs plugin setup and reads provider
 * configuration, so it is built once per isolate per D1 binding and rebuilt only when
 * data-model.md `deployment_settings.config_version` changes (checked at most every 30 s).
 */
import { waitUntil } from "cloudflare:workers";
import { betterAuth } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { openAPI } from "better-auth/plugins";
import type { AppConfig } from "../env";
import { clock } from "../ports/clock";
import { getConfigVersion } from "../repositories/settings";
import { authDatabase } from "./adapter";
import {
  autoJoinAfterCreate,
  autoJoinResolver,
  enforcementGuard,
  enforceOnSessionCreate,
} from "./enforcement";
import { gateUserCreate } from "./gate";
import { lockoutAfter, lockoutBefore } from "./lockout";
import {
  AUTH_BASE_PATH,
  adminPlugin,
  jwtPlugin,
  oauthProviderPlugin,
  organizationPlugin,
  RESET_PASSWORD_EXPIRES_IN_SECONDS,
  SESSION_EXPIRES_IN_SECONDS,
  SESSION_UPDATE_AGE_SECONDS,
  schemaOptions,
} from "./options";
import { passwordHasher } from "./password";
import { passwordResetBefore, sendResetPassword } from "./password-reset";
import { buildSocialProviders } from "./providers";
import {
  invitationResolver,
  socialInvitationAfter,
  socialInvitationBefore,
} from "./social-invitation";

/** Research R3: isolates re-read config_version at most this often. */
export const CONFIG_RECHECK_MS = 30_000;
/**
 * The origin of an instance built outside a request (tests, the OpenAPI document). Requests
 * always pass their own origin; it only names the issuer of AI clients' tokens.
 */
const INTERNAL_ORIGIN = "http://localhost";
/** Research R2: the client IP comes from Cloudflare's header (constitution VII rate limiting). */
const IP_HEADERS = ["cf-connecting-ip"];

function createAuth(
  d1: D1Database,
  config: AppConfig,
  socialProviders: Awaited<ReturnType<typeof buildSocialProviders>>,
  origin: string,
) {
  const resolvers = [enforcementGuard(d1), invitationResolver(d1), autoJoinResolver(d1)];
  return betterAuth({
    ...schemaOptions,
    secret: config.authSecret,
    database: authDatabase(d1),
    emailAndPassword: {
      ...schemaOptions.emailAndPassword,
      password: passwordHasher,
      sendResetPassword,
      resetPasswordTokenExpiresIn: RESET_PASSWORD_EXPIRES_IN_SECONDS,
      revokeSessionsOnPasswordReset: true,
    },
    session: {
      expiresIn: SESSION_EXPIRES_IN_SECONDS,
      updateAge: SESSION_UPDATE_AGE_SECONDS,
      // A real lookup on every request, so revocation takes effect immediately (research R2).
      cookieCache: { enabled: false },
    },
    socialProviders,
    account: {
      // Research R4: a provider sign-in links to an existing account only when the provider's
      // email is verified (Microsoft: only from the company tenant, via mapProfileToUser). No
      // provider is trusted without that, and linking from the profile uses linkSocial.
      accountLinking: { enabled: true, disableImplicitLinking: false, trustedProviders: [] },
    },
    advanced: {
      ipAddress: { ipAddressHeaders: IP_HEADERS },
      backgroundTasks: { handler: waitUntil },
      // One query instead of two for every session lookup (constitution X query budgets).
      // validateSchema: the schema is checked by kysely-codegen --verify and the test suite; the
      // runtime check introspected every table (~30 queries) on each new isolate.
      database: { joins: true, validateSchema: false },
    },
    telemetry: { enabled: false },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        await lockoutBefore(d1, ctx);
        await socialInvitationBefore(ctx);
        passwordResetBefore(ctx);
      }),
      after: createAuthMiddleware(async (ctx) => {
        await lockoutAfter(d1, ctx);
        await socialInvitationAfter(d1, ctx as never);
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user, ctx) => gateUserCreate(user, ctx, resolvers),
          after: async (user, ctx) => autoJoinAfterCreate(d1, user, ctx),
        },
      },
      session: { create: { before: async (session) => enforceOnSessionCreate(d1, session) } },
    },
    plugins: [
      organizationPlugin(),
      adminPlugin(),
      // Feature 013 research R6: one instance per origin, so tokens name the origin reached.
      jwtPlugin(`${origin}${AUTH_BASE_PATH}`),
      oauthProviderPlugin(),
      openAPI({ disableDefaultReference: true }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

/**
 * Builds an instance with its context already resolved. better-auth creates `$context` lazily
 * on first use; if that happened in a request that is then cancelled (a client navigating away),
 * the cached promise could never settle, because Workers settles a promise only in the request
 * that created it, and every later request would hang on it. Resolving it here, before the
 * instance is cached, means a cancelled build is never cached and later requests only ever see
 * a settled promise.
 */
async function buildAuth(d1: D1Database, config: AppConfig, origin: string): Promise<Auth> {
  const auth = createAuth(d1, config, await buildSocialProviders(d1, config.secretsKey), origin);
  await auth.$context;
  return auth;
}

interface CachedAuth {
  auth: Auth;
  version: number;
  checkedAt: number;
  generation: number;
}

/** Bumped by invalidateAuth(): every cached instance from an older generation is rebuilt. */
let generation = 0;

/** Per D1 binding, one instance per origin the deployment was reached at (feature 013 R6). */
const cache = new WeakMap<D1Database, Map<string, CachedAuth>>();

function cacheFor(d1: D1Database): Map<string, CachedAuth> {
  let byOrigin = cache.get(d1);
  if (!byOrigin) {
    byOrigin = new Map();
    cache.set(d1, byOrigin);
  }
  return byOrigin;
}

/**
 * Returns the cached instance without touching D1 on the request path. A cold isolate reads
 * config_version once; after that, a stale cache is refreshed in the background, so a config
 * change takes effect within one recheck interval (research R3). A failed recheck keeps the
 * cached instance.
 */
export async function getAuth(
  d1: D1Database,
  config: AppConfig,
  origin: string = INTERNAL_ORIGIN,
): Promise<Auth> {
  const now = clock().now();
  const byOrigin = cacheFor(d1);
  const cached = byOrigin.get(origin);
  if (!cached || cached.generation !== generation) {
    const version = await getConfigVersion(d1);
    const auth = await buildAuth(d1, config, origin);
    byOrigin.set(origin, { auth, version, checkedAt: now, generation });
    return auth;
  }
  if (Math.abs(now - cached.checkedAt) >= CONFIG_RECHECK_MS) {
    cached.checkedAt = now;
    waitUntil(refresh(d1, config, origin, cached));
  }
  return cached.auth;
}

async function refresh(
  d1: D1Database,
  config: AppConfig,
  origin: string,
  cached: CachedAuth,
): Promise<void> {
  try {
    const version = await getConfigVersion(d1);
    if (version !== cached.version) {
      cacheFor(d1).set(origin, {
        auth: await buildAuth(d1, config, origin),
        version,
        checkedAt: clock().now(),
        generation,
      });
    }
  } catch (error) {
    console.error("config_version recheck failed; keeping the cached auth instance", String(error));
  }
}

/**
 * Makes this isolate rebuild its auth instances on next use, so a sign-in config change takes
 * effect here at once. Other isolates pick it up through config_version within 30 s (R3).
 */
export function invalidateAuth(): void {
  generation++;
}
