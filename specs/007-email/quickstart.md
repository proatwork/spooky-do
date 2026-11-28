# Quickstart: validating feature 007

## Automated gates

```sh
pnpm check && pnpm typecheck && pnpm build
pnpm openapi:check && pnpm i18n:check
pnpm test                 # adapters, schedule, scan/send, unsubscribe, budgets, isolation
pnpm test:e2e             # three browsers; email.spec.ts uses the local fake provider
```

## Local run

```sh
pnpm db:migrate:local     # applies 0006_email.sql
pnpm dev                  # wrangler dev runs both queue consumers
```

To try sending without a real provider, run the e2e fake provider and point the adapters at it
with `--var EMAIL_API_BASE_URL:http://localhost:8799`. To run a digest scan by hand:
`curl "http://localhost:8787/__scheduled?cron=*+*+*+*+*"` with `wrangler dev --test-scheduled`
(a scan is enqueued when the current minute is a multiple of 5; the e2e tests pass a fixed clock).

## Manual scenarios

Ana is a deployment admin; Bo a member with unread notifications.

| # | Steps | Expected |
|---|---|---|
| 1 | Ana opens Admin → Email | "Not set up"; the form with the deployment address prefilled |
| 2 | Ana saves Resend with a key, From name and address; tries Turn on | Refused: "Send a test email first" |
| 3 | Ana sends a test | It arrives at her address; the log shows a `test` entry "Sent" |
| 4 | Ana turns email on, then changes the From address | Email turns off; a new test is needed |
| 5 | Bo has 3 unread notifications; the clock reaches 08:00 in his zone | One digest with 3 entries in the inbox's words; links open the highlighted comment or change |
| 6 | Bo reads everything before 08:00 | No email, no log entry |
| 7 | Bo chooses Weekly | Profile says "Next digest: Monday at 08:00"; nothing on other days |
| 8 | Bo turns off "Comments" in the Email digest column | Comment notifications leave his digest, stay in his inbox |
| 9 | Bo uses his mail app's Unsubscribe | His digest setting is Off without signing in |
| 10 | Bo opens the body link | A page with one button; nothing changes until he presses it |
| 11 | The provider key is revoked | Sends fail with the provider's reason; Admin → Email shows recent failures |
| 12 | Ana turns email off | Profiles say the deployment doesn't send email; no digests go out |
| 13 | After 30 days | Old log entries are gone |

## Deployment check

```sh
npx wrangler queues create ppm-email
npx wrangler queues create ppm-email-dlq
```

Both must exist before `wrangler deploy`; `docs/self-hosting.md` and the deploy workflow create
them. Verify the From address or domain with the provider before sending the test.
