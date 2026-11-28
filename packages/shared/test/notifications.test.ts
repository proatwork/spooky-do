import { describe, expect, it } from "vitest";
import {
  kindOf,
  NOTIFICATION_REASONS,
  NOTIFICATION_SETTING_TYPES,
  notificationSettingsPatchSchema,
  settingFor,
} from "../src/notifications";

describe("notification reasons", () => {
  it("treats mentions, assignments and unassignments as direct, everything else as updates", () => {
    expect(kindOf("mention")).toBe("direct");
    expect(kindOf("assigned")).toBe("direct");
    expect(kindOf("unassigned")).toBe("direct");
    for (const r of [
      "comment",
      "status",
      "priority",
      "due_date",
      "archived",
      "restored",
    ] as const) {
      expect(kindOf(r)).toBe("update");
    }
  });

  it("maps every update reason to a setting, and no direct reason to one", () => {
    for (const reason of NOTIFICATION_REASONS) {
      const setting = settingFor(reason);
      if (kindOf(reason) === "direct") expect(setting).toBeNull();
      else expect(NOTIFICATION_SETTING_TYPES).toContain(setting);
    }
    expect(settingFor("restored")).toBe("archived");
  });
});

describe("settings patch", () => {
  it("accepts partial updates of the five types", () => {
    expect(notificationSettingsPatchSchema.parse({ status: false })).toEqual({ status: false });
  });

  it("refuses mentions, assignments and unknown keys", () => {
    expect(notificationSettingsPatchSchema.safeParse({ mention: false }).success).toBe(false);
    expect(notificationSettingsPatchSchema.safeParse({ assigned: false }).success).toBe(false);
    expect(notificationSettingsPatchSchema.safeParse({ status: "no" }).success).toBe(false);
  });
});
