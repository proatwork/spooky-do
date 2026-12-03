/**
 * The digest email (feature 007 FR-016–FR-020, research R8, R9): entries grouped by workspace,
 * then task, newest first, in the inbox's words, each linking to its exact comment or change.
 * A plain-text part and an HTML part with the same content; inline styles, no images.
 */
import {
  ACCOUNT_SETTINGS_PATH,
  type DigestFrequency,
  describeNotification,
  excerptText,
  type SentenceContext,
} from "@ppm/shared";
import { DIGEST_LANGUAGE, digestT as t } from "../i18n";
import type { InboxNotification, InboxPage } from "../repositories/notifications";
import { escapeHtml } from "./html";

/** Titles and comment lines are cut to this, as the inbox shortens them (spec Edge Cases). */
export const DIGEST_TITLE_MAX = 120;
export const DIGEST_EXCERPT_MAX = 200;

/** Light-theme colours with AA contrast on white (research R9). */
const INK = "#1f2328";
const MUTED = "#59636e";
const LINK = "#0b5cad";
const LINE = "#d1d9e0";
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export interface DigestInput {
  appName: string;
  appUrl: string;
  frequency: Exclude<DigestFrequency, "off">;
  items: readonly InboxNotification[];
  /** Entries in the period in all; more than `items` means "And N more". */
  total: number;
  people: InboxPage["people"];
  columns: InboxPage["columns"];
  unsubscribeUrl: string;
}

export interface DigestEmail {
  subject: string;
  text: string;
  html: string;
}

function cut(text: string, max: number): string {
  const chars = [...text];
  return chars.length > max
    ? `${chars
        .slice(0, max - 1)
        .join("")
        .trimEnd()}…`
    : text;
}

interface Entry {
  summary: string;
  excerpt: string | null;
  deleted: boolean;
  url: string;
}

interface TaskGroup {
  heading: string;
  url: string;
  entries: Entry[];
}

interface WorkspaceGroup {
  name: string;
  tasks: TaskGroup[];
}

/** The deep link the inbox uses: the earliest change, at its timeline entry (006 research R7). */
function entryUrl(appUrl: string, n: InboxNotification): string {
  const target = n.events[0]?.target;
  const path = `${appUrl}/workspace/${encodeURIComponent(n.workspace.id)}/t/${encodeURIComponent(n.task.ref)}`;
  if (!target) return path;
  const search = new URLSearchParams({
    highlight: target.eventId,
    through: String(target.sequence),
  });
  return `${path}?${search}`;
}

/** Workspace → task → entry, each level newest first (FR-016). */
function group(input: DigestInput, ctx: SentenceContext): WorkspaceGroup[] {
  const workspaces = new Map<string, WorkspaceGroup & { tasksById: Map<string, TaskGroup> }>();
  // `items` arrive newest first, so first-seen order is newest-first at every level.
  for (const n of input.items) {
    let ws = workspaces.get(n.workspace.id);
    if (!ws) {
      ws = { name: n.workspace.name, tasks: [], tasksById: new Map() };
      workspaces.set(n.workspace.id, ws);
    }
    let task = ws.tasksById.get(n.task.id);
    if (!task) {
      task = {
        heading: cut(`${n.task.ref} ${n.task.title}`, DIGEST_TITLE_MAX),
        url: `${input.appUrl}/workspace/${encodeURIComponent(n.workspace.id)}/t/${encodeURIComponent(n.task.ref)}`,
        entries: [],
      };
      ws.tasksById.set(n.task.id, task);
      ws.tasks.push(task);
    }
    const text = describeNotification(n, ctx);
    const line = n.excerpt ? excerptText(n.excerpt, input.people).split("\n")[0]?.trim() : "";
    task.entries.push({
      summary: text.via ? `${text.summary} ${text.via}` : text.summary,
      excerpt: line ? cut(line, DIGEST_EXCERPT_MAX) : null,
      deleted: n.excerpt === null && n.events.some((e) => e.commentDeleted),
      url: entryUrl(input.appUrl, n),
    });
  }
  return [...workspaces.values()].map(({ name, tasks }) => ({ name, tasks }));
}

