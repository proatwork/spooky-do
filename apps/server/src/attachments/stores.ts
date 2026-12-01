/**
 * Which store holds a file (feature 008 research R1): a null location is built-in storage, the
 * R2 bucket bound as `ATTACHMENTS`; any other is a connected bucket from `storage_location`, whose
 * secret key is decrypted only here, when a call needs it.
 */

import { decryptSecret } from "../ports/secrets";
import { type AttachmentStore, r2AttachmentStore } from "../ports/storage";
import { type DirectUploadStore, StorageError, s3AttachmentStore } from "./s3-store";

/** The key of a file's content: under its workspace, so a bucket listing groups by workspace. */
export const attachmentKey = (workspaceId: string, attachmentId: string) =>
  `att/${workspaceId}/${attachmentId}`;

/** A connected bucket as `storage_location` holds it, the secret still encrypted. */
export interface StorageLocation {
  id: string;
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretKeyEnc: string;
}

export function builtinStore(env: Env): AttachmentStore {
  return r2AttachmentStore(env.ATTACHMENTS);
}

/** The connected bucket's store, with its secret decrypted for this call. */
export async function bucketStore(env: Env, location: StorageLocation): Promise<DirectUploadStore> {
  let secretAccessKey: string;
  try {
    secretAccessKey = await decryptSecret(env.SECRETS_KEY, location.secretKeyEnc);
  } catch {
    // A rotated SECRETS_KEY without the old one: the keys can't be used any more.
    throw new StorageError("auth", "The saved secret key can't be read with this SECRETS_KEY.");
  }
  return s3AttachmentStore({
    endpoint: location.endpoint,
    region: location.region,
    bucket: location.bucket,
    accessKeyId: location.accessKeyId,
    secretAccessKey,
  });
}

export async function storeFor(
  env: Env,
  location: StorageLocation | null,
): Promise<AttachmentStore> {
  return location === null ? builtinStore(env) : bucketStore(env, location);
}
