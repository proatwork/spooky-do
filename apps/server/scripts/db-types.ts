/**
 * `pnpm db:types [--verify]`: regenerate src/db/types.ts from the locally migrated D1 file with
 * kysely-codegen (research R16). Run `pnpm db:migrate:local` first. Never hand-edit the output.
 */
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";

const D1_STATE_DIR = ".wrangler/state/v3/d1/miniflare-D1DatabaseObject";

const file = readdirSync(D1_STATE_DIR).find(
  (f) => f.endsWith(".sqlite") && f !== "metadata.sqlite",
);
if (!file) {
  console.error(`No local D1 database in ${D1_STATE_DIR}. Run \`pnpm db:migrate:local\` first.`);
  process.exit(1);
}

execFileSync(
  "kysely-codegen",
  [
    "--config-file",
    ".kysely-codegenrc.json",
    "--url",
    join(D1_STATE_DIR, file),
    ...process.argv.slice(2),
  ],
  { stdio: "inherit" },
);
