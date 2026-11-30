/**
 * `pnpm dev`: `wrangler dev`, plus the optional SETUP_CODE and APP_NAME from .dev.vars.
 *
 * Wrangler loads only the secrets listed in wrangler.jsonc `secrets.required` from .dev.vars, and
 * SETUP_CODE is deliberately not required (research R5), so it would be dropped. This passes it as
 * a `--var` instead; Wrangler shows its value as "(hidden)". APP_NAME (feature 002) is passed the
 * same way, so a local rename doesn't need an edit to wrangler.jsonc.
 *
 * Feature 011 research R1: the plugin Workers run in the same `wrangler dev` (one `-c` per config,
 * the core's first), so the core's service bindings reach them locally.
 */
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

const DEV_VARS_FILE = ".dev.vars";
const OPTIONAL_VARS = ["SETUP_CODE", "APP_NAME"] as const;
/** Every plugin the core binds; keep in step with `services` in wrangler.jsonc. */
const PLUGIN_CONFIGS = [
  "../../plugins/sample/wrangler.jsonc",
  "../../plugins/webhooks/wrangler.jsonc",
];
const configArgs = ["wrangler.jsonc", ...PLUGIN_CONFIGS].flatMap((config) => ["-c", config]);

const devVars = existsSync(DEV_VARS_FILE) ? parseEnv(readFileSync(DEV_VARS_FILE, "utf8")) : {};
const varArgs = OPTIONAL_VARS.flatMap((name) => {
  const value = devVars[name];
  return value ? ["--var", `${name}:${value}`] : [];
});

const child = spawn("wrangler", ["dev", ...configArgs, ...varArgs, ...process.argv.slice(2)], {
  stdio: "inherit",
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
