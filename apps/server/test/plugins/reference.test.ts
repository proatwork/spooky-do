/**
 * `pnpm plugins:docs` (feature 011 FR-016, SC-004): the committed plugin reference and its JSON
 * Schemas must match the code. Locally a change rewrites the files for review (`-u`); in CI
 * (`CI=true`) any drift fails, like openapi.json.
 */
import { describe, expect, it } from "vitest";
import { EXTENSION_POINTS, referenceSchemas, renderReference } from "../../src/plugins/reference";

const DOCS = "../../../../docs/plugins";

describe("the plugin reference", () => {
  it("matches docs/plugins/REFERENCE.md", async () => {
    await expect(`${renderReference()}\n`).toMatchFileSnapshot(`${DOCS}/REFERENCE.md`);
  });

  it("matches docs/plugins/schemas", async () => {
    for (const [file, schema] of Object.entries(referenceSchemas())) {
      await expect(`${JSON.stringify(schema, null, 2)}\n`).toMatchFileSnapshot(
        `${DOCS}/schemas/${file}`,
      );
    }
  });

  it("lists every extension point, every catalog event and every scope", () => {
    const md = renderReference();
    expect(EXTENSION_POINTS).toHaveLength(8);
    for (const p of EXTENSION_POINTS) expect(md).toContain(`| ${p.n} | ${p.name} |`);
    expect(md).toContain("### task.completed");
    expect(md).toContain("### workflow.updated");
    expect(md).toContain("| `storage` |");
  });
});
