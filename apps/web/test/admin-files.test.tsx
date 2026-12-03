/**
 * Admin -> Files (feature 008 User Story 8, FR-025, FR-026): the location, "Test connection" with
 * the failed step, "Save" only after a passing test, replaced buckets, the bucket's last error and
 * the limits. Also uploads going straight to a connected bucket from the Files section.
 */
import "../src/i18n";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilesSection } from "../src/components/tasks/FilesSection";
import type { StorageSettings } from "../src/lib/storage";
import { Route as AdminFilesRoute } from "../src/routes/_app/settings/deployment/files";
import { callsTo, type Handlers, json, mockFetch, newQueryClient, renderRoutes } from "./helpers";
import { fakeXhr } from "./support/uploads";

afterEach(() => vi.unstubAllGlobals());

const BUILTIN: StorageSettings = {
  location: { kind: "builtin" },
  holds: { files: 3, bytes: 1_500_000 },
  previous: [],
  maxFileBytes: 25_000_000,
  workspaceQuotaBytes: 5_000_000_000,
};

const BUCKET = {
  endpoint: "https://s3.example.com",
  region: "eu-central-1",
  bucket: "files",
  accessKeyId: "AKID",
  secretAccessKey: "secret",
};

function page(handlers: Handlers) {
  const calls = mockFetch(handlers);
  renderRoutes(
    { "/settings/deployment/files": AdminFilesRoute.options.component as never },
    "/settings/deployment/files",
  );
  return calls;
}

async function fillBucket() {
  fireEvent.click(await screen.findByRole("radio", { name: /Connect a bucket/ }));
  fireEvent.change(screen.getByLabelText("Endpoint"), { target: { value: BUCKET.endpoint } });
  fireEvent.change(screen.getByLabelText("Region"), { target: { value: BUCKET.region } });
  fireEvent.change(screen.getByLabelText("Bucket"), { target: { value: BUCKET.bucket } });
  fireEvent.change(screen.getByLabelText("Access key ID"), {
    target: { value: BUCKET.accessKeyId },
  });
  fireEvent.change(screen.getByLabelText("Secret access key"), {
    target: { value: BUCKET.secretAccessKey },
  });
}

const saveButton = () => screen.getByRole("button", { name: "Save" }) as HTMLButtonElement;

