/**
 * Email and password sign-in (spec User Story 2, FR-004, FR-008). Server errors are shown with
 * the server's sentence: the generic "Email or password is incorrect." and the lockout wait.
 */
import { zodResolver } from "@hookform/resolvers/zod";
import { emailSchema } from "@ppm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useForm } from "react-hook-form";
import { useTranslation } from "react-i18next";
import { z } from "zod";
import { ApiError, authApi } from "../../lib/api";
import { safeNext } from "../../lib/guards";
import { signedOAuthQuery } from "../../lib/oauth";
import { goTo } from "../../lib/redirect";
import { sessionQuery } from "../../lib/session";
import { Button } from "../ui/button";
import { ErrorText, Field } from "../ui/field";

/** Where a sign-in without a `next` goes: "/" picks the landing workspace. */
export const DEFAULT_AFTER_SIGN_IN = "/";

const signInSchema = z.object({ email: emailSchema, password: z.string().min(1) });
type SignInInput = z.input<typeof signInSchema>;
type SignInValues = z.output<typeof signInSchema>;

export function SignInForm({
  next,
  oauthQuery = null,
}: {
  next: string | undefined;
  /** Feature 013: the provider's signed query when this sign-in is for an AI client. */
  oauthQuery?: string | null;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput, unknown, SignInValues>({ resolver: zodResolver(signInSchema) });

  async function onSubmit(values: SignInValues) {
    let answer: { url?: string };
    try {
      answer = await authApi.signInEmail(values.email, values.password, oauthQuery);
    } catch (error) {
      setError("root", {
        message: error instanceof ApiError ? error.message : t("common.unexpectedError"),
      });
      return;
    }
    // Feature 013: an AI client's sign-in goes on to the consent page the provider names.
    if (oauthQuery && answer.url) {
      goTo(answer.url);
      return;
    }
    // Nothing cached belongs to this person yet, and the route guard reads the session with
    // ensureQueryData, which keeps stale data: start from a clean cache and a fresh session.
    queryClient.clear();
    try {
      await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });
    } catch {
      window.location.assign(safeNext(next) ?? DEFAULT_AFTER_SIGN_IN);
      return;
    }
    const target = safeNext(next) ?? DEFAULT_AFTER_SIGN_IN;
    // Feature 013: the router would rewrite a signed OAuth query on the way; load it as it is.
    if (signedOAuthQuery(new URL(target, window.location.origin).search)) {
      goTo(target);
      return;
    }
    await navigate({ href: target });
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={handleSubmit(onSubmit)}>
      <Field
        label={t("signIn.emailLabel")}
        type="email"
        autoComplete="email"
        error={errors.email ? t("signIn.emailInvalid") : undefined}
        {...register("email")}
      />
      <Field
        label={t("signIn.passwordLabel")}
        type="password"
        autoComplete="current-password"
        error={errors.password ? t("signIn.passwordRequired") : undefined}
        {...register("password")}
      />
      {errors.root ? <ErrorText>{errors.root.message}</ErrorText> : null}
      <Button type="submit" pending={isSubmitting}>
        {t("signIn.submit")}
      </Button>
    </form>
  );
}
