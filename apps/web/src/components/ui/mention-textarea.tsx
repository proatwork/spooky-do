/**
 * A textarea that suggests workspace members after "@" (feature 004 research R7, FR-008): the
 * WAI-ARIA combobox pattern on a textarea. The textarea is the combobox; the suggestions are a
 * listbox under it. Up and Down move, Enter or Tab inserts the person, Escape closes. Choosing a
 * person replaces the typed "@text" with a mention token (shared `mentionToken`).
 */
import { mentionToken } from "@ppm/shared";
import {
  forwardRef,
  type KeyboardEvent,
  type TextareaHTMLAttributes,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { UserAvatar } from "../UserAvatar";
import { CONTROL_CLASS } from "./field";

export interface Mentionable {
  userId: string;
  name: string;
  image: string | null;
}

/** Suggestions shown at once; typing narrows them. */
const MAX_SUGGESTIONS = 8;
/** "@" at the start or after a space, then up to 40 characters of a name, up to the caret. */
const TRIGGER = /(^|\s)@([^\s@[\]()]{0,40})$/;

interface Trigger {
  /** Where the "@" is. */
  start: number;
  query: string;
}

function findTrigger(value: string, caret: number): Trigger | null {
  const match = TRIGGER.exec(value.slice(0, caret));
  if (!match) return null;
  return { start: caret - (match[2] as string).length - 1, query: match[2] as string };
}

/** People whose name, or any word of it, starts with what was typed. */
function matching(people: readonly Mentionable[], query: string): Mentionable[] {
  const q = query.toLocaleLowerCase();
  return people
    .filter((p) => {
      const name = p.name.toLocaleLowerCase();
      return name.startsWith(q) || name.split(/\s+/).some((w) => w.startsWith(q));
    })
    .slice(0, MAX_SUGGESTIONS);
}

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "value" | "onChange"> & {
  value: string;
  onValueChange: (value: string) => void;
  people: readonly Mentionable[];
};

export const MentionTextarea = forwardRef<HTMLTextAreaElement, Props>(function MentionTextarea(
  { value, onValueChange, people, onKeyDown, className = "", ...props },
  forwarded,
) {
  const { t } = useTranslation();
  const id = useId();
  const listId = `${id}-people`;
  const ref = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(forwarded, () => ref.current as HTMLTextAreaElement);
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);
  const options = trigger ? matching(people, trigger.query) : [];
  const open = trigger !== null;

  function sync(next: string, caret: number) {
    const found = findTrigger(next, caret);
    setTrigger((old) => {
      if (!found || old?.start !== found.start || old.query !== found.query) setActive(0);
      return found;
    });
  }

  function choose(person: Mentionable) {
    if (!trigger) return;
    const caret = ref.current?.selectionStart ?? value.length;
    const inserted = `${mentionToken(person.userId, person.name)} `;
    const next = value.slice(0, trigger.start) + inserted + value.slice(caret);
    onValueChange(next);
    setTrigger(null);
    const at = trigger.start + inserted.length;
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(at, at);
    });
  }

  function keyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (open) {
      if (e.key === "Escape") {
        // Closes the suggestions only, not whatever surrounds the textarea.
        e.preventDefault();
        e.stopPropagation();
        setTrigger(null);
        return;
      }
      if (options.length > 0) {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const step = e.key === "ArrowDown" ? 1 : -1;
          setActive((i) => (i + step + options.length) % options.length);
          return;
        }
        if ((e.key === "Enter" && !e.ctrlKey && !e.metaKey) || e.key === "Tab") {
          e.preventDefault();
          choose(options[active] ?? (options[0] as Mentionable));
          return;
        }
      }
    }
    onKeyDown?.(e);
  }

  const activeId = open && options.length > 0 ? `${id}-option-${active}` : undefined;
  return (
    <div className="relative">
      <textarea
        ref={ref}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && options.length > 0}
        aria-controls={open && options.length > 0 ? listId : undefined}
        aria-activedescendant={activeId}
        value={value}
        onChange={(e) => {
          onValueChange(e.target.value);
          sync(e.target.value, e.target.selectionStart);
        }}
        onSelect={(e) => sync(e.currentTarget.value, e.currentTarget.selectionStart)}
        onBlur={() => setTrigger(null)}
        onKeyDown={keyDown}
        className={`${CONTROL_CLASS} ${className}`}
        {...props}
      />
      <div
        className={
          open
            ? "absolute inset-x-0 top-full z-20 mt-1 rounded-lg border border-line bg-surface-raised p-1 shadow-lg"
            : "hidden"
        }
      >
        <div
          id={listId}
          role="listbox"
          aria-label={t("comments.people")}
          hidden={options.length === 0}
        >
          {options.map((person, i) => (
            // Focus stays in the textarea (aria-activedescendant); the textarea handles keys.
            // biome-ignore lint/a11y/useKeyWithClickEvents: keys are handled by the textarea.
            <div
              key={person.userId}
              tabIndex={-1}
              id={`${id}-option-${i}`}
              role="option"
              aria-selected={i === active}
              // Keeps focus in the textarea; the click chooses.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(person)}
              onMouseEnter={() => setActive(i)}
              className="flex min-h-8 cursor-default items-center gap-2 rounded-sm px-2 text-sm text-ink aria-selected:bg-hover aria-selected:outline-2 aria-selected:-outline-offset-2 aria-selected:outline-focus aria-selected:outline-solid"
            >
              <UserAvatar name={person.name} image={person.image} size={20} />
              <span className="min-w-0 truncate">{person.name}</span>
            </div>
          ))}
        </div>
        {open && options.length === 0 ? (
          <p role="status" className="px-2 py-1.5 text-sm text-muted">
            {t("comments.noMatch", { text: trigger?.query ?? "" })}
          </p>
        ) : null}
      </div>
    </div>
  );
});
