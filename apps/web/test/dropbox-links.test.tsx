/**
 * Feature 008 User Story 9 in the Files section (FR-029, FR-030): "Add Dropbox link" with the
 * name filled in from the link, the refusal of other addresses, and the Dropbox row.
 */
import "../src/i18n";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilesSection } from "../src/components/tasks/FilesSection";
import type { Attachment } from "../src/lib/attachments";
import { callsTo, json, mockFetch, newQueryClient } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const LINK = "https://www.dropbox.com/scl/fi/abc123/Brand%20guide.pdf?rlkey=xyz";
const LINKS = "/api/workspaces/w1/tasks/ONB-1/attachments/links";

const dropboxRow: Attachment = {
  id: "d1",
  kind: "dropbox",
  name: "Brand guide.pdf",
  type: null,
  previewType: null,
  size: null,
  commentId: null,
  createdBy: "u-me",
  createdAt: 1,
  url: LINK,
};

function show(files: Attachment[], editable = true) {
  const calls = mockFetch({
    "GET /api/me": () => json({ user: { id: "u-me", name: "Ana" }, workspaces: [] }),
    "GET /api/workspaces/w1/tasks/ONB-1/attachments": () =>
      json({ files, maxFileBytes: 25_000_000, direct: false, usage: null }),
    [`POST ${LINKS}`]: () => json({ attachment: dropboxRow }, 201),
  });
  render(
    <QueryClientProvider client={newQueryClient()}>
      <FilesSection workspaceId="w1" taskRef="ONB-1" editable={editable} isAdmin={false} />
    </QueryClientProvider>,
  );
  return calls;
}

describe("Dropbox links (US9)", () => {
  it("fills the name from the link, lets the member change it, and adds it (scenarios 1, 3)", async () => {
    const calls = show([]);
    fireEvent.click(await screen.findByRole("button", { name: "Add Dropbox link" }));
    const link = screen.getByRole("textbox", { name: "Dropbox link" });
    fireEvent.change(link, { target: { value: LINK } });
    const name = screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement;
    expect(name.value).toBe("Brand guide.pdf");
    fireEvent.change(name, { target: { value: "Brand book" } });
    const form = link.closest("form") as HTMLFormElement;
    fireEvent.click(within(form).getByRole("button", { name: "Add Dropbox link" }));
    await waitFor(() =>
      expect(callsTo(calls, "POST", LINKS)[0]?.body).toEqual({ url: LINK, name: "Brand book" }),
    );
    await waitFor(() => expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull());
  });

  it("refuses an address that isn't Dropbox's without sending it (scenario 2)", async () => {
    const calls = show([]);
    fireEvent.click(await screen.findByRole("button", { name: "Add Dropbox link" }));
    const link = screen.getByRole("textbox", { name: "Dropbox link" });
    fireEvent.change(link, { target: { value: "https://evil.example.com/s/a/b.pdf" } });
    fireEvent.click(
      within(link.closest("form") as HTMLFormElement).getByRole("button", {
        name: "Add Dropbox link",
      }),
    );
    expect(await screen.findByText("That isn't a Dropbox link.")).toBeTruthy();
    expect(callsTo(calls, "POST", LINKS)).toHaveLength(0);
  });

  it("shows a Dropbox row with its label, Open link and the note, with no download", async () => {
    show([dropboxRow], false);
    const open = await screen.findByRole("link", { name: "Open Brand guide.pdf" });
    expect(open.getAttribute("href")).toBe(LINK);
    expect(open.getAttribute("rel")).toBe("noopener noreferrer");
    expect(open.textContent).toBe("Open link");
    expect(
      screen.getByText(/Dropbox link · Dropbox decides who can open this file\./),
    ).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Download Brand guide.pdf" })).toBeNull();
    // Viewers see the row, but can't add links.
    expect(screen.queryByRole("button", { name: "Add Dropbox link" })).toBeNull();
  });
});
