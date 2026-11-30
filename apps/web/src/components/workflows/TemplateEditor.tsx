/**
 * The template editor (feature 009 User Stories 3, 4 and 5; contracts/ui-contract.md "Template
 * editor"), shared by a workspace's Workflows and Admin → Workflows. Every change is saved as it's
 * made, one column at a time (spec Edge Cases). Changing a category across done and removing a
 * column ask first, with the counts from the column's usage (FR-013, FR-014). When someone else
 * saved first, the editor shows their version and says so in a polite status region.
 */
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import {
  columnNameSchema,
  isDoneCategory,
  MAX_COLUMN_NAME_LENGTH,
  MAX_COLUMNS_PER_TEMPLATE,
  MAX_TEMPLATE_NAME_LENGTH,
  STATUS_CATEGORIES,
  type StatusCategory,
  templateNameSchema,
} from "@ppm/shared";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../../lib/api";
import {
  type ColumnPatch,
  type ColumnUsage,
  columnUsage,
  deleteTemplate,
  inUseDetails,
  isTemplateChanged,
  type NewColumn,
  type Template,
  type TemplateColumn,
  templateCalls,
  type WorkflowView,
  workflowKeys,
  writeTemplate,
} from "../../lib/workflows";
import { Button, buttonClass } from "../ui/button";
import { AlertDialog, Dialog, DialogActions } from "../ui/dialog";
import { CONTROL_CLASS, ErrorText, Field } from "../ui/field";
import { Select } from "../ui/select";
import { ColumnRow, ColumnRowText, MovingColumnRow, useWorkflowNames } from "./ColumnRow";
import { useUsageLine } from "./TemplateCard";

/** Pixels the pointer travels before a press on the handle becomes a drag. */
const DRAG_DISTANCE_PX = 6;

type Send = (version: number) => Promise<Response>;

const HEADINGS = ["h1", "h2", "h3", "h4"] as const;
type Level = (typeof HEADINGS)[number];

