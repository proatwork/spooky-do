import { describe, expect, it } from "vitest";
import { workspaceAccess } from "../../src/permissions/workspace-access";
import { addMember, createWorkspace, signedInUser } from "../support/fixtures";
import { probeApp } from "../support/probe-app";

const asViewer = probeApp("/w/:id", workspaceAccess("viewer"));
const asAdmin = probeApp("/w/:id", workspaceAccess("admin"));

describe("workspaceAccess", () => {
  it("gives members a scope with their role", async () => {
    const w = await createWorkspace();
    const u = await signedInUser();
    await addMember(w.id, u.id, "member");
    const res = await asViewer(`/w/${w.id}`, u.cookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      scope: { kind: "member", workspaceId: w.id, role: "member" },
    });
  });

  it("answers NOT_FOUND to non-members, the same as for a missing workspace (FR-016)", async () => {
    const w = await createWorkspace();
    const outsider = await signedInUser();
    const a = await asViewer(`/w/${w.id}`, outsider.cookie);
    const b = await asViewer("/w/does-not-exist", outsider.cookie);
    expect(a.status).toBe(404);
    expect(b.status).toBe(404);
    expect(await a.json()).toEqual(await b.json());
  });

  it("forbids members below the required role", async () => {
    const w = await createWorkspace();
    const u = await signedInUser();
    await addMember(w.id, u.id, "viewer");
    const res = await asAdmin(`/w/${w.id}`, u.cookie);
    expect(res.status).toBe(403);
  });

  it("treats deployment admins as Admin everywhere without a member row (FR-016a)", async () => {
    const w = await createWorkspace();
    const da = await signedInUser({ role: "deployment_admin" });
    const res = await asAdmin(`/w/${w.id}`, da.cookie);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ scope: { kind: "deployment_admin", role: "admin" } });
  });

  it("still answers NOT_FOUND to deployment admins for a missing workspace", async () => {
    const da = await signedInUser({ role: "deployment_admin" });
    expect((await asAdmin("/w/nope", da.cookie)).status).toBe(404);
  });
});
