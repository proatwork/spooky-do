# Implementation Plan: Outbound Webhooks

**Branch**: `012-webhooks` | **Date**: 2026-12-01 | **Spec**: [spec.md](./spec.md)

## Summary

Webhooks are the first real plugin. `plugins/webhooks` is a Worker built with `@ppm/plugin-kit`.
For each event it receives, it:

1. makes one API read, the new "event details" operation, for names, a summary and a link;
2. builds the version 1 payload;
3. signs it with HMAC-SHA256;
4. checks the URL with the shared SSRF guard;
5. POSTs it without following redirects.

The plugin system gains what the webhooks need. Each addition is generic, so Slack or Teams can
reuse it later:

- **Multi-instance plugins** with a shared robot member (research R1, R2).
- **Per-installation filters:** event and project filters applied when deliveries are recorded
  (R3).
- **Delivery handling:** an extended retry policy (R4), auto-disable with an admin email, and
  manual disable/enable (R5).
- **Settings:** generated secrets (R6) and the SSRF guard on `url` settings (R7).
- **Admin tools:** an event details operation behind a new `events:read` scope (R8), test
  deliveries (R9), and redelivery of any delivery (R10).
- **Catalog additions,** compatible with version 1 (R13).

Installation-scoped routes move to `/installations/{installationId}` paths (R15). The 011
Plugins page is reworked to match. The generated reference gains the webhook payload schema
(R12), and `docs/webhooks.md` serves receivers.

## Technical Context

- **Dependencies:** none new.
- **Storage:** D1. Migration `0010_webhooks.sql` (data-model.md) changes installations,
  rebuilds `plugin_delivery` and rebuilds `audit_log_entry`.
- **Platform:**
  - a new service binding, `PLUGIN_WEBHOOKS`, to the `ppm-plugin-webhooks` Worker;
  - the existing `ppm-plugins` queue, minute cron and rate limiter;
  - the 007 email provider for the auto-disable email.
- **Testing:**
  - Vitest in workerd: core integration tests, with the webhooks Worker run in-process through
    `API_FETCH` as in 011;
  - the plugin harness for `plugins/webhooks`;
  - Vitest in jsdom for the Plugins page;
  - no E2E (owner).
- **Constraints:**
  - one API read per delivery;
  - the receiver timeout (10 s) must fit inside the plugin's call timeout (20 s);
  - query budgets as in spec.

## Constitution Check

| # | Principle | Status | How |
|---|---|---|---|
| I | Workers | ✅ | The plugin is a Worker on a service binding. Fetch only, with no private network |
| II | One D1 | ✅ | The plugin has no bindings. Webhook config lives on installations |
| III | One contract | ✅ | Every new operation is in the OpenAPI contract and the scope map |
| IV | Plugins | ✅ | Webhooks are a plugin. Per-plugin timeout, rate limit and query budget. Delivery log and replay |
| V | Reference | ✅ | Webhook payload schema generated into the reference with a drift check. The guide gains multi-instance, retries, disable and `events:read` |
| VI | Isolation | ✅ | Filters and event details are scoped to the token's workspace and to events the installation received. Isolation tests |
| XI | Tests | ✅ | Each test chain runs end to end: change → outbox → queue → plugin → receiver, plus the API callback. Retries, auto-disable, guard. Coverage threshold for the plugin |
| XIII | Communication | ✅ | Spec Communication rows map to catalogue keys. Glossary gains Webhook and Signing secret |
| XIV | Webhooks | ✅ (partly) | Every bullet except MCP management (013 skipped) and `attachment.added` (008 skipped, reserved) |
| XVII | Reuse | ✅ | Reuses installations, deliveries, the secrets port, shared sentences, 007 senders and the harness |

### Complexity Tracking

| Exception | Why | Rejected alternative |
|---|---|---|
| A new `events:read` scope and operation | One read gives names, a sentence and a link, so a burst stays inside 60 calls a minute | 2–3 reads per event (task, project, members): bulk moves would be rate limited for hours |
| Installation routes move to `/installations/{id}` | Several installations of one plugin can't be addressed by plugin ID | Keeping both paths would give two ways to do one thing (III) |
| `plugin_delivery` and `audit_log_entry` rebuilt | SQLite can't drop NOT NULL or change a CHECK | Separate tables for test deliveries would split the log |
| MCP management skipped | 013 isn't in this run | — |

## Phases

1. **Setup:** glossary, contract skeleton, workspace package `plugins/webhooks`, binding, CI and
   deploy lists, dev script.
2. **Foundation:**
   - shared constants, retry policies, the SSRF guard and catalog additions;
   - the plugin-kit manifest (`instances`, `delivery`, `generated`, `"*"` host) and protocol
     (`delivery.test`, attempt up to 8);
   - migration `0010`.
3. **Plugin system (US1, US3 core):**
   - multi-instance install with a shared robot;
   - filters in fan-out;
   - installation routes;
   - generated secrets and regeneration;
   - per-policy retries;
   - auto-disable, disable/enable and the creator-left rule;
   - the admin email.
4. **Event details and tests (US2, US4 core):**
   - the `events:read` operation and scope;
   - test deliveries;
   - redelivery of any delivery.
5. **The webhooks plugin (US2):** manifest, payload builder, signing, guard, send. Harness tests
   and core end-to-end tests. **MVP.**
6. **Contract (US5):** payload schema in the reference, guide updates, `docs/webhooks.md`.
7. **Web:** the Plugins page for multi-instance plugins (add, edit, filters, secret shown once,
   test, turn on/off, delete), installation routes, statuses and reasons.
8. **Polish:** MANUAL and self-hosting, full gates, reviewers.
