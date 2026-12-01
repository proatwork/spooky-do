/**
 * Feature 013 (MCP server): shared rules for AI clients. Shown names are self-declared at
 * registration (research R10), so they are cleaned before anyone sees them.
 */
import { stripInvisible } from "./text";

/** Longest client name shown on the consent page and in Connected apps. */
export const MAX_MCP_CLIENT_NAME_LENGTH = 40;
/** Shown when a client registered without a usable name. */
export const UNNAMED_MCP_CLIENT = "AI client";

/** A client's name as shown: cleaned, trimmed, cut to the limit. */
export function mcpClientName(raw: string | null | undefined): string {
  const chars = [...stripInvisible(raw ?? "").trim()];
  if (chars.length === 0) return UNNAMED_MCP_CLIENT;
  return chars.slice(0, MAX_MCP_CLIENT_NAME_LENGTH).join("").trim();
}

/** The host a client returns people to, shown next to its self-declared name. */
export function redirectHost(uri: string): string {
  try {
    return new URL(uri).host;
  } catch {
    return uri;
  }
}
