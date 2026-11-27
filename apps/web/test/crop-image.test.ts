import { describe, expect, it, vi } from "vitest";
import {
  AVATAR_OUTPUT_QUALITY,
  AVATAR_OUTPUT_SIZE,
  AVATAR_OUTPUT_TYPE,
  centeredSquare,
  createSurface,
  cropDrawArgs,
} from "../src/lib/crop-image";

describe("centeredSquare", () => {
  it("takes the largest centered square", () => {
    expect(centeredSquare({ width: 400, height: 200 })).toEqual({
      x: 100,
      y: 0,
      width: 200,
      height: 200,
    });
    expect(centeredSquare({ width: 201, height: 300 })).toEqual({
      x: 0,
      y: 49,
      width: 201,
      height: 201,
    });
  });
});

describe("cropDrawArgs", () => {
  const image = { width: 1000, height: 800 };

  it("keeps a crop that fits and is smaller than the output size", () => {
    expect(cropDrawArgs({ x: 10, y: 20, width: 300, height: 300 }, image)).toEqual({
      sx: 10,
      sy: 20,
      sw: 300,
      sh: 300,
      size: 300,
    });
  });

  it("scales large crops down to the output size", () => {
    const args = cropDrawArgs({ x: 0, y: 0, width: 800, height: 800 }, image);
    expect(args).toMatchObject({ sw: 800, sh: 800, size: AVATAR_OUTPUT_SIZE });
  });

  it("rounds fractional pixels", () => {
    expect(cropDrawArgs({ x: 10.4, y: 20.6, width: 99.5, height: 99.5 }, image)).toEqual({
      sx: 10,
      sy: 21,
      sw: 100,
      sh: 100,
      size: 100,
    });
  });

  it("clamps the crop inside the image and keeps it square", () => {
    expect(cropDrawArgs({ x: -5, y: 700, width: 300, height: 300 }, image)).toEqual({
      sx: 0,
      sy: 700,
      sw: 100,
      sh: 100,
      size: 100,
    });
  });

  it("never goes below one pixel", () => {
    expect(
      cropDrawArgs({ x: 5000, y: 5000, width: 0, height: 0 }, { width: 1, height: 1 }),
    ).toEqual({ sx: 0, sy: 0, sw: 1, sh: 1, size: 1 });
  });

  it("squares a non-square area on its shorter side", () => {
    expect(cropDrawArgs({ x: 0, y: 0, width: 300, height: 200 }, image)).toEqual({
      sx: 0,
      sy: 0,
      sw: 200,
      sh: 200,
      size: 200,
    });
    expect(cropDrawArgs({ x: 0, y: 0, width: 150, height: 250 }, image)).toMatchObject({
      sw: 150,
      sh: 150,
    });
  });

  it("uses the centered square when no crop was reported", () => {
    expect(cropDrawArgs(null, { width: 300, height: 100 })).toEqual({
      sx: 100,
      sy: 0,
      sw: 100,
      sh: 100,
      size: 100,
    });
  });

  it("honors a custom maximum size", () => {
    expect(cropDrawArgs(null, { width: 300, height: 300 }, 64).size).toBe(64);
  });
});

describe("createSurface", () => {
  const context = { drawImage: vi.fn() };
  const blob = new Blob(["x"], { type: "image/png" });

  it("prefers OffscreenCanvas and encodes with the avatar settings", async () => {
    const convertToBlob = vi.fn(async () => blob);
    const created: number[][] = [];
    class FakeOffscreenCanvas {
      constructor(width: number, height: number) {
        created.push([width, height]);
      }
      getContext() {
        return context;
      }
      convertToBlob = convertToBlob;
    }
    const createElement = vi.fn();
    const surface = createSurface(128, {
      OffscreenCanvas: FakeOffscreenCanvas as unknown as typeof OffscreenCanvas,
      document: { createElement } as unknown as Document,
    });

    expect(created).toEqual([[128, 128]]);
    expect(surface.context).toBe(context);
    await expect(surface.toBlob()).resolves.toBe(blob);
    expect(convertToBlob).toHaveBeenCalledWith({
      type: AVATAR_OUTPUT_TYPE,
      quality: AVATAR_OUTPUT_QUALITY,
    });
    expect(createElement).not.toHaveBeenCalled();
  });

  it("falls back to a <canvas> element without OffscreenCanvas", async () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
      toBlob: vi.fn((done: (b: Blob | null) => void) => done(blob)),
    };
    const createElement = vi.fn(() => canvas);
    const surface = createSurface(64, {
      OffscreenCanvas: undefined,
      document: { createElement } as unknown as Document,
    });

    expect(createElement).toHaveBeenCalledWith("canvas");
    expect(canvas).toMatchObject({ width: 64, height: 64 });
    await expect(surface.toBlob()).resolves.toBe(blob);
    expect(canvas.toBlob).toHaveBeenCalledWith(
      expect.any(Function),
      AVATAR_OUTPUT_TYPE,
      AVATAR_OUTPUT_QUALITY,
    );
  });

  it("rejects when the canvas can't export", async () => {
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => context,
      toBlob: (done: (b: Blob | null) => void) => done(null),
    };
    const surface = createSurface(64, {
      document: { createElement: () => canvas } as unknown as Document,
    });
    await expect(surface.toBlob()).rejects.toThrow();
  });

  it("uses a <canvas> when OffscreenCanvas has no 2D context", () => {
    class NoContextOffscreenCanvas {
      getContext() {
        return null;
      }
    }
    const canvas = { width: 0, height: 0, getContext: () => context, toBlob: vi.fn() };
    const surface = createSurface(32, {
      OffscreenCanvas: NoContextOffscreenCanvas as unknown as typeof OffscreenCanvas,
      document: { createElement: () => canvas } as unknown as Document,
    });
    expect(surface.context).toBe(context);
  });

  it("throws when no canvas or 2D context is available", () => {
    expect(() => createSurface(8, {})).toThrow();
    const canvas = { width: 0, height: 0, getContext: () => null };
    expect(() =>
      createSurface(8, { document: { createElement: () => canvas } as unknown as Document }),
    ).toThrow();
  });
});
