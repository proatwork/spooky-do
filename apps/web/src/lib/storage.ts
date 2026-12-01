/**
 * Admin -> Files (feature 008 User Story 8, contracts/http-api.md "Admin -> Files"): where new
 * uploads go, "Test connection", and the built-in limits. The secret key is write-only.
 */
import { queryOptions } from "@tanstack/react-query";
import type { InferRequestType, InferResponseType } from "hono/client";
import { api, unwrap } from "./api";

type StorageEndpoint = typeof api.api.admin.storage;
export type StorageSettings = InferResponseType<StorageEndpoint["$get"], 200>;
export type StorageSave = InferRequestType<StorageEndpoint["$put"]>["json"];
export type BucketFields = InferRequestType<StorageEndpoint["test"]["$post"]>["json"];
export type StorageTest = InferResponseType<StorageEndpoint["test"]["$post"], 200>;

export const storageSettingsQuery = queryOptions({
  queryKey: ["admin", "storage"] as const,
  queryFn: () => unwrap<StorageSettings>(api.api.admin.storage.$get()),
});

export function testStorage(fields: BucketFields) {
  return unwrap<StorageTest>(api.api.admin.storage.test.$post({ json: fields }));
}

export function saveStorage(body: StorageSave) {
  return unwrap<StorageSettings>(api.api.admin.storage.$put({ json: body }));
}

/** Decimal units, as the app shows sizes everywhere (`formatBytes`). */
export const MB = 1_000_000;
export const GB = 1_000_000_000;