export function TemplateEditor({
  view,
  template,
  editable,
  headingLevel,
  notice,
  onDeleted,
}: {
  view: WorkflowView;
  template: Template;
  /** Workspace Admins on their own templates, deployment admins in Admin. */
  editable: boolean;
  /**
   * 1 in Admin, where the template is the page; 2 under a workspace's own `h1`; 3 inside a
   * project's settings section (a detached project's own columns, FR-020).
   */
  headingLevel: 1 | 2 | 3;
  /** Shown above the columns, e.g. the company notice. */
  notice?: ReactNode;
  onDeleted: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const usageLine = useUsageLine();
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** What a button move did, for screen readers (the drag announces its own). */
  const [moved, setMoved] = useState("");
  const [recategorise, setRecategorise] = useState<{
    column: TemplateColumn;
    category: StatusCategory;
    usage: ColumnUsage;
  } | null>(null);
  const [removing, setRemoving] = useState<{ column: TemplateColumn; usage: ColumnUsage } | null>(
    null,
  );
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const limitId = useId();
  const columns = template.columns;
  const atLimit = columns.length >= MAX_COLUMNS_PER_TEMPLATE;
  const oneKey = workflowKeys.one(view, template.id);
  const Heading = HEADINGS[headingLevel - 1] as Level;
  const SubHeading = HEADINGS[headingLevel] as Level;

  const failed = (e: unknown) => (e instanceof ApiError ? e.message : t("workflows.couldntSave"));

  function begin() {
    setError(null);
    setConflict(false);
  }

  /**
   * Saves one change. `optimistic` shows it at once; a failure other than a conflict puts the
   * template back and refetches it.
   */
  async function write(send: Send, optimistic?: (t: Template) => Template) {
    begin();
    const before = queryClient.getQueryData<Template>(oneKey);
    if (optimistic && before) queryClient.setQueryData(oneKey, optimistic(before));
    try {
      await writeTemplate(queryClient, view, template.id, send);
    } catch (e) {
      if (isTemplateChanged(e)) {
        setConflict(true);
        return;
      }
      if (optimistic && before) {
        queryClient.setQueryData(oneKey, before);
        void queryClient.invalidateQueries({ queryKey: oneKey });
      }
      setError(failed(e));
    }
  }

  /** A dialog's save: a conflict closes it with the notice; other failures stay in it. */
  async function dialogWrite(send: Send) {
    begin();
    try {
      await writeTemplate(queryClient, view, template.id, send);
    } catch (e) {
      if (isTemplateChanged(e)) {
        setConflict(true);
        return;
      }
      throw new Error(failed(e));
    }
  }

  const withColumn = (id: string, patch: Partial<TemplateColumn>) => (old: Template) => ({
    ...old,
    columns: old.columns.map((c) => (c.id === id ? { ...c, ...patch } : c)),
  });

  const patchColumn = (column: TemplateColumn, patch: ColumnPatch, show = true) =>
    write(
      (v) => templateCalls.updateColumn(view, template.id, column.id, patch, v),
      show ? withColumn(column.id, patch as Partial<TemplateColumn>) : undefined,
    );

  /** Move up and Move down: the same move, said in the status region (drags announce their own). */
  function moveByButton(column: TemplateColumn, to: number) {
    if (to < 0 || to >= columns.length) return;
    setMoved(
      t("workflows.dropped", { column: column.name, position: to + 1, total: columns.length }),
    );
    moveTo(column, to);
  }

  /** Puts `column` at `to`; the server takes the column it now follows (`null`: first). */
  function moveTo(column: TemplateColumn, to: number) {
    const from = columns.findIndex((c) => c.id === column.id);
    if (from < 0 || to < 0 || to >= columns.length || to === from) return;
    const order = arrayMove(columns, from, to);
    const after = order[to - 1]?.id ?? null;
    void write(
      (v) => templateCalls.updateColumn(view, template.id, column.id, { after }, v),
      (old) => ({ ...old, columns: arrayMove(old.columns, from, to) }),
    );
  }

  /** A category change that flips done-ness asks first, with the tasks it touches (FR-013). */
  async function changeCategory(column: TemplateColumn, category: StatusCategory) {
    if (category === column.category) return;
    if (isDoneCategory(category) !== isDoneCategory(column.category)) {
      begin();
      try {
        const usage = await columnUsage(view, template.id, column.id, category);
        if (usage.crossesDone && usage.tasks > 0) {
          setRecategorise({ column, category, usage });
          return;
        }
      } catch (e) {
        setError(failed(e));
        return;
      }
    }
    void patchColumn(column, { category });
  }

  async function askRemove(column: TemplateColumn) {
    begin();
    try {
      setRemoving({ column, usage: await columnUsage(view, template.id, column.id) });
    } catch (e) {
      setError(failed(e));
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <TemplateName
          template={template}
          Heading={Heading}
          editable={editable && template.scope !== "project"}
          onRename={(name) => write((v) => templateCalls.rename(view, template.id, name, v))}
        />
        <p className="text-sm text-muted">{usageLine(template)}</p>
      </div>

      {/* Polite: the reload has already happened; nothing needs doing at once. */}
      <div role="status" aria-live="polite">
        {conflict ? (
          <p className="rounded-md border border-line bg-notice px-3 py-2 text-sm text-ink">
            {t("workflows.changed")}
          </p>
        ) : null}
      </div>
      <p role="status" className="sr-only">
        {moved}
      </p>
      {notice}
      {error ? <ErrorText>{error}</ErrorText> : null}

      <section className="flex flex-col gap-3" aria-labelledby={`${limitId}-columns`}>
        <SubHeading id={`${limitId}-columns`} className="text-base font-semibold text-ink">
          {t("workflows.columnsLabel")}
        </SubHeading>
        {editable ? (
          <SortableColumns
            columns={columns}
            onMove={moveTo}
            row={(column, index) => (
              <ColumnRow
                key={column.id}
                column={column}
                index={index}
                total={columns.length}
                onRename={(name) => void patchColumn(column, { name })}
                onCategory={(category) => void changeCategory(column, category)}
                onColor={(color) => void patchColumn(column, { color })}
                onIcon={(icon) => void patchColumn(column, { icon })}
                onMoveUp={() => moveByButton(column, index - 1)}
                onMoveDown={() => moveByButton(column, index + 1)}
                onRemove={() => void askRemove(column)}
              />
            )}
          />
        ) : (
          <ol className="flex flex-col gap-2">
            {columns.map((column) => (
              <ColumnRowText key={column.id} column={column} />
            ))}
          </ol>
        )}
        {template.movingColumns.length > 0 ? (
          <ul aria-label={t("workflows.movingList")} className="flex flex-col gap-2">
            {template.movingColumns.map((column) => (
              <MovingColumnRow
                key={column.id}
                column={column}
                target={columns.find((c) => c.id === column.movingTo)?.name ?? ""}
              />
            ))}
          </ul>
        ) : null}
        {editable ? (
          <div className="flex flex-col items-start gap-2">
            {columns.length <= 1 ? (
              <p className="text-sm text-muted">{t("workflows.lastColumn")}</p>
            ) : null}
            <Button
              variant="secondary"
              disabled={atLimit}
              aria-describedby={atLimit ? limitId : undefined}
              onClick={() => setAdding(true)}
            >
              {t("workflows.addColumn")}
            </Button>
            {atLimit ? (
              <p id={limitId} className="text-sm text-muted">
                {t("workflows.columnLimit")}
              </p>
            ) : null}
          </div>
        ) : null}
      </section>

      {editable && template.scope !== "project" ? (
        <div>
          <Button variant="danger" onClick={() => setDeleting(true)}>
            {t("workflows.deleteTemplate")}
          </Button>
        </div>
      ) : null}

      {recategorise ? (
        <AlertDialog
          open
          message={t(
            isDoneCategory(recategorise.category)
              ? "workflows.crossesDone"
              : "workflows.crossesNotDone",
            {
              tasks: t("workflows.tasks", { count: recategorise.usage.tasks }),
              projects: t("workflows.projects", { count: recategorise.usage.projects }),
            },
          )}
          confirmLabel={t("workflows.changeCategory")}
          cancelLabel={t("common.cancel")}
          onCancel={() => setRecategorise(null)}
          onConfirm={() => {
            const { column, category } = recategorise;
            setRecategorise(null);
            void patchColumn(column, { category });
          }}
        />
      ) : null}
      {removing ? (
        <RemoveColumnDialog
          column={removing.column}
          usage={removing.usage}
          others={columns.filter((c) => c.id !== removing.column.id)}
          onClose={() => setRemoving(null)}
          onRemove={(targetColumnId) =>
            dialogWrite((v) =>
              templateCalls.removeColumn(view, template.id, removing.column.id, targetColumnId, v),
            )
          }
        />
      ) : null}
      <AddColumnDialog
        open={adding}
        onOpenChange={setAdding}
        onAdd={(column) =>
          dialogWrite((v) => templateCalls.addColumn(view, template.id, column, v))
        }
      />
      <DeleteTemplateDialog
        open={deleting}
        onOpenChange={setDeleting}
        template={template}
        onDelete={async () => {
          await deleteTemplate(view, template.id);
          // Not refetched: it's gone, and a 404 would flash before leaving.
          queryClient.removeQueries({ queryKey: oneKey });
          await queryClient.invalidateQueries({ queryKey: workflowKeys.list(view) });
          onDeleted();
        }}
      />
    </div>
  );
}

/** The heading, with "Rename" for those who may: Enter or leaving saves, Escape cancels. */
function TemplateName({
  template,
  Heading,
  editable,
  onRename,
}: {
  template: Template;
  Heading: Level;
  editable: boolean;
  onRename: (name: string) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(template.name);
  const [invalid, setInvalid] = useState(false);
  const renameButton = useRef<HTMLButtonElement>(null);
  /** Enter or Escape closed the field: skip the blur that follows, and give focus back. */
  const closedByKey = useRef(false);
  useEffect(() => {
    if (!renaming) setDraft(template.name);
  }, [renaming, template.name]);
  useEffect(() => {
    if (renaming || !closedByKey.current) return;
    closedByKey.current = false;
    renameButton.current?.focus();
  }, [renaming]);

  function close(byKey: boolean) {
    closedByKey.current = byKey;
    setInvalid(false);
    setRenaming(false);
  }

  function save(byKey: boolean) {
    const parsed = templateNameSchema.safeParse(draft);
    if (!parsed.success && byKey) {
      setInvalid(true);
      return;
    }
    close(byKey);
    if (parsed.success && parsed.data !== template.name) void onRename(parsed.data);
  }

  if (renaming) {
    return (
      <div className="flex flex-col gap-1">
        <input
          aria-label={t("workflows.templateName")}
          aria-invalid={invalid || undefined}
          // biome-ignore lint/a11y/noAutofocus: opened by "Rename", so focus belongs in the field.
          autoFocus
          value={draft}
          maxLength={MAX_TEMPLATE_NAME_LENGTH}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (!closedByKey.current) save(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              save(true);
            } else if (e.key === "Escape") {
              setDraft(template.name);
              close(true);
            }
          }}
          className={`${CONTROL_CLASS} max-w-md text-xl font-semibold`}
        />
        {invalid ? (
          <ErrorText>{t("workflows.nameInvalid", { max: MAX_TEMPLATE_NAME_LENGTH })}</ErrorText>
        ) : null}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Heading className="text-xl font-semibold break-words text-ink">{template.name}</Heading>
      {editable ? (
        // A plain button styled as one, so focus can come back to it after renaming.
        <button
          type="button"
          ref={renameButton}
          className={buttonClass("ghost", "sm")}
          onClick={() => setRenaming(true)}
        >
          {t("workflows.rename")}
        </button>
      ) : null}
    </div>
  );
}

/** The ordered list, sortable by pointer and by keyboard (Space, the arrows, Space). */
function SortableColumns({
  columns,
  onMove,
  row,
}: {
  columns: TemplateColumn[];
  onMove: (column: TemplateColumn, to: number) => void;
  row: (column: TemplateColumn, index: number) => ReactNode;
}) {
  const { t } = useTranslation();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: DRAG_DISTANCE_PX } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const nameOf = (id: string | number) => columns.find((c) => c.id === id)?.name ?? "";
  const indexOf = (id: string | number) => columns.findIndex((c) => c.id === id);
  const place = (id: string | number | undefined) => ({
    position: id === undefined ? 0 : indexOf(id) + 1,
    total: columns.length,
  });

  function onDragEnd({ active, over }: DragEndEvent) {
    const column = columns.find((c) => c.id === active.id);
    if (!column || !over || over.id === active.id) return;
    onMove(column, indexOf(over.id));
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
      accessibility={{
        announcements: {
          onDragStart: ({ active }) => t("workflows.pickedUp", { column: nameOf(active.id) }),
          onDragOver: ({ active, over }) =>
            over
              ? t("workflows.over", { column: nameOf(active.id), ...place(over.id) })
              : undefined,
          onDragEnd: ({ active, over }) =>
            over
              ? t("workflows.dropped", { column: nameOf(active.id), ...place(over.id) })
              : undefined,
          onDragCancel: ({ active }) => t("workflows.cancelled", { column: nameOf(active.id) }),
        },
        screenReaderInstructions: { draggable: t("workflows.instructions") },
      }}
    >
      <SortableContext items={columns.map((c) => c.id)} strategy={verticalListSortingStrategy}>
        <ol className="flex flex-col gap-2">{columns.map(row)}</ol>
      </SortableContext>
    </DndContext>
  );
}

function AddColumnDialog({
  open,
  onOpenChange,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAdd: (column: NewColumn) => Promise<void>;
}) {
  const { t } = useTranslation();
  const names = useWorkflowNames();
  const [name, setName] = useState("");
  const [category, setCategory] = useState<StatusCategory>("todo");
  const [nameError, setNameError] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName("");
    setCategory("todo");
    setNameError(undefined);
    setError(null);
  }, [open]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const parsed = columnNameSchema.safeParse(name);
    if (!parsed.success) {
      setNameError(t("workflows.columnNameInvalid", { max: MAX_COLUMN_NAME_LENGTH }));
      return;
    }
    setNameError(undefined);
    setError(null);
    setBusy(true);
    try {
      // The icon follows the category until someone picks another (research R2).
      await onAdd({ name: parsed.data, category });
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("workflows.couldntSave"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title={t("workflows.addColumnTitle")}>
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        <Field
          label={t("workflows.nameLabel")}
          value={name}
          maxLength={MAX_COLUMN_NAME_LENGTH}
          onChange={(e) => setName(e.target.value)}
          error={nameError}
        />
        <Select
          label={t("workflows.categoryLabel")}
          value={category}
          onChange={(e) => setCategory(e.target.value as StatusCategory)}
        >
          {STATUS_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {names.category(c)}
            </option>
          ))}
        </Select>
        {error ? <ErrorText>{error}</ErrorText> : null}
        <DialogActions>
          <Button variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" pending={busy}>
            {t("workflows.addColumn")}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}

