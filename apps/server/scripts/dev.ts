/**
 * `pnpm dev`: `wrangler dev`, plus the optional SETUP_CODE and APP_NAME from .dev.vars.
 *
 * Wrangler loads only the secrets listed in wrangler.jsonc `secrets.required` from .dev.vars, and
 * SETUP_CODE is deliberately not required (research R5), so it would be dropped. This passes it as
 * a `--var` instead; Wrangler shows its value as "(hidden)". APP_NAME (feature 002) is passed the
 * same way, so a local rename doesn't need an edit to wrangler.jsonc.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const DEV_VARS_FILE = ".dev.vars";
const OPTIONAL_VARS = ["SETUP_CODE", "APP_NAME"] as const;

const devVars = existsSync(DEV_VARS_FILE) ? parseEnv(readFileSync(DEV_VARS_FILE, "utf8")) : {};
const varArgs = OPTIONAL_VARS.flatMap((name) => {
  const value = devVars[name];
  return value ? ["--var", `${name}:${value}`] : [];
});

const child = spawn("wrangler", ["dev", ...varArgs, ...process.argv.slice(2)], {
  stdio: "inherit",
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
