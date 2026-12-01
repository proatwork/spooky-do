import { describe, expect, it } from "vitest";
import { sniffImageType, sniffPreviewType } from "../../src/lib/image-type";
import { ascii, bytes, JPEG_BYTES, PNG_BYTES, WEBP_BYTES } from "../support/images";

describe("sniffImageType (R11)", () => {
  it("accepts PNG, JPEG and WebP", () => {
    expect(sniffImageType(PNG_BYTES)).toBe("image/png");
    expect(sniffImageType(JPEG_BYTES)).toBe("image/jpeg");
    expect(sniffImageType(WEBP_BYTES)).toBe("image/webp");
  });
  it("rejects GIF, SVG and other formats", () => {
    expect(sniffImageType(bytes(...ascii("GIF89a")))).toBeNull();
    expect(sniffImageType(bytes(...ascii("<svg xmlns")))).toBeNull();
    expect(sniffImageType(bytes(...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WAVE")))).toBeNull();
  });
  it("rejects truncated files", () => {
    expect(sniffImageType(bytes(0x89, 0x50, 0x4e))).toBeNull();
    expect(sniffImageType(bytes(0xff, 0xd8))).toBeNull();
    expect(sniffImageType(bytes(...ascii("RIFF"), 0, 0))).toBeNull();
    expect(sniffImageType(new Uint8Array())).toBeNull();
  });
});

describe("sniffPreviewType (feature 008 FR-004)", () => {
  it("adds GIF to the avatar types", () => {
    expect(sniffPreviewType(bytes(...ascii("GIF89a"), 1, 0))).toBe("image/gif");
    expect(sniffPreviewType(bytes(...ascii("GIF87a"), 1, 0))).toBe("image/gif");
    expect(sniffPreviewType(PNG_BYTES)).toBe("image/png");
    expect(sniffPreviewType(WEBP_BYTES)).toBe("image/webp");
  });
  it("gives no preview to SVG, HTML or a name that only claims to be an image", () => {
    expect(sniffPreviewType(bytes(...ascii("<svg xmlns")))).toBeNull();
    expect(sniffPreviewType(bytes(...ascii("<!doctype html>")))).toBeNull();
    expect(sniffPreviewType(bytes(...ascii("GIF8")))).toBeNull();
  });
});
