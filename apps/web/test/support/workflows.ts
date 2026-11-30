/** Feature 009 web test fixtures: a workspace template, the company's starter, and layout. */
import { vi } from "vitest";

export const TEAM_COLUMNS = [
  {
    id: "c_backlog",
    name: "Backlog",
    category: "backlog",
    color: "neutral",
    icon: "circle-dashed",
  },
  { id: "c_todo", name: "To Do", category: "todo", color: "blue", icon: "circle" },
  { id: "c_review", name: "Review", category: "in_progress", color: "neutral", icon: "eye" },
  { id: "c_done", name: "Done", category: "done", color: "green", icon: "circle-check" },
];

export const TEAM = {
  id: "wft_team",
  name: "Team flow",
  scope: "workspace",
  version: 3,
  columns: TEAM_COLUMNS,
  movingColumns: [] as {
    id: string;
    name: string;
    category: string;
    color: string;
    icon: string;
    movingTo: string;
  }[],
  isCompanyDefault: false,
  isWorkspaceDefault: true,
  usage: { projects: 4 },
};

export const STARTER = {
  id: "wft_starter",
  name: "Starter",
  scope: "company",
  version: 1,
  columns: [
    { id: "wfc_todo", name: "To Do", category: "todo", color: "neutral", icon: "circle" },
    {
      id: "wfc_in_progress",
      name: "In Progress",
      category: "in_progress",
      color: "neutral",
      icon: "circle-half",
    },
    { id: "wfc_done", name: "Done", category: "done", color: "neutral", icon: "circle-check" },
  ],
  movingColumns: [],
  isCompanyDefault: true,
  isWorkspaceDefault: false,
  usage: { projects: 10, workspaces: 3 },
};

export const SETTINGS = {
  defaultTemplateId: "wft_team",
  inheritsCompanyDefault: false,
  allowDetach: true,
};

function box(x: number, y: number, width: number, height: number): DOMRect {
  return {
    x,
    y,
    left: x,
    top: y,
    width,
    height,
    right: x + width,
    bottom: y + height,
    toJSON: () => ({}),
  } as DOMRect;
}

/**
 * jsdom lays nothing out, so every rect is empty and dnd-kit's keyboard sensor has nowhere to
 * move. This gives the elements `rectOf` places a position; the rest stay empty.
 */
export function stubLayout(rectOf: (el: HTMLElement) => [number, number, number, number] | null) {
  return vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const r = rectOf(this);
    return r ? box(...r) : box(0, 0, 0, 0);
  });
}
