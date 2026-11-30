/**
 * Plugin settings (feature 011 FR-004, research R9): validated against the manifest's fields;
 * secret fields are encrypted with the secrets port and never returned, only `{ set }`. Stored
 * as JSON on the installation; deliveries carry the decrypted values.
 */
import type { PluginManifest } from "@ppm/plugin-kit";
import { AppError } from "../http/errors";
import { decryptSecret, encryptSecret } from "../ports/secrets";

export type SettingValue = string | boolean;
/** What an admin sends: a value per field; null clears an optional field. */
export type SettingsInput = Record<string, SettingValue | null>;
/** As stored: secrets as `$ba$` payloads. */
export type StoredSettings = Record<string, SettingValue>;
/** As shown to admins: secrets as `{ set }`. */
export type PublicSettings = Record<string, SettingValue | { set: boolean }>;

/** The longest value a text, url or secret field takes. */
export const SETTING_MAX_LENGTH = 2000;
const URL_PROTOCOLS = new Set(["http:", "https:"]);
/** What the secrets port's payloads start with (ports/secrets.ts). */
const ENCRYPTED_PREFIX = "$ba$";

type Field = PluginManifest["settings"][number];

function invalid(key: string, message: string): AppError {
  return new AppError("VALIDATION_FAILED", { issues: [{ path: `settings.${key}`, message }] });
}

function checkValue(field: Field, value: SettingValue): void {
  if (field.type === "boolean") {
    if (typeof value !== "boolean") throw invalid(field.key, "boolean expected");
    return;
  }
  if (typeof value !== "string") throw invalid(field.key, "text expected");
  if (value.length > SETTING_MAX_LENGTH) throw invalid(field.key, "too long");
  if (field.type === "url") {
    let protocol: string;
    try {
      protocol = new URL(value).protocol;
    } catch {
      throw invalid(field.key, "url expected");
    }
    if (!URL_PROTOCOLS.has(protocol)) throw invalid(field.key, "url expected");
  }
  if (field.type === "select" && !(field.options ?? []).includes(value)) {
    throw invalid(field.key, "not one of the options");
  }
}

const isEmpty = (v: SettingValue | null | undefined) => v === null || v === undefined || v === "";

/**
 * The settings to store after applying `input` to `current` (empty on install). Keys left out
 * keep their value, so a secret stays set unless a new value is entered. Unknown keys and
 * missing required fields are refused.
 */
export async function applySettings(
  manifest: PluginManifest,
  current: StoredSettings,
  input: SettingsInput,
  secretsKey: string,
): Promise<StoredSettings> {
  const fields = new Map(manifest.settings.map((f) => [f.key, f]));
  for (const key of Object.keys(input)) {
    if (!fields.has(key)) throw invalid(key, "unknown setting");
  }
  const next: StoredSettings = {};
  for (const field of manifest.settings) {
    const given = Object.hasOwn(input, field.key) ? input[field.key] : undefined;
    if (given === undefined) {
      const kept = current[field.key];
      if (kept !== undefined) next[field.key] = kept;
    } else if (!isEmpty(given)) {
      checkValue(field, given as SettingValue);
      next[field.key] =
        field.type === "secret" ? await encryptSecret(secretsKey, given as string) : given;
    }
    if (field.required && isEmpty(next[field.key])) throw invalid(field.key, "required");
  }
  return next;
}

/** Settings as an admin sees them: secrets only say whether they're set. */
export function publicSettings(manifest: PluginManifest | undefined, stored: StoredSettings) {
  const secret = new Set(
    (manifest?.settings ?? []).filter((f) => f.type === "secret").map((f) => f.key),
  );
  const out: PublicSettings = {};
  for (const [key, value] of Object.entries(stored)) {
    // Without a manifest (the plugin left the registry), anything encrypted is still a secret.
    const encrypted = typeof value === "string" && value.startsWith(ENCRYPTED_PREFIX);
    out[key] = secret.has(key) || encrypted ? { set: true } : value;
  }
  for (const key of secret) if (!(key in out)) out[key] = { set: false };
  return out;
}

/** Settings as a delivery carries them, secrets decrypted (research R9). */
export async function decryptedSettings(
  manifest: PluginManifest,
  stored: StoredSettings,
  secretsKey: string,
): Promise<StoredSettings> {
  const out: StoredSettings = {};
  for (const field of manifest.settings) {
    const value = stored[field.key];
    if (value === undefined) continue;
    out[field.key] =
      field.type === "secret" && typeof value === "string"
        ? await decryptSecret(secretsKey, value)
        : value;
  }
  return out;
}
