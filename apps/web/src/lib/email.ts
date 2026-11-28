/**
 * Email digests in the web app (feature 007 contracts/http-api.md): Admin → Email for deployment
 * admins, and each person's digest settings.
 */
import type { DeliveryStatus, EmailProvider } from "@ppm/shared";
import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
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
