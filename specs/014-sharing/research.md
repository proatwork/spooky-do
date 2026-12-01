# Research: Sharing

## R1 Branch names

- **Decision:** `branchName(ref, title)` in `@ppm/shared`:
  1. `ref.toLowerCase()` (`ONB-12` → `onb-12`);
  2. the title through `normalize("NFKD")`, combining marks removed, lower-cased;
  3. every run of characters outside `a-z0-9` becomes one `-`, trimmed at both ends;
  4. `onb-12-<slug>` cut to 60 characters at the last `-` at or before 60. With no slug, just
     the ref.
- **Rationale:** Git accepts these names everywhere, including on case-insensitive file systems.
  60 characters fit in a terminal prompt.
- **Alternatives:** a slug library such as `slugify` transliterates more scripts, but needs a new
  dependency for one call. Cyrillic or CJK titles give just the ref, which is still a valid
  name.

## R2 "Copy as Markdown"

- **Decision:** `taskMarkdown(input, words)` in `@ppm/shared`, with the translated words passed
  in, so the function stays pure and the web decides the language:

  ```md
  [ONB-12 Fix login](https://pm.acme.com/workspace/w1/t/ONB-12)

  **Status:** In progress · **Priority:** High · **Due:** 2026-12-05 · **Labels:** Bug · **Assignees:** Ana, Bo

  Subtasks: 2 of 5 done

  <description>
  ```

  - `[`, `]`, `\` and `` ` `` in the title are escaped with `\`, so the link text stays one
    link.
  - Empty properties are left out. With none, there's no properties line.
  - Priority "None" counts as empty.
- **Rationale:** it renders well in GitHub, GitLab and chat. It uses only data the drawer
  already holds, so it needs no request.

## R3 One clipboard hook

- **Decision:** `useCopy()` in `apps/web/src/lib/clipboard.ts` returns
  `copy(text, doneMessage)` and a `status` with a `role="status"` live region. The message
  clears after 4 seconds. A refusal sets "Couldn't copy. Your browser blocked the clipboard."
  - `InviteLinkNotice` and `InstallationControls` keep their select-on-failure fallback, so
    they call the lower-level `writeClipboard(text): Promise<boolean>`.
- **Rationale:** this is the third place that copies (DRY).

## R4 Comment links

- **Decision:** `taskLink(workspaceId, ref, { highlight: entry.id, through: entry.sequence })`
  builds the absolute URL `origin + /workspace/{id}/t/{ref}?highlight=…&through=…`. This is the
  same address a notification opens (feature 006 R7). The task page already keeps the query
  through sign-in (`decideRedirect` keeps `search`).
- **Rationale:** no new address format, and highlighting is already tested.

## R5 Token storage

- **Decision:** `project` gains:
  - `public_token_hash`: hex SHA-256 of the token, with a unique partial index;
  - `public_token_enc`: the token encrypted with the secrets port;
  - `public_enabled_by` and `public_enabled_at`.

  The token is 32 bytes from `crypto.getRandomValues`, base64url (43 characters). A lookup
  hashes the presented token and finds the project by `public_token_hash`. Turning the link off
  nulls all four columns. Replacing it writes new values in the same update.
- **Turning it on twice** (two tabs) is idempotent: the update sets the columns only
  `where public_token_hash is null`. Then the route reads back whichever token is stored.
- **Rationale:**
  - a database copy holds no working links;
  - the encrypted copy lets members copy the link again;
  - the hash index makes a lookup one indexed probe.
- **Alternatives:**
  - plaintext token: simpler, but a database export would leak working links;
  - hash only: admins would have to replace the link every time someone loses it.

## R6 Public API and allowlist

- **Decision:** `routes/share.ts` and `repositories/share.ts`.
  - Every statement starts from
    `select p.id, p.workspace_id from project p join organization o on o.id = p.workspace_id
    where p.public_token_hash = :hash and p.archived_at is null and o.archivedAt is null`.
    Every query on tasks, labels or columns joins it, so nothing leaves the project.
  - Each request is one `batch()`, so one query:
    - **project:** the project's name, key and description, plus its columns. Columns are the
      live template columns and any column still being emptied (009 R6), each with a task count.
    - **status page:** top-level, live tasks of one column, in `(rank, id)` order, 50 per page
      with a cursor. The first page also gets the column's total.
    - **task:** one live task by number in the project, its parent's number and title, and its
      first 50 live children in `(rank, id)` order, with the count of the rest.
  - Answers are built only from `Public*` zod schemas:
    - `PublicProject`: key, name, description;
    - `PublicColumn`: id, name, category, color, icon, taskCount;
    - `PublicTask`: ref, number, title, columnId, statusCategory, priority, dueDate,
      `progress {done,total}`, `labels [{name,color}]`;
    - `PublicTaskDetail`: `PublicTask` plus description, `parent {ref,title} | null`,
      `subtasks PublicTask[]` and `moreSubtasks`.
  - Mention tokens (`MENTION_PATTERN`) in descriptions become `@…` on the server.
  - The unknown, off, replaced and archived cases all throw the same `NOT_FOUND`.
  - An unknown task number gives `NOT_FOUND` with `TASK_NOT_FOUND` details, so the page can say
    "This task isn't in the shared project."
- **Rationale:** the allowlist means a field added to `Task` later stays private.

## R7 Headers and rate limit

- **Decision:**
  - A middleware on `/api/share/*` runs a new `shareRateLimit`, keyed by IP only (not IP and
    path, because every token is its own path). Answers carry:
    - `Cache-Control: no-store`;
    - `X-Robots-Tag: noindex, nofollow`;
    - `Referrer-Policy: no-referrer`.
  - `servePage` adds the same three headers to `/share/*` pages.
  - The binding is `SHARE_RATE_LIMITER`, 120 a minute. One page load costs 2 to 6 calls.
  - The routes skip CSRF, because they are GET only and read no cookie.
- **Rationale:** constitution VII says always rate limited. Referrers would leak the secret
  address to any site linked from a description.

## R8 Web

- **Decision:**
  - `PUBLIC_PATHS` gains `/share/`.
  - Routes `routes/share/$token/index.tsx` and `routes/share/$token/t/$ref.tsx` sit outside
    `_app`, so they have no shell, no session queries and no live channel. Their client is
    `lib/share.ts` on the typed client.
  - The public task uses `MarkdownView` without mention context, which renders as text.
    Mentions already arrive as `@…`.
  - Project settings gain a "Public link" `SettingsSection`. Everyone sees the state and the
    link; Admins also see the buttons, each behind a `ConfirmDialog`.
  - The project header shows a "Public" badge when `project.publicLink` is true.
    `ProjectSchema` gains `publicLink: boolean`, read as `public_token_hash is not null`, so
    the badge costs no extra query.
- **Rationale:** the public pages must not call any signed-in endpoint. Anything signed-in would
  redirect to sign-in or fail.