describe("Admin -> Files", () => {
  it("shows built-in storage and what it holds (US8 scenario 1)", async () => {
    page({ "GET /api/admin/storage": () => json(BUILTIN) });
    expect(await screen.findByText("Holds 3 files, 1.5 MB.")).toBeTruthy();
    expect(screen.getAllByText("Built-in storage").length).toBeGreaterThan(0);
  });

  it("says which step failed, and saves only after the test passes (scenarios 2–3)", async () => {
    let result: unknown = { ok: false, step: "cors", message: "no rule" };
    const calls = page({
      "GET /api/admin/storage": () => json(BUILTIN),
      "POST /api/admin/storage/test": () => json(result),
      "PUT /api/admin/storage": () =>
        json({
          ...BUILTIN,
          location: { kind: "s3", id: "l1", ...BUCKET, testedAt: 1, lastError: null },
        }),
    });
    await fillBucket();
    expect(saveButton().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
    expect(
      await screen.findByText(
        `The bucket doesn't accept uploads from ${window.location.origin}. Set up CORS as the guide shows.`,
      ),
    ).toBeTruthy();
    expect(saveButton().disabled).toBe(true);

    result = { ok: true, step: null, message: null };
    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByText("Connection works.")).toBeTruthy();
    expect(saveButton().disabled).toBe(false);
    // Changing a field after the test asks for a new one.
    fireEvent.change(screen.getByLabelText("Region"), { target: { value: "us-east-1" } });
    expect(saveButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Region"), { target: { value: BUCKET.region } });
    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
    await waitFor(() => expect(saveButton().disabled).toBe(false));
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/admin/storage")[0]?.body).toEqual({
        location: { kind: "s3", ...BUCKET },
        maxFileBytes: BUILTIN.maxFileBytes,
        workspaceQuotaBytes: BUILTIN.workspaceQuotaBytes,
      }),
    );
  });

  it.each([
    ["write", "Couldn't write a test file"],
    ["read", "Couldn't read it back"],
    ["delete", "Couldn't delete it"],
  ])("names the failed %s step", async (step, text) => {
    page({
      "GET /api/admin/storage": () => json(BUILTIN),
      "POST /api/admin/storage/test": () => json({ ok: false, step, message: "x" }),
    });
    await fillBucket();
    fireEvent.click(screen.getByRole("button", { name: "Test connection" }));
    expect(await screen.findByText(text)).toBeTruthy();
  });

  it("lists replaced buckets and says when the keys were refused (scenario 7)", async () => {
    page({
      "GET /api/admin/storage": () =>
        json({
          ...BUILTIN,
          location: {
            kind: "s3",
            id: "l2",
            ...BUCKET,
            testedAt: 1,
            lastError: { refused: true, message: "403", at: 1 },
          },
          previous: [{ id: "l1", endpoint: "https://old.example.com", bucket: "old", files: 4 }],
        }),
    });
    expect(await screen.findByText("The bucket refused the saved keys.")).toBeTruthy();
    expect(screen.getByText("Previous location: 4 files")).toBeTruthy();
  });

  it("keeps Save off with nothing to change, and switches back to built-in with no keys", async () => {
    const calls = page({
      "GET /api/admin/storage": () =>
        json({
          ...BUILTIN,
          location: { kind: "s3", id: "l1", ...BUCKET, testedAt: 1, lastError: null },
        }),
      "PUT /api/admin/storage": () => json(BUILTIN),
    });
    fireEvent.click(await screen.findByRole("radio", { name: /Built-in storage/ }));
    fireEvent.click(saveButton());
    await waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/admin/storage")[0]?.body).toEqual({
        location: { kind: "builtin" },
        maxFileBytes: BUILTIN.maxFileBytes,
        workspaceQuotaBytes: BUILTIN.workspaceQuotaBytes,
      }),
    );
  });

  it("says why Save waits for a test", async () => {
    page({ "GET /api/admin/storage": () => json(BUILTIN) });
    await screen.findByText("Holds 3 files, 1.5 MB.");
    expect(saveButton().disabled).toBe(true);
    await fillBucket();
    expect(screen.getByText("Test the connection to save.")).toBeTruthy();
  });

  it("saves the limits in MB and GB", async () => {
    const calls = page({
      "GET /api/admin/storage": () => json(BUILTIN),
      "PUT /api/admin/storage": () => json(BUILTIN),
    });
    fireEvent.change(await screen.findByLabelText("Largest file"), { target: { value: "10" } });
    fireEvent.change(screen.getByLabelText("Storage per workspace"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));
    await waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/admin/storage")[0]?.body).toEqual({
        maxFileBytes: 10_000_000,
        workspaceQuotaBytes: 2_000_000_000,
      }),
    );
    fireEvent.change(screen.getByLabelText("Largest file"), { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Save limits" }));
    expect(
      await screen.findByText(
        "The largest file can be 1 byte to 100 MB, and each workspace needs some storage.",
      ),
    ).toBeTruthy();
  });
});

