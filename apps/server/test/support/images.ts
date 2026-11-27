/** Minimal valid headers for the three accepted avatar formats. */
export const bytes = (...b: number[]) => new Uint8Array(b);
export const ascii = (s: string) => Array.from(s, (ch) => ch.charCodeAt(0));

export const PNG_BYTES = bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13);
export const JPEG_BYTES = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 16);
export const WEBP_BYTES = bytes(...ascii("RIFF"), 0, 0, 0, 0, ...ascii("WEBPVP8 "));
