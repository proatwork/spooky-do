import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { PasswordForm } from "../../components/profile/PasswordForm";
import { PageHeader } from "../../components/ui/page-header";
import { meQuery } from "../../lib/me";
import { sessionQuery } from "../../lib/session";

const HOME_PATH = "/";

/**
 * /change-password: the forced change after an admin set a temporary password
 * (data-model.md `user.must_change_password`). The route guard sends people here first.
 */
export const Route = createFileRoute("/_app/change-password")({
  // A voluntary change needs the current password, which the profile page asks for.
  beforeLoad: ({ context }) => {
    if (!context.session?.user.mustChangePassword) throw redirect({ to: "/settings/account" });
  },
  component: ChangePasswordPage,
});

function ChangePasswordPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  async function onChanged() {
    // The guard reads `mustChangePassword` from the cached session: fetch it anew first.
    try {
      await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });
    } catch {
      window.location.assign(HOME_PATH);
      return;
    }
    await queryClient.invalidateQueries({ queryKey: meQuery.queryKey });
    await navigate({ to: HOME_PATH });
  }

  return (
    <div className="flex max-w-md flex-col gap-6">
      <PageHeader title={t("password.forcedTitle")} description={t("password.forcedIntro")} />
      <PasswordForm requireCurrent={false} onChanged={onChanged} />
    </div>
  );
}
