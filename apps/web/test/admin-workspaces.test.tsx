import "../src/i18n";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AddMemberDialog } from "../src/components/admin/AddMemberDialog";
import { WorkspaceNameDialog } from "../src/components/admin/WorkspaceNameDialog";
import { api, unwrap } from "../src/lib/api";
import { callsTo, type Handlers, json, mockFetch, renderRoutes } from "./helpers";

const NAME_TAKEN = "A workspace with that name already exists. Choose another name.";
const ALREADY_MEMBER = "This person is already a member of this workspace.";
const BO = {
  id: "u2",
  name: "Bo Li",
  email: "bo@example.com",
  status: "active",
  isDeploymentAdmin: false,
  workspaces: [],
  sessionCount: 0,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("add member", () => {
  function renderAdd(handlers: Handlers) {
    const calls = mockFetch({
      "GET /api/admin/users": (_, url) =>
        json({ users: url.searchParams.get("query") === "nobody" ? [] : [BO], nextCursor: null }),
      ...handlers,
    });
    renderRoutes(
      {
        "/": () => (
          <AddMemberDialog workspace={{ id: "w1", name: "HR" }} onClose={() => undefined} />
        ),
      },
      "/",
    );
    return calls;
  }

  it("searches people, adds the chosen one with the chosen role and says so", async () => {
    const calls = renderAdd({ "POST /api/workspaces/w1/members": () => json({}, 201) });
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Search people by name or email"), {
      target: { value: "bo" },
    });

    await vi.waitFor(() =>
      expect(callsTo(calls, "GET", "/api/admin/users").at(-1)?.search).toBe("?query=bo"),
    );
    fireEvent.click(await within(dialog).findByRole("button", { name: /Bo Li/ }));
    fireEvent.change(within(dialog).getByLabelText("Role"), { target: { value: "member" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(await within(dialog).findByText("Bo Li was added to HR as Member.")).toBeTruthy();
    expect(callsTo(calls, "POST", "/api/workspaces/w1/members")[0]?.body).toEqual({
      userId: "u2",
      role: "member",
    });
  });

  it("defaults to Admin, since appointing workspace admins is what it's for", async () => {
    renderAdd({});
    const dialog = await screen.findByRole("dialog");
    expect((within(dialog).getByLabelText("Role") as HTMLSelectElement).value).toBe("admin");
    expect(within(dialog).getByRole("button", { name: "Add" }).hasAttribute("disabled")).toBe(true);
  });

  it("sends the typed query after a pause and says when no one matches", async () => {
    const calls = renderAdd({});
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Search people by name or email"), {
      target: { value: "nobody" },
    });

    expect(await within(dialog).findByText("No one matches.")).toBeTruthy();
    // One unfiltered listing on open, then one search: no request per keystroke.
    expect(callsTo(calls, "GET", "/api/admin/users").map((c) => c.search)).toEqual([
      "",
      "?query=nobody",
    ]);
  });

  it("shows ALREADY_MEMBER from the server", async () => {
    renderAdd({
      "POST /api/workspaces/w1/members": () =>
        json({ code: "ALREADY_MEMBER", message: ALREADY_MEMBER }, 409),
    });
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: /Bo Li/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(await within(dialog).findByText(ALREADY_MEMBER)).toBeTruthy();
  });
});

describe("workspace name dialog", () => {
  it("shows NAME_TAKEN next to the name and stays open", async () => {
    mockFetch({
      "POST /api/workspaces": () => json({ code: "NAME_TAKEN", message: NAME_TAKEN }, 409),
    });
    const onOpenChange = vi.fn();
    renderRoutes(
      {
        "/": () => (
          <WorkspaceNameDialog
            open
            onOpenChange={onOpenChange}
            title="Create a workspace"
            submitLabel="Create workspace"
            onSubmit={async (name) => {
              await unwrap(api.api.workspaces.$post({ json: { name } }));
            }}
          />
        ),
      },
      "/",
    );
    const dialog = await screen.findByRole("dialog");
    fireEvent.change(within(dialog).getByLabelText("Workspace name"), {
      target: { value: "HR" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "Create workspace" }));

    expect(await within(dialog).findByText(NAME_TAKEN)).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("closes after a successful rename, starting from the current name", async () => {
    const onOpenChange = vi.fn();
    const onSubmit = vi.fn(async () => undefined);
    renderRoutes(
      {
        "/": () => (
          <WorkspaceNameDialog
            open
            onOpenChange={onOpenChange}
            title="Rename HR"
            submitLabel="Rename"
            initialName="HR"
            onSubmit={onSubmit}
          />
        ),
      },
      "/",
    );
    const dialog = await screen.findByRole("dialog");
    const input = within(dialog).getByLabelText("Workspace name") as HTMLInputElement;
    expect(input.value).toBe("HR");
    fireEvent.change(input, { target: { value: "  People  " } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Rename" }));

    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSubmit).toHaveBeenCalledWith("People");
  });
});
