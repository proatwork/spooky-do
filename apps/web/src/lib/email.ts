/**
 * Email digests in the web app (feature 007 contracts/http-api.md): Admin → Email for deployment
 * admins, and each person's digest settings.
 */
import {
  type DeliveryStatus,
  type DigestFrequency,
  type EmailProvider,
  nextDigestDue,
} from "@ppm/shared";
import { infiniteQueryOptions, type QueryClient, queryOptions } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import { useTranslation } from "react-i18next";
import { api, unwrap } from "./api";

export type EmailSetup = InferResponseType<typeof api.api.admin.email.$get, 200>;
export type EmailTestResult = InferResponseType<typeof api.api.admin.email.test.$post, 200>;

export const emailKeys = {
  setup: ["admin", "email"] as const,
};

export const adminEmailQuery = queryOptions({
  queryKey: emailKeys.setup,
  queryFn: () => unwrap<EmailSetup>(api.api.admin.email.$get()),
});

export interface EmailSetupForm {
  provider: EmailProvider;
  /** Left out keeps the saved key (it's never sent back, FR-002). */
  apiKey?: string;
  fromName: string;
  fromAddress: string;
  appUrl: string;
  messageStream?: string | null;
}

export function saveEmailSetup(json: EmailSetupForm) {
  return unwrap<EmailSetup>(api.api.admin.email.$put({ json }));
}

export function sendTestEmail() {
  return unwrap<EmailTestResult>(api.api.admin.email.test.$post());
}

export function setEmailEnabled(enabled: boolean) {
  return unwrap<EmailSetup>(
    enabled ? api.api.admin.email.enable.$post() : api.api.admin.email.disable.$post(),
  );
}

/** "Resend" or "Postmark". */
export function useEmailProviderLabel(): (provider: EmailProvider) => string {
  const { t } = useTranslation();
  return (provider) =>
    provider === "postmark" ? t("adminEmail.providerPostmark") : t("adminEmail.providerResend");
}

// Deployment admin: the delivery log (feature 007 User Story 5, FR-031).

export type DeliveryPage = InferResponseType<typeof api.api.admin.email.deliveries.$get, 200>;
export type Delivery = DeliveryPage["items"][number];
export type DeliveryFilter = "all" | DeliveryStatus;

export const deliveriesQuery = (filter: DeliveryFilter) =>
  infiniteQueryOptions({
    queryKey: [...emailKeys.setup, "deliveries", filter] as const,
    queryFn: ({ pageParam }) =>
      unwrap<DeliveryPage>(
        api.api.admin.email.deliveries.$get({
          query: {
            ...(filter === "all" ? {} : { status: filter }),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.nextCursor,
  });

// Each person: digest settings (feature 007 User Story 3, FR-009–FR-013).

export type DigestSettings = InferResponseType<typeof api.api.me.digest.$get, 200>;

export const digestKeys = { settings: ["me", "digest"] as const };

export const digestSettingsQuery = queryOptions({
  queryKey: digestKeys.settings,
  queryFn: () => unwrap<DigestSettings>(api.api.me.digest.$get()),
});

export interface DigestPatch {
  frequency?: DigestFrequency;
  timeZone?: string;
}

export function saveDigestSettings(json: DigestPatch) {
  return unwrap<DigestSettings>(api.api.me.digest.$put({ json }));
}

/** The latest digest write, so an older answer arriving late doesn't undo a newer choice. */
let digestWrite = 0;

/** Shows the choice at once (spec "0.1 seconds"); goes back if the server refuses. */
export async function saveDigestOptimistically(
  queryClient: QueryClient,
  patch: DigestPatch,
): Promise<void> {
  const write = ++digestWrite;
  await queryClient.cancelQueries({ queryKey: digestKeys.settings });
  const before = queryClient.getQueryData<DigestSettings>(digestKeys.settings);
  if (before) {
    const shown = { ...before, ...patch };
    // The "Next digest" line changes at once too (spec "0.1 seconds").
    const nextDigestAt = shown.emailAvailable
      ? nextDigestDue(shown.frequency, shown.timeZone, Date.now())
      : null;
    queryClient.setQueryData(digestKeys.settings, { ...shown, nextDigestAt });
  }
  try {
    const next = await saveDigestSettings(patch);
    if (write === digestWrite) queryClient.setQueryData(digestKeys.settings, next);
    if (patch.timeZone !== undefined) void queryClient.invalidateQueries({ queryKey: ["me"] });
  } catch (error) {
    // `before` may itself be an unconfirmed choice when saves overlap: ask the server instead.
    if (write === digestWrite) {
      if (before) queryClient.setQueryData(digestKeys.settings, before);
      void queryClient.invalidateQueries({ queryKey: digestKeys.settings });
    }
    throw error;
  }
}

/** The browser's time zone, or null when it can't say. */
export function browserTimeZone(): string | null {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || null;
  } catch {
    return null;
  }
}

/** Every zone `Intl` knows, the given one first (contracts/ui-contract.md "Profile"). */
export function timeZoneOptions(current: string | null): string[] {
  let all: string[];
  try {
    all = Intl.supportedValuesOf("timeZone");
  } catch {
    all = [];
  }
  if (!all.includes("UTC")) all = ["UTC", ...all];
  return current ? [current, ...all.filter((z) => z !== current)] : all;
}

/** "Monday" for the day a digest arrives, in its time zone and the person's language. */
export function digestDay(at: number, timeZone: string | null, language: string): string {
  return new Intl.DateTimeFormat(language, { weekday: "long", timeZone: timeZone ?? "UTC" }).format(
    at,
  );
}

// Unsubscribe links (feature 007 User Story 4, FR-025–FR-027): no session needed.

export const unsubscribeCheckQuery = (token: string) =>
  queryOptions({
    queryKey: ["unsubscribe", token] as const,
    queryFn: () =>
      unwrap<{ valid: boolean; appName: string }>(
        api.api.unsubscribe[":token"].$get({ param: { token } }),
      ),
    retry: false,
  });

export function confirmUnsubscribe(token: string) {
  return unwrap<void>(api.api.unsubscribe[":token"].$post({ param: { token } }));
}