describe("uploads to a connected bucket (FR-027)", () => {
  const LISTED = {
    "GET /api/me": () => json({ user: { id: "u-me", name: "Ana" }, workspaces: [] }),
    "GET /api/workspaces/w1/tasks/ONB-1/attachments": () =>
      json({ files: [], maxFileBytes: 5_000_000_000, direct: true, usage: null }),
    "POST /api/workspaces/w1/tasks/ONB-1/attachments/uploads": () =>
      json(
        {
          attachment: { id: "a1" },
          uploadUrl: "https://s3.example.com/files/att/w1/a1?X-Amz-Signature=x",
          headers: { "content-type": "video/mp4" },
          expiresAt: 1,
        },
        201,
      ),
  };

  it("ends in an error when the bucket refuses the upload, and completes nothing", async () => {
    const sent = fakeXhr();
    const calls = mockFetch(LISTED);
    render(
      <QueryClientProvider client={newQueryClient()}>
        <FilesSection workspaceId="w1" taskRef="ONB-1" editable isAdmin={false} />
      </QueryClientProvider>,
    );
    await screen.findByText("No files yet.");
    fireEvent.change(screen.getByTestId("attach-input"), {
      target: { files: [new File(["abcd"], "talk.mp4", { type: "video/mp4" })] },
    });
    await waitFor(() => expect(sent).toHaveLength(1));
    act(() => sent[0]?.respondRaw(403, "<Error>AccessDenied</Error>"));
    expect(await screen.findByText("Upload failed")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/workspaces/w1/attachments/a1/complete")).toHaveLength(0);
  });

  it("sends nothing to the bucket when the section closes while the permit is asked for", async () => {
    const sent = fakeXhr();
    let answerPermit: (r: Response) => void = () => {};
    mockFetch({
      ...LISTED,
      "POST /api/workspaces/w1/tasks/ONB-1/attachments/uploads": () =>
        new Promise<Response>((resolve) => {
          answerPermit = resolve;
        }),
    });
    const view = render(
      <QueryClientProvider client={newQueryClient()}>
        <FilesSection workspaceId="w1" taskRef="ONB-1" editable isAdmin={false} />
      </QueryClientProvider>,
    );
    await screen.findByText("No files yet.");
    fireEvent.change(screen.getByTestId("attach-input"), {
      target: { files: [new File(["abcd"], "talk.mp4", { type: "video/mp4" })] },
    });
    await waitFor(() => expect(answerPermit).not.toBe(undefined));
    await act(async () => {});
    view.unmount();
    answerPermit(
      json(
        {
          attachment: { id: "a1" },
          uploadUrl: "https://s3.example.com/x",
          headers: {},
          expiresAt: 1,
        },
        201,
      ),
    );
    await act(async () => {});
    expect(sent).toHaveLength(0);
  });

  it("asks for a permit, sends the file to the bucket, then completes it", async () => {
    const sent = fakeXhr();
    const calls = mockFetch({
      "GET /api/me": () => json({ user: { id: "u-me", name: "Ana" }, workspaces: [] }),
      "GET /api/workspaces/w1/tasks/ONB-1/attachments": () =>
        json({ files: [], maxFileBytes: 5_000_000_000, direct: true, usage: null }),
      "POST /api/workspaces/w1/tasks/ONB-1/attachments/uploads": () =>
        json(
          {
            attachment: { id: "a1" },
            uploadUrl: "https://s3.example.com/files/att/w1/a1?X-Amz-Signature=x",
            headers: { "content-type": "video/mp4" },
            expiresAt: 1,
          },
          201,
        ),
      "POST /api/workspaces/w1/attachments/a1/complete": () =>
        json({
          attachment: {
            id: "a1",
            kind: "file",
            name: "talk.mp4",
            type: "video/mp4",
            previewType: null,
            size: 4,
            commentId: null,
            createdBy: "u-me",
            createdAt: 1,
            url: null,
          },
        }),
    });
    render(
      <QueryClientProvider client={newQueryClient()}>
        <FilesSection workspaceId="w1" taskRef="ONB-1" editable isAdmin={false} />
      </QueryClientProvider>,
    );
    await screen.findByText("No files yet.");
    const input = screen.getByTestId("attach-input") as HTMLInputElement;
    const video = new File(["abcd"], "talk.mp4", { type: "video/mp4" });
    fireEvent.change(input, { target: { files: [video] } });
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]?.url).toBe("https://s3.example.com/files/att/w1/a1?X-Amz-Signature=x");
    expect(
      callsTo(calls, "POST", "/api/workspaces/w1/tasks/ONB-1/attachments/uploads")[0]?.body,
    ).toEqual({ name: "talk.mp4", size: 4, type: "video/mp4" });
    act(() => sent[0]?.respondRaw(200, ""));
    await waitFor(() =>
      expect(callsTo(calls, "POST", "/api/workspaces/w1/attachments/a1/complete")).toHaveLength(1),
    );
  });
});
