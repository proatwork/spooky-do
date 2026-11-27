/**
 * Exports the square area chosen in AvatarCropper as an image Blob (FR-008b, spec Assumptions:
 * avatars are cropped square). The geometry is pure so it can be tested without a canvas; only
 * `cropImageToBlob` touches browser APIs.
 */
import type { Area } from "react-easy-crop";

/** The largest avatar edge we upload. Bigger crops are scaled down, smaller ones kept as-is. */
export const AVATAR_OUTPUT_SIZE = 512;
/** Requested encoding. Browsers that can't encode WebP fall back to PNG, so read `blob.type`. */
export const AVATAR_OUTPUT_TYPE = "image/webp";
export const AVATAR_OUTPUT_QUALITY = 0.9;

export interface Size {
  width: number;
  height: number;
}

/** Arguments for `drawImage(source, sx, sy, sw, sh, 0, 0, size, size)`. */
export interface DrawArgs {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  size: number;
}

/** The largest centered square, used when no crop area was reported yet. */
export function centeredSquare(image: Size): Area {
  const edge = Math.min(image.width, image.height);
  return {
    x: Math.floor((image.width - edge) / 2),
    y: Math.floor((image.height - edge) / 2),
    width: edge,
    height: edge,
  };
}

/**
 * Turns a crop area in image pixels into whole-pixel draw arguments: a square kept inside the
 * image, never smaller than one pixel, and scaled down to at most `maxSize`.
 */
export function cropDrawArgs(
  area: Area | null,
  image: Size,
  maxSize: number = AVATAR_OUTPUT_SIZE,
): DrawArgs {
  const a = area ?? centeredSquare(image);
  const imageW = Math.max(1, Math.round(image.width));
  const imageH = Math.max(1, Math.round(image.height));
  const sx = Math.min(Math.max(0, Math.round(a.x)), imageW - 1);
  const sy = Math.min(Math.max(0, Math.round(a.y)), imageH - 1);
  const edge = Math.max(
    1,
    Math.min(Math.round(a.width), Math.round(a.height), imageW - sx, imageH - sy),
  );
  return { sx, sy, sw: edge, sh: edge, size: Math.max(1, Math.min(maxSize, edge)) };
}

type Canvas2D = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

interface DrawSurface {
  context: Canvas2D;
  toBlob: () => Promise<Blob>;
}

interface CanvasEnv {
  OffscreenCanvas?: typeof OffscreenCanvas | undefined;
  document?: Pick<Document, "createElement"> | undefined;
}

/** An OffscreenCanvas when the browser has one, otherwise a detached `<canvas>`. */
export function createSurface(size: number, env: CanvasEnv = globalThis): DrawSurface {
  const encode = { type: AVATAR_OUTPUT_TYPE, quality: AVATAR_OUTPUT_QUALITY };
  if (env.OffscreenCanvas) {
    const canvas = new env.OffscreenCanvas(size, size);
    const context = canvas.getContext("2d");
    // Some browsers expose OffscreenCanvas without 2D support; use a <canvas> there.
    if (context) return { context, toBlob: () => canvas.convertToBlob(encode) };
  }
  if (!env.document) throw new Error("No canvas available");
  const canvas = env.document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("No 2D canvas context");
  return {
    context,
    toBlob: () =>
      new Promise((resolve, reject) =>
        canvas.toBlob(
          (blob) => (blob ? resolve(blob) : reject(new Error("Canvas export failed"))),
          encode.type,
          encode.quality,
        ),
      ),
  };
}

/** Crops `file` to `area` (image pixels, or the centered square when null) and encodes it. */
export async function cropImageToBlob(file: Blob, area: Area | null): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const { sx, sy, sw, sh, size } = cropDrawArgs(area, bitmap);
    const surface = createSurface(size);
    surface.context.imageSmoothingQuality = "high";
    surface.context.drawImage(bitmap, sx, sy, sw, sh, 0, 0, size, size);
    return await surface.toBlob();
  } finally {
    bitmap.close();
  }
}
