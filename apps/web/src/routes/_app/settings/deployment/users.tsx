import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ResetPasswordDialog } from "../../../../components/admin/ResetPasswordDialog";
import { Button } from "../../../../components/ui/button";
import { ConfirmDialog } from "../../../../components/ui/confirm-dialog";
import { Field } from "../../../../components/ui/field";
import { PageHeader } from "../../../../components/ui/page-header";
import { EmptyState, ErrorState, Skeleton } from "../../../../components/ui/states";
import {
  type AdminUser,
  adminUserKeys,
  adminUsersPagesQuery,
  USER_SEARCH_DEBOUNCE_MS,
} from "../../../../lib/admin-users";
import { ApiError, api, unwrap } from "../../../../lib/api";
import { meQuery } from "../../../../lib/me";
import { useDebouncedValue } from "../../../../lib/use-debounced-value";

/**
 * /settings/deployment/users: every person, searchable and paged, with password reset, deactivation, ending
 * sessions and deployment-admin rights (spec User Stories 7 and 8, FR-022, FR-023).
 */
export const Route = createFileRoute("/_app/settings/deployment/users")({
  component: AdminUsersPage,
});

type ConfirmKind = "deactivate" | "reactivate" | "endSessions" | "makeAdmin" | "removeAdmin";
type Pending = { kind: ConfirmKind | "resetPassword"; user: AdminUser } | null;

interface ConfirmSpec {
  label: string;
  message: string;
  danger: boolean;
  /** Resolves to the number of sessions ended, when the endpoint reports one. */
  run: () => Promise<number | undefined>;
}

/** Turns a failed call into an Error carrying the sentence to show. */
async function orMessage<T>(call: Promise<T>, fallback: string): Promise<T> {
  try {
    return await call;
  } catch (e) {
    throw e instanceof ApiError ? e : new Error(fallback);
  }
}

function useConfirmSpec(): (kind: ConfirmKind, user: AdminUser) => ConfirmSpec {
  const { t } = useTranslation();
  const param = (user: AdminUser) => ({ param: { id: user.id } });
  const adminParam = (user: AdminUser) => ({ param: { userId: user.id } });
  const ended = async (call: Promise<Response>) =>
    (await unwrap<{ sessionsEnded: number }>(call)).sessionsEnded;
  const none = async (call: Promise<Response>) => {
    await unwrap(call);
    return undefined;
  };
  const specs: Record<ConfirmKind, (user: AdminUser) => ConfirmSpec> = {
    deactivate: (user) => ({
      label: t("adminUsers.deactivate"),
      message: t("confirm.deactivate", { name: user.name, count: user.sessionCount }),
      danger: true,
      run: () => ended(api.api.admin.users[":id"].deactivate.$post(param(user))),
    }),
    reactivate: (user) => ({
      label: t("adminUsers.reactivate"),
      message: t("adminUsers.reactivateConfirm", { name: user.name }),
      danger: false,
      run: () => none(api.api.admin.users[":id"].reactivate.$post(param(user))),
    }),
    endSessions: (user) => ({
      label: t("adminUsers.endSessions"),
      message: t("adminUsers.endSessionsConfirm", { name: user.name, count: user.sessionCount }),
      danger: true,
      run: () => ended(api.api.admin.users[":id"].sessions.revoke.$post(param(user))),
    }),
    makeAdmin: (user) => ({
      label: t("adminUsers.makeAdmin"),
      message: t("adminUsers.makeAdminConfirm", { name: user.name }),
      danger: false,
      run: () => none(api.api.admin["deployment-admins"][":userId"].$put(adminParam(user))),
    }),
    removeAdmin: (user) => ({
      label: t("adminUsers.removeAdmin"),
      message: t("adminUsers.removeAdminConfirm", { name: user.name }),
      danger: true,
      run: () => none(api.api.admin["deployment-admins"][":userId"].$delete(adminParam(user))),
    }),
  };
  return (kind, user) => specs[kind](user);
}

/** A status shown as text in a quiet outline, never by colour alone. */
const BADGE_CLASS = "rounded border border-line-strong px-1.5 text-xs text-muted";

