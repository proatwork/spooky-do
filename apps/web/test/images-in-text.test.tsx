/**
 * Feature 008 User Story 2 (FR-011, FR-012, research R5): images in comments and descriptions.
 * Pasting or dropping uploads and puts the image at the cursor; posting and saving wait for
 * uploads; only the task's live files render as images, removed ones read "File removed", and any
 * other image is a plain link; a comment lists its files.
 */
import "../src/i18n";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CommentComposer } from "../src/components/tasks/CommentComposer";
import { CommentFiles, TaskFilesProvider } from "../src/components/tasks/TaskFiles";
import {
  type AttachmentImages,
  InlineMarkdown,
  MarkdownView,
  renderMarkdown,
} from "../src/components/ui/inline-markdown";
import { type Attachment, attachmentKeys } from "../src/lib/attachments";
import { json, mockFetch, newQueryClient } from "./helpers";
import { fakeXhr } from "./support/uploads";

afterEach(() => vi.unstubAllGlobals());

const ID = "a".repeat(32);
const PDF_ID = "b".repeat(32);
const GONE_ID = "c".repeat(32);
const FILES_PATH = "GET /api/workspaces/w1/tasks/ONB-1/attachments";

const attachment = (over: Partial<Attachment> = {}): Attachment => ({
  id: ID,
  kind: "file",
  name: "shot.png",
  type: "image/png",
  previewType: "image/png",
  size: 1000,
  commentId: null,
  createdBy: "u-me",
  createdAt: 1,
  url: null,
  ...over,
});

const IMAGES: AttachmentImages = {
  workspaceId: "w1",
  removed: "File removed",
  files: {
    [ID]: { name: "shot.png", previewType: "image/png" },
    [PDF_ID]: { name: "spec.pdf", previewType: null },
  },
};

function withFiles(ui: ReactNode, files: Attachment[] = [], maxFileBytes = 25_000_000) {
  mockFetch({ [FILES_PATH]: () => json({ files, maxFileBytes, usage: null }) });
  const client = newQueryClient();
  return {
    client,
    ...render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>),
  };
}

/** A paste as browsers send it: files, and the clipboard's plain text (often empty). */
function paste(box: HTMLElement, files: File[], text = "") {
  fireEvent.paste(box, { clipboardData: { files, getData: () => text } });
}

const imageFile = (name = "shot.png", size = 3) =>
  new File([new Uint8Array(size)], name, { type: "image/png" });

