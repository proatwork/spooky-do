/**
 * Task chips (feature 008 User Story 4, FR-017, research R8): `ONB-7`, and a link to a task of
 * this workspace, show as a chip with the task's number, title and status. A reference the
 * reader can't see, or that doesn't exist, stays as it was written. Code is left alone: the rule
 * reads only text tokens, and code spans and blocks are tokens of their own.
 */
import { TASK_REF_PATTERN, taskRefFromLink } from "@ppm/shared";
import type MarkdownItClass from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";

type MarkdownIt = InstanceType<typeof MarkdownItClass>;

/** What a chip shows, by reference. */
export interface ChipTask {
  title: string;
  status: { name: string };
}

/** What the chip rule needs (passed in markdown-it's `env`). */
export interface TaskRefContext {
  workspaceId: string;
  /** The text's references the reader can see; null while they load. */
  tasks: Readonly<Record<string, ChipTask>> | null;
  /** This deployment's origin, for recognising task links. */
  origin: string;
}

interface TaskRefMeta {
  ref: string;
  /** For a task link: the link as written, shown when there's no chip. */
  link?: { href: string; text: string };
}

/** Splits text tokens around references, and turns task links into one reference token. */
function chipTokens(state: { tokens: Token[]; env: unknown; Token: typeof Token }): void {
  const ctx = (state.env as { taskRefs?: TaskRefContext } | undefined)?.taskRefs;
  if (!ctx) return;
  for (const block of state.tokens) {
    if (block.type !== "inline" || !block.children) continue;
    const out: Token[] = [];
    const children = block.children;
    for (let i = 0; i < children.length; i++) {
      const token = children[i] as Token;
      if (token.type === "link_open") {
        const href = token.attrGet("href") ?? "";
        const target = taskRefFromLink(String(href), ctx.origin);
        const close = children.findIndex((t, j) => j > i && t.type === "link_close");
        // Only a link of plain text becomes a chip, so a hidden task's link that holds an image or
        // formatting can still be shown exactly as written.
        const plain = close > i && children.slice(i + 1, close).every((t) => t.type === "text");
        if (target && target.workspaceId === ctx.workspaceId && plain) {
          const text = children
            .slice(i + 1, close)
            .map((t) => t.content)
            .join("");
          const chip = new state.Token("task_ref", "", 0);
          chip.meta = { ref: target.ref, link: { href: String(href), text } } satisfies TaskRefMeta;
          out.push(chip);
          i = close;
          continue;
        }
        // Inside any other link, references stay part of its text.
        const end = close > i ? close : children.length - 1;
        out.push(...children.slice(i, end + 1));
        i = end;
        continue;
      }
      if (token.type !== "text") {
        out.push(token);
        continue;
      }
      let last = 0;
      for (const m of token.content.matchAll(TASK_REF_PATTERN)) {
        const at = m.index ?? 0;
        if (at > last) out.push(textToken(state, token.content.slice(last, at)));
        const chip = new state.Token("task_ref", "", 0);
        chip.meta = { ref: m[0] } satisfies TaskRefMeta;
        out.push(chip);
        last = at + m[0].length;
      }
      if (last === 0) out.push(token);
      else if (last < token.content.length) out.push(textToken(state, token.content.slice(last)));
    }
    block.children = out;
  }
}

function textToken(state: { Token: typeof Token }, content: string): Token {
  const token = new state.Token("text", "", 0);
  token.content = content;
  return token;
}

/** Adds the chip rule and its renderer to a markdown-it instance. */
export function taskRefPlugin(md: MarkdownIt): void {
  md.core.ruler.push("task_ref", (state) => {
    chipTokens(state as unknown as Parameters<typeof chipTokens>[0]);
  });
  const escapeHtml = md.utils.escapeHtml;
  md.renderer.rules.task_ref = (tokens, idx, _options, rawEnv) => {
    const meta = tokens[idx]?.meta as TaskRefMeta | undefined;
    if (!meta) return "";
    const ctx = (rawEnv as { taskRefs?: TaskRefContext } | undefined)?.taskRefs;
    const task = ctx?.tasks?.[meta.ref];
    if (!ctx || !task) {
      // Not a task the reader can see: exactly what was written.
      return meta.link
        ? `<a href="${escapeHtml(md.normalizeLink(meta.link.href))}" target="_blank" rel="noopener noreferrer">${escapeHtml(meta.link.text)}</a>`
        : escapeHtml(meta.ref);
    }
    const href = `/workspace/${encodeURIComponent(ctx.workspaceId)}/t/${encodeURIComponent(meta.ref)}`;
    return `<a href="${escapeHtml(href)}" data-task-ref="${escapeHtml(meta.ref)}" class="inline-flex max-w-full items-baseline gap-1 rounded-md border border-line bg-surface-raised px-1.5 no-underline"><span class="font-mono text-xs text-muted">${escapeHtml(meta.ref)}</span><span class="truncate">${escapeHtml(task.title)}</span><span class="text-xs text-muted">${escapeHtml(task.status.name)}</span></a>`;
  };
}
