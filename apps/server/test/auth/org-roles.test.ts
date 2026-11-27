/**
 * Research R7 spike: the organization plugin works with only admin/member/viewer defined and no
 * `owner` role. Our routes write the plugin's tables through repositories, but the plugin is
 * still installed (session `activeOrganizationId`, permission checks), so it must accept them.
 */
import { describe, expect, it } from "vitest";
import { addMember, auth, createWorkspace, signedInUser } from "../support/fixtures";

describe("organization plugin without `owner` (R7)", () => {
  it("adds members with our roles and answers permission checks for each", async () => {
    const a = await auth();
    const w = await createWorkspace();
    const admin = await signedInUser();
    const member = await signedInUser();
    const viewer = await signedInUser();
    await addMember(w.id, admin.id, "admin");
    await a.api.addMember({ body: { userId: member.id, organizationId: w.id, role: "member" } });
    await a.api.addMember({ body: { userId: viewer.id, organizationId: w.id, role: "viewer" } });

    const can = async (cookie: string) =>
      (
        await a.api.hasPermission({
          headers: new Headers({ cookie }),
          body: { organizationId: w.id, permissions: { invitation: ["create"] } },
        })
      ).success;
    expect(await can(admin.cookie)).toBe(true);
    expect(await can(member.cookie)).toBe(false);
    expect(await can(viewer.cookie)).toBe(false);
  });

  it("refuses the `owner` role, which we never define", async () => {
    const a = await auth();
    const w = await createWorkspace();
    const u = await signedInUser();
    await expect(
      a.api.addMember({ body: { userId: u.id, organizationId: w.id, role: "owner" as "admin" } }),
    ).rejects.toThrow();
  });
});
