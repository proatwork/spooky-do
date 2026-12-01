/**
 * Which store holds a file (feature 008 research R1): a null location is built-in storage, the
 * R2 bucket bound as `ATTACHMENTS`. Connected buckets join in US8.
 */
import { type AttachmentStore, r2AttachmentStore } from "../ports/storage";

/** The key of a file's content: under its workspace, so a bucket listing groups by workspace. */
export const attachmentKey = (workspaceId: string, attachmentId: string) =>
  `att/${workspaceId}/${attachmentId}`;

export function builtinStore(env: Env): AttachmentStore {
  return r2AttachmentStore(env.ATTACHMENTS);
}

export function storeFor(env: Env, locationId: string | null): AttachmentStore {
  if (locationId === null) return builtinStore(env);
  throw new Error(`Storage location ${locationId} isn't supported yet.`);
}
