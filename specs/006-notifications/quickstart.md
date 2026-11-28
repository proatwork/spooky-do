# Quickstart: validating feature 006

Prerequisites, toolchain and sandbox notes as in 005's quickstart (`MANUAL.md`). All commands from
the repository root.

## Automated gates

```sh
pnpm check && pnpm typecheck && pnpm build
pnpm openapi:check && pnpm i18n:check
pnpm test                       # shared, web (jsdom), server (workerd: drain, fan-out, budgets, isolation)
pnpm test:e2e                   # full three-browser suite, once before Done
```

During development, run only the new browser specs in Chromium:

```sh
pnpm --filter @ppm/web exec playwright test e2e/notifications*.spec.ts e2e/my-tasks.spec.ts --project=chromium
```

## Local run

```sh
pnpm db:migrate:local           # applies 0005_notifications.sql
pnpm dev                        # wrangler dev runs the ppm-events consumer locally
```

Cron doesn't fire on its own in `wrangler dev`. To run the sweep or retention by hand:
`curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"` (sweep) or `?cron=17+3+*+*+*`
(retention), with `wrangler dev --test-scheduled`.

## Manual scenarios

Use three people in one workspace: Ana (Admin), Bo (Member), Cy (Viewer), in separate browsers.

| # | Steps | Expected |
|---|---|---|
| 1 | Ana mentions Bo in a comment | Bo's bell shows 1 within 5 s; inbox says "Ana mentioned you in a comment"; clicking it opens the task with the comment highlighted, and the count drops |
| 2 | Ana assigns Bo, then unassigns him within a minute | One direct notification: "Ana assigned you and then unassigned you" |
| 3 | Bo creates a task; Ana moves it, sets priority High and a due date within 5 minutes | Bo gets one update: "Ana made 3 changes", listing all three |
| 4 | Ana changes the title and description | No notification for Bo |
| 5 | Cy clicks Follow on a task; Ana comments | Cy gets "Ana commented" with the first line |
| 6 | Bo unfollows; Ana comments; Ana mentions Bo | No comment notification; the mention arrives |
| 7 | Bo turns off "Status changes"; Ana moves a followed task | Nothing for the move; comments still arrive |
| 8 | Bo opens the inbox in two tabs and marks all read in one | Both tabs show no unread within 5 s |
| 9 | Ana removes Bo from the workspace, then re-invites him | His notifications from it vanish on removal and don't return after he rejoins |
| 10 | Ana deletes a comment Bo was notified about | Bo's entry shows "Comment deleted", no text |
| 11 | Bo opens My tasks | Open assigned tasks by project: overdue first, no-date last, Urgent before Low; done, cancelled and archived tasks absent |
| 12 | Keyboard only: bell → inbox → entry → mark unread → task | Every step reachable and visible focus throughout |
| 13 | After deploying 0005 on a copy of real data | No notifications for history; creators and assignees of open tasks follow them |

## Deployment check

```sh
npx wrangler queues create ppm-events
npx wrangler queues create ppm-events-dlq
```

Both must exist before `wrangler deploy` (research R9). `docs/self-hosting.md` lists them.