function UserRow({
  user,
  isSelf,
  onAction,
}: {
  user: AdminUser;
  isSelf: boolean;
  onAction: (kind: NonNullable<Pending>["kind"]) => void;
}) {
  const { t } = useTranslation();
  const deactivated = user.status === "deactivated";
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-sm font-medium break-words text-ink">
          {isSelf ? `${user.name} ${t("common.you")}` : user.name}
        </span>
        <span className="min-w-0 text-sm break-all text-muted">{user.email}</span>
        {deactivated ? (
          <span className={BADGE_CLASS}>{t("adminUsers.statusDeactivated")}</span>
        ) : null}
        {user.isDeploymentAdmin ? (
          <span className={BADGE_CLASS}>{t("adminUsers.deploymentAdmin")}</span>
        ) : null}
        <span className="text-sm text-muted">
          {t("adminUsers.sessions", { count: user.sessionCount })}
        </span>
      </div>
      <fieldset
        aria-label={t("adminUsers.actionsLabel", { name: user.name })}
        className="flex min-w-0 flex-wrap gap-2"
      >
        <Button variant="secondary" size="sm" onClick={() => onAction("resetPassword")}>
          {t("adminUsers.resetPassword")}
        </Button>
        {deactivated ? (
          <Button variant="secondary" size="sm" onClick={() => onAction("reactivate")}>
            {t("adminUsers.reactivate")}
          </Button>
        ) : isSelf ? null : (
          <Button variant="secondary" size="sm" onClick={() => onAction("deactivate")}>
            {t("adminUsers.deactivate")}
          </Button>
        )}
        <Button
          variant="secondary"
          size="sm"
          disabled={user.sessionCount === 0}
          onClick={() => onAction("endSessions")}
        >
          {t("adminUsers.endSessions")}
        </Button>
        {user.isDeploymentAdmin ? (
          <Button variant="secondary" size="sm" onClick={() => onAction("removeAdmin")}>
            {t("adminUsers.removeAdmin")}
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled={deactivated}
            onClick={() => onAction("makeAdmin")}
          >
            {t("adminUsers.makeAdmin")}
          </Button>
        )}
      </fieldset>
    </li>
  );
}

function AdminUsersPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const confirmSpec = useConfirmSpec();
  const { data: me } = useQuery(meQuery);
  const [search, setSearch] = useState("");
  const query = useDebouncedValue(search.trim(), USER_SEARCH_DEBOUNCE_MS);
  const users = useInfiniteQuery(adminUsersPagesQuery(query));
  const [pending, setPending] = useState<Pending>(null);
  const [result, setResult] = useState<string | null>(null);

  const refresh = (user: AdminUser) =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: adminUserKeys.all }),
      user.id === me?.user.id
        ? queryClient.invalidateQueries({ queryKey: meQuery.queryKey })
        : undefined,
    ]).then(() => undefined);

  const confirmKind = pending && pending.kind !== "resetPassword" ? pending.kind : null;
  const spec = confirmKind && pending ? confirmSpec(confirmKind, pending.user) : null;
  const list = users.data?.pages.flatMap((page) => page.users);

  async function confirm() {
    if (!spec || !pending) return;
    setResult(null);
    const sessionsEnded = await orMessage(spec.run(), t("common.unexpectedError"));
    if (sessionsEnded !== undefined) {
      setResult(t("adminUsers.sessionsEnded", { count: sessionsEnded }));
    }
    await refresh(pending.user);
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("adminUsers.title")} />
      <div className="max-w-md">
        <Field
          label={t("adminUsers.searchLabel")}
          type="search"
          autoComplete="off"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>
      {result ? (
        <p role="status" className="text-sm text-ink">
          {result}
        </p>
      ) : null}
      {users.isError ? (
        <ErrorState
          message={t("common.unexpectedError")}
          onRetry={() => users.refetch()}
          retrying={users.isFetching}
        />
      ) : null}
      {!list && !users.isError ? <Skeleton rows={3} /> : null}
      {list && list.length === 0 ? <EmptyState>{t("adminUsers.noResults")}</EmptyState> : null}
      {list && list.length > 0 ? (
        <ul className="divide-y divide-line rounded-lg border border-line bg-surface-raised">
          {list.map((user) => (
            <UserRow
              key={user.id}
              user={user}
              isSelf={user.id === me?.user.id}
              onAction={(kind) => {
                setResult(null);
                setPending({ kind, user });
              }}
            />
          ))}
        </ul>
      ) : null}
      {users.hasNextPage ? (
        <Button
          variant="secondary"
          className="self-start"
          pending={users.isFetchingNextPage}
          onClick={() => users.fetchNextPage()}
        >
          {t("adminUsers.loadMore")}
        </Button>
      ) : null}

      <ConfirmDialog
        open={spec !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={spec?.label ?? ""}
        message={spec?.message ?? null}
        confirmLabel={spec?.label ?? ""}
        danger={spec?.danger ?? false}
        onConfirm={confirm}
      />
      <ResetPasswordDialog
        user={pending?.kind === "resetPassword" ? pending.user : null}
        onClose={() => setPending(null)}
        onReset={() => (pending ? refresh(pending.user) : Promise.resolve())}
      />
    </div>
  );
}
