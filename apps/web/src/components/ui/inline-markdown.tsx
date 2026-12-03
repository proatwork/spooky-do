/**
 * A Markdown description shown rendered and edited in place (feature 003 research R14): Write and
 * Preview tabs, saved when focus leaves the editor or with Ctrl+Enter, Escape cancels. Rendered
 * with raw HTML off and link validation (research R12), so a description can't inject markup.
 * Comments render through the same `MarkdownView` (feature 004 research R11), which also turns
 * mention tokens into links to the person's row on the member list (research R6). Images show only
 * when they are the task's own live files (feature 008 FR-012, research R5).
 */
import {
  attachmentContentPath,
  attachmentIdFromSrc,
  MENTION_PATTERN,
  workspaceSettingsPath,
} from "@ppm/shared";
import { useRouter } from "@tanstack/react-router";
import MarkdownIt from "markdown-it";
import {
  createContext,
  type MouseEvent,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { useTaskRefs } from "../../lib/task-refs";
import { useTextUploads, withoutPlaceholders } from "../../lib/text-uploads";
import { Button } from "./button";
import { CONTROL_CLASS, ErrorText, LABEL_CLASS } from "./field";
import { type ChipTask, type TaskRefContext, taskRefPlugin } from "./markdown-rules";
import { useSaveOnUnmount } from "./save-on-unmount";
import { taskListPlugin, toggleTaskLine } from "./task-list";
import { TextUploadList } from "./text-upload-list";

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true });
markdown.use(taskRefPlugin);
markdown.use(taskListPlugin);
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
    ? `<a href="${workspaceSettingsPath(env.workspaceId, "members")}#member-${userId}" data-mention="${userId}" class="font-medium">${name}</a>`
    : `<span class="font-medium">${name}</span>`;
  const former =
    person && !person.inWorkspace && env.formerMember
      ? ` <span class="text-muted">(${markdown.utils.escapeHtml(env.formerMember)})</span>`
      : "";
  return link + former;
};

/**
 * The files images in a text may show (feature 008 FR-012): the task's live files, its comments'
 * included, by ID. Null while they load, so nothing reads as removed before the list arrives.
 */
export interface AttachmentImages {
  workspaceId: string;
  files: Readonly<Record<string, { name: string; previewType: string | null }>> | null;
  /** "File removed", from the catalogue. */
  removed: string;
}

/** Provided around a task's texts; without it, attached images show their names as text. */
export const AttachmentImagesContext = createContext<AttachmentImages | null>(null);

const escapeHtml = (text: string) => markdown.utils.escapeHtml(text);
const PLAIN_LINK = 'target="_blank" rel="noopener noreferrer"';

/**
 * Images (research R5): an `attachment:` ID among the task's files shows the file, a preview for
 * the four image types and a download link otherwise; one that isn't shows "File removed". Every
 * other source becomes a plain link, never loaded, so no image can track a reader.
 */
markdown.renderer.rules.image = (tokens, idx, options, rawEnv, self) => {
  const token = tokens[idx];
  if (!token) return "";
  const src = String(token.attrGet("src") ?? "");
  const alt = self.renderInlineAsText(token.children ?? [], options, rawEnv);
  const images = (rawEnv as { attachments?: AttachmentImages } | undefined)?.attachments;
  const id = attachmentIdFromSrc(src);
  if (id) {
    if (!images?.files) return `<span class="text-muted">${escapeHtml(alt)}</span>`;
    const file = images.files[id];
    if (!file) {
      return `<span class="text-muted italic" data-file-removed="">${escapeHtml(images.removed)}</span>`;
    }
    const href = escapeHtml(attachmentContentPath(images.workspaceId, id));
    if (file.previewType) {
      return `<a href="${href}" ${PLAIN_LINK} class="inline-block"><img src="${href}" alt="${escapeHtml(alt)}" loading="lazy" class="my-1 max-h-96 max-w-full rounded-md"></a>`;
    }
    return `<a href="${href}" download="${escapeHtml(file.name)}">${escapeHtml(alt || file.name)}</a>`;
  }
  if (/^https?:/i.test(src)) {
    return `<a href="${escapeHtml(src)}" ${PLAIN_LINK}>${escapeHtml(alt || src)}</a>`;
  }
  // An upload's placeholder, or a source that is neither: its words only.
  return `<span class="text-muted">${escapeHtml(alt)}</span>`;
};

export function renderMarkdown(
  source: string,
  mentions?: MentionContext,
  attachments?: AttachmentImages | null,
  taskRefs?: TaskRefContext,
  toggleable = false,
): string {
  return markdown.render(source, {
    ...mentions,
    attachments,
    taskRefs,
    taskList: { toggleable },
  } as Record<string, unknown>);
}

