# Quickstart: Sharing

Run the app locally (`pnpm dev`, see MANUAL.md), sign in as a workspace admin, and open a project.

1. Open a task. In "Task actions", choose "Copy branch name" and paste: `onb-12-fix-login`.
2. Choose "Copy as Markdown" and paste into a Markdown preview: the link, the properties line, the
   subtask progress and the description.
3. In a comment's menu, choose "Copy link". Open it in a private window, sign in, and check that
   the comment is highlighted.
4. Project settings → Public link → "Turn on public link", confirm, then "Copy link".
5. Open the link in a private window. Check that the tasks are grouped by status, a task opens with
   its description and subtasks, and no names, comments or activity show anywhere.
6. Check that the project header shows "Public" for a Member.
7. "Create a new link": the old link shows "This link doesn't work…" and the new one works.
8. "Turn off public link": the link stops working at once.

Automated: `pnpm --filter @ppm/server test` (share routes, allowlist, isolation, budgets, migration),
`pnpm --filter @ppm/shared test` (branch names, Markdown) and `pnpm --filter @ppm/web test`.
