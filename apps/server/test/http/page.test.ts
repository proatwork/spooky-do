/**
 * Page responses (feature 002 contracts/http-api.md "Page responses", FR-008a): the Worker writes
 * `APP_NAME` into the SPA's HTML and passes everything else through, with no database query.
 * The ASSETS binding is faked: CI runs these tests without building the web app.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { callWith, req } from "../support/fixtures";
import { countingD1, expectBudget } from "../support/query-budget";

const INDEX_HTML =
  '<!doctype html><html lang="en"><head><title></title></head><body><div id="root"></div></body></html>';
const SCRIPT = new Uint8Array([0x63, 0x6f, 0x6e, 0x73, 0x6f, 0x6c, 0x65, 0x00, 0xff]);

/** Mimics the asset server's single-page fallback: unknown paths get index.html. */
function fakeAssets() {
  const seen: string[] = [];
  const conditional: string[] = [];
  const fetcher = {
    fetch: async (input: RequestInfo | URL) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      seen.push(url.pathname);
      if (input instanceof Request) {
        for (const h of ["if-none-match", "if-modified-since"]) {
          if (input.headers.has(h)) conditional.push(h);
        }
      }
      if (url.pathname === "/robots.txt") {
        return new Response(SCRIPT, { headers: { "content-type": "text/plain" } });
      }
      return new Response(INDEX_HTML, {
        headers: {
          "content-type": "text/html; charset=utf-8",
          etag: '"abc"',
          "last-modified": "Wed, 25 Nov 2026 10:00:00 GMT",
          "cache-control": "public, max-age=0, must-revalidate",
        },
      });
    },
  } as unknown as Fetcher;
  return { fetcher, seen, conditional };
}

async function page(path: string, appName?: string) {
  const assets = fakeAssets();
  const res = await callWith(req(path), {
    ASSETS: assets.fetcher,
    ...(appName === undefined ? {} : { APP_NAME: appName }),
  });
  return { res, seen: assets.seen };
}

describe("page responses", () => {
  it("writes APP_NAME into the title and data-app-name", async () => {
    const { res } = await page("/", "Acme Projects");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<title>Acme Projects</title>");
    expect(html).toContain('<html lang="en" data-app-name="Acme Projects">');
  });

  it("uses the deployment's configured name by default", async () => {
    const { res } = await page("/sign-in");
    const html = await res.text();
    expect(html).toContain(`<title>${env.APP_NAME}</title>`);
    expect(html).toContain(`data-app-name="${env.APP_NAME}"`);
  });

  it("escapes HTML special characters", async () => {
    const { res } = await page("/", `Tom & Jerry's "<b>" Co`);
    const html = await res.text();
    expect(html).toContain(`<title>Tom &amp; Jerry's "&lt;b&gt;" Co</title>`);
    expect(html).toContain('data-app-name="Tom &amp; Jerry\'s &quot;&lt;b&gt;&quot; Co"');
    expect(html).not.toContain("<b>");
  });

  it("marks public-link pages no-store, noindex and no-referrer (feature 014 R7)", async () => {
    const { res } = await page("/share/abc/t/ONB-1", "Acme");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    expect(await res.text()).toContain("<title>Acme</title>");
    const other = (await page("/workspace/x", "Acme")).res;
    expect(other.headers.get("x-robots-tag")).toBeNull();
  });

  it("gives a deep link the single-page app, rewritten, keeping its caching policy", async () => {
    const { res, seen } = await page("/workspace/x/members", "Acme");
    expect(seen).toEqual(["/workspace/x/members"]);
    expect(res.headers.get("content-type")).toMatch(/^text\/html/);
    expect(res.headers.get("cache-control")).toBe("public, max-age=0, must-revalidate");
    expect(await res.text()).toContain("<title>Acme</title>");
  });

  it("never lets a cached page keep an old name behind a 304", async () => {
    const assets = fakeAssets();
    const res = await callWith(
      req("/", {
        headers: { accept: "text/html", "if-none-match": '"abc"', "if-modified-since": "x" },
      }),
      { ASSETS: assets.fetcher, APP_NAME: "Renamed" },
    );
    expect(assets.conditional).toEqual([]);
    expect(res.status).toBe(200);
    expect(res.headers.get("etag")).toBeNull();
    expect(res.headers.get("last-modified")).toBeNull();
    expect(await res.text()).toContain("<title>Renamed</title>");
  });

  it("keeps conditional requests for static files, so they can still get a 304", async () => {
    const assets = fakeAssets();
    await callWith(req("/robots.txt", { headers: { "if-none-match": '"abc"' } }), {
      ASSETS: assets.fetcher,
    });
    expect(assets.conditional).toEqual(["if-none-match"]);
  });

  it("passes other responses through byte for byte", async () => {
    const { res } = await page("/robots.txt", "Acme");
    expect(res.headers.get("content-type")).toBe("text/plain");
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(SCRIPT);
  });

  it("leaves /api and /ws to their own routes", async () => {
    const api = await page("/api/nope");
    expect(api.res.status).toBe(404);
    expect(api.seen).toEqual([]);
    const ws = await page("/ws/nope");
    expect(ws.res.status).toBe(404);
    expect(ws.seen).toEqual([]);
  });

  it("makes no D1 queries", async () => {
    const counter = countingD1(env.DB);
    await expectBudget(counter, 0, async () => {
      const res = await callWith(req("/workspace/x"), {
        ASSETS: fakeAssets().fetcher,
        DB: counter.db,
      });
      await res.text();
    });
  });
});
