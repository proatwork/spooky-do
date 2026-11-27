/**
 * Typed bindings and startup validation (constitution VII and Platform Constraints): the Worker
 * fails fast when a required secret is missing or too short. SETUP_CODE is the one optional
 * secret; without it the setup screen explains how to set one (research R5).
 */

/** 32 random bytes, base64-encoded (`openssl rand -base64 32`), is at least 43 characters. */
export const MIN_SECRET_LENGTH = 43;
const REQUIRED_SECRETS = ["AUTH_SECRET", "SECRETS_KEY"] as const;

export interface AppConfig {
  authSecret: string;
  secretsKey: string;
  /** Undefined or empty means "no setup code set". */
  setupCode: string | undefined;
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
    authSecret: env.AUTH_SECRET as string,
    secretsKey: env.SECRETS_KEY as string,
    setupCode,
  };
}
