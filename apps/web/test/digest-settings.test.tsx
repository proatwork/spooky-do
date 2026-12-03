/**
 * Feature 007 User Story 3 (contracts/ui-contract.md "Profile → Email digest", "Notification
 * settings", "First load: time zone"): the digest choice, the email column, and saving the
 * browser's time zone once.
 */
import "../src/i18n";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DigestSettings } from "../src/lib/email";
import { callsTo, type Handlers, json, mockFetch, renderApp } from "./helpers";
import { projectHandlers } from "./support/projects";

const APP_SETTINGS = {
  comment: true,
  status: true,
  priority: true,
  due_date: true,
  archived: true,
};
const EMAIL_SETTINGS = {
  mention: true,
  assignment: true,
  comment: true,
  status: true,
  priority: true,
  due_date: true,
  archived: true,
};
// Monday 2026-11-30 08:00 in Bucharest.
const NEXT = Date.parse("2026-11-30T06:00:00Z");

function profile(digest: DigestSettings, extra: Handlers = {}, settings = APP_SETTINGS) {
  const calls = mockFetch(
    projectHandlers([], {
      extra: {
        "GET /api/me/accounts": () => json([]),
        "GET /api/me/notification-settings": () => json({ ...settings, email: EMAIL_SETTINGS }),
        "GET /api/me/digest": () => json(digest),
        ...extra,
      },
    }),
  );
  renderApp("/settings/account");
  return calls;
}

const AVAILABLE: DigestSettings = {
  frequency: "daily",
  timeZone: "Europe/Bucharest",
  nextDigestAt: NEXT,
  emailAvailable: true,
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Profile → Email digest", () => {
  it("explains there's no email yet and greys the choice out (FR-012)", async () => {
    profile({ ...AVAILABLE, nextDigestAt: null, emailAvailable: false });
    expect(
      await screen.findByText(
        "This deployment doesn't send email yet, so there are no digests. An admin can set up email.",
      ),
    ).toBeTruthy();
    const group = screen.getByRole("radiogroup", { name: "Email digest" });
    for (const radio of within(group).getAllByRole("radio")) {
      expect(
        radio.getAttribute("aria-disabled") ?? radio.hasAttribute("data-disabled"),
      ).toBeTruthy();
    }
    // No email column while the deployment doesn't send email.
    expect(screen.queryByRole("columnheader", { name: "Email digest" })).toBeNull();
  });

  it("says when the next digest arrives, and saves a new choice at once (FR-013)", async () => {
    let saved: DigestSettings = AVAILABLE;
    const calls = profile(AVAILABLE, {
      "PUT /api/me/digest": (body) => {
        saved = { ...saved, ...(body as object), nextDigestAt: NEXT };
        return json(saved);
      },
    });
    expect(await screen.findByText("Next digest: Monday at 08:00")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Weekly" }));
    await waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/me/digest")[0]?.body).toEqual({ frequency: "weekly" }),
    );
    fireEvent.click(screen.getByRole("radio", { name: "Off" }));
    expect(await screen.findByText("Digests are off.")).toBeTruthy();
  });

  it("shows the next digest at once, before the server answers (spec 0.1 s)", async () => {
    let answer: (r: Response) => void = () => {};
    profile(
      { ...AVAILABLE, frequency: "off", nextDigestAt: null },
      {
        "PUT /api/me/digest": () =>
          new Promise<Response>((r) => {
            answer = r;
          }),
      },
    );
    expect(await screen.findByText("Digests are off.")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Weekly" }));
    expect(await screen.findByText("Next digest: Monday at 08:00")).toBeTruthy();
    answer(json({ ...AVAILABLE, frequency: "weekly" }));
  });

  it("puts the current time zone first and saves a new one", async () => {
    const calls = profile(AVAILABLE, {
      "PUT /api/me/digest": (body) => json({ ...AVAILABLE, ...(body as object) }),
    });
    const select = (await screen.findByLabelText("Time zone")) as HTMLSelectElement;
    expect(select.value).toBe("Europe/Bucharest");
    expect(select.options[0]?.value).toBe("Europe/Bucharest");
    expect(screen.getByText("Your digest arrives at 08:00 in this time zone.")).toBeTruthy();
    fireEvent.change(select, { target: { value: "America/New_York" } });
    await waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/me/digest")[0]?.body).toEqual({
        timeZone: "America/New_York",
      }),
    );
  });

  it("goes back and says so when the save fails", async () => {
    profile(AVAILABLE, {
      "PUT /api/me/digest": () => json({ code: "INTERNAL_ERROR", message: "x" }, 500),
    });
    fireEvent.click(await screen.findByRole("radio", { name: "Weekly" }));
    expect(
      await screen.findByText("We couldn't save that. Check your connection and try again."),
    ).toBeTruthy();
    await waitFor(() =>
      expect(screen.getByRole("radio", { name: "Daily" }).getAttribute("aria-checked")).toBe(
        "true",
      ),
    );
  });
});

