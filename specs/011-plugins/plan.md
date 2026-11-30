# Implementation Plan: Plugins

**Branch**: `011-plugins` | **Date**: 2026-11-30 | **Spec**: [spec.md](./spec.md)

## Summary

Feature 011 builds the plugin system of constitution IV and V. Plugins are repository packages,
each deployed as its own Worker and bound to the core by service binding (research R1). Workspace
admins install them, which creates a robot member and approves the manifest's scopes (R2, R3).

- **Events:** the outbox drain turns recorded changes into catalog events and fills a
  `plugin_delivery` table. A `ppm-plugins` worker calls each plugin with a 15-minute HMAC token,
  retries on a backoff, and lets admins replay (R4, R7).
- **API access:** plugins act through the API with that token. A scope map over every route denies
  by default, and per-installation rate limits and per-request query budgets apply (R5, R6).
- **Also built:** scheduled runs, settings with encrypted secrets, and plugin storage (R8, R9).
- **The contract:** a generated reference with CI drift checks, a guide, `packages/plugin-kit`
  with the fake harness, and `plugins/sample` as the template (R11, R12).

## Technical Context

- **Dependencies:** `esbuild` (dev, `apps/server`). Nothing else.
- **Storage:** D1. Migration `0009_plugins.sql` (data-model.md).
- **Platform:** service bindings; the `ppm-plugins` queue and its DLQ; a Workers Rate Limiting
  binding; the existing minute cron.
- **Testing:**
  - Vitest in workerd, with plugin Workers as auxiliary Workers (spike passed);
  - the plugin harness;
  - Vitest in jsdom for the admin screens;
  - no E2E (owner).
- **Constraints:** no D1, R2, KV or secret bindings on plugins; deny-by-default scopes; budgets.

## Constitution Check

| # | Principle | Status | How |
|---|---|---|---|
| I | Workers | ✅ | Plugins are Workers with service bindings; queue and cron |
| II | One D1 | ✅ | Plugins have no D1; storage goes through the API |
| III | One contract | ✅ | The plugin API is part of the living contract; the reference is generated |
| IV | Plugins | ✅ | Every bullet. The built-in integrations as plugins follow with 012 (webhooks); email digests (007) stay in the core, recorded below |
| V | Reference | ✅ (partly) | Generated reference, catalog, guide, template, harness. Extension points 3, 4 and 7 are marked planned; reserved events are documented |
| VI | Isolation | ✅ | Tokens pinned to one workspace; isolation and scope tests over every route |
| VII | Identity | ✅ | Robot users can't sign in; marked `robot` |
| X | Scale | ✅ | Table-driven deliveries; re-map volumes; budgets |
| XI | Tests | ✅ | Scope, isolation, delivery, retry, replay, schedule, storage and harness tests |
| XIII | Communication | ✅ | Catalogue keys for every row; glossary terms |
| XVII | Reuse | ✅ | Reuses the outbox, the 007 HMAC/HKDF helper, the secrets port, the delivery-log pattern and the counting proxy |

### Complexity Tracking

| Exception | Why | Rejected alternative |
|---|---|---|
| Email digests (007) stay in the core, not a plugin | IV lists email notifications among the built-in plugins, but digests read notifications and settings in one query, which no plugin scope covers | Moving digests behind the plugin API now would be a rewrite with no user-visible gain; revisit when plugins can read notifications |
| Extension points 3, 4, 7 planned | No plugin in this run needs them | Building UI hooks without a consumer would guess at the contract |
| Some catalog events reserved | Their sources don't exist or don't use the outbox yet | Faking them from the audit log would break "same batch" (IV) |

## Phases

1. **Setup:** the contract, glossary, wrangler queue and rate limiter, workspace layout,
   `plugins:docs` script skeleton.
2. **Foundation:**
   - shared constants and catalog (events, derivations, schemas);
   - `plugin-kit` manifest types;
   - the registry and its config tests;
   - migration `0009`;
   - robot users and their exclusions;
   - the token, principal, scope map and budget middleware, with classification tests.
3. **US1 install (P1):** the installation repository and routes; settings encryption; audit.
4. **US2 deliveries (P1):** drain fan-out; the delivery worker; backoff; tokens per call; the
   end-to-end test with the sample plugin. **MVP.**
5. **US5 contract (P1):** the harness, the sample plugin as template, the generated reference
   with its drift check, the guide.
6. **US3 delivery log (P2):** log and replay routes; retention.
7. **US4 schedules and storage (P2):** cron matcher; runs; storage routes.
8. **Web:** the Plugins page (list, install dialog with settings form, uninstall, new scopes),
   the delivery log and replay, robot labels in Members and timelines.
9. **Polish:** deploy workflow, MANUAL, self-hosting docs, bench (10,000-event fan-out), full
   gates, reviewers.