/** Removing a column with tasks asks where they go and how many move (FR-014). */
function RemoveColumnDialog({
  column,
  usage,
  others,
  onClose,
  onRemove,
}: {
  column: TemplateColumn;
  usage: ColumnUsage;
  others: TemplateColumn[];
  onClose: () => void;
  onRemove: (targetColumnId: string | undefined) => Promise<void>;
}) {
  const { t } = useTranslation();
  const hasTasks = usage.tasks > 0;
  const [target, setTarget] = useState(others[0]?.id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const targetName = others.find((c) => c.id === target)?.name ?? "";

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onRemove(hasTasks ? target : undefined);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("workflows.couldntSave"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={t("workflows.removeTitle", { column: column.name })}
    >
      <div className="flex flex-col gap-4">
        {hasTasks ? (
          <Select
            label={t("workflows.moveTasksTo")}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            {others.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        ) : null}
        <p className="text-sm text-ink">
          {hasTasks
            ? t("workflows.removeWithTasks", {
                tasks: t("workflows.tasks", { count: usage.tasks }),
                projects: t("workflows.projects", { count: usage.projects }),
                target: targetName,
                column: column.name,
              })
            : t("workflows.removeEmpty", { column: column.name })}
        </p>
        {error ? <ErrorText>{error}</ErrorText> : null}
      </div>
      <DialogActions>
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          {t("common.cancel")}
        </Button>
        <Button variant="danger" pending={busy} onClick={confirm}>
          {t("workflows.removeColumn")}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/** Deleting asks first; a refusal says why and lists the projects, or counts them (FR-016). */
function DeleteTemplateDialog({
  open,
  onOpenChange,
  template,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  template: Template;
  onDelete: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<ReturnType<typeof inUseDetails> | null>(null);
  useEffect(() => {
    if (!open) return;
    setError(null);
    setRefusal(null);
  }, [open]);

  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      await onDelete();
      onOpenChange(false);
    } catch (e) {
      if (e instanceof ApiError && e.code === "TEMPLATE_IN_USE") setRefusal(inUseDetails(e));
      else setError(e instanceof ApiError ? e.message : t("workflows.couldntSave"));
    } finally {
      setBusy(false);
    }
  }

  const refusalText = refusal
    ? refusal.projectCount === 0 && refusal.isDefault
      ? t("workflows.cantDeleteDefault", { template: template.name })
      : t("workflows.cantDelete", { template: template.name, count: refusal.projectCount })
    : null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("workflows.deleteTitle", { template: template.name })}
    >
      {refusal ? (
        <div role="alert" className="flex flex-col gap-2 text-sm text-ink">
          <p>{refusalText}</p>
          {refusal.projects.length > 0 ? (
            <ul className="list-disc pl-5">
              {refusal.projects.map((p) => (
                <li key={p.key}>
                  {p.name} ({p.key})
                </li>
              ))}
            </ul>
          ) : refusal.workspaces !== undefined && refusal.projectCount > 0 ? (
            <p className="text-muted">
              {t("workflows.usedByCompany", {
                projects: t("workflows.projects", { count: refusal.projectCount }),
                workspaces: t("workflows.workspaces", { count: refusal.workspaces }),
              })}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-ink">
          {t("workflows.deleteConfirm", { template: template.name })}
        </p>
      )}
      {error ? (
        <div className="mt-3">
          <ErrorText>{error}</ErrorText>
        </div>
      ) : null}
      <DialogActions>
        <Button variant="secondary" disabled={busy} onClick={() => onOpenChange(false)}>
          {refusal ? t("common.close") : t("common.cancel")}
        </Button>
        {refusal ? null : (
          <Button variant="danger" pending={busy} onClick={confirm}>
            {t("workflows.deleteTemplate")}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
