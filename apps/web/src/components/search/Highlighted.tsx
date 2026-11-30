/**
 * Text with the matched words marked (feature 010 FR-013, research R6). The server sends segments,
 * never HTML; a match is a `<mark>`, which screen readers and forced colours both show.
 */
import type { Segment } from "../../lib/search";

export function Highlighted({ segments }: { segments: readonly Segment[] }) {
  return (
    <>
      {segments.map((s, i) =>
        s.match ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are a fixed sequence of text
          <mark key={i} className="rounded-sm bg-accent-soft px-0.5 text-ink">
            {s.text}
          </mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: as above
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  );
}
