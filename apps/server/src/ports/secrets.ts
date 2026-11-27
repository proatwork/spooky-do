/**
 * Secrets at rest (research R12): better-auth's XChaCha20-Poly1305 `symmetricEncrypt` with a
 * versioned key, so the output is `$ba$1$<hex>` and keys can rotate. The key MUST be passed as a
 * SecretConfig object; a plain string would produce an unversioned payload.
 */
import { type SecretConfig, symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";

/** Bump when SECRETS_KEY is rotated, and keep the old key in the map for decryption. */
const CURRENT_KEY_VERSION = 1;

function keyConfig(secretsKey: string): SecretConfig {
  return {
    keys: new Map([[CURRENT_KEY_VERSION, secretsKey]]),
    currentVersion: CURRENT_KEY_VERSION,
  };
}

export function encryptSecret(secretsKey: string, plaintext: string): Promise<string> {
  return symmetricEncrypt({ key: keyConfig(secretsKey), data: plaintext });
}

export function decryptSecret(secretsKey: string, payload: string): Promise<string> {
  return symmetricDecrypt({ key: keyConfig(secretsKey), data: payload });
}
