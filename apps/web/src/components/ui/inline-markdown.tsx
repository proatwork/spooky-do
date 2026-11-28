/**
 * A Markdown description shown rendered and edited in place (feature 003 research R14): Write and
 * Preview tabs, saved when focus leaves the editor or with Ctrl+Enter, Escape cancels. Rendered
 * with raw HTML off and link validation (research R12), so a description can't inject markup.
 * Comments render through the same `MarkdownView` (feature 004 research R11), which also turns
 * mention tokens into links to the person's row on the member list (research R6).
 */
import { MENTION_PATTERN } from "@ppm/shared";
import { useRouter } from "@tanstack/react-router";
import MarkdownIt from "markdown-it";
import { type MouseEvent, useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./button";
import { CONTROL_CLASS, ErrorText, LABEL_CLASS } from "./field";
import { useSaveOnUnmount } from "./save-on-unmount";

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true });
// `mention:` is only ever a mention token (below); a malformed one stays text, not a link.
const defaultValidateLink = markdown.validateLink.bind(markdown);
markdown.validateLink = (url) => !/^\s*mention:/i.test(url) && defaultValidateLink(url);
// Links open in a new tab, without giving the opened page access to this one.
const defaultLink = markdown.renderer.rules.link_open;
markdown.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx]?.attrSet("target", "_blank");
  tokens[idx]?.attrSet("rel", "noopener noreferrer");
  return defaultLink
    ? defaultLink(tokens, idx, options, env, self)
    : self.renderToken(tokens, idx, options);
};

/** A person a mention can name: the current name, and whether they're still in the workspace. */
export interface MentionPerson {
  name: string;
  inWorkspace: boolean;
}

/** What the mention rule needs to render a token (passed as markdown-it's `env`). */
export interface MentionContext {
  workspaceId: string;
  people: Readonly<Record<string, MentionPerson>>;
  /** "No longer in this workspace", from the catalogue. */
  formerMember: string;
}

/**
 * `@[label](mention:ID)` at the current position (shared MENTION_PATTERN, anchored). Only IDs of
 * `newId()`'s shape: anything else is left to the other rules, so it stays plain text.
 */
const MENTION_AT = new RegExp(`^${MENTION_PATTERN.source}`);
const AT = 0x40;

// Before the link rule, which would otherwise read the token as a link to "mention:…".
markdown.inline.ruler.before("link", "mention", (state, silent) => {
  if (state.src.charCodeAt(state.pos) !== AT) return false;
  const match = MENTION_AT.exec(state.src.slice(state.pos));
  if (!match) return false;
  if (!silent) {
    const token = state.push("mention", "", 0);
    token.meta = { label: match[1], userId: match[2] };
  }
  state.pos += match[0].length;
  return true;
});

markdown.renderer.rules.mention = (tokens, idx, _options, rawEnv) => {
  const env = (rawEnv ?? {}) as Partial<MentionContext>;
  const meta = tokens[idx]?.meta as { label: string; userId: string } | undefined;
  if (!meta) return "";
  const { label, userId } = meta;
  const person = env.people?.[userId];
  const name = markdown.utils.escapeHtml(`@${person?.name ?? label}`);
  const link = env.workspaceId
    ? `<a href="/workspace/${encodeURIComponent(env.workspaceId)}/members#member-${userId}" data-mention="${userId}" class="font-medium">${name}</a>`
    : `<span class="font-medium">${name}</span>`;
  const former =
    person && !person.inWorkspace && env.formerMember
      ? ` <span class="text-muted">(${markdown.utils.escapeHtml(env.formerMember)})</span>`
      : "";
  return link + former;
};

export function renderMarkdown(source: string, mentions?: MentionContext): string {
  return markdown.render(source, { ...mentions } as Record<string, unknown>);
}

