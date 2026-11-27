/**
 * A Markdown description shown rendered and edited in place (feature 003 research R14): Write and
 * Preview tabs, saved when focus leaves the editor or with Ctrl+Enter, Escape cancels. Rendered
 * with raw HTML off and link validation (research R12), so a description can't inject markup.
 */
import MarkdownIt from "markdown-it";
import { useEffect, useId, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./button";
import { CONTROL_CLASS, ErrorText, LABEL_CLASS } from "./field";

const markdown = new MarkdownIt({ html: false, linkify: true, breaks: true });
// Links open in a new tab, without giving the opened page access to this one.
const defaultLink = markdown.renderer.rules.link_open;
markdown.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  tokens[idx]?.attrSet("target", "_blank");
  tokens[idx]?.attrSet("rel", "noopener noreferrer");
  return defaultLink
    ? defaultLink(tokens, idx, options, env, self)
    : self.renderToken(tokens, idx, options);
};

export function renderMarkdown(source: string): string {
  return markdown.render(source);
}

export function MarkdownView({ source }: { source: string }) {
  const html = useMemo(() => renderMarkdown(source), [source]);
  return (
    <div
      className="markdown text-sm leading-relaxed text-ink [&_a]:underline [&_code]:rounded-sm [&_code]:bg-hover [&_code]:px-1 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:font-semibold [&_li]:ml-5 [&_ol]:list-decimal [&_p+p]:mt-2 [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-hover [&_pre]:p-3 [&_ul]:list-disc"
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
