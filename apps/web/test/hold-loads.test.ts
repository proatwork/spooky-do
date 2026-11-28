/**
 * Optimistic changes and the loads already on their way (feature 005 research R7, R10): a load
 * that left before the change can't undo it, and it's made again once the save settles.
 */
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { afterEach, describe, expect, it } from "vitest";
import { holdLoads } from "../src/lib/tasks";

const TODO = ["tasks", "eng", "ONB", "column", "wfc_todo"] as const;
const DONE = ["tasks", "eng", "ONB", "column", "wfc_done"] as const;

let cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups) cleanup();
  cleanups = [];
});

/** A query on screen whose loads answer only when `answer` is called: the latest load first. */
function watched(client: QueryClient, queryKey: readonly string[]) {
  const pending: ((items: string[]) => void)[] = [];
  let calls = 0;
  const observer = new QueryObserver(client, {
    queryKey,
    queryFn: () => {
      calls++;
      return new Promise<string[]>((resolve) => pending.push(resolve));
    },
    retry: false,
  });
  cleanups.push(observer.subscribe(() => {}));
  return {
    calls: () => calls,
    answer: (items: string[]) => pending.pop()?.(items),
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("holdLoads", () => {
  it("keeps the change when a load that left before it answers", async () => {
    const client = new QueryClient();
    const todo = watched(client, TODO);
    todo.answer(["old"]);
    await settle();
    void client.refetchQueries({ queryKey: TODO });
    client.setQueryData(TODO, ["changed"]);
    holdLoads(client, [TODO]);
    todo.answer(["stale"]);
    await settle();
    expect(client.getQueryData(TODO)).toEqual(["changed"]);
  });

  it("loads again, on reload, what it stopped: a first page on its way included", async () => {
    const client = new QueryClient();
    const todo = watched(client, TODO);
    expect(todo.calls()).toBe(1);
    const reload = holdLoads(client, [TODO]);
    expect(client.getQueryState(TODO)?.fetchStatus).toBe("idle");
    expect(client.getQueryData(TODO)).toBeUndefined();
    reload();
    await settle();
    expect(todo.calls()).toBe(2);
    todo.answer(["saved"]);
    await settle();
    expect(client.getQueryData(TODO)).toEqual(["saved"]);
  });

  it("leaves alone the queries that weren't loading", async () => {
    const client = new QueryClient();
    const todo = watched(client, TODO);
    const done = watched(client, DONE);
    done.answer(["finished"]);
    await settle();
    const reload = holdLoads(client, [TODO, DONE]);
    reload();
    await settle();
    expect(done.calls()).toBe(1);
    expect(todo.calls()).toBe(2);
  });

  it("waits for the last of overlapping saves before loading again", async () => {
    const client = new QueryClient();
    const todo = watched(client, TODO);
    const first = holdLoads(client, [TODO]);
    const second = holdLoads(client, [TODO]);
    first();
    first();
    await settle();
    // The second change isn't saved yet: a load now would answer without it.
    expect(todo.calls()).toBe(1);
    second();
    await settle();
    expect(todo.calls()).toBe(2);
  });
});
