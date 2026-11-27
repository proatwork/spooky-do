import { describe, expect, it } from "vitest";
import { sniffImageType } from "../../src/lib/image-type";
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
