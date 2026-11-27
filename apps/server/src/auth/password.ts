/**
 * Password hashing (research R9). The spike measured better-auth's default scrypt at about 30 ms
 * per hash in workerd, well under the 200 ms CPU budget, so the default stays and the PBKDF2
 * fallback isn't needed. test/bench/password-hash.test.ts re-checks this in CI on every release.
 */
import { hashPassword, verifyPassword } from "better-auth/crypto";

export const passwordHasher = {
  hash: (password: string) => hashPassword(password),
  verify: ({ hash, password }: { hash: string; password: string }) =>
    verifyPassword({ hash, password }),
};
