# Quickstart: Attachments and Rich Comments

Run the app locally (`pnpm dev`, see MANUAL.md), sign in as a workspace admin, and open a task.

1. Drag a PNG and a PDF onto the task. Both show progress, then appear in Files: the PNG as a
   preview, and the PDF as a row with its size.
2. Open the PDF's download in a new tab. It downloads and doesn't open as a page. Check the
   response headers: `Content-Disposition: attachment`, `nosniff`, and
   `Content-Security-Policy: default-src 'none'; sandbox`.
3. Paste a screenshot into the comment box and post. The image shows in the comment and is listed
   under "In comments".
4. Write `![x](https://example.com/a.png)` in the description. It shows as a link, and nothing
   is fetched from example.com.
5. Remove the PNG. Its row goes, and any text that showed it says "File removed".
6. Reply to a comment, reply to that reply, select a sentence and choose "Quote". Every reply
   sits under the first comment. The first comment's author has "replied to your comment" in the
   inbox.
7. React 👍, then click it again to remove it.
8. Resolve the thread, then use "Show" and "Reopen".
9. Write `ONB-1` in a comment. It shows as a chip with the task's title and status.
10. (Needs US8.) Admin → Files: set the largest file to 1 MB, then try a 2 MB file. It is refused with the
    size message.
11. Add a Dropbox link. Try `https://example.com/x`, which is refused with "That isn't a Dropbox
    link."

Automated:
- `pnpm --filter @ppm/server test` covers:
  - routes, quota race and isolation;
  - download headers;
  - the S3 adapter on a fake S3;
  - retention, migration, budgets, events and webhooks.
- `pnpm --filter @ppm/web test` and `pnpm --filter @ppm/shared test`.

S3 against Floci: start it with `docker run --rm -d -p 55000:4566 floci/floci`, then run
`pnpm test:s3`. For another port, set `S3_TEST_ENDPOINT`.

## Not verifiable without real accounts (do once before relying on it)

- A connected bucket on AWS S3, R2's S3 endpoint, B2 and MinIO:
  - "Test connection", including the CORS probe;
  - a direct upload of more than 100 MB;
  - downloading it through the app;
  - removal.
- Streaming a multi-GB download through the Worker.
- Opening a real Dropbox link from the row.
