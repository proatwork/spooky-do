/**
 * The signed-out layout (feature 002 FR-008): one centred column under the product name, for
 * setup, sign-in, invitations, password reset and onboarding.
 */
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

export function AuthLayout({
  children,
  wide = false,
}: {
  children: ReactNode;
  /** Onboarding's steps need a little more room than a sign-in form. */
  wide?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-dvh flex-col bg-surface">
      <header className="px-6 pt-8 pb-2 text-center">
        <p className="text-base font-semibold tracking-tight text-ink">{t("app.name")}</p>
      </header>
      <main
        id="content"
        className={`mx-auto flex w-full flex-1 flex-col justify-center gap-4 px-4 py-8 ${wide ? "max-w-lg" : "max-w-sm"}`}
      >
        <div className="flex flex-col gap-5 rounded-lg border border-line bg-surface-raised p-6 shadow-sm sm:p-8">
          {children}
        </div>
      </main>
    </div>
  );
}

/** A signed-out page's one `h1`, with an optional line under it. */
export function AuthTitle({ children, intro }: { children: ReactNode; intro?: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="text-xl font-semibold break-words text-ink">{children}</h1>
      {intro ? <p className="text-sm text-muted">{intro}</p> : null}
    </div>
  );
}