describe("the image rule (FR-012, research R5)", () => {
  it("shows an attached image of the task, lazily, from the app's own address", () => {
    const html = renderMarkdown(`See ![shot.png](attachment:${ID})`, undefined, IMAGES);
    const box = document.createElement("div");
    box.innerHTML = html;
    const img = box.querySelector("img");
    expect(img?.getAttribute("src")).toBe(`/api/workspaces/w1/attachments/${ID}/content`);
    expect(img?.getAttribute("alt")).toBe("shot.png");
    expect(img?.getAttribute("loading")).toBe("lazy");
  });

  it("reads \"File removed\" for an attachment that isn't among the task's files", () => {
    const html = renderMarkdown(`![old.png](attachment:${GONE_ID})`, undefined, IMAGES);
    expect(html).toContain("File removed");
    expect(html).not.toContain("<img");
    expect(html).not.toContain(GONE_ID);
  });

  it("never loads an outside image: it's a plain link", () => {
    const html = renderMarkdown("![pixel](https://tracker.test/p.gif)", undefined, IMAGES);
    expect(html).not.toContain("<img");
    expect(html).toContain('href="https://tracker.test/p.gif"');
    expect(html).toContain(">pixel</a>");
  });

  it("links a file that has no preview, and shows only the name while files load", () => {
    expect(renderMarkdown(`![spec](attachment:${PDF_ID})`, undefined, IMAGES)).toContain(
      'download="spec.pdf"',
    );
    const loading = renderMarkdown(`![shot.png](attachment:${ID})`, undefined, {
      ...IMAGES,
      files: null,
    });
    expect(loading).not.toContain("<img");
    expect(loading).not.toContain("File removed");
    expect(loading).toContain("shot.png");
  });

  it("renders through the task's files on its page, and lists a comment's files", async () => {
    withFiles(
      <TaskFilesProvider workspaceId="w1" taskRef="ONB-1">
        <MarkdownView source={`![shot.png](attachment:${ID})`} />
        <CommentFiles commentId="c1" />
      </TaskFilesProvider>,
      [attachment({ commentId: "c1" }), attachment({ id: PDF_ID, name: "spec.pdf" })],
    );
    expect(await screen.findByRole("img", { name: "shot.png" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Download shot.png" })).toBeTruthy();
    // Only the comment's own file is listed under it.
    expect(screen.queryByRole("link", { name: "Download spec.pdf" })).toBeNull();
  });
});

describe("pasting into the comment box (US2 scenarios 1–2)", () => {
  function composer(
    onSubmit: (body: string, ids: string[]) => Promise<void> = vi.fn(async () => {}),
  ) {
    withFiles(
      <CommentComposer
        people={[]}
        uploadsTo={{ workspaceId: "w1", taskRef: "ONB-1" }}
        onSubmit={onSubmit}
      />,
    );
    return { onSubmit, box: screen.getByRole("combobox", { name: "Add a comment" }) };
  }

  it("uploads a pasted image as a draft, puts it at the cursor, and waits to post", async () => {
    const sent = fakeXhr();
    const { onSubmit, box } = composer();
    fireEvent.change(box, { target: { value: "Cut off here: " } });
    (box as HTMLTextAreaElement).setSelectionRange(14, 14);
    box.focus();
    paste(box, [imageFile()]);
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.url).toContain("draft=true");
    expect((box as HTMLTextAreaElement).value).toContain("Uploading shot.png…");
    const send = screen.getByRole("button", { name: "Comment" });
    expect((send as HTMLButtonElement).disabled).toBe(true);

    act(() => sent[0]?.respond(201, { attachment: attachment() }));
    await waitFor(() =>
      expect((box as HTMLTextAreaElement).value).toBe(
        `Cut off here: ![shot.png](attachment:${ID})`,
      ),
    );
    expect((send as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenCalledWith(`Cut off here: ![shot.png](attachment:${ID})`, [ID]),
    );
  });

  it("keeps a $ in a file name as it is", async () => {
    const sent = fakeXhr();
    const { box } = composer();
    paste(box, [imageFile("a$&b.png")]);
    await waitFor(() => expect(sent).toHaveLength(1));
    act(() => sent[0]?.respond(201, { attachment: attachment({ name: "a$&b.png" }) }));
    await waitFor(() =>
      expect((box as HTMLTextAreaElement).value).toBe(`![a$&b.png](attachment:${ID})`),
    );
  });

  it("leaves a paste that carries text to the text box", async () => {
    const sent = fakeXhr();
    const { box } = composer();
    paste(box, [imageFile()], "A cell from a sheet");
    await act(async () => {});
    expect(sent).toHaveLength(0);
  });

  it("keeps the drafts when the comment is refused, and sends them again", async () => {
    const sent = fakeXhr();
    const onSubmit = vi
      .fn<(body: string, ids: string[]) => Promise<void>>()
      .mockRejectedValueOnce(new Error("no"))
      .mockResolvedValueOnce(undefined);
    const { box } = composer(onSubmit);
    paste(box, [imageFile()]);
    await waitFor(() => expect(sent).toHaveLength(1));
    act(() => sent[0]?.respond(201, { attachment: attachment() }));
    const send = screen.getByRole("button", { name: "Comment" });
    await waitFor(() => expect((send as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(send);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toContain(ID));
    fireEvent.click(send);
    await waitFor(() => expect(onSubmit).toHaveBeenLastCalledWith(expect.any(String), [ID]));
  });

  it("takes the placeholder out when an upload fails, and tries again", async () => {
    const sent = fakeXhr();
    const { box } = composer();
    paste(box, [imageFile()]);
    await waitFor(() => expect(sent).toHaveLength(1));
    act(() => sent[0]?.fail());
    expect(await screen.findByText("Upload failed")).toBeTruthy();
    expect((box as HTMLTextAreaElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(sent).toHaveLength(2));
  });

  it("lists a dropped file that isn't an image, and claims it with the comment", async () => {
    const sent = fakeXhr();
    const { onSubmit, box } = composer();
    const pdf = new File(["%PDF"], "spec.pdf", { type: "application/pdf" });
    fireEvent.drop(box, { dataTransfer: { files: [pdf], types: ["Files"] } });
    await waitFor(() => expect(sent).toHaveLength(1));
    act(() => sent[0]?.respond(201, { attachment: attachment({ id: PDF_ID, name: "spec.pdf" }) }));
    expect(await screen.findByText("spec.pdf")).toBeTruthy();
    expect((box as HTMLTextAreaElement).value).toBe("");
    fireEvent.change(box, { target: { value: "The spec" } });
    fireEvent.click(screen.getByRole("button", { name: "Comment" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith("The spec", [PDF_ID]));
  });

  it("refuses a file over the limit before sending it", async () => {
    const sent = fakeXhr();
    const { client } = withFiles(
      <CommentComposer
        people={[]}
        uploadsTo={{ workspaceId: "w1", taskRef: "ONB-1" }}
        onSubmit={async () => {}}
      />,
      [],
      2,
    );
    const box = screen.getByRole("combobox", { name: "Add a comment" });
    // The limit arrives with the file list: wait until it's cached, not just requested, then let
    // React Query's batched notify (a 0 ms timer) re-render the composer with it.
    await waitFor(() =>
      expect(client.getQueryData(attachmentKeys.task("w1", "ONB-1"))).toBeDefined(),
    );
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
    paste(box, [imageFile("big.png", 3)]);
    expect(await screen.findByText(/^big\.png is too large\. Files can be up to 2/)).toBeTruthy();
    expect(sent).toHaveLength(0);
  });
});

describe("dropping into the description (US2 scenario 3)", () => {
  it("uploads a task file, puts the image in, and saves only after the upload", async () => {
    const sent = fakeXhr();
    const onSave = vi.fn(async () => {});
    withFiles(
      <InlineMarkdown
        label="Description"
        value="Intro"
        onSave={onSave}
        uploads={{ workspaceId: "w1", taskRef: "ONB-1" }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Edit Description" }));
    const box = screen.getByRole("textbox", { name: "Description" });
    fireEvent.drop(box, { dataTransfer: { files: [imageFile("diagram.png")], types: ["Files"] } });
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.url).not.toContain("draft");
    // Leaving the editor while the file uploads doesn't save the placeholder.
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    expect(onSave).not.toHaveBeenCalled();
    act(() => sent[0]?.respond(201, { attachment: attachment({ name: "diagram.png" }) }));
    await waitFor(() =>
      expect(onSave).toHaveBeenCalledWith(`Intro\n![diagram.png](attachment:${ID})`),
    );
  });
});
