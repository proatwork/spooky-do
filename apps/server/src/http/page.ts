/**
 * Page responses (feature 002 contracts/http-api.md "Page responses", research R6): every
 * navigation reaches the Worker, which fetches the page from the static assets and writes the
 * deployment's `APP_NAME` into `<title>` and `<html data-app-name>`. That way link previews,
 * which don't run JavaScript, show the right name too. Other responses pass through unchanged.
 * No database query.
 */

import { SHARE_PATH } from "@ppm/shared";

const HTML_CONTENT_TYPE = /^text\/html\b/i;

/**
 * Feature 014 research R7: what public-link pages and their API answers carry. Not cached, not
 * indexed, and the secret address isn't sent on as a referrer by links in a description.
 */
export const PUBLIC_PAGE_HEADERS = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "Referrer-Policy": "no-referrer",
} as const;
/**
 * The asset server's validators describe the file, not the rewritten page: with them, a browser
 * holding a page from before an APP_NAME change would get a 304 and keep the old name. Page requests
 * reach ASSETS unconditionally and rewritten pages carry no validators. `/assets/*` never comes
 * here, so hashed build files keep their caching.
 */
const CONDITIONAL_REQUEST_HEADERS = ["if-none-match", "if-modified-since"];
const VALIDATOR_HEADERS = ["etag", "last-modified"];

/** A browser asking for a page, as opposed to a static file such as the favicon. */
function isPageRequest(request: Request): boolean {
  return (
    request.headers.get("sec-fetch-dest") === "document" ||
    (request.headers.get("accept") ?? "").includes("text/html")
  );
}

/**
 * `setAttribute` escapes only `"` (spike, research R6), so `&`, `<` and `>` are escaped here.
 * `setInnerContent` escapes text itself.
 */
function escapeAttribute(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

export async function servePage(
  request: Request,
  assets: Fetcher,
  appName: string,
): Promise<Response> {
  let forwarded = request;
  if (isPageRequest(request)) {
    forwarded = new Request(request);
    for (const name of CONDITIONAL_REQUEST_HEADERS) forwarded.headers.delete(name);
  }
  const response = await assets.fetch(forwarded);
  if (!HTML_CONTENT_TYPE.test(response.headers.get("content-type") ?? "")) return response;
  const page = new Response(response.body, response);
  for (const name of VALIDATOR_HEADERS) page.headers.delete(name);
  if (new URL(request.url).pathname.startsWith(SHARE_PATH)) {
    for (const [name, value] of Object.entries(PUBLIC_PAGE_HEADERS)) page.headers.set(name, value);
  }
  return new HTMLRewriter()
    .on("html", {
      element(element) {
        element.setAttribute("data-app-name", escapeAttribute(appName));
      },
    })
    .on("title", {
      element(element) {
        element.setInnerContent(appName);
      },
    })
    .transform(page);
}
