/**
 * Search (feature 010 contracts "Search", research R8, R9): the query, a debounced value for
 * typing, and the words for each problem the server explains (spec Communication).
 */
import { SEARCH_DEBOUNCE_MS } from "@ppm/shared";
import { infiniteQueryOptions, keepPreviousData } from "@tanstack/react-query";
import type { InferResponseType } from "hono/client";
import type { TFunction } from "i18next";
import { useEffect, useRef, useState } from "react";
import { api, unwrap } from "./api";

type SearchEndpoint = (typeof api.api)["search"];
export type SearchPage = InferResponseType<SearchEndpoint["$get"], 200>;
export type SearchResult = SearchPage["items"][number];
export type Segment = SearchResult["title"][number];
export type SearchProblem = SearchPage["problems"][number];

export interface SearchParams {
  q: string;
  workspace?: string;
  project?: string;
  comments?: boolean;
  /** A key prefix the results live under, e.g. the project's tasks, so their refreshes apply. */
  under?: readonly string[];
}

/** The browser's time zone, for relative dates when the profile has none (research R7). */
export const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const searchKeys = {
  all: ["search"] as const,
  page: (p: SearchParams) =>
    ["search", p.q.trim(), p.workspace ?? "", p.project ?? "", p.comments ? 1 : 0] as const,
};

/** Pages of results; each query cancels when a newer one replaces it (research R9). */
export const searchQuery = (p: SearchParams) =>
  infiniteQueryOptions({
    queryKey: [...(p.under ?? []), ...searchKeys.page(p)],
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last: SearchPage) => last.nextCursor ?? undefined,
    placeholderData: keepPreviousData,
    queryFn: ({ pageParam, signal }) =>
      unwrap<SearchPage>(
        api.api.search.$get(
          {
            query: {
              q: p.q,
              tz: browserZone(),
              ...(p.workspace ? { workspace: p.workspace } : {}),
              ...(p.project ? { project: p.project } : {}),
              ...(p.comments ? { comments: "1" as const } : {}),
              ...(pageParam ? { cursor: pageParam } : {}),
            },
          },
          { init: { signal } },
        ),
      ),
  });

/** `value`, once it has stopped changing for the debounce time (research R9). */
export function useDebounced<T>(value: T, ms = SEARCH_DEBOUNCE_MS): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/** The explanation for one problem, in the spec's words (Communication "Unknown filter/value"). */
export function problemText(t: TFunction, p: SearchProblem): string {
  const value = p.raw.replace(/^-?[a-zA-Z]+:/, "").replace(/^(<=|>=|<|>)/, "");
  switch (p.code) {
    case "unknown_filter":
      return t("search.problems.unknownFilter", {
        name: (p.raw.split(":")[0] ?? "").replace(/^-/, ""),
      });
    case "unknown_label":
      return t("search.problems.unknownLabel", { value });
    case "unknown_person":
      return t("search.problems.unknownPerson", { value });
    case "unknown_column":
      return t("search.problems.unknownColumn", { value });
    case "bad_priority":
      return t("search.problems.badPriority", { value });
    case "bad_date":
      return t("search.problems.badDate", { value });
    case "bad_state":
      return t("search.problems.badState", { value });
    case "unknown_task":
      return t("search.problems.unknownTask", { value });
    case "too_many_words":
      return t("search.problems.tooManyWords");
    case "too_many_filters":
      return t("search.problems.tooManyFilters");
    default:
      return p.raw;
  }
}

/**
 * A search box kept in step with a query in the address (spec FR-004): what's typed settles into
 * the address through `write`, and a change made elsewhere (a link, Back, the palette's "See all
 * results") replaces what's in the box. `lastWritten` tells the two apart, so neither undoes the
 * other.
 */
export function useQueryText(urlQ: string, write: (q: string) => void) {
  const [text, setText] = useState(urlQ);
  const settled = useDebounced(text.trim());
  const lastWritten = useRef(urlQ);
  // From the address: a value this box didn't write replaces the text.
  useEffect(() => {
    if (urlQ === lastWritten.current) return;
    lastWritten.current = urlQ;
    setText(urlQ);
  }, [urlQ]);
  // To the address: once typing settles on something new.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `write` may change identity each render
  useEffect(() => {
    if (settled === lastWritten.current) return;
    lastWritten.current = settled;
    write(settled);
  }, [settled]);
  return { text, setText };
}
