/**
 * The email setup form (feature 007 User Story 2, contracts/ui-contract.md "Admin → Email"):
 * provider, write-only API key ("A key is saved…"), From name and address, Postmark's stream,
 * and the deployment's address, prefilled with the address in use.
 */
import { DEFAULT_POSTMARK_STREAM, type EmailProvider, normalizeAppUrl } from "@ppm/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import { type EmailSetup, type EmailSetupForm as Form, saveEmailSetup } from "../../lib/email";
import { Button } from "../ui/button";
import { ErrorText, Field } from "../ui/field";
import { RadioCards } from "../ui/radio-cards";

type Errors = Partial<Record<"apiKey" | "fromName" | "fromAddress" | "appUrl" | "form", string>>;

/** Mirrors the server's checks so most mistakes show before the round trip. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Server validation issues name the field in `path`. */
function fieldErrors(e: ApiError, message: string): Errors {
  const issues = (e.details.issues ?? []) as { path?: string | (string | number)[] }[];
  const out: Errors = {};
  for (const issue of issues) {
    const path = Array.isArray(issue.path) ? issue.path.join(".") : issue.path;
    if (path === "apiKey" || path === "fromName" || path === "fromAddress" || path === "appUrl") {
      out[path] = message;
    }
  }
  return Object.keys(out).length > 0 ? out : { form: e.message };
}

export function EmailSetupForm({
  setup,
  onSaved,
}: {
  setup: EmailSetup;
  onSaved: (setup: EmailSetup) => void;
}) {
  const { t } = useTranslation();
  const [provider, setProvider] = useState<EmailProvider>(setup.provider ?? "resend");
  const [apiKey, setApiKey] = useState("");
  const [fromName, setFromName] = useState(setup.fromName ?? "");
  const [fromAddress, setFromAddress] = useState(setup.fromAddress ?? "");
  const [messageStream, setMessageStream] = useState(
    setup.messageStream ?? DEFAULT_POSTMARK_STREAM,
  );
  const [appUrl, setAppUrl] = useState(setup.appUrl ?? window.location.origin);
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);

  function validate(): Errors {
    const out: Errors = {};
    if (!apiKey.trim() && !setup.hasKey) out.apiKey = t("adminEmail.apiKeyRequired");
    if (!fromName.trim()) out.fromName = t("adminEmail.fromNameRequired");
    if (!EMAIL.test(fromAddress.trim())) out.fromAddress = t("adminEmail.fromAddressInvalid");
    if (normalizeAppUrl(appUrl) === null) out.appUrl = t("adminEmail.appUrlInvalid");
    return out;
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const key = apiKey.trim();
    setBusy(true);
    try {
      const saved = await saveEmailSetup({
        provider,
        // Only a newly typed key is sent; an empty field keeps the saved one.
        ...(key ? { apiKey: key } : {}),
        fromName: fromName.trim(),
        fromAddress: fromAddress.trim(),
        appUrl: appUrl.trim(),
        messageStream: provider === "postmark" ? messageStream.trim() || null : null,
      });
      setApiKey("");
      onSaved(saved);
    } catch (e) {
      setErrors(
        e instanceof ApiError && e.code === "VALIDATION_FAILED"
          ? fieldErrors(e, t("adminEmail.fieldInvalid"))
          : { form: e instanceof ApiError ? e.message : t("common.unexpectedError") },
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={submit}>
      <RadioCards
        label={t("adminEmail.provider")}
        value={provider}
        onValueChange={setProvider}
        options={[
          { value: "resend", label: t("adminEmail.providerResend") },
          { value: "postmark", label: t("adminEmail.providerPostmark") },
        ]}
      />
      <Field
        label={t("adminEmail.apiKey")}
        type="password"
        autoComplete="new-password"
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        error={errors.apiKey}
        hint={setup.hasKey ? t("adminEmail.keySaved") : undefined}
      />
      <Field
        label={t("adminEmail.fromName")}
        autoComplete="off"
        value={fromName}
        onChange={(e) => setFromName(e.target.value)}
        error={errors.fromName}
      />
      <Field
        label={t("adminEmail.fromAddress")}
        type="email"
        autoComplete="off"
        value={fromAddress}
        onChange={(e) => setFromAddress(e.target.value)}
        error={errors.fromAddress}
        hint={t("adminEmail.fromAddressHint")}
      />
      {provider === "postmark" ? (
        <Field
          label={t("adminEmail.messageStream")}
          autoComplete="off"
          value={messageStream}
          onChange={(e) => setMessageStream(e.target.value)}
          hint={t("adminEmail.messageStreamHint")}
        />
      ) : null}
      <Field
        label={t("adminEmail.appUrl")}
        type="url"
        autoComplete="off"
        value={appUrl}
        onChange={(e) => setAppUrl(e.target.value)}
        error={errors.appUrl}
        hint={t("adminEmail.appUrlHint")}
      />
      {errors.form ? <ErrorText>{errors.form}</ErrorText> : null}
      <Button type="submit" variant="secondary" className="self-start" pending={busy}>
        {t("adminEmail.save")}
      </Button>
    </form>
  );
}
