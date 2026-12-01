# Receiving webhooks

This page is for anyone who builds a receiver: a URL that gets this workspace's changes as HTTP
requests. Admins create webhooks in **Workspace → Plugins → Webhooks**. The exact payload
schema is generated from the code: see "Webhook payload" in
[plugins/REFERENCE.md](plugins/REFERENCE.md#webhook-payload) and
[plugins/schemas/webhook-payload.json](plugins/schemas/webhook-payload.json).

## What a webhook sends

Each webhook has:
- a name;
- an `https` address;
- the events it sends;
- the projects it covers, either the whole workspace or chosen projects;
- a signing secret.

| Event | When |
|---|---|
| `project.created` | A project is created. Sent only by webhooks for the whole workspace. |
| `task.created` | A task or subtask is created. Carries `parentId` and `depth`. |
| `comment.created` | A comment is posted. The text is cut at 2,000 characters (`comment.truncated`). |
| `task.priority_changed` | A task's priority changes. Carries the old and new priority. |
| `task.status_changed` | A task moves to a column with another status category. Carries the old and new column and category. |
| `attachment.added` | "File attached": a file or a Dropbox link is attached to a task or to one of its comments. A comment's pasted images are sent when the comment is posted. |
| `attachment.removed` | A file or a Dropbox link is removed, also when the comment it was on is deleted. |

The `attachment` block of a file event has the file's `id`, `kind` (`file` or `dropbox`),
`name`, `size` (null for a Dropbox link) and `type`; `data.commentId` says which comment it's on,
if any. Payloads never carry file contents, download addresses or the Dropbox link: `url` opens
the task, where people who can see it download the file.

`comment.created` also fires for replies; `data.parentId` names the comment a reply sits under.

## The request

`POST {your address}` with a JSON body and these headers:

| Header | Value |
|---|---|
| `content-type` | `application/json` |
| `user-agent` | `PPM-Webhooks/1` |
| `PPM-Signature` | `t=<unix seconds>,v1=<hex signature>` |
| `PPM-Event` | The event name, e.g. `task.status_changed` |
| `PPM-Event-Id` | The event ID: the same on every attempt and redelivery |
| `PPM-Test` | `1` on test events only |

A shortened body (the full example is in the reference):

```json
{
  "version": 1,
  "id": "0e8f…:task.status_changed",
  "event": "task.status_changed",
  "occurredAt": 1796083200000,
  "sequence": 12,
  "test": false,
  "workspace": { "id": "w1" },
  "project": { "id": "p1", "key": "PLAT", "name": "Platform" },
  "actor": { "id": "u1", "name": "Bo", "via": "app" },
  "task": { "ref": "PLAT-7", "title": "Fix login", "status": "Done", "toStatus": "Done", "fromStatus": "In progress", "…": "…" },
  "summary": "Bo moved PLAT-7 “Fix login” from In progress to Done.",
  "url": "https://ppm.example.com/workspace/w1/t/PLAT-7"
}
```

`task` is the task as it is when the event is sent. For `task.status_changed`, `fromStatus` and
`toStatus` are the columns this change moved it between; `status` is where it is now, which can
differ if it has moved again since.

If the task or project can't be read any more when the event is sent, `project` and `task` are
`null`, `actor.name` is `null`, and `summary` is generic. The IDs in `subject` and `data` are
always there.

## Check the signature

Every request is signed with the webhook's signing secret. The secret is shown once, when the
webhook is created or the secret is regenerated. Refuse any request that doesn't check out:

1. Split `PPM-Signature` into `t` (the timestamp) and `v1` (the signature).
2. Refuse the request if `t` is more than 5 minutes away from your clock. This stops a captured
   request from being replayed later.
3. Compute HMAC-SHA256 over `"{t}.{raw body}"` with the secret's UTF-8 bytes, as lowercase hex.
   Use the raw body exactly as received, before any JSON parsing.
4. Compare it with `v1` in constant time.
5. Drop events whose `PPM-Event-Id` you've already handled (see "Delivery" below).

Node.js:

```js
import { createHmac, timingSafeEqual } from "node:crypto";

const TOLERANCE_S = 300;

export function verify(rawBody, header, secret, now = Date.now() / 1000) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2)));
  const t = Number(parts.t);
  if (!Number.isFinite(t) || Math.abs(now - t) > TOLERANCE_S) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  const given = Buffer.from(parts.v1 ?? "", "hex");
  const wanted = Buffer.from(expected, "hex");
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}
```

Python:

```python
import hashlib, hmac, time

def verify(raw_body: bytes, header: str, secret: str, tolerance_s: int = 300) -> bool:
    parts = dict(p.split("=", 1) for p in header.split(","))
    t = int(parts.get("t", "0"))
    if abs(time.time() - t) > tolerance_s:
        return False
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, parts.get("v1", ""))
```

The timestamp is new on every attempt, so a retry has a new signature but the same event ID.

## Answering

- **Any 2xx** means delivered. Answer quickly, and do slow work after you've answered.
- **Anything else is a failure and is retried:** another status, a redirect (3xx; redirects
  are never followed), no answer within 10 seconds, or a connection error.
- The first characters of your answer appear in the admin's delivery log. Don't put secrets in
  it.

## Delivery

- **At least once.** An event can arrive more than once. Use `id` (or `PPM-Event-Id`) to do
  your work once.
- **No order.** Events can arrive in any order. `sequence` grows per task or project. If you
  keep state per task, ignore an event whose `sequence` is lower than one you've already handled
  for that task.
- **Retries.** A failed delivery is retried after 1, 5, 15 and 40 minutes, then after 2, 6 and
  15 hours: 8 attempts over about 24 hours. After that it's marked failed.
- **Auto-disable.** When 5 deliveries in a row end failed, the webhook is turned off. The
  workspace's admins are emailed (when email is set up) and the Plugins page says why. Nothing
  is sent while it's off. An admin turns it back on after fixing the receiver, and can
  redeliver what failed from the log.
- **Test events.** "Send test event" sends one event's example with `"test": true` and
  `PPM-Test: 1`. Its IDs don't exist. It's tried once and never counts toward auto-disable.
- **Redelivery.** Admins can redeliver any delivered or failed entry from the log for 30 days.
  It carries the same event ID.

## Which addresses work

The deployment refuses addresses it shouldn't call, both when the webhook is saved and again
before every request:

- the address must be `https`, and can't contain a username or password;
- these are refused: `localhost`, single-label names, and names under `.local`, `.internal`,
  `.lan`, `.home.arpa` and similar;
- IP addresses in loopback, private, link-local (including cloud metadata), carrier-grade NAT,
  multicast or reserved ranges are refused, in any notation, IPv4 or IPv6.

**Receivers on an internal network:** the deployment runs on Cloudflare Workers, which can't
reach private networks. Give the receiver a public `https` address, or put it behind a
[Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/)
and use the tunnel's public hostname.

## Who sees what

- Only workspace admins create, change and delete webhooks, see their addresses and the
  delivery log.
- Members and Viewers see each webhook's name, events, projects and status, but not its
  address. Nobody sees a signing secret after it's shown once.
- A webhook sends data from its workspace only. If the admin who created it leaves the
  workspace, it's turned off until another admin turns it back on and takes it over.
