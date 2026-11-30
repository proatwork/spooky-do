# Quickstart: Labels and Workflow Templates

Manual checks after `pnpm dev` (see MANUAL.md). The e2e suite automates 1–6.

1. **Label a task.**
   1. As a Member, open a task, choose "Add label", type "Vendor" and pick "Create label Vendor".
   2. The chip appears on the detail, the card and the list row.
   3. A second browser on the board sees it within seconds.
   4. Remove it. The timeline shows both entries.
2. **Manage labels.**
   1. In Workspace → Labels, rename "Vendor" to "Supplier" and recolour it. The card follows.
   2. The old timeline entries still say "Vendor".
   3. Delete it as an Admin. The confirmation counts 1 task.
3. **Make a template the default.**
   1. In Workspace → Workflows, choose "New template" from Starter and name it "Delivery".
   2. Add Backlog (backlog) and Review (in progress), then reorder them by keyboard.
   3. Make it the default.
   4. Create a project: the form preselects Delivery, and its board has 5 columns.
4. **Edit a template live.**
   1. With that board open in a second browser, rename Review to "In review".
   2. The board follows without a reload.
5. **Remove a column.**
   1. Put 3 tasks in Review across 2 projects, then remove Review with Done as the target.
   2. The confirmation says "Move 3 tasks in 2 projects to Done and remove In review?"
   3. The tasks end up at the bottom of Done.
   4. Their timelines read "moved from To Do to In review" and then the removal entry.
6. **Detach and link.**
   1. In project settings, choose "Use its own columns" and add "Client feedback". Other projects
      on Delivery don't change.
   2. Link it back to Delivery, mapping Client feedback to Review. Every task lands in a Delivery
      column.
   3. Turn off "Projects can have their own columns". "Use its own columns" is disabled, with the
      lock text.
7. **Company templates.**
   1. As a deployment admin, in Admin → Workflows, copy Starter to "Support" and make it the
      company default.
   2. A workspace with no default of its own preselects Support.
   3. Deleting Starter while projects use it is refused, with the counts.
8. **Category across done.**
   1. Change In progress to Done.
   2. The confirmation counts the tasks. Afterwards, parents show their progress including them.
