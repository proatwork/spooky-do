/**
 * A task's Files section (feature 008 User Story 1): the task's files and "In comments", previews
 * and rows, attaching by button and by drop with per-file progress and errors, the size check
 * before sending, removal with a confirmation, the empty state and the Admin's usage line.
 */
import "../src/i18n";
import { QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilesSection } from "../src/components/tasks/FilesSection";
import type { Attachment } from "../src/lib/attachments";
import { callsTo, type Handlers, json, mockFetch, newQueryClient } from "./helpers";

afterEach(() => vi.unstubAllGlobals());

const ME = { id: "u-me", name: "Ana", email: "ana@example.com" };

const file = (over: Partial<Attachment> = {}): Attachment => ({
  id: "a1",
  kind: "file",
  name: "contract.pdf",
  type: "application/pdf",
  previewType: null,
  size: 1_200_000,
  commentId: null,
  createdBy: "u-me",
  createdAt: 1,
  url: null,
  ...over,
});

interface SentUpload {
  url: string;
  body: File;
  respond: (status: number, body: unknown) => void;
  progress: (loaded: number, total: number) => void;
  fail: () => void;
  respondRaw: (status: number, text: string) => void;
}

/** A stand-in for XMLHttpRequest, so each upload can be answered by the test. */
function fakeXhr(): SentUpload[] {
  const sent: SentUpload[] = [];
  class FakeXhr {
    status = 0;
    responseText = "";
    withCredentials = false;
    upload: { onprogress: ((e: ProgressEvent) => void) | null } = { onprogress: null };
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onabort: (() => void) | null = null;
    private url = "";
    open(_method: string, url: string) {
      this.url = url;
    }
    setRequestHeader() {}
    abort() {
      this.onabort?.();
    }
    send(body: File) {
      sent.push({
        url: this.url,
        body,
        respond: (status, response) => {
          this.status = status;
          this.responseText = JSON.stringify(response);
          this.onload?.();
        },
        fail: () => this.onerror?.(),
        respondRaw: (status, text) => {
          this.status = status;
          this.responseText = text;
          this.onload?.();
        },
        progress: (loaded, total) =>
          this.upload.onprogress?.({ lengthComputable: true, loaded, total } as ProgressEvent),
      });
    }
  }
  vi.stubGlobal("XMLHttpRequest", FakeXhr);
  return sent;
}

function show(
  files: Attachment[],
  opts: { editable?: boolean; isAdmin?: boolean; handlers?: Handlers; usage?: unknown } = {},
) {
  const calls = mockFetch({
    "GET /api/me": () => json({ user: ME, workspaces: [] }),
    "GET /api/workspaces/w1/tasks/ONB-1/attachments": () =>
      json({ files, maxFileBytes: 25_000_000, usage: opts.usage ?? null }),
    ...opts.handlers,
  });
  render(
    <QueryClientProvider client={newQueryClient()}>
      <FilesSection
        workspaceId="w1"
        taskRef="ONB-1"
        editable={opts.editable ?? true}
        isAdmin={opts.isAdmin ?? false}
      />
    </QueryClientProvider>,
  );
  return calls;
}

describe("the Files section (US1)", () => {
  it("shows the task's files, then the ones in comments, with previews and downloads", async () => {
    show([
      file(),
      file({ id: "a2", name: "screen.png", previewType: "image/png", type: "image/png" }),
      file({ id: "a3", name: "notes.txt", commentId: "c1", size: 900 }),
    ]);
    const section = await screen.findByRole("region", { name: "Files" });
    expect(await within(section).findByText("contract.pdf")).toBeTruthy();
    expect(within(section).getByText("1.2 MB · application/pdf")).toBeTruthy();
    const open = within(section).getByRole("link", { name: "Open screen.png" });
    const image = open.querySelector("img");
    expect(image?.getAttribute("src")).toBe("/api/workspaces/w1/attachments/a2/content");
    expect(image?.getAttribute("alt")).toBe("");
    expect(within(section).getByText("In comments")).toBeTruthy();
    const download = within(section).getByRole("link", { name: "Download contract.pdf" });
    expect(download.getAttribute("href")).toBe("/api/workspaces/w1/attachments/a1/content");
    expect(download.getAttribute("download")).toBe("contract.pdf");
  });

  it('says "No files yet." and offers nothing to a Viewer', async () => {
    show([], { editable: false });
    expect(await screen.findByText("No files yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Attach files" })).toBeNull();
  });

  it("says when a file's content is gone", async () => {
    show([file({ previewType: "image/png", name: "old.png" })]);
    const open = await screen.findByRole("link", { name: "Open old.png" });
    fireEvent.error(open.querySelector("img") as HTMLImageElement);
    expect(await screen.findByText("This file is no longer available.")).toBeTruthy();
  });

  it("shows the workspace's usage to Admins", async () => {
    show([], { isAdmin: true, usage: { used: 1_500_000_000, quota: 5_000_000_000 } });
    expect(await screen.findByText("1.5 GB of 5 GB used")).toBeTruthy();
  });
});

