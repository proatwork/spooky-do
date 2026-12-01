/**
 * The typed API client (constitution III): `hc<AppType>` is derived from the server's route
 * declarations. Errors always carry `{ code, message, details }`; `message` is already the
 * catalog sentence (constitution XIII).
 */
import type { ApiError as ApiErrorBody, ErrorCode } from "@ppm/shared";
import { QueryClient } from "@tanstack/react-query";
import { hc } from "hono/client";
import type { AppType } from "../../../server/dist-types/src/index";

export const api = hc<AppType>("/", { init: { credentials: "same-origin" } });

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode | "UNKNOWN",
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export async function toApiError(res: Response): Promise<ApiError> {
  try {
    const body = (await res.json()) as Partial<ApiErrorBody> & { message?: string };
    return new ApiError(
      res.status,
      body.code ?? "UNKNOWN",
      body.message ?? res.statusText,
      body.details ?? {},
    );
  } catch {
    return new ApiError(res.status, "UNKNOWN", res.statusText);
  }
}

/** Resolves to the JSON body, or throws an ApiError. */
export async function unwrap<T>(promise: Promise<Response> | Response): Promise<T> {
  const res = await promise;
  if (!res.ok) throw await toApiError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** better-auth's own routes (/api/auth/*), which sit outside the zod-openapi contract. */
async function authPost<T>(path: string, body: unknown): Promise<T> {
  return unwrap<T>(
    fetch(`/api/auth/${path}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  );
}

export interface SessionUser {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role?: string | null;
  mustChangePassword?: boolean | null;
  /** data-model.md `user.last_workspace_id`, a better-auth additional field. */
  lastWorkspaceId?: string | null;
}

export const authApi = {
  /**
   * With `oauthQuery` (feature 013), the sign-in resumes an AI client's OAuth flow: the provider
   * answers `{ redirect, url }` with where the browser goes next.
   */
  signInEmail: (email: string, password: string, oauthQuery?: string | null) =>
    authPost<{ user?: SessionUser; url?: string }>("sign-in/email", {
      email,
      password,
      ...(oauthQuery ? { oauth_query: oauthQuery } : {}),
    }),
  signOut: () => authPost<unknown>("sign-out", {}),
  /** 409 EMAIL_NOT_CONFIGURED when no email service is set up (spec User Story 7). */
  requestPasswordReset: (email: string, redirectTo: string) =>
    authPost<unknown>("request-password-reset", { email, redirectTo }),
  resetPassword: (token: string, newPassword: string) =>
    authPost<unknown>("reset-password", { token, newPassword }),
  getSession: () =>
    unwrap<{ user: SessionUser; session: { id: string } } | null>(
      fetch("/api/auth/get-session", { credentials: "same-origin" }),
    ),
};

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 2,
      staleTime: 10_000,
    },
  },
});
