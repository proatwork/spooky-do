/**
 * Magic-byte allowlist for avatars (research R11). Only three formats are accepted, so this is
 * smaller than a general file-type library. The stored Content-Type always comes from here,
 * never from the client.
 */
export type ImageType = "image/png" | "image/jpeg" | "image/webp";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const RIFF = [0x52, 0x49, 0x46, 0x46];
const WEBP = [0x57, 0x45, 0x42, 0x50];
const WEBP_OFFSET = 8;
/** The smallest prefix we need to read to decide. */
const MIN_HEADER = WEBP_OFFSET + WEBP.length;

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((b, i) => bytes[offset + i] === b);
}

const GIF87 = [0x47, 0x49, 0x46, 0x38, 0x37, 0x61];
const GIF89 = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61];

/** Bytes to read from a file to decide its preview type (feature 008 research R16). */
export const SNIFF_BYTES = MIN_HEADER;

/** Types an attachment previews as: the avatar types plus GIF (feature 008 FR-004). */
export type PreviewImageType = ImageType | "image/gif";

export function sniffPreviewType(data: ArrayBuffer | Uint8Array): PreviewImageType | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length >= GIF87.length && (startsWith(bytes, GIF87) || startsWith(bytes, GIF89))) {
    return "image/gif";
  }
  return sniffImageType(bytes);
}

export function sniffImageType(data: ArrayBuffer | Uint8Array): ImageType | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length < JPEG.length) return null;
  if (bytes.length >= PNG.length && startsWith(bytes, PNG)) return "image/png";
  if (startsWith(bytes, JPEG)) return "image/jpeg";
  if (
    bytes.length >= MIN_HEADER &&
    startsWith(bytes, RIFF) &&
    startsWith(bytes, WEBP, WEBP_OFFSET)
  ) {
    return "image/webp";
  }
  return null;
}
