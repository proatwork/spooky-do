import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { NewPasswordForm } from "../../components/reset-password/NewPasswordForm";
import { AuthLayout, AuthTitle } from "../../components/shell/AuthLayout";

/** /reset-password/{token}: choose a new password from an emailed link (spec User Story 7). */
export const Route = createFileRoute("/reset-password/$token")({
  component: NewPasswordPage,
});

function NewPasswordPage() {
  const { t } = useTranslation();
  const { token } = Route.useParams();
  return (
    <AuthLayout>
      <AuthTitle>{t("reset.newTitle")}</AuthTitle>
      <NewPasswordForm token={token} />
      <Link to="/sign-in" className="text-sm text-accent underline">
        {t("reset.backToSignIn")}
      </Link>
    </AuthLayout>
  );
}
