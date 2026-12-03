/**
 * The digest email (feature 007 FR-016–FR-020, research R8, R9): wording, grouping, links, the
 * "and N more" line, the footer, escaping, and the same words as the inbox.
 */
import { describe, expect, it } from "vitest";
import sentences from "../../../../packages/shared/src/sentences.ts?raw";
import web from "../../../web/src/i18n/en.json";
import { type DigestInput, renderDigest } from "../../src/email/digest";
import type { InboxEvent, InboxNotification } from "../../src/repositories/notifications";

const APP_URL = "https://pm.example.com";
const UNSUBSCRIBE = `${APP_URL}/unsubscribe/tok.sig`;

function event(over: Partial<InboxEvent> = {}): InboxEvent {
  return {
    changeEventId: "ev1",
    sequence: 7,
    target: { eventId: "ev1", sequence: 7 },
    reason: "mention",
    at: 1000,
    action: "comment.created",
    actorId: "ana",
    via: "app",
    changes: { commentId: "c1" },
    ...over,
  };
}

function notification(over: Partial<InboxNotification> = {}): InboxNotification {
  return {
    id: "n1",
    kind: "direct",
    readAt: null,
    firstEventAt: 1000,
    lastEventAt: 1000,
    eventCount: 1,
    actorIds: ["ana"],
    events: [event()],
    moreEvents: 0,
    excerpt: "Can you look at this?\nSecond line",
    task: { id: "t1", ref: "ENG-12", number: 12, title: "Fix login", archived: false },
    project: { key: "ENG", name: "Engineering" },
    workspace: { id: "ws1", name: "Engineering team" },
    ...over,
  };
}

function input(over: Partial<DigestInput> = {}): DigestInput {
  const items = over.items ?? [notification()];
  return {
    appName: "Acme PM",
    appUrl: APP_URL,
    frequency: "daily",
    items,
    total: items.length,
    people: { ana: { id: "ana", name: "Ana", image: null, inWorkspace: true } },
    columns: {},
    unsubscribeUrl: UNSUBSCRIBE,
    ...over,
  };
}

describe("renderDigest", () => {
  it("names the count and the deployment in the subject (spec Communication)", () => {
    expect(renderDigest(input()).subject).toBe("1 update in Acme PM since yesterday");
    const three = [notification(), notification({ id: "n2" }), notification({ id: "n3" })];
    expect(renderDigest(input({ items: three })).subject).toBe(
      "3 updates in Acme PM since yesterday",
    );
    expect(renderDigest(input({ items: three, frequency: "weekly" })).subject).toBe(
      "3 updates in Acme PM this week",
    );
    expect(renderDigest(input({ items: three, total: 80 })).subject).toBe(
      "80 updates in Acme PM since yesterday",
    );
  });

  it("words entries as the inbox does, with the comment's first line (FR-016)", () => {
    const { text, html } = renderDigest(input());
    expect(text).toContain("Here's what you haven't read yet.");
    expect(text).toContain("- Ana mentioned you in a comment");
    expect(text).toContain('  "Can you look at this?"');
    expect(text).not.toContain("Second line");
    expect(html).toContain("Ana mentioned you in a comment");
    expect(html).toContain("Can you look at this?");
  });

  it("links each entry to its exact comment or change (FR-017)", () => {
    const { text, html } = renderDigest(input());
    const url = `${APP_URL}/workspace/ws1/t/ENG-12?highlight=ev1&through=7`;
    expect(text).toContain(url);
    expect(html).toContain(`href="${url.replace("&", "&#38;")}"`);
  });

  it("groups by workspace, then task, newest first (FR-016, US1 scenario 8)", () => {
    const items = [
      notification({
        id: "a",
        lastEventAt: 5000,
        task: { ...notification().task, id: "t2", ref: "ENG-2", title: "Newest" },
      }),
      notification({
        id: "b",
        lastEventAt: 4000,
        workspace: { id: "ws2", name: "HR" },
        task: { ...notification().task, id: "t3", ref: "HR-1", title: "Hiring" },
      }),
      notification({ id: "c", lastEventAt: 3000 }),
      notification({
        id: "d",
        lastEventAt: 2000,
        task: { ...notification().task, id: "t2", ref: "ENG-2", title: "Newest" },
      }),
    ];
    const { text } = renderDigest(input({ items }));
    const order = ["Engineering team", "ENG-2 Newest", "ENG-12 Fix login", "HR", "HR-1 Hiring"].map(
      (s) => text.indexOf(s),
    );
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    // Both ENG-2 entries sit under one heading.
    expect(text.split("ENG-2 Newest").length - 1).toBe(1);
  });

  it("says how many more there are and links to the inbox (FR-018)", () => {
    const { text, html } = renderDigest(input({ total: 80 }));
    expect(text).toContain(`And 79 more. Open your inbox: ${APP_URL}/inbox`);
    expect(html).toContain(`href="${APP_URL}/inbox"`);
    expect(renderDigest(input()).text).not.toContain("more. Open your inbox");
  });

  it("says when a comment is gone, without its text", () => {
    const n = notification({ excerpt: null, events: [event({ commentDeleted: true })] });
    const { text, html } = renderDigest(input({ items: [n] }));
    expect(text).toContain("  Comment deleted");
    expect(html).toContain("Comment deleted");
  });

  it("ends with why it came, the profile and the unsubscribe link (FR-025)", () => {
    const { text, html } = renderDigest(input({ frequency: "weekly" }));
    expect(text).toContain(
      "You get this weekly digest because it's on in your profile. Change how often or what it includes in your profile, or unsubscribe.",
    );
    expect(text).toContain(`Your profile: ${APP_URL}/settings/account`);
    expect(text).toContain(`Unsubscribe: ${UNSUBSCRIBE}`);
    expect(html).toContain(`href="${UNSUBSCRIBE}"`);
  });

  it("escapes HTML and shortens long titles and lines", () => {
    const n = notification({
      excerpt: `<script>alert(1)</script> ${"x".repeat(300)}`,
      task: { ...notification().task, title: `<b>${"T".repeat(200)}</b>` },
    });
    const { text, html } = renderDigest(input({ items: [n] }));
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>");
    expect(html).toContain("&#60;script&#62;");
    const heading = text.split("\n").find((l) => l.startsWith("ENG-12")) as string;
    expect([...heading].length).toBe(120);
    expect(heading.endsWith("…")).toBe(true);
  });

  it("uses no images and keeps both parts' content the same (FR-020)", () => {
    const { text, html } = renderDigest(input());
    expect(html).not.toMatch(/<img|background-image/i);
    for (const piece of [
      "Engineering team",
      "ENG-12 Fix login",
      "Ana mentioned you in a comment",
    ]) {
      expect(text).toContain(piece);
      expect(html).toContain(piece);
    }
  });
});

describe("the shared sentence keys", () => {
  function has(path: string): boolean {
    let node: unknown = web;
    for (const part of path.split(".")) {
      if (!node || typeof node !== "object") return false;
      node = (node as Record<string, unknown>)[part];
    }
    return node !== undefined;
  }

  it("all exist in the web catalogue the server renders with (research R8)", () => {
    const keys = [...sentences.matchAll(/\bt\(\s*"([a-zA-Z0-9_.]+)"/g)].map((m) => m[1] as string);
    expect(keys.length).toBeGreaterThan(30);
    const missing = keys.filter((k) => !has(k) && !has(`${k}_one`));
    expect(missing).toEqual([]);
  });
});