export function MarkdownView({
  source,
  mentions,
}: {
  source: string;
  /** Renders mention tokens as links with the people's current names. */
  mentions?: MentionContext;
}) {
  const html = useMemo(() => renderMarkdown(source, mentions), [source, mentions]);
  const router = useRouter({ warn: false });
  // Mention links stay inside the app instead of reloading the page.
  function onClick(e: MouseEvent<HTMLDivElement>) {
    const link = (e.target as HTMLElement).closest?.("a[data-mention]");
    if (!link || !router || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) {
      return;
    }
    e.preventDefault();
    void router.navigate({ href: link.getAttribute("href") ?? "/" });
  }
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: delegates clicks on the links inside.
    // biome-ignore lint/a11y/useKeyWithClickEvents: links already work from the keyboard.
    <div
      onClick={onClick}
      className="markdown text-sm leading-relaxed break-words text-ink [&_a]:underline [&_code]:rounded-sm [&_code]:bg-hover [&_code]:px-1 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:font-semibold [&_li]:ml-5 [&_ol]:list-decimal [&_p+p]:mt-2 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-hover [&_pre]:p-3 [&_ul]:list-disc"
      // markdown-it with `html: false` escapes raw HTML and validates link targets.
      // biome-ignore lint/security/noDangerouslySetInnerHtml: sanitised by markdown-it as above.
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

export function InlineMarkdown({
  label,
  value,
  onSave,
  readOnly = false,
  maxLength,
}: {
  label: string;
  value: string;
  onSave: (value: string) => Promise<void>;
  readOnly?: boolean;
  maxLength?: number;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing) {
      setShown(value);
      setDraft(value);
    }
  }, [value, editing]);

  // Closing the task drawer mid-edit keeps the edit, as leaving the editor does (feature 005).
  useSaveOnUnmount(editing, draft, value, onSave, true);

  async function save() {
    setEditing(false);
    setTab("write");
    if (draft === value) return;
    setShown(draft);
    setError(null);
    try {
      await onSave(draft);
    } catch (e) {
      setShown(value);
      setDraft(value);
      setError(e instanceof Error && e.message ? e.message : t("tasks.saveFailed"));
    }
  }

  const header = (
    <div className="flex items-center justify-between gap-2">
      <span id={`${id}-label`} className={LABEL_CLASS}>
        {label}
      </span>
      {!editing && !readOnly ? (
        <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
          {t("tasks.edit", { field: label })}
        </Button>
      ) : null}
    </div>
  );

  if (!editing) {
    return (
      <section aria-labelledby={`${id}-label`} className="flex flex-col gap-2">
        {header}
        {shown ? (
          <MarkdownView source={shown} />
        ) : (
          <p className="text-sm text-muted">{t("tasks.noDescription")}</p>
        )}
        {error ? <ErrorText>{error}</ErrorText> : null}
      </section>
    );
  }

  return (
    <section
      aria-labelledby={`${id}-label`}
      className="flex flex-col gap-2"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) void save();
      }}
    >
      {header}
      <div role="tablist" aria-label={label} className="flex gap-1">
        {(["write", "preview"] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={tab === name}
            onClick={() => setTab(name)}
            className="min-h-7 rounded-md border border-transparent px-2.5 text-sm text-ink hover:bg-hover aria-selected:border-line-strong aria-selected:font-semibold"
          >
            {t(name === "write" ? "tasks.write" : "tasks.preview")}
          </button>
        ))}
      </div>
      {tab === "write" ? (
        <textarea
          aria-labelledby={`${id}-label`}
          // biome-ignore lint/a11y/noAutofocus: the person just asked to edit this field.
          autoFocus
          rows={8}
          value={draft}
          maxLength={maxLength}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void save();
            if (e.key === "Escape") {
              // Cancels the edit only; a drawer or dialog around it stays open.
              e.stopPropagation();
              setDraft(value);
              setEditing(false);
              setTab("write");
            }
          }}
          className={`${CONTROL_CLASS} min-h-40 font-mono`}
        />
      ) : (
        <div role="tabpanel" className="min-h-40 rounded-md border border-line p-3">
          {draft ? (
            <MarkdownView source={draft} />
          ) : (
            <p className="text-sm text-muted">{t("tasks.noDescription")}</p>
          )}
        </div>
      )}
    </section>
  );
}
