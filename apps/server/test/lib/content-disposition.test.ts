import { describe, expect, it } from "vitest";
import { contentDisposition } from "../../src/lib/content-disposition";

describe("contentDisposition (research R4)", () => {
  it("writes an ASCII fallback and the exact UTF-8 name", () => {
    expect(contentDisposition("attachment", "Raport 2026 – final.pdf")).toBe(
      "attachment; filename=\"Raport 2026 _ final.pdf\"; filename*=UTF-8''Raport%202026%20%E2%80%93%20final.pdf",
    );
  });

  it("can't be broken out of with quotes, backslashes or line breaks", () => {
    const header = contentDisposition("inline", 'a"; filename="evil.html\r\nX: y\\.png');
    expect(header).not.toMatch(/[\r\n]/);
    expect(header.startsWith('inline; filename="a_; filename=_evil.html__X: y_.png"')).toBe(true);
    expect(header).toContain(
      "filename*=UTF-8''a%22%3B%20filename%3D%22evil.html%0D%0AX%3A%20y%5C.png",
    );
  });

  it("encodes the characters RFC 5987 reserves", () => {
    expect(contentDisposition("attachment", "it's (1)*.txt")).toContain(
      "filename*=UTF-8''it%27s%20%281%29%2A.txt",
    );
  });
});
