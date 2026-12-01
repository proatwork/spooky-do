/**
 * Node-safe better-auth config, used only by `pnpm auth:generate` to produce the auth tables'
 * SQL (research R16). The runtime instance lives in src/auth/instance.ts and must stay in sync:
 * both build their plugins and schema from src/auth/options.ts. The in-memory SQLite database
 * only lets the CLI compute a full CREATE TABLE schema; nothing is written anywhere.
 */
import { betterAuth } from "better-auth";
import Database from "better-sqlite3";
import {
  adminPlugin,
  jwtPlugin,
  oauthProviderPlugin,
  organizationPlugin,
  schemaOptions,
} from "./src/auth/options";

export const auth = betterAuth({
  ...schemaOptions,
  baseURL: "http://localhost",
  database: new Database(":memory:"),
  plugins: [organizationPlugin(), adminPlugin(), jwtPlugin(), oauthProviderPlugin()],
});
