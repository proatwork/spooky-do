/**
 * IDs for our own tables (research R18): 32 base62 characters, about 190 bits. better-auth's
 * tables use its default generator, which has the same shape. Never UUIDs: invitation link
 * tokens need at least 128 bits (data-model.md `invitation.id`).
 */
import { generateRandomString } from "better-auth/crypto";

export const ID_LENGTH = 32;

export function newId(): string {
  return generateRandomString(ID_LENGTH, "a-z", "A-Z", "0-9");
}