describe("the Email digest column (FR-011)", () => {
  it("offers email for every type and saves it", async () => {
    const calls = profile(AVAILABLE, {
      "PUT /api/me/notification-settings": (body) =>
        json({
          ...APP_SETTINGS,
          email: { ...EMAIL_SETTINGS, ...(body as { email: object }).email },
        }),
    });
    expect(await screen.findByRole("columnheader", { name: "Email digest" })).toBeTruthy();
    const mentions = screen.getByRole("switch", {
      name: "Mentions and replies in the email digest",
    });
    fireEvent.click(mentions);
    await waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/me/notification-settings")[0]?.body).toEqual({
        email: { mention: false },
      }),
    );
    // The in-app switch keeps its 006 name.
    expect(screen.getByRole("switch", { name: "Status changes" })).toBeTruthy();
  });

  it("makes a type's email switch unavailable when it's off in the app", async () => {
    profile(AVAILABLE, {}, { ...APP_SETTINGS, comment: false });
    const email = (await screen.findByRole("switch", {
      name: "Comments in the email digest",
    })) as HTMLInputElement;
    expect(email.disabled).toBe(true);
    expect(email.checked).toBe(false);
    expect(screen.getByText("Off in the app")).toBeTruthy();
  });
});

describe("first load (FR-010)", () => {
  it("saves the browser's time zone once when none is saved", async () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const handlers = projectHandlers([], {
      extra: {
        "PUT /api/me/digest": (body) => json({ ...AVAILABLE, ...(body as object) }),
      },
    });
    const me = handlers["GET /api/me"];
    const calls = mockFetch({
      ...handlers,
      "GET /api/me": async (b, u) => {
        const res = await (me as NonNullable<typeof me>)(b, u);
        const body = (await res.json()) as { user: object };
        return json({ ...body, user: { ...body.user, timeZone: null } });
      },
    });
    renderApp("/workspace/eng");
    await waitFor(() =>
      expect(callsTo(calls, "PUT", "/api/me/digest").map((c) => c.body)).toEqual([
        { timeZone: zone },
      ]),
    );
  });

  it("leaves a saved time zone alone", async () => {
    const handlers = projectHandlers([]);
    const me = handlers["GET /api/me"];
    const calls = mockFetch({
      ...handlers,
      "GET /api/me": async (b, u) => {
        const res = await (me as NonNullable<typeof me>)(b, u);
        const body = (await res.json()) as { user: object };
        return json({ ...body, user: { ...body.user, timeZone: "Asia/Tokyo" } });
      },
    });
    renderApp("/workspace/eng");
    await screen.findByRole("navigation", { name: "Main" });
    await new Promise((r) => setTimeout(r, 50));
    expect(callsTo(calls, "PUT", "/api/me/digest")).toEqual([]);
  });
});