describe("attaching (US1 scenarios 1, 4)", () => {
  it("uploads each chosen file with its own progress, then lists it", async () => {
    const sent = fakeXhr();
    const calls = show([]);
    await screen.findByText("No files yet.");
    const input = screen.getByTestId("attach-input");
    const pdf = new File(["%PDF"], "plan.pdf", { type: "application/pdf" });
    const png = new File(["png"], "shot.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [pdf, png] } });
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]?.url).toBe(
      "/api/workspaces/w1/tasks/ONB-1/attachments?name=plan.pdf&type=application%2Fpdf",
    );
    expect(sent[0]?.body).toBe(pdf);
    sent[0]?.progress(50, 100);
    expect(await screen.findAllByRole("progressbar")).toHaveLength(2);
    expect(
      screen.getByRole("progressbar", { name: "Uploading plan.pdf…" }).getAttribute("value"),
    ).toBe("0.5");
    sent[0]?.respond(201, { attachment: file({ id: "n1", name: "plan.pdf" }) });
    await waitFor(() => expect(screen.queryByText("Uploading plan.pdf…")).toBeNull());
    await waitFor(() =>
      expect(callsTo(calls, "GET", "/api/workspaces/w1/tasks/ONB-1/attachments").length).toBe(2),
    );
    expect(screen.getByText("Uploading shot.png…")).toBeTruthy();
  });

  it("attaches dropped files", async () => {
    const sent = fakeXhr();
    show([]);
    const section = await screen.findByRole("region", { name: "Files" });
    const dropped = new File(["x"], "dropped.txt", { type: "text/plain" });
    fireEvent.dragOver(section, { dataTransfer: { types: ["Files"], files: [dropped] } });
    expect(screen.getByText("Drop files to attach them")).toBeTruthy();
    fireEvent.drop(section, { dataTransfer: { types: ["Files"], files: [dropped] } });
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toBe(dropped);
  });

  it("refuses a file over the limit before sending it, and lets the others through", async () => {
    const sent = fakeXhr();
    show([]);
    await screen.findByText("No files yet.");
    const big = new File(["x"], "huge.mov");
    Object.defineProperty(big, "size", { value: 30_000_000 });
    const small = new File(["x"], "ok.txt");
    fireEvent.change(screen.getByTestId("attach-input"), {
      target: { files: [big, small] },
    });
    expect(
      await screen.findByText("huge.mov is too large. Files can be up to 25 MB."),
    ).toBeTruthy();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.body).toBe(small);
  });

  it("shows the server's reason and lets the person try again", async () => {
    const sent = fakeXhr();
    show([]);
    await screen.findByText("No files yet.");
    fireEvent.change(screen.getByTestId("attach-input"), {
      target: { files: [new File(["x"], "a.txt")] },
    });
    await waitFor(() => expect(sent).toHaveLength(1));
    const quota =
      "This workspace has used its 5 GB of file storage. Remove files or ask your deployment admin for more.";
    sent[0]?.respond(409, { code: "STORAGE_QUOTA_EXCEEDED", message: quota });
    expect(await screen.findByText(quota)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(sent).toHaveLength(2));
  });
});

describe("failures", () => {
  it("turns a lost connection into an error with Try again, never an endless upload", async () => {
    const sent = fakeXhr();
    show([]);
    await screen.findByText("No files yet.");
    fireEvent.change(screen.getByTestId("attach-input"), {
      target: { files: [new File(["x"], "a.txt")] },
    });
    await waitFor(() => expect(sent).toHaveLength(1));
    sent[0]?.fail();
    expect(await screen.findByText("Upload failed")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("ends in an error when a success answer isn't the API's", async () => {
    const sent = fakeXhr();
    show([]);
    await screen.findByText("No files yet.");
    fireEvent.change(screen.getByTestId("attach-input"), {
      target: { files: [new File(["x"], "a.txt")] },
    });
    await waitFor(() => expect(sent).toHaveLength(1));
    sent[0]?.respondRaw(204, "");
    expect(await screen.findByText("Upload failed")).toBeTruthy();
  });

  it("keeps the dialog open with the reason when removing fails", async () => {
    show([file()], {
      handlers: {
        "DELETE /api/workspaces/w1/attachments/a1": () =>
          json({ code: "TASK_ARCHIVED", message: "This task is archived." }, 409),
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Remove contract.pdf" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    expect(await within(dialog).findByText("This task is archived.")).toBeTruthy();
    expect(within(dialog).getByText("contract.pdf will be removed for everyone.")).toBeTruthy();
  });
});

describe("removing (US1 scenario 6)", () => {
  it("asks first, then removes the uploader's file", async () => {
    const calls = show([file()], {
      handlers: {
        "DELETE /api/workspaces/w1/attachments/a1": () => new Response(null, { status: 204 }),
      },
    });
    fireEvent.click(await screen.findByRole("button", { name: "Remove contract.pdf" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("contract.pdf will be removed for everyone.")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() =>
      expect(callsTo(calls, "DELETE", "/api/workspaces/w1/attachments/a1")).toHaveLength(1),
    );
  });

  it("offers removal of someone else's file to Admins only", async () => {
    show([file({ createdBy: "someone-else" })]);
    await screen.findByText("contract.pdf");
    expect(screen.queryByRole("button", { name: "Remove contract.pdf" })).toBeNull();
  });

  it("lets an Admin remove anyone's file", async () => {
    show([file({ createdBy: "someone-else" })], { isAdmin: true });
    expect(await screen.findByRole("button", { name: "Remove contract.pdf" })).toBeTruthy();
  });
});
