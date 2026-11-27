/**
 * Page responses (feature 002 contracts/http-api.md "Page responses", research R6): every
 * navigation reaches the Worker, which fetches the page from the static assets and writes the
 * deployment's `APP_NAME` into `<title>` and `<html data-app-name>`. That way link previews,
 * which don't run JavaScript, show the right name too. Other responses pass through unchanged.
 * No database query.
 */

const HTML_CONTENT_TYPE = /^text\/html\b/i;
/**
 * The asset server's validators describe the file, not the rewritten page: with them, a browser
 * holding a page from before an APP_NAME change would get a 304 and keep the old name. Requests
 * reach ASSETS unconditionally and rewritten pages carry no validators. `/assets/*` never comes
 * here, so hashed build files keep their caching.
 */
const CONDITIONAL_REQUEST_HEADERS = ["if-none-match", "if-modified-since"];
const VALIDATOR_HEADERS = ["etag", "last-modified"];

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
  const unconditional = new Request(request);
  for (const name of CONDITIONAL_REQUEST_HEADERS) unconditional.headers.delete(name);
  const response = await assets.fetch(unconditional);
  if (!HTML_CONTENT_TYPE.test(response.headers.get("content-type") ?? "")) return response;
  const page = new Response(response.body, response);
  for (const name of VALIDATOR_HEADERS) page.headers.delete(name);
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
