# Quickstart: validating webhooks

## Automated

```sh
pnpm --filter @ppm/plugin-webhooks test   # harness: payloads, signing, guard, failures
pnpm --filter @ppm/server test            # end to end: change → receiver, retries, auto-disable, routes
pnpm --filter @ppm/shared test            # SSRF guard cases, catalog additions
pnpm --filter @ppm/web test               # Plugins page: add webhook, secret once, test, turn on/off
pnpm plugins:docs:check                   # reference incl. webhook payload schema
```

## By hand (local)

1. `pnpm dev`. This runs the core with the sample and webhooks Workers.
2. As a workspace admin, open Workspace → Plugins → Webhooks → **Add webhook**.
   - Name it, then enter an https receiver. For example, a request-bin URL, or a Cloudflare
     Tunnel to a local listener.
   - Pick "Status changed" and one project. Copy the secret.
3. Choose **Send test event**. The result shows "Delivered (200)", and the receiver gets
   `"test": true` with a `PPM-Signature`.
4. Move a task in that project to another status category. The receiver gets
   `task.status_changed` with a summary and link. Verify the signature with the steps in
   `docs/webhooks.md`.
5. Enter `https://127.0.0.1/x` as the URL. Saving fails with "This address can't receive
   webhooks."
6. Point the URL at an address that answers 500 and make changes.
   - The log shows "Retrying".
   - After 5 deliveries in a row fail, the webhook shows "Turned off after 5 failed deliveries in
     a row." To speed this up locally, run `wrangler d1 execute` to set `next_attempt_at` in the
     past.
