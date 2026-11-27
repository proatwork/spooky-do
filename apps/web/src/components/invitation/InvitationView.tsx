/**
 * The invitation landing page by status (spec User Story 3 scenarios 3–5): register, sign in to
 * accept, accept while signed in, or say why the link no longer works and who to ask.
 */
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { invitationPath, type PublicInvitation } from "../../lib/invitation";
import { acceptWithProvider } from "../../lib/providers";
import { useRoleLabel } from "../../lib/workspaces";
import { AuthTitle } from "../shell/AuthLayout";
import { OrDivider, ProviderButtons } from "../sign-in/ProviderButtons";
import { buttonClass } from "../ui/button";
import { AcceptButton } from "./AcceptButton";
import { RegisterForm } from "./RegisterForm";

/** The page's one primary action when it's a link. */
const BUTTON_LINK_CLASS = buttonClass("primary", "md", "self-start");

/** Each status's content; long workspace, inviter and email names wrap instead of overflowing. */
function Body({ children }: { children: ReactNode }) {
  return <div className="flex min-w-0 flex-col gap-5 break-words">{children}</div>;
}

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
    <Body>
      <AuthTitle
        intro={t("invitation.askForNew", {
          inviter: invitation.inviterName,
          workspace: invitation.workspaceName,
        })}
      >
        {title}
      </AuthTitle>
    </Body>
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
    <Body>
      <AuthTitle
        intro={t("invitation.intro", { inviter, workspace, role: roleLabel(invitation.role) })}
      >
        {t("invitation.title", { workspace })}
      </AuthTitle>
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
          <p className="text-sm text-ink">{t("invitation.hasAccount")}</p>
          <SignInLink invitationId={invitationId} label={t("invitation.signInToAccept")} />
        </>
      ) : (
        <RegisterForm invitationId={invitationId} email={invitation.email} />
      )}
    </Body>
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
        <Body>
          <AuthTitle
            intro={
              signedIn
                ? t("invitation.acceptedBodySignedIn", { workspace: invitation.workspaceName })
                : t("invitation.acceptedBody", { workspace: invitation.workspaceName })
            }
          >
            {t("invitation.acceptedTitle")}
          </AuthTitle>
          {signedIn ? (
            <Link to="/" className={BUTTON_LINK_CLASS}>
              {t("invitation.openWorkspaces")}
            </Link>
          ) : (
            <SignInLink invitationId={invitationId} label={t("invitation.signIn")} />
          )}
        </Body>
      );
    // "accepting" is a short-lived guard (research R6); it reverts to pending if it stalls.
    default:
      return <Pending invitationId={invitationId} invitation={invitation} signedIn={signedIn} />;
  }
}
