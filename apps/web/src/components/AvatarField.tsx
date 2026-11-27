/** An optional avatar picker: choose an image, then crop it square (FR-008b). */
import { type ChangeEvent, type ReactNode, useEffect, useId, useState } from "react";
import type { Area } from "react-easy-crop";
import { useTranslation } from "react-i18next";
import { type AvatarProblem, prepareAvatar } from "../lib/avatar";
import { AvatarCropper } from "./AvatarCropper";
import { Button } from "./ui/button";

/** The types the server accepts (contracts/http-api.md `PUT /me/avatar`). */
export const AVATAR_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

export interface AvatarSelection {
  file: File;
  /** The crop in image pixels, or null until the cropper reports one. */
  area: Area | null;
}

/**
 * The state behind an AvatarField, plus `prepare()`, which crops the choice into the blob to
 * upload. `prepare()` gives null when nothing was chosen, and "invalid" after showing the error.
 */
export function useAvatarSelection() {
  const { t } = useTranslation();
  const [avatar, setAvatar] = useState<AvatarSelection | null>(null);
  const [error, setError] = useState<string | undefined>();
  const problemMessage: Record<AvatarProblem, () => string> = {
    tooLarge: () => t("avatar.tooLarge"),
    unreadable: () => t("avatar.unreadable"),
  };

  async function prepare(): Promise<Blob | null | "invalid"> {
    setError(undefined);
    if (!avatar) return null;
    const result = await prepareAvatar(avatar);
    if ("blob" in result) return result.blob;
    setError(problemMessage[result.problem]());
    return "invalid";
  }

  const fieldProps = {
    value: avatar,
    onChange: (next: AvatarSelection | null) => {
      setError(undefined);
      setAvatar(next);
    },
    error,
  };
  return { avatar, fieldProps, prepare, reset: () => setAvatar(null) };
}

function useObjectUrl(file: File | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!file) {
      setUrl(null);
      return;
    }
    const next = URL.createObjectURL(file);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [file]);
  return url;
}

export function AvatarField({
  label,
  value,
  onChange,
  error,
}: {
  label: ReactNode;
  value: AvatarSelection | null;
  onChange: (value: AvatarSelection | null) => void;
  error?: string | undefined;
}) {
  const { t } = useTranslation();
  const inputId = useId();
  const errorId = useId();
  const [typeError, setTypeError] = useState(false);
  const imageUrl = useObjectUrl(value?.file ?? null);
  const shownError = typeError ? t("avatar.wrongType") : error;

  function pick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const accepted = (AVATAR_TYPES as readonly string[]).includes(file.type);
    setTypeError(!accepted);
    onChange(accepted ? { file, area: null } : null);
  }

  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={inputId} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={inputId}
        type="file"
        accept={AVATAR_TYPES.join(",")}
        aria-invalid={Boolean(shownError)}
        aria-describedby={shownError ? errorId : undefined}
        onChange={pick}
        className="text-sm"
      />
      {value && imageUrl ? (
        <>
          <AvatarCropper
            key={imageUrl}
            imageUrl={imageUrl}
            onCropComplete={(area) => onChange({ file: value.file, area })}
          />
          <Button variant="ghost" className="self-start" onClick={() => onChange(null)}>
            {t("avatar.remove")}
          </Button>
        </>
      ) : null}
      {shownError ? (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {shownError}
        </p>
      ) : null}
    </div>
  );
}
