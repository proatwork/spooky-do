/** Feature 004 User Story 3: mention suggestions and rendered mentions (FR-008–FR-010, R6, R7). */
import "../src/i18n";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "../src/components/ui/inline-markdown";
import { type Mentionable, MentionTextarea } from "../src/components/ui/mention-textarea";

const ANA = "anaanaanaanaanaanaanaanaanaana01";
const BO = "bobobobobobobobobobobobobobobo02";
const ANDREI = "andreiandreiandreiandreiandrei03";
const PEOPLE: Mentionable[] = [
  { userId: ANA, name: "Ana Pop", image: null },
  { userId: BO, name: "Bo Li", image: null },
  { userId: ANDREI, name: "Andrei Ionescu", image: null },
];

function Harness({ initial = "" }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="box">Add a comment</label>
      <MentionTextarea id="box" value={value} onValueChange={setValue} people={PEOPLE} />
      <output data-testid="value">{value}</output>
    </>
  );
}

function type(box: HTMLTextAreaElement, text: string) {
  fireEvent.change(box, { target: { value: text, selectionStart: text.length } });
}

const setup = () => {
  render(<Harness />);
  return screen.getByRole("combobox", { name: "Add a comment" }) as HTMLTextAreaElement;
};

describe("mention suggestions", () => {
  it("suggests members matching the letters after @", () => {
    const box = setup();
    expect(box.getAttribute("aria-expanded")).toBe("false");
    type(box, "Thanks @an");
    expect(box.getAttribute("aria-expanded")).toBe("true");
    expect(box.getAttribute("aria-autocomplete")).toBe("list");
    const list = screen.getByRole("listbox", { name: "People" });
    const options = within(list).getAllByRole("option");
    expect(options).toHaveLength(2);
    expect(within(list).getByRole("option", { name: "Ana Pop" })).toBe(options[0]);
    expect(within(list).getByRole("option", { name: "Andrei Ionescu" })).toBe(options[1]);
  });

  it("moves with Up and Down, follows with aria-activedescendant, and inserts with Enter", () => {
    const box = setup();
    type(box, "Thanks @an");
    const options = screen.getAllByRole("option");
    expect(box.getAttribute("aria-activedescendant")).toBe(options[0]?.id);
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.getAttribute("aria-activedescendant")).toBe(options[1]?.id);
    expect(options[1]?.getAttribute("aria-selected")).toBe("true");
    fireEvent.keyDown(box, { key: "ArrowDown" });
    expect(box.getAttribute("aria-activedescendant")).toBe(options[0]?.id);
    fireEvent.keyDown(box, { key: "ArrowUp" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByTestId("value").textContent).toBe(
      `Thanks @[Andrei Ionescu](mention:${ANDREI}) `,
    );
    expect(box.getAttribute("aria-expanded")).toBe("false");
  });

  it("inserts with Tab, or a click", () => {
    const box = setup();
    type(box, "@b");
    fireEvent.keyDown(box, { key: "Tab" });
    expect(screen.getByTestId("value").textContent).toBe(`@[Bo Li](mention:${BO}) `);
    const next = `${screen.getByTestId("value").textContent}and @po`;
    type(box, next);
    fireEvent.click(screen.getByRole("option", { name: /Ana Pop/ }));
    expect(screen.getByTestId("value").textContent).toBe(
      `@[Bo Li](mention:${BO}) and @[Ana Pop](mention:${ANA}) `,
    );
  });

  it("closes with Escape and leaves the text as typed", () => {
    const box = setup();
    type(box, "@an");
    fireEvent.keyDown(box, { key: "Escape" });
    expect(box.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByTestId("value").textContent).toBe("@an");
  });

  it("says when nobody matches", () => {
    const box = setup();
    type(box, "Hi @zzz");
    expect(screen.getByText('No one in this workspace matches "zzz".')).toBeTruthy();
    // No list to point at, so the combobox doesn't claim one is open.
    expect(box.getAttribute("aria-expanded")).toBe("false");
    expect(box.getAttribute("aria-controls")).toBeNull();
    expect(screen.queryAllByRole("option")).toHaveLength(0);
    // Enter isn't taken over: it's a new line again.
    fireEvent.keyDown(box, { key: "Enter" });
    expect(screen.getByTestId("value").textContent).toBe("Hi @zzz");
  });

  it("doesn't open inside an email address", () => {
    const box = setup();
    type(box, "mail ana@an");
    expect(box.getAttribute("aria-expanded")).toBe("false");
  });
});

describe("rendered mentions", () => {
  const mentions = {
    workspaceId: "eng",
    people: {
      [ANA]: { name: "Ana Ionescu", inWorkspace: true },
      [BO]: { name: "Bo Li", inWorkspace: false },
    },
    formerMember: "No longer in this workspace",
  };

  it("show the current name and link to the person's member row", () => {
    const html = renderMarkdown(`Ask @[Ana Pop](mention:${ANA}) first`, mentions);
    const container = document.createElement("div");
    container.innerHTML = html;
    const link = within(container).getByRole("link", { name: "@Ana Ionescu" });
    expect(link.getAttribute("href")).toBe(`/settings/workspace/eng/members#member-${ANA}`);
    expect(link.getAttribute("target")).toBeNull();
    expect(container.textContent).not.toContain("Ana Pop");
  });

  it("mark someone who has left the workspace", () => {
    const html = renderMarkdown(`Thanks @[Bo](mention:${BO})`, mentions);
    const container = document.createElement("div");
    container.innerHTML = html;
    expect(within(container).getByRole("link", { name: "@Bo Li" })).toBeTruthy();
    expect(container.textContent).toContain("(No longer in this workspace)");
  });

  it("fall back to the label for someone unknown, escaping it", () => {
    const id = "x".repeat(32);
    const html = renderMarkdown(`@[<b>Eve</b>](mention:${id})`, mentions);
    expect(html).not.toContain("<b>");
    expect(html).toContain("@&lt;b&gt;Eve&lt;/b&gt;");
  });

  it("leave malformed tokens as text and never make a mention: link", () => {
    for (const source of [
      "@[Ana](mention:short)",
      `@[Ana](mention:${ANA}"onmouseover="x)`,
      `[Ana](mention:${ANA})`,
      `@[Ana](javascript:alert(1))`,
    ]) {
      const html = renderMarkdown(source, mentions);
      expect(html, source).not.toContain('href="mention:');
      expect(html, source).not.toContain('href="javascript:');
      expect(html, source).not.toContain("<a");
      expect(html, source).not.toContain('onmouseover="');
    }
  });
});
