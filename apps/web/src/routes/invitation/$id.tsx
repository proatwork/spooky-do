import { useQuery } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { InvitationView } from "../../components/invitation/InvitationView";
import { AuthLayout } from "../../components/shell/AuthLayout";
import { ErrorState, Skeleton } from "../../components/ui/states";
import { ApiError } from "../../lib/api";
import { publicInvitationQuery } from "../../lib/invitation";
import { sessionQuery } from "../../lib/session";

/** /invitation/{id}: the public invitation landing page (spec User Story 3, FR-010–FR-012). */
export const Route = createFileRoute("/invitation/$id")({
  component: InvitationPage,
});

function InvitationPage() {
  const { t } = useTranslation();
  const { id } = Route.useParams();
  const invitation = useQuery(publicInvitationQuery(id));
  const session = useQuery(sessionQuery);

  let body: React.ReactNode;
  if (invitation.error) {
    body = (
      <ErrorState
        message={
          invitation.error instanceof ApiError
            ? invitation.error.message
            : t("common.unexpectedError")
        }
      />
    );
  } else if (!invitation.data || session.isPending) {
    body = <Skeleton rows={3} />;
  } else {
    body = (
      <InvitationView
        invitationId={id}
        invitation={invitation.data}
        signedIn={Boolean(session.data)}
      />
    );
  }
  return <AuthLayout wide>{body}</AuthLayout>;
}
