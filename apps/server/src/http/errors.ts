/**
 * One error shape for every API response: `{ code, message, details? }`, where `message` is the
 * English sentence from the catalog (contracts/http-api.md, constitution XIII).
 */
import { ERROR_STATUS, type ErrorCode } from "@ppm/shared";
import type { Context, ErrorHandler } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ZodError } from "zod";
import { errorMessage } from "../i18n";

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly details?: Record<string, unknown>,
    /** Interpolation values for the catalog sentence, e.g. `{ minutes: 15 }`. */
    readonly params?: Record<string, unknown>,
    /** A catalog key for a sentence other than the code's own (feature 011: plugin wording). */
    readonly messageKey?: string,
  ) {
    super(code);
  }

  get status(): ContentfulStatusCode {
    return ERROR_STATUS[this.code] as ContentfulStatusCode;
  }
}

export function errorBody(
  code: ErrorCode,
  details?: Record<string, unknown>,
  params?: Record<string, unknown>,
  messageKey?: string,
) {
  return {
    code,
    message: errorMessage(code, params, messageKey),
    ...(details ? { details } : {}),
  };
}

export function errorResponse(c: Context, error: AppError): Response {
  return c.json(errorBody(error.code, error.details, error.params, error.messageKey), error.status);
}

const HTTP_STATUS_TO_CODE: Partial<Record<number, ErrorCode>> = {
  400: "VALIDATION_FAILED",
  401: "UNAUTHENTICATED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  413: "AVATAR_TOO_LARGE",
  429: "RATE_LIMITED",
};

export const onError: ErrorHandler = (err, c) => {
  if (err instanceof AppError) return errorResponse(c, err);
  if (err instanceof HTTPException) {
    // Every error keeps the `{ code, message }` shape, even Hono's own (e.g. malformed JSON).
    const code =
      HTTP_STATUS_TO_CODE[err.status] ??
      (err.status >= 500 ? "INTERNAL_ERROR" : "VALIDATION_FAILED");
    return errorResponse(c, new AppError(code));
  }
  console.error("Unhandled error", err instanceof Error ? err.message : err);
  return errorResponse(c, new AppError("INTERNAL_ERROR"));
};

/** Maps zod validation failures to VALIDATION_FAILED (or PASSWORD_TOO_SHORT) with details.issues. */
export function validationError(error: ZodError): AppError {
  const issues = error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
  if (issues.some((i) => i.message === "PASSWORD_TOO_SHORT")) {
    return new AppError("PASSWORD_TOO_SHORT", { issues });
  }
  return new AppError("VALIDATION_FAILED", { issues });
}

/** `defaultHook` for OpenAPIHono: every route validates the same way. */
export function validationHook(result: { success: boolean; error?: ZodError }): void {
  if (!result.success && result.error) throw validationError(result.error);
}
