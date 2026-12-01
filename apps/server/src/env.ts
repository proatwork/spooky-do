/**
 * Typed bindings and startup validation (constitution VII and Platform Constraints): the Worker
 * fails fast when a required secret is missing or too short. SETUP_CODE is the one optional
 * secret; without it the setup screen explains how to set one (research R5). `APP_NAME` is a plain
 * variable, not a secret (feature 002 research R6).
 */
import { DEFAULT_APP_NAME } from "@ppm/shared";

export { DEFAULT_APP_NAME };

/** 32 random bytes, base64-encoded (`openssl rand -base64 32`), is at least 43 characters. */
export const MIN_SECRET_LENGTH = 43;
const REQUIRED_SECRETS = ["AUTH_SECRET", "SECRETS_KEY"] as const;

/** Feature 002 data-model.md `APP_NAME`: 1–40 characters after trimming. */
export const MAX_APP_NAME_LENGTH = 40;

export interface AppConfig {
  authSecret: string;
  secretsKey: string;
  /** Undefined or empty means "no setup code set". */
  setupCode: string | undefined;
  /** The product name shown in the UI and the browser tab (feature 002 FR-008a). */
  appName: string;
}

export class ConfigError extends Error {}

export function readConfig(env: Record<string, unknown>): AppConfig {
  for (const name of REQUIRED_SECRETS) {
    const value = env[name];
    if (typeof value !== "string" || value.length === 0) {
      throw new ConfigError(
        `Missing required secret ${name}. Set it with \`wrangler secret put ${name}\`.`,
      );
    }
    if (value.length < MIN_SECRET_LENGTH) {
      throw new ConfigError(
        `Secret ${name} must be at least 32 random bytes (${MIN_SECRET_LENGTH}+ base64 characters, e.g. from "openssl rand -base64 32").`,
      );
    }
  }
  const setupCode =
    typeof env.SETUP_CODE === "string" && env.SETUP_CODE.length > 0 ? env.SETUP_CODE : undefined;
  return {
    appName: readAppName(env.APP_NAME),
    authSecret: env.AUTH_SECRET as string,
    secretsKey: env.SECRETS_KEY as string,
    setupCode,
  };
}

/**
 * Feature 008 T001: R2 buckets the Worker can't run without. Checked once at startup, apart from
 * `readConfig`, which runs on every request with only the secrets and vars.
 */
export const REQUIRED_BUCKETS = ["ATTACHMENTS"] as const;

export function checkBindings(env: Record<string, unknown>): void {
  for (const name of REQUIRED_BUCKETS) {
    const bucket = env[name] as { put?: unknown; get?: unknown } | undefined;
    if (typeof bucket?.put !== "function" || typeof bucket.get !== "function") {
      throw new ConfigError(
        `Missing required R2 bucket binding ${name}. Add it under "r2_buckets" in wrangler.jsonc.`,
      );
    }
  }
}

function readAppName(value: unknown): string {
  if (value === undefined) return DEFAULT_APP_NAME;
  const name = typeof value === "string" ? value.trim() : "";
  if (name.length === 0 || name.length > MAX_APP_NAME_LENGTH) {
    throw new ConfigError(
      `APP_NAME must be 1 to ${MAX_APP_NAME_LENGTH} characters. Set it under "vars" in wrangler.jsonc, or remove it to use "${DEFAULT_APP_NAME}".`,
    );
  }
  return name;
}