export function renderDigest(input: DigestInput): DigestEmail {
  const ctx: SentenceContext = {
    people: input.people,
    tasks: {},
    columns: Object.entries(input.columns).map(([id, c]) => ({ id, name: c.name })),
    t,
    language: DIGEST_LANGUAGE,
  };
  const groups = group(input, ctx);
  const subject = t(
    input.frequency === "weekly" ? "email.digest.subjectWeekly" : "email.digest.subjectDaily",
    {
      count: input.total,
      appName: input.appName,
    },
  );
  const intro = t("email.digest.intro");
  const rest = input.total - input.items.length;
  const more = rest > 0 ? t("email.digest.more", { count: rest }) : null;
  const inboxUrl = `${input.appUrl}/inbox`;
  const profileUrl = `${input.appUrl}${ACCOUNT_SETTINGS_PATH}`;
  const footer = t("email.digest.footer", { frequency: t(`email.digest.${input.frequency}`) });
  const deletedText = t("notifications.commentDeleted");

  // Plain text (FR-020: readable on its own).
  const lines: string[] = [intro, ""];
  for (const ws of groups) {
    lines.push(ws.name, "=".repeat(Math.min([...ws.name].length, 60)), "");
    for (const task of ws.tasks) {
      lines.push(task.heading);
      for (const e of task.entries) {
        lines.push(`- ${e.summary}`);
        if (e.excerpt) lines.push(`  "${e.excerpt}"`);
        else if (e.deleted) lines.push(`  ${deletedText}`);
        lines.push(`  ${e.url}`);
      }
      lines.push("");
    }
  }
  if (more) lines.push(`${more}: ${inboxUrl}`, "");
  lines.push(
    "--",
    footer,
    `${t("email.digest.profileLink")}: ${profileUrl}`,
    `${t("email.digest.unsubscribeLink")}: ${input.unsubscribeUrl}`,
  );
  const text = lines.join("\n");

  // HTML: one column, system fonts, no images.
  const h = escapeHtml;
  const link = (url: string, label: string, style = "") =>
    `<a href="${h(url)}" style="color:${LINK};${style}">${h(label)}</a>`;
  const body = groups
    .map(
      (ws) =>
        `<h2 style="margin:24px 0 8px;font-size:16px;color:${INK};">${h(ws.name)}</h2>` +
        ws.tasks
          .map(
            (task) =>
              `<h3 style="margin:16px 0 4px;font-size:14px;color:${INK};">${link(task.url, task.heading, "text-decoration:none;")}</h3>` +
              `<ul style="margin:0;padding-left:20px;">${task.entries
                .map(
                  (e) =>
                    `<li style="margin:4px 0;color:${INK};">${link(e.url, e.summary)}` +
                    (e.excerpt
                      ? `<br><span style="color:${MUTED};">${h(e.excerpt)}</span>`
                      : e.deleted
                        ? `<br><em style="color:${MUTED};">${h(deletedText)}</em>`
                        : "") +
                    "</li>",
                )
                .join("")}</ul>`,
          )
          .join(""),
    )
    .join("");
  const html = `<!doctype html><html lang="${DIGEST_LANGUAGE}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${h(subject)}</title></head>
<body style="margin:0;padding:0;background:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;"><tr><td style="padding:24px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;font-family:${FONT};font-size:14px;line-height:1.5;color:${INK};"><tr><td>
<p style="margin:0 0 8px;">${h(intro)}</p>
${body}
${more ? `<p style="margin:24px 0 0;">${link(inboxUrl, more)}</p>` : ""}
<hr style="border:none;border-top:1px solid ${LINE};margin:32px 0 16px;">
<p style="margin:0 0 8px;color:${MUTED};font-size:12px;">${h(footer)}</p>
<p style="margin:0;font-size:12px;">${link(profileUrl, t("email.digest.profileLink"))} · ${link(input.unsubscribeUrl, t("email.digest.unsubscribeLink"))}</p>
</td></tr></table>
</td></tr></table>
</body></html>`;

  return { subject, text, html };
}
