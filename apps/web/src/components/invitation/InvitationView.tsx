/**
 * The invitation landing page by status (spec User Story 3 scenarios 3–5): register, sign in to
 * accept, accept while signed in, or say why the link no longer works and who to ask.
 */
import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { invitationPath, type PublicInvitation } from "../../lib/invitation";
import { acceptWithProvider } from "../../lib/providers";
import { useRoleLabel } from "../../lib/workspaces";
import { OrDivider, ProviderButtons } from "../sign-in/ProviderButtons";
import { AcceptButton } from "./AcceptButton";
import { RegisterForm } from "./RegisterForm";

const BUTTON_LINK_CLASS =
  "inline-flex items-center justify-center self-start rounded-md bg-accent px-3 py-2 text-sm font-medium text-accent-ink hover:opacity-90";

function SignInLink({ invitationId, label }: { invitationId: string; label: string }) {
  return (
    <Link
      to="/sign-in"
      search={{ next: invitationPath(invitationId) }}
      className={BUTTON_LINK_CLASS}
    >
      {label}
    </Link>
  );
}

function Closed({ title, invitation }: { title: string; invitation: PublicInvitation }) {
  const { t } = useTranslation();
  return (
    <>
      <h1 className="text-xl font-semibold">{title}</h1>
      <p>
        {t("invitation.askForNew", {
          inviter: invitation.inviterName,
          workspace: invitation.workspaceName,
        })}
      </p>
    </>
  );
}

function Pending({
  invitationId,
  invitation,
  signedIn,
}: {
  invitationId: string;
  invitation: PublicInvitation;
  signedIn: boolean;
}) {
  const { t } = useTranslation();
  const roleLabel = useRoleLabel();
  const { workspaceName: workspace, inviterName: inviter } = invitation;
  return (
    <>
      <h1 className="text-xl font-semibold">{t("invitation.title", { workspace })}</h1>
      <p>{t("invitation.intro", { inviter, workspace, role: roleLabel(invitation.role) })}</p>
      {!signedIn && invitation.providers.length > 0 ? (
        <>
          {/* Any Google or Microsoft account may accept (FR-019a). */}
          <ProviderButtons
            providers={invitation.providers}
            onSelect={(provider) => acceptWithProvider(invitationId, provider)}
          />
          <OrDivider />
        </>
      ) : null}
      {signedIn ? (
        <AcceptButton invitationId={invitationId} />
      ) : invitation.hasAccount ? (
        <>
          <p className="text-sm">{t("invitation.hasAccount")}</p>
          <SignInLink invitationId={invitationId} label={t("invitation.signInToAccept")} />
        </>
      ) : (
        <RegisterForm invitationId={invitationId} email={invitation.email} />
      )}
    </>
  );
}

export function InvitationView({
  invitationId,
  invitation,
  signedIn,
}: {
  invitationId: string;
  invitation: PublicInvitation;
  signedIn: boolean;
}) {
  const { t } = useTranslation();
  switch (invitation.status) {
    case "expired":
      return <Closed title={t("invitation.expired")} invitation={invitation} />;
    case "revoked":
      return <Closed title={t("invitation.withdrawn")} invitation={invitation} />;
    case "accepted":
      return (
        <>
          <h1 className="text-xl font-semibold">{t("invitation.acceptedTitle")}</h1>
          {signedIn ? (
            <>
              <p>{t("invitation.acceptedBodySignedIn", { workspace: invitation.workspaceName })}</p>
              <Link to="/" className={BUTTON_LINK_CLASS}>
                {t("invitation.openWorkspaces")}
              </Link>
            </>
          ) : (
            <>
              <p>{t("invitation.acceptedBody", { workspace: invitation.workspaceName })}</p>
              <SignInLink invitationId={invitationId} label={t("invitation.signIn")} />
            </>
          )}
        </>
      );
    // "accepting" is a short-lived guard (research R6); it reverts to pending if it stalls.
    default:
      return <Pending invitationId={invitationId} invitation={invitation} signedIn={signedIn} />;
  }
}
