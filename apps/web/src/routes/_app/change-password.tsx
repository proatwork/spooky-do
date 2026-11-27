import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { PasswordForm } from "../../components/profile/PasswordForm";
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
    if (!context.session?.user.mustChangePassword) throw redirect({ to: "/profile" });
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
    <section className="mx-auto flex max-w-sm flex-col gap-4">
      <h1 className="text-xl font-semibold">{t("password.forcedTitle")}</h1>
      <p className="text-sm">{t("password.forcedIntro")}</p>
      <PasswordForm requireCurrent={false} onChanged={onChanged} />
    </section>
  );
}
