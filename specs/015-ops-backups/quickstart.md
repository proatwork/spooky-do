# Quickstart: Operations and Backups

1. Run the app locally (`pnpm dev`, see MANUAL.md) and sign in as the deployment admin.
2. Admin → Backups → "Back up now". The row goes from Running to Complete.
3. Download it, then run `pnpm backup:verify ~/Downloads/ppm-backup-*.sql.gz` and check for
   "Backup is valid.".
4. Restore drill: `wrangler d1 create ppm-drill`, then
   `gunzip -c ppm-backup-….sql.gz > restore.sql` and
   `wrangler d1 execute ppm-drill --remote --file restore.sql`. Compare row counts.
5. `pnpm upgrade:test` passes.

Automated: `pnpm --filter @ppm/server test` covers the dump module, the job, the rehearsal,
retention and the routes. `pnpm --filter @ppm/web test` covers the page.
