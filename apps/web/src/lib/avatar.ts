/** Avatar upload (contracts/http-api.md `PUT /me/avatar`, `DELETE /me/avatar`). */
import type { Area } from "react-easy-crop";
import { unwrap } from "./api";
import { cropImageToBlob } from "./crop-image";

/** Spec Assumptions: avatars up to 2 MB. Mirrors the server's `MAX_AVATAR_BYTES`. */
export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

/** Sends the raw image bytes; the server checks the type by magic bytes. */
export function uploadAvatar(image: Blob): Promise<{ image: string }> {
  return unwrap(
    fetch("/api/me/avatar", {
      method: "PUT",
      credentials: "same-origin",
      headers: { "content-type": image.type },
      body: image,
    }),
  );
}

export function deleteAvatar(): Promise<void> {
  return unwrap(fetch("/api/me/avatar", { method: "DELETE", credentials: "same-origin" }));
}

/** Why a chosen image can't be used; each maps to an `avatar.*` sentence. */
export type AvatarProblem = "tooLarge" | "unreadable";

/**
 * Crops the chosen image to the square that gets uploaded. Done before any account change, so a
 * bad image never leaves a half-finished registration behind.
 */
export async function prepareAvatar(selection: {
  file: Blob;
  area: Area | null;
}): Promise<{ blob: Blob } | { problem: AvatarProblem }> {
  try {
    const blob = await cropImageToBlob(selection.file, selection.area);
    return blob.size <= MAX_AVATAR_BYTES ? { blob } : { problem: "tooLarge" };
  } catch {
    return { problem: "unreadable" };
  }
}
