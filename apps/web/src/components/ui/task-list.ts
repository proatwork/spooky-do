/**
 * Task lists (GitHub's `- [ ]` and `- [x]`): a list item that starts with a box shows a checkbox,
 * and a ticked item's own text is struck through. A click on the box toggles it in the source
 * (`toggleTaskLine`), found by the line the item starts on. Code is left alone: only a list item's
 * own first text can start with a box.
 */
import type MarkdownItClass from "markdown-it";
import type Token from "markdown-it/lib/token.mjs";

type MarkdownIt = InstanceType<typeof MarkdownItClass>;

/** What the checkbox rule needs (passed in markdown-it's `env`). */
export interface TaskListContext {
  /** True when a click on a box saves it; otherwise the boxes are shown disabled. */
  toggleable: boolean;
}

interface TaskBoxMeta {
  checked: boolean;
  /** The source line (0-based) the item starts on. */
  line: number;
  /** The item's own text, the box's accessible name. */
  label: string;
}

/** A box at the start of an item's text: `[ ]`, `[x]` or `[X]`, then a space or the item's end. */
const BOX_AT_START = /^\[([ xX])\](?:[ \t]+|$)/;

/** How much of an item's text names its box. */
const MAX_LABEL_LENGTH = 200;

/** The plain text of an item, for its box's name: line breaks as spaces, images by their alt. */
function labelOf(children: readonly Token[]): string {
  const text = children
    .map((t) =>
      t.type === "softbreak" || t.type === "hardbreak"
        ? " "
        : t.type === "text" || t.type === "code_inline" || t.type === "image"
          ? t.content
          : "",
    )
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > MAX_LABEL_LENGTH ? `${text.slice(0, MAX_LABEL_LENGTH - 1)}…` : text;
}

/**
 * The start of a task-list line: any blockquote markers and indentation, the list marker, then the
 * box. Group 1 is everything before the box's inner character.
 */
const TASK_LINE = /^((?:[ \t]*>)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+\[)[ xX](?=\])/;

const LINE_BREAK = /\r\n|\r|\n/;

function markTaskItems(state: { tokens: Token[]; Token: typeof Token }): void {
  const tokens = state.tokens;
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i] as Token;
    if (
      inline.type !== "inline" ||
      tokens[i - 1]?.type !== "paragraph_open" ||
      tokens[i - 2]?.type !== "list_item_open" ||
      !inline.map ||
      !inline.children
    ) {
      continue;
    }
    const first = inline.children[0];
    if (first?.type !== "text") continue;
    const match = BOX_AT_START.exec(first.content);
    // A box with no space after it must end its line: `[ ]*a*` is text, not a box.
    const next = inline.children[1];
    const spaced = match && /[ \t]$/.test(match[0]);
    if (!match || (!spaced && next && next.type !== "softbreak" && next.type !== "hardbreak")) {
      continue;
    }
    first.content = first.content.slice(match[0].length);
    const checked = match[1] !== " ";
    const label = labelOf(inline.children);
    const box = new state.Token("task_box", "", 0);
    box.meta = { checked, line: inline.map[0], label } satisfies TaskBoxMeta;
    const children = inline.children;
    inline.children = checked
      ? [
          box,
          new state.Token("task_done_open", "", 1),
          ...children,
          new state.Token("task_done_close", "", -1),
        ]
      : [box, ...children];
    (tokens[i - 2] as Token).attrJoin("class", "list-none");
  }
}

/** Adds the task-list rule and its renderers to a markdown-it instance. */
export function taskListPlugin(md: MarkdownIt): void {
  // Before the chip rule (which runs last), so an item like `[ ] ONB-7` keeps its chip.
  md.core.ruler.after("inline", "task_list", (state) => {
    markTaskItems(state as unknown as Parameters<typeof markTaskItems>[0]);
  });
  const escapeHtml = md.utils.escapeHtml;
  md.renderer.rules.task_box = (tokens, idx, _options, rawEnv) => {
    const meta = tokens[idx]?.meta as TaskBoxMeta | undefined;
    if (!meta) return "";
    const toggleable = (rawEnv as { taskList?: TaskListContext } | undefined)?.taskList?.toggleable;
    const label = meta.label ? ` aria-label="${escapeHtml(meta.label)}"` : "";
    return `<input type="checkbox" data-task-line="${meta.line}"${meta.checked ? " checked" : ""}${toggleable ? "" : " disabled"}${label} class="mr-1.5 align-middle">`;
  };
  md.renderer.rules.task_done_open = () => '<span class="text-muted line-through">';
  md.renderer.rules.task_done_close = () => "</span>";
}

/**
 * The source with the box on `line` set to `checked`, or null when that line holds no box (the
 * text changed since it was shown). Line breaks are kept as written.
 */
export function toggleTaskLine(source: string, line: number, checked: boolean): string | null {
  const lines = source.split(LINE_BREAK);
  const text = lines[line];
  if (text === undefined || !TASK_LINE.test(text)) return null;
  const toggled = text.replace(TASK_LINE, `$1${checked ? "x" : " "}`);
  // Rebuild with the original separators: find the line's offset by walking the source.
  let offset = 0;
  for (let i = 0; i < line; i++) {
    offset += (lines[i] as string).length;
    const rest = source.slice(offset);
    offset += rest.startsWith("\r\n") ? 2 : 1;
  }
  return source.slice(0, offset) + toggled + source.slice(offset + text.length);
}