export function MarkdownView({
  source,
  mentions,
  onToggleTask,
}: {
  source: string;
  /** Renders mention tokens as links with the people's current names. */
  mentions?: MentionContext;
  /** Saves a task-list box the reader clicked; without it the boxes are disabled. */
  onToggleTask?: (line: number, checked: boolean) => void;
}) {
  const attachments = useContext(AttachmentImagesContext);
  // Chips need a workspace to look in: a task's texts have one, public pages don't (research R15).
  const workspaceId = attachments?.workspaceId ?? null;
  const tasks = useTaskRefs(workspaceId, source);
  const toggleable = Boolean(onToggleTask);
  const html = useMemo(() => {
    const taskRefs: TaskRefContext | undefined = workspaceId
      ? {
          workspaceId,
          tasks: tasks as Readonly<Record<string, ChipTask>> | null,
          origin: window.location.origin,
        }
      : undefined;
    return renderMarkdown(source, mentions, attachments, taskRefs, toggleable);
  }, [source, mentions, attachments, workspaceId, tasks, toggleable]);
  const router = useRouter({ warn: false });
  // A toggled box is drawn again; focus goes back to it so the keyboard keeps its place.
  const container = useRef<HTMLDivElement>(null);
  const refocusLine = useRef<number | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after each new rendering.
  useLayoutEffect(() => {
    if (refocusLine.current === null) return;
    container.current
      ?.querySelector<HTMLInputElement>(`input[data-task-line="${refocusLine.current}"]`)
      ?.focus();
    refocusLine.current = null;
  }, [html]);
  // Mention links stay inside the app instead of reloading the page.
  function onClick(e: MouseEvent<HTMLDivElement>) {
    const box = (e.target as HTMLElement).closest?.("input[data-task-line]");
    if (box instanceof HTMLInputElement) {
      // The box shows what is saved: the new source draws it again, never the click itself.
      e.preventDefault();
      if (onToggleTask && !box.disabled) {
        const line = Number(box.dataset.taskLine);
        if (document.activeElement === box) refocusLine.current = line;
        onToggleTask(line, !box.defaultChecked);
      }
      return;
    }
    // Mentions and task chips open inside the app.
    const link = (e.target as HTMLElement).closest?.("a[data-mention], a[data-task-ref]");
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
      ref={container}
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
  uploads: target = null,
}: {
  label: string;
  value: string;
  onSave: (value: string) => Promise<void>;
  readOnly?: boolean;
  maxLength?: number;
  /** Where pasted and dropped files go: the task's files (feature 008 FR-011). */
  uploads?: { workspaceId: string; taskRef: string } | null;
}) {
  const { t } = useTranslation();
  const id = useId();
  const [editing, setEditing] = useState(false);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const uploads = useTextUploads({ target, draft: false, textarea, setText: setDraft });
  /** A save asked for while files upload waits for them (FR-011). */
  const [saveWhenDone, setSaveWhenDone] = useState(false);

  /** Task-list saves still on their way; until they end, the shown text is ahead of `value`. */
  const pendingToggles = useRef(0);
  useEffect(() => {
    if (!editing && pendingToggles.current === 0) {
      setShown(value);
      setDraft(value);
    }
  }, [value, editing]);

  // Closing the task drawer mid-edit keeps the edit, as leaving the editor does (feature 005).
  useSaveOnUnmount(editing, withoutPlaceholders(draft), value, onSave, true);

  async function save() {
    if (uploads.busy) {
      setSaveWhenDone(true);
      return;
    }
    setSaveWhenDone(false);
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

  /**
   * A task-list box ticked in the shown text: shown at once and saved. Saves run one after another,
   * each on the text with every earlier tick, so a later save that succeeds keeps the earlier ones
   * even if their own save failed. When the last one ends after a failure, the text goes back to
   * what was last saved.
   */
  const shownRef = useRef(shown);
  shownRef.current = shown;
  const lastSaved = useRef(value);
  if (pendingToggles.current === 0) lastSaved.current = value;
  const toggleFailure = useRef<string | null>(null);
  const toggles = useRef(Promise.resolve());
  function toggleTask(line: number, checked: boolean) {
    const next = toggleTaskLine(shownRef.current, line, checked);
    if (next === null) return;
    shownRef.current = next;
    setShown(next);
    setError(null);
    pendingToggles.current += 1;
    toggles.current = toggles.current.then(async () => {
      try {
        await onSave(next);
        lastSaved.current = next;
        toggleFailure.current = null;
      } catch (e) {
        toggleFailure.current = e instanceof Error && e.message ? e.message : t("tasks.saveFailed");
      } finally {
        pendingToggles.current -= 1;
        if (pendingToggles.current === 0 && toggleFailure.current !== null) {
          shownRef.current = lastSaved.current;
          setShown(lastSaved.current);
          setError(toggleFailure.current);
          toggleFailure.current = null;
        }
      }
    });
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the last upload ends.
  useEffect(() => {
    if (saveWhenDone && !uploads.busy) void save();
  }, [saveWhenDone, uploads.busy]);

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
          <MarkdownView source={shown} onToggleTask={readOnly ? undefined : toggleTask} />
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
          ref={textarea}
          aria-labelledby={`${id}-label`}
          // biome-ignore lint/a11y/noAutofocus: the person just asked to edit this field.
          autoFocus
          rows={8}
          value={draft}
          maxLength={maxLength}
          onChange={(e) => setDraft(e.target.value)}
          {...(target
            ? { onPaste: uploads.onPaste, onDrop: uploads.onDrop, onDragOver: uploads.onDragOver }
            : {})}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) void save();
            if (e.key === "Escape") {
              // Cancels the edit only; a drawer or dialog around it stays open.
              e.stopPropagation();
              setSaveWhenDone(false);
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
      <TextUploadList uploads={uploads} />
    </section>
  );
}
