# Research: Slack and Microsoft Teams integrations (official docs only)

Researched 2026-12-01. Every fact has a source URL. "UNCONFIRMED" = not found on an official page that was fetched. "(memory)" = from training data, not verified.

Architecture note: the plugin Worker has outbound HTTPS only. Everything marked INBOUND below (Slack Events API, Teams bot/messaging extension) cannot work until the platform can receive HTTP. Outbound-only features: Slack incoming webhook, Slack Web API DMs, Teams Workflows webhook.

---

## Slack

### 1. Incoming webhooks

Source: https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/

- Host: `hooks.slack.com`. Example URL on the page: `https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX`. The URL is a secret.
- GovSlack uses `slack-gov.com` instead of `slack.com` for API calls (same page). Whether GovSlack webhooks use a different host: UNCONFIRMED.
- Exact hostnames suffice (`hooks.slack.com`); no wildcard needed.
- Request: `POST`, `Content-type: application/json`. Documented body fields: `text` (missing -> `no_text`), `blocks` (optional), `thread_ts` (reply in thread; the webhook response does not return a `ts`). No other fields documented. Channel, username and icon cannot be overridden; they come from the app config. Webhooks cannot delete messages.
- Success: HTTP 200, plain-text body `ok`.
- Error identifiers listed (the page does NOT map them to HTTP codes): `action_prohibited` (admin restricted posting; don't retry), `channel_is_archived`, `invalid_payload` (malformed JSON or bad escaping), `invalid_token`, `no_active_hooks`, `no_service` (disabled/removed/invalid), `no_service_id`, `no_team`, `no_text`, `posting_to_general_channel_denied`, `team_disabled`, `too_many_attachments` (more than 100), `user_not_found`, `channel_not_found`. The page says only that 400, 403 and 404 occur and never mentions 410.
- The specific pairing 404/no_service, 410/channel_is_archived, 403/action_prohibited, 400/invalid_payload: UNCONFIRMED in official docs (memory only). Handle by status class plus body text.
- Rate limit: https://docs.slack.dev/apis/web-api/rate-limits/ says apps "may post no more than one message per second per channel", including via incoming webhooks. Short bursts are allowed. Exceeding it returns HTTP 429 with a `Retry-After` header (seconds). The webhook page itself is silent on rate limits.
- Block Kit limits:
  - 50 blocks per message (100 in modals/Home tabs): https://docs.slack.dev/reference/block-kit/blocks/
  - Section `text`: 1 to 3000 chars. Section `fields`: max 10 items, 2000 chars each. `block_id`: max 255: https://docs.slack.dev/reference/block-kit/blocks/section-block/
  - Header `text`: max 150 chars, must be `plain_text`: https://docs.slack.dev/reference/block-kit/blocks/header-block/
  - Message `text` for chat.postMessage: recommended <= 4000 chars; over 40,000 is truncated: https://docs.slack.dev/reference/methods/chat.postMessage/ (webhook-specific text limit: UNCONFIRMED).
- Escaping and links: https://docs.slack.dev/messaging/formatting-message-text/
  - Replace `&` with `&amp;`, `<` with `&lt;`, `>` with `&gt;` in literal text. Don't encode the entire text (that would break `<url|text>` and mentions).
  - Links: `<https://docs.slack.dev/>` and `<https://docs.slack.dev/|link text>`; mailto: `<mailto:a@b.com|Email>`.
  - Mentions: `<@U012AB3CD>`, `<#C123ABC456>`, `<!subteam^ID>`, `<!here>`, `<!channel>`, `<!everyone>`.
  - Improper escaping can cause `invalid_payload` (webhook page).

### 2. Webhook without a Slack app?

- Current path requires an app: https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/. Admin steps: create (or reuse) an app -> enable "Activate Incoming Webhooks" -> "Add New Webhook to Workspace" -> pick channel -> Authorize (for a private channel the user must already be a member) -> copy the URL under "Webhook URLs for Your Workspace". Programmatic alternative: request the `incoming-webhook` scope in OAuth; the response has `incoming_webhook.url`.
- Legacy custom-integration webhooks still exist but are discouraged: https://docs.slack.dev/legacy/legacy-custom-integrations/legacy-custom-integrations-incoming-webhooks says "we recommend that all legacy custom integrations should migrate to Slack apps"; they can't send files or use interactivity. The page does not say how to create one. Whether new legacy webhooks can still be created: UNCONFIRMED. The creation freeze announced in https://docs.slack.dev/changelog/2024-04-discontinuing-new-creation-of-classic-slack-apps-and-custom-bots/ is for classic apps and legacy custom BOTS (title says "custom bots"); a search summary reported no freeze for webhooks, not verified.
- Recommendation: design for app-based webhooks (a per-workspace app with `incoming-webhook`; no distribution needed, admin can create it as a private app).
- Classic apps: the search summary gave 2026-03-31 and 2026-11-16 deprecation dates and also "paused"; status UNCONFIRMED (source list: https://docs.slack.dev/changelog/). Not relevant to granular-scope apps.

### 3. Link unfurling (INBOUND)

Sources: https://docs.slack.dev/messaging/unfurling-links-in-messages/ , https://docs.slack.dev/reference/events/link_shared/ , https://docs.slack.dev/apis/events-api/ , https://docs.slack.dev/apis/events-api/using-http-request-urls/ , https://docs.slack.dev/authentication/verifying-requests-from-slack/

- Flow: user posts a URL on a registered domain -> Slack POSTs a `link_shared` event to your Request URL (fields include `channel`, `user`, `message_ts`, `unfurl_id`, `source`, `links[{domain,url}]`, `thread_ts` if threaded; no message text) -> you reply 200 fast -> call `chat.unfurl`.
- Composer: pasting into the composer fires `link_shared` with `source: "composer"` and `channel: "COMPOSER"`; a second event with `source: "conversations_history"` follows when the message is sent.
- Scopes: `links:read` (receive link events) and `links:write` (unfurl). Bot token recommended. Event subscription `link_shared`.
- App config: Event Subscriptions page -> "App unfurl domains". Up to 5. Hostname only (no protocol/path/query). Subdomains match; registering a subdomain excludes the naked domain. Changing domains requires reinstalling. URLs need http(s); IP addresses and Unicode domains are not supported. Register only domains you own. Self-hosters register their own PPM hostname.
- `chat.unfurl`: required token plus either (`channel` + `ts`) or (`unfurl_id` + `source`). `unfurls` is a map keyed by URL, each value `{blocks, preview?}`; form-encoded requests need the JSON map URL-encoded. Returns `{"ok": true}`. Possible `invalid_blocks`. Auth flow options: `user_auth_required`, `user_auth_url`, `user_auth_message`, `user_auth_blocks`.
- Visibility: "Anyone in the channel can see app unfurls." `user_auth_required` only gates who can trigger it; the result is still visible to the whole conversation. So a private PPM link unfurl leaks title/details to everyone in the channel, not just those with PPM access. Design for that (show minimal data or per-user auth prompt).
- No handler -> Slack falls back to OpenGraph/X Card crawling.
- Request signing:
  - Headers: `X-Slack-Signature`, `X-Slack-Request-Timestamp`.
  - Base string: `v0:<timestamp>:<raw body>`. HMAC-SHA256 with the app Signing Secret, hex digest, prefixed `v0=`.
  - Reject if timestamp differs from local time by more than 5 minutes. Compare with a constant-time function. Use the raw body, before JSON parsing.
- `url_verification` handshake: body `{"token": "...", "challenge": "...", "type": "url_verification"}`. Respond HTTP 200 with the challenge as `text/plain`, or form-encoded `challenge=`, or JSON `{"challenge": "..."}`.
- Timing: respond with 2xx within 3 seconds, else the attempt counts as failed (events page). The `url_verification` page states no deadline.
- Retries: up to 3 (immediately, +1 min, +5 min). Headers `x-slack-retry-num` (1..3) and `x-slack-retry-reason` (`http_timeout`, `too_many_redirects`, `connection_failed`, `ssl_error`, `http_error`, `unknown_error`). A non-200 response containing `x-slack-no-retry: 1` suppresses redelivery. Delayed Events feature adds hourly retries for 24h. Events older than 2h are not delivered by default.
- Disable thresholds: subscription temporarily disabled if over 95% of deliveries fail in 60 min; apps under 1,000 events/hour are exempt. Slack follows up to two 301/302 redirects.
- Socket Mode as an outbound-only alternative to Request URLs: not researched here, UNCONFIRMED (not fetched). Worth a follow-up since the plugin has no inbound HTTP: https://docs.slack.dev/apis/events-api/using-socket-mode/ (unfetched URL, from memory). Note Workers cannot easily hold long WebSockets as a client without a Durable Object.

### 4. DMs to individual users (outbound only)

- `chat.postMessage`: https://docs.slack.dev/reference/methods/chat.postMessage/. Scope `chat:write` (bot or user token). Passing a user ID (`U...`) as `channel` opens/uses the DM; `channel_not_found` if the app can't DM that user. Special rate limit: ~1 msg/sec per channel plus a workspace-wide cap in the several-hundred-per-minute range. Errors include `not_in_channel`, `is_archived`, `msg_blocks_too_long`, `invalid_blocks`, `ratelimited` (check `Retry-After`).
- `users.lookupByEmail`: https://docs.slack.dev/reference/methods/users.lookupByEmail/. Scope `users:read.email` (bot or user token). Tier 3 (50+/min). Arg `email` (required). Error `users_not_found` (invalid email or deactivated user).
- `conversations.open`: https://docs.slack.dev/reference/methods/conversations.open/. Bot scopes `channels:manage`, `groups:write`, `im:write`, `mpim:write`. Tier 3. Args: `users` (1 to 8 IDs, comma separated; one ID = 1:1 DM), `channel` (resume an existing IM), `return_im`. Optional, because chat.postMessage with a user ID already works.
- Tier table: https://docs.slack.dev/apis/web-api/rate-limits/ Tier 1 >=1/min, Tier 2 >=20/min, Tier 3 >=50/min, Tier 4 >=100/min, Special varies. Per method, per workspace, per minute. 429 + `Retry-After`.
- API host: `slack.com` (`https://slack.com/api/<method>`); the docs fetched only mention that GovSlack uses `slack-gov.com`. The explicit `https://slack.com/api/` base URL on the fetched pages: UNCONFIRMED (memory). Exact host list for the allowlist: `hooks.slack.com`, `slack.com`.

---

## Microsoft Teams

### 5. Office 365 Connectors / Incoming Webhook status, and the Workflows replacement

- Retired. https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/add-incoming-webhook (updated 2026-10-28): "Office 365 Connectors in Teams, including connector-based Incoming Webhooks, were retired in May 2026."
- Timeline, https://devblogs.microsoft.com/microsoft365dev/retirement-of-office-365-connectors-within-microsoft-teams/ (latest update 2026-04-14): creation of new connectors blocked 2024-08-15; deadline for URL updates extended repeatedly (2025-01-31, 2026-03-31, 2026-04-30); final rollout 2026-05-18 to 2026-05-22, after which connectors "will no longer function." Private channel support in Workflows by 2026-04-20.
- Replacement: Workflows app / Power Automate, trigger "When a Teams webhook request is received". Admin steps (same add-incoming-webhook page): channel "..." -> Workflows -> template "Send webhook alerts to a channel" (or create from scratch) -> configure -> Save -> copy the webhook link. Workflows are owned by a user, not the channel (orphan-flow risk if the owner leaves; add co-owners): https://learn.microsoft.com/en-us/microsoftteams/m365-custom-connectors
- Trigger auth: https://learn.microsoft.com/en-us/connectors/teams/ and https://learn.microsoft.com/en-us/power-automate/oauth-authentication. Options: "Anyone" (no token; passing an auth token header then makes the POST fail), "Any user in my tenant", "Specific users in my tenant" (require an Entra bearer token with `aud` = `https://service.flow.microsoft.com/` in the public cloud, plus `iss`, `tid`, and optionally `oid`). Only POST is supported. Recommended for a self-hosted plugin: "Anyone" for simplicity (URL carries a SAS secret), or tenant auth if you can mint Entra tokens.
- Payload accepted (https://learn.microsoft.com/en-us/microsoftteams/platform/webhooks-and-connectors/how-to/connectors-using): Adaptive Card and MessageCard. Exact wrapper:
  ```json
  {"type":"message","attachments":[{"contentType":"application/vnd.microsoft.card.adaptive","contentUrl":null,"content":{"$schema":"http://adaptivecards.io/schemas/adaptive-card.json","type":"AdaptiveCard","version":"1.2","body":[{"type":"TextBlock","text":"..."}]}}]}
  ```
  A bare `{"text":"Hello from a webhook workflow!"}` is shown as the example on the add-incoming-webhook page. MessageCard renders but has no HttpPOST buttons. All card text fields support basic Markdown, no HTML. Messages post as the Workflows (flow) bot; icon/name customization is not available (devblog).
- Adaptive Card versions: https://learn.microsoft.com/en-us/microsoftteams/platform/task-modules-and-cards/cards/cards-reference says Teams supports v1.6 or earlier for bot cards and other capabilities, and mobile supports up to 1.6. The incoming-webhook doc examples use `1.2` (and 1.0/1.3 elsewhere). In incoming webhooks all native elements except `Action.Submit` work; supported actions `Action.OpenUrl`, `Action.ShowCard`, `Action.ToggleVisibility` (and `Action.Execute` per cards-reference). Recommendation: use version 1.2 to stay safe. Link unfurling cards: 1.3 and earlier (see section 6).
- Size limit: 28 KB per message; exceeding it returns an error (add-incoming-webhook page, linking https://learn.microsoft.com/en-us/microsoftteams/limits-specifications-teams).
- Rate limits: two sources.
  - Teams page (connectors-using / add-incoming-webhook): 4 requests/sec, 60 per 30s, 100 per 3600s, 150 per 7200s, 1800 per 86400s. This table is under the connector heading; whether it still applies to Workflows webhooks: UNCONFIRMED. The page says connectors "do not throw 429s" and you must read the body for "Microsoft Teams endpoint returned HTTP error 429".
  - Power Automate trigger throttling (https://learn.microsoft.com/en-us/connectors/teams/): per performance profile; ~1,000 concurrent inbound calls; invoke calls per 5 min 4,500 (Low) / 45,000 (others); same as https://learn.microsoft.com/en-us/power-automate/limits-and-config runtime endpoint limits.
- Response codes: success code (202 vs 200) for the Workflows webhook: UNCONFIRMED in official docs fetched (memory: 202 Accepted). The old connector returned body `1` (connectors-using page). Do not depend on the exact code; treat 2xx as accepted and note acceptance does not mean the Teams post succeeded (the flow runs asynchronously, failures show in flow run history).
- URL hosts (https://learn.microsoft.com/en-us/troubleshoot/power-platform/power-automate/flow-run-issues/triggers-troubleshoot): on Logic Apps-architecture environments the old `logic.azure.com` trigger URLs stopped working 2025-11-30; new URLs displayed in the trigger card replaced them. From 2026-06-02 the proxy layer adds a scale-unit identifier to the path (`/direct/cu/20/workflows/...` instead of `/direct/workflows/...`); the old URL form keeps working. The page does not give the new hostname.
- Hostname for the allowlist: https://learn.microsoft.com/en-us/power-automate/ip-address-configuration lists, for the "When an HTTP request is received" trigger, the domains `*.api.powerplatform.com` and `*.logic.azure.com` (public cloud); `*.logic.azure.us` plus `*.api.gov.powerplatform.microsoft.us` / `*.api.high.powerplatform.microsoft.us` / `*.api.appsplatform.us` (US gov); `*.logic.azure.cn` plus `*.api.powerplatform.partner.microsoftonline.cn` (China). Example old-style host in docs: `https://prod-00.westus.logic.azure.com:443/` (limits-and-config) and `https://xxxxx.logic.azure.com:443/xxxxxxxxx` (connectors/teams). The specific form `<id>.<region>.environment.api.powerplatform.com` is UNCONFIRMED in these pages (memory). Tenant/region-specific hostnames mean a pure exact-hostname allowlist is impractical: the allowlist must support wildcard (or per-install exact host derived from the pasted webhook URL, which is the better design: allow exactly the host of the URL the admin configured).
- URL length: new URLs may exceed 255 characters, especially with SAS auth (troubleshoot page). Make sure the settings storage column is not limited to 255.

### 6. Link unfurling in Teams (INBOUND)

Sources: https://learn.microsoft.com/en-us/microsoftteams/platform/messaging-extensions/how-to/link-unfurling , https://learn.microsoft.com/en-us/azure/bot-service/rest-api/bot-framework-rest-connector-authentication , https://learn.microsoft.com/en-us/azure/bot-service/bot-service-quickstart-registration

- Needs a Teams app whose manifest has `composeExtensions[].botId` and `messageHandlers: [{type:"link", value:{domains:[...]}}]`. Wildcards allowed, e.g. `*.example.com` matches exactly one label; `*.*.example.com` for two. No domains you don't control; TLDs prohibited. Commands are not required. Your bot receives `invoke` named `composeExtension/queryLink` with `value.url`. Respond with `composeExtension: {type:"result", attachmentLayout:"list", attachments:[{contentType:"application/vnd.microsoft.card.adaptive", content:{...}, preview:{...}}]}`. A `preview` property is required; only the first card is used. Supported card types: Adaptive, Thumbnail, Hero, Connector card. Adaptive Cards 1.3 and earlier. Result cached 30 minutes (`setCachePolicy` with `{"type":"no-cache"}` in `suggestedActions` disables). Mobile: only links that need no auth.
- Zero-install variant: `supportsAnonymizedPayloads: true` and handle `composeExtension/anonymousQueryLink` (no Universal Actions cards; auth type strips action buttons).
- Note: the card is posted by the user into the compose box (the unfurl is visible to whoever the message is shared with), similar to Slack.
- What a self-hoster needs:
  - A bot identity: an Azure Bot resource created in the Azure portal ("Create a resource" -> Azure Bot) per https://learn.microsoft.com/en-us/azure/bot-service/bot-service-quickstart-registration. Whether an Azure subscription is strictly required: the page describes only the Azure portal path, which needs a subscription; a subscription-free route via Developer Portal for Teams: UNCONFIRMED (memory says Teams Developer Portal can register a bot, not verified). Pricing/free tier: UNCONFIRMED here.
  - App types: user-assigned managed identity, single-tenant, multi-tenant. "Multi-tenant bot creation will be deprecated after July 31, 2025" (existing ones keep working), so use single-tenant (needs `MicrosoftAppId`, `MicrosoftAppPassword`, `MicrosoftAppTenantId`). Managed identity does not fit a Cloudflare Worker (it is an Azure-hosted mechanism), so single-tenant + client secret.
  - Entra app registration comes with the bot (the "Microsoft App ID" + client secret; secrets are created under Certificates + secrets).
  - A messaging endpoint URL on a public HTTPS host (inbound).
  - Teams app package (manifest zip) uploaded by an admin via Teams admin center (Manage apps -> Upload new app) or sideloaded; zero-install testing instructions are on the link-unfurling page.
- Outbound auth (bot -> Connector): `POST https://login.microsoftonline.com/<TENANT-ID>/oauth2/v2.0/token` (single-tenant; multi-tenant uses `botframework.com` in place of the tenant ID), form body `grant_type=client_credentials&client_id=<appId>&client_secret=<secret>&scope=https://api.botframework.com/.default`. Response: `{token_type, expires_in: 3600, ext_expires_in, access_token}`. Send `Authorization: Bearer <token>` to the Connector at the activity's `serviceUrl` (examples show `https://smba.trafficmanager.net/teams/v3/conversations/{id}/activities`). Cache the token and refresh. Never send it to other services.
- Inbound auth (Connector -> bot): JWT in `Authorization: Bearer`. Fetch OpenID metadata `GET https://login.botframework.com/v1/.well-known/openidconfiguration` -> `jwks_uri` `https://login.botframework.com/v1/.well-known/keys` (JWK plus `endorsements`; refresh at least every 24h). Validate: issuer `https://api.botframework.com`; audience = bot's Microsoft App ID; within validity (5 min clock skew); valid RS256 signature from the key set; `serviceUrl` claim equals the activity's root `serviceUrl`; channel endorsement check (reject with 403 if required endorsement missing). (Docs mention `iss` in sample outbound token `https://sts.windows.net/<tid>/`; that is the token you send, not what you verify.) Never offer a way to disable validation.
- Hosts for outbound allowlist: `login.microsoftonline.com`, `login.botframework.com` (JWKS), the `serviceUrl` host (public global default `smba.trafficmanager.net`, plus regional `smba.trafficmanager.net/<region>/` per activity; GCC `smba.infra.gcc.teams.microsoft.com`, GCC High `smba.infra.gov.teams.microsoft.us`, DoD `smba.infra.dod.teams.microsoft.us` per the proactive messages page), and `graph.microsoft.com` if installing apps. Since `serviceUrl` comes from the incoming activity, it should be validated against an allowlist, not trusted blindly.

### 7. Proactive 1:1 messages from a bot

Sources: https://learn.microsoft.com/en-us/microsoftteams/platform/bots/how-to/conversations/send-proactive-messages , https://learn.microsoft.com/en-us/microsoftteams/platform/graph-api/proactive-bots-and-messages/graph-proactive-bots-and-messages

- Requirements: the app must be installed for the user (personal scope) or the user must be in a team where it is installed. If not installed in personal scope when addressing by `aadObjectId`, the bot gets 403 `ForbiddenOperationException`.
- Address by Entra user object ID (`aadObjectId`). Email and UPN cannot be used to address proactive messages in any scope (so Graph lookup of the user is needed first, e.g. by email/UPN -> object ID; Graph user lookup permission not researched, UNCONFIRMED: likely `User.ReadBasic.All`, memory).
- Create the conversation once: `POST {serviceUrl}v3/conversations` with body `{"bot":{"id":"28:<botId>"},"members":[{"id":"<userId or aadObjectId>"}],"channelData":{"tenant":{"id":"<tenantId>"}}}`; the response is `{"id":"<conversationId>"}`; store it. Then `POST {serviceUrl}/v3/conversations/{conversationId}/activities` with the bearer token. If no activity-supplied `serviceUrl`, use the global `https://smba.trafficmanager.net/teams/`. The doc warns against hardcoding.
- Updating: `PUT {serviceUrl}/v3/conversations/{conversationId}/activities/{activityId}`.
- Blocked/uninstalled: 403 with `subCode: MessageWritesBlocked` (errorCode 209).
- Proactive install via Graph: https://learn.microsoft.com/en-us/microsoftteams/platform/graph-api/proactive-bots-and-messages/graph-proactive-bots-and-messages
  - Application permission `TeamsAppInstallation.ReadWriteSelfForUser.All` (and `...ForTeam.All` for teams). Needs `webApplicationInfo` in the manifest with the Entra app ID. A Microsoft Entra admin must grant consent. Delegated permissions are not suitable.
  - The app must be in the organization's app catalog or the Teams Store.
  - Get app catalog ID: `GET https://graph.microsoft.com/v1.0/appCatalogs/teamsApps?$filter=externalId eq '{IdFromManifest}'`.
  - Check install: `GET https://graph.microsoft.com/v1.0/users/{user-id}/teamwork/installedApps?$expand=teamsApp&$filter=teamsApp/id eq '{teamsAppId}'`.
  - Install: `POST https://graph.microsoft.com/v1.0/users/{user-id}/teamwork/installedApps` body `{"teamsApp@odata.bind":"https://graph.microsoft.com/v1.0/appCatalogs/teamsApps/{teamsAppId}"}`.
  - After install, retrieve the `conversationId` (from `conversationUpdate`, which arrives INBOUND, or by creating the conversation as above).
- The Graph token is a separate token from the bot token: client credentials against the same Entra app with scope `https://graph.microsoft.com/.default` (memory, not fetched in these pages; UNCONFIRMED here).

---

## Implications for the plugin allowlist and design (my reading, not from docs)

- Slack outbound-only: `hooks.slack.com` (webhook), `slack.com` (Web API). Exact hostnames are enough.
- Teams Workflows webhook: allowlist cannot be a fixed exact host. Official docs list `*.api.powerplatform.com` and `*.logic.azure.com` (public cloud); sovereign clouds use other domains. Either support wildcard entries or let the allowlist entry be derived from the webhook URL the admin saves (exact host per install).
- Teams bot (DMs, link unfurl) additionally needs `login.microsoftonline.com`, `login.botframework.com`, `smba.trafficmanager.net` (and regional variants), `graph.microsoft.com`; and the unfurl/`conversationUpdate` parts need inbound HTTP.
- Slack link unfurl and Teams queryLink both need inbound HTTP; neither is possible with an outbound-only plugin. Slack's Socket Mode may be a workaround (UNCONFIRMED, not researched).

## Unconfirmed list (needs a follow-up or live test)

1. Exact HTTP status per Slack webhook error (404/410/403/400 mapping).
2. Whether legacy Slack webhooks can still be created.
3. Teams Workflows webhook success status code (202?) and whether the 4/sec table applies.
4. New Workflows webhook hostname form (`*.environment.api.powerplatform.com`?).
5. Azure subscription strictly required for a Teams bot; free-tier details; Developer Portal registration alternative.
6. Graph permission and token scope for resolving user email to Entra object ID.
7. Slack Socket Mode details.
