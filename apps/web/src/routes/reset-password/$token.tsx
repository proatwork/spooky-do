import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { NewPasswordForm } from "../../components/reset-password/NewPasswordForm";

/** /reset-password/{token}: choose a new password from an emailed link (spec User Story 7). */
export const Route = createFileRoute("/reset-password/$token")({
  component: NewPasswordPage,
});

function NewPasswordPage() {
  const { t } = useTranslation();
  const { token } = Route.useParams();
  return (
    <main className="mx-auto flex min-h-screen max-w-sm flex-col justify-center gap-4 p-6">
      <h1 className="text-xl font-semibold">{t("reset.newTitle")}</h1>
      <NewPasswordForm token={token} />
      <Link to="/sign-in" className="text-sm text-accent underline">
        {t("reset.backToSignIn")}
      </Link>
    </main>
  );
}
