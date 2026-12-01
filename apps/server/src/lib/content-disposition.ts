/**
 * `Content-Disposition` for downloads (feature 008 research R4, RFC 6266 and RFC 5987): an ASCII
 * fallback name for old clients, and the exact name as UTF-8 in `filename*`.
 */
const RFC5987_EXTRA = /['()*]/g;

export function contentDisposition(type: "inline" | "attachment", name: string): string {
  // Anything outside printable ASCII, and the characters that would end or escape the quotes.
  const fallback = name.replace(/[^\x20-\x7e]|["\\%]/g, "_");
  const encoded = encodeURIComponent(name).replace(
    RFC5987_EXTRA,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
