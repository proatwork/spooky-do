import { describe, expect, it } from "vitest";
import {
  attachmentContentPath,
  attachmentIdFromSrc,
  attachmentMarkdown,
  attachmentName,
  dropboxLinkName,
  isDropboxLink,
  isReaction,
  MAX_ATTACHMENT_NAME_LENGTH,
  REACTIONS,
} from "../src/attachments";

const ID = "a".repeat(32);

describe("attachmentName (spec Edge Cases)", () => {
  it("keeps an ordinary name", () => {
    expect(attachmentName("design v2.pdf")).toBe("design v2.pdf");
  });

  it("drops folders and control characters, and trims", () => {
    expect(attachmentName("C:\\Users\\ana\\report.pdf")).toBe("report.pdf");
    expect(attachmentName("../../etc/passwd")).toBe("passwd");
    expect(attachmentName("  bad\u0000name\n.txt ")).toBe("badname.txt");
  });

  it("drops invisible and direction-changing characters that could disguise an extension", () => {
    expect(attachmentName("invoice\u202Egpj.exe")).toBe("invoicegpj.exe");
    expect(attachmentName("a\u200Bb\u2066c\uFEFF.txt")).toBe("abc.txt");
  });

  it('names an empty name "file"', () => {
    expect(attachmentName("")).toBe("file");
    expect(attachmentName("   ")).toBe("file");
    expect(attachmentName("folder/")).toBe("file");
  });

  it("cuts a long name to 255 characters and keeps the extension", () => {
    const name = attachmentName(`${"x".repeat(300)}.pdf`);
    expect([...name]).toHaveLength(MAX_ATTACHMENT_NAME_LENGTH);
    expect(name.endsWith("x.pdf")).toBe(true);
  });

  it("counts characters, not UTF-16 units, and doesn't split them", () => {
    const name = attachmentName(`${"😀".repeat(300)}.png`);
    expect([...name]).toHaveLength(MAX_ATTACHMENT_NAME_LENGTH);
    expect(name.endsWith("😀.png")).toBe(true);
  });

  it("doesn't keep a long tail as if it were an extension", () => {
    const name = attachmentName(`a.${"b".repeat(300)}`);
    expect([...name]).toHaveLength(MAX_ATTACHMENT_NAME_LENGTH);
    expect(name.startsWith("a.")).toBe(true);
  });
});

describe("isDropboxLink (FR-029)", () => {
  it.each([
    "https://www.dropbox.com/s/abc123/brand.pdf?dl=0",
    "https://www.dropbox.com/scl/fi/abc/brand.pdf?rlkey=xyz&dl=0",
    "https://dropbox.com/scl/fo/abc/folder?rlkey=xyz",
    "https://www.dropbox.com/sh/abc/def",
  ])("accepts %s", (url) => {
    expect(isDropboxLink(url)).toBe(true);
  });

  it.each([
    "http://www.dropbox.com/s/abc/x.pdf",
    "https://dropbox.com.evil.example/s/abc/x.pdf",
    "https://evil.example/www.dropbox.com/s/abc",
    "https://www.dropbox.com/home",
    "https://www.dropbox.com/s/",
    "https://user:pass@www.dropbox.com/s/abc/x.pdf",
    "https://www.dropbox.com:8443/s/abc/x.pdf",
    "javascript:alert(1)",
    "not a url",
  ])("refuses %s", (url) => {
    expect(isDropboxLink(url)).toBe(false);
  });

  it("names the link after its last part", () => {
    expect(dropboxLinkName("https://www.dropbox.com/scl/fi/abc/Brand%20guide.pdf?dl=0")).toBe(
      "Brand guide.pdf",
    );
    expect(dropboxLinkName("https://www.dropbox.com/scl/fi/abc/%E0%A4%A")).toBe("file");
  });
});

describe("attachment images in text (research R5)", () => {
  it("writes and reads attachment: sources", () => {
    expect(attachmentMarkdown("shot [1].png", ID)).toBe(`![shot \\[1\\].png](attachment:${ID})`);
    expect(attachmentIdFromSrc(`attachment:${ID}`)).toBe(ID);
  });

  it("refuses anything that isn't an attachment ID", () => {
    expect(attachmentIdFromSrc("https://example.com/a.png")).toBeNull();
    expect(attachmentIdFromSrc("attachment:../x")).toBeNull();
    expect(attachmentIdFromSrc(`attachment:${ID}x`)).toBeNull();
  });

  it("builds the download path", () => {
    expect(attachmentContentPath("w1", ID)).toBe(`/api/workspaces/w1/attachments/${ID}/content`);
  });
});

describe("REACTIONS", () => {
  it("are the owner's six", () => {
    expect(REACTIONS).toEqual(["👍", "👎", "😄", "🎉", "❤️", "👀"]);
    expect(isReaction("👍")).toBe(true);
    expect(isReaction("🔥")).toBe(false);
  });
});

describe("isDropboxLink: the item's ID (US9 review)", () => {
  it("refuses a link with an empty ID", async () => {
    const { isDropboxLink } = await import("../src/attachments");
    expect(isDropboxLink("https://www.dropbox.com/s//")).toBe(false);
    expect(isDropboxLink("https://www.dropbox.com/s/abc/file.pdf")).toBe(true);
  });
});

describe("dropboxLinkName: never a piece of the link (US7 review)", () => {
  it("names a file link by its file name, and anything else plain", async () => {
    const { dropboxLinkName } = await import("../src/attachments");
    expect(dropboxLinkName("https://www.dropbox.com/scl/fi/abc/Brand%20guide.pdf?rlkey=x")).toBe(
      "Brand guide.pdf",
    );
    expect(dropboxLinkName("https://www.dropbox.com/s/abc/plan.pdf")).toBe("plan.pdf");
    expect(dropboxLinkName("https://www.dropbox.com/s/AbC123xyz")).toBe("file");
    expect(dropboxLinkName("https://www.dropbox.com/sh/id123/key456")).toBe("file");
    expect(dropboxLinkName("https://www.dropbox.com/scl/fo/id123/hash456")).toBe("file");
  });
});
