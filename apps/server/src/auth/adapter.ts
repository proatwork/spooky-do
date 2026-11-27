/**
 * The single file that hands D1 to better-auth (plan.md Complexity Tracking, constitution VI
 * exemption). better-auth detects a D1 binding, loads its own bundled D1 dialect for Kysely and
 * turns transactions off (research R2). Its adapter reads and writes `member` and `invitation`
 * outside WorkspaceScope; our routes check WorkspaceScope before calling any plugin endpoint.
 */
export function authDatabase(d1: D1Database): D1Database {
  return d1;
}
