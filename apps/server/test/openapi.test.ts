/**
 * `pnpm openapi:check` (constitution III): the committed apps/server/openapi.json must match the
 * routes. Locally a change rewrites the file for review; in CI (`CI=true`) any drift fails.
 */
import { expect, it } from "vitest";
import { app } from "../src/index";
import { buildOpenApiDocument } from "../src/openapi/document";
import { auth } from "./support/fixtures";

it("matches the committed OpenAPI document", async () => {
  const doc = await buildOpenApiDocument(app, await auth());
  await expect(`${JSON.stringify(doc, null, 2)}\n`).toMatchFileSnapshot("../openapi.json");
});
