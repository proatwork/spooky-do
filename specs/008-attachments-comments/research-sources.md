# Research sources: attachments (008)

Fetched 2026-12-01. CONFIRMED = stated on the cited page. UNCONFIRMED = not on a fetched page (from memory or inference).

## 1. aws4fetch
- CONFIRMED latest = 1.0.20, MIT, unpacked 65,541 B: https://registry.npmjs.org/aws4fetch/latest
- CONFIRMED release v1.0.20 published 2024-08-28: https://api.github.com/repos/mhart/aws4fetch/releases/latest
- CONFIRMED last commit 2024-12-06 (TS types config), before that 2024-08-28: https://api.github.com/repos/mhart/aws4fetch/commits?per_page=3
- CONFIRMED "6.4kb minified, 2.5kb gzipped", targets fetch + SubtleCrypto incl. Cloudflare Workers, has Workers example in /example; 21 open issues / 11 open PRs: https://github.com/mhart/aws4fetch
- CONFIRMED API (README): `new AwsClient({accessKeyId, secretAccessKey, sessionToken, service, region, cache, retries (default 10), initRetryMs (50)})`; `aws.fetch(input, init)`; `aws.sign(input, init)` -> signed Request; `new AwsV4Signer({...}).sign()`; per-request `init.aws` = {signQuery, accessKeyId, secretAccessKey, sessionToken, service, region, cache, datetime, appendSessionToken, allHeaders, singleEncode}. https://raw.githubusercontent.com/mhart/aws4fetch/master/README.md
- Maintenance: stable but quiet (no release in ~2 years). Not stated by maintainers; this is inference.
- Note: `retries` default 10 applies to `aws.fetch` (retries on 5xx/429); `aws.sign` does not retry.
- CONFIRMED Cloudflare recommends aws4fetch (or AWS SDK v3 with nodejs_compat) in Workers; region "auto"; X-Amz-Expires 1 s to 7 days (604800); example `?X-Amz-Expires=3600`; with a Content-Type, header is signed and a different one gives 403 SignatureDoesNotMatch; with aws4fetch set `allHeaders: true`; GET/HEAD/PUT/DELETE supported, POST not; presigned URLs work only on `<ACCOUNT_ID>.r2.cloudflarestorage.com`, not custom domains: https://developers.cloudflare.com/r2/api/s3/presigned-urls/
- UNCONFIRMED: expiry in aws4fetch is set by putting `X-Amz-Expires` in the URL query before `sign(..., {aws:{signQuery:true}})`. The README doesn't show it. Cloudflare's example does.
- UNCONFIRMED (from memory): hand-written SigV4 with WebCrypto is about 80-150 lines. `@aws-sdk/client-s3` is hundreds of KB bundled and needs nodejs_compat on Workers. Cloudflare only says SDK v3 works with nodejs_compat.

## 2. S3 presigned PUT / GET
- CONFIRMED max presign 7 days with IAM user creds and SigV4; role or temporary creds expire with the session; console 1 min to 12 h: https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html
- CONFIRMED presigned PUT overwrites an existing key; SigV4 presigned supports checksum headers (CRC32, SHA-256 etc.), so a checksum header can be used for integrity: same page.
- CONFIRMED single PUT max 5 GB; multipart up to 50 TB (AWS userguide; the PutObject API page was not read for this): https://docs.aws.amazon.com/AmazonS3/latest/userguide/upload-objects.html
- CONFIRMED GetObject query params `response-content-disposition`, `response-content-type` (also cache-control, encoding, language, expires): https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetObject.html
- UNCONFIRMED (the fetched pages were empty and the tool answered from general knowledge): S3 enforces an exact Content-Length when `content-length` is in X-Amz-SignedHeaders of a SigV4 presigned PUT. Presign defaults sign only `host`. Overriding `response-*` params needs a signed request (anonymous GET with them returns 400). Test against a real bucket.
- UNCONFIRMED: `UNSIGNED-PAYLOAD` is used for presigned bodies.
- CONFIRMED R2: S3 endpoint `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`; region `auto` (empty or `us-east-1` is an alias); GetBucketCors/PutBucketCors implemented; addressing style not stated: https://developers.cloudflare.com/r2/api/s3/api/
- CONFIRMED Backblaze B2: endpoint `https://s3.<region>.backblazeb2.com` (example region us-east-005); bucket allowed in hostname OR path; SigV4 only; presigned GET/PUT supported; POST form uploads unsupported: https://www.backblaze.com/docs/cloud-storage-call-the-s3-compatible-api , https://www.backblaze.com/docs/cloud-storage-s3-compatible-api
- CONFIRMED Wasabi: `s3.wasabisys.com` (alias `s3.us-east-1.wasabisys.com`), `s3.<region>.wasabisys.com`; addressing style not stated: https://docs.wasabi.com/docs/what-are-the-service-urls-for-wasabis-different-storage-regions
- UNCONFIRMED: MinIO needs path-style by default and region us-east-1. The MinIO page fetched didn't say. Using path-style for every non-AWS provider is the safe default.
- UNCONFIRMED: path-style for AWS S3 is still accepted for general purpose buckets. The GetObject page says "Both the virtual-hosted-style requests and the path-style requests are supported" for general purpose buckets (CONFIRMED) and path-style is unsupported for directory buckets.

## 3. CORS
- CONFIRMED S3 matches the first CORSRule where Origin, Access-Control-Request-Method and Access-Control-Request-Headers match AllowedOrigins/AllowedMethods/AllowedHeaders: https://docs.aws.amazon.com/AmazonS3/latest/userguide/cors.html
- UNCONFIRMED: a server-side OPTIONS from a Worker works. Preflight is unauthenticated and the Worker can set Origin and Access-Control-Request-* headers freely (forbidden-header rules apply only to browsers). The response headers (`Access-Control-Allow-Origin`, `-Methods`, `-Headers`) are readable. No official page says so. Test it once.
- CONFIRMED R2: CORS response headers are returned only when a valid Origin header is present; MaxAgeSeconds max 86400; set AllowedHeaders to every header the client sends; no CORS headers on expired presigned URL responses: https://developers.cloudflare.com/r2/buckets/cors/
- CONFIRMED GetBucketCors needs `s3:GetBucketCORS` (bucket owner by default); not for directory buckets; returns CORSConfiguration XML, up to 100 rules: https://docs.aws.amazon.com/AmazonS3/latest/API/API_GetBucketCors.html . Error NoSuchCORSConfiguration is UNCONFIRMED (not on the fetched text).
- B2 S3 API: PutBucketCors/GetBucketCors are referenced (CORS limitations page: AllowedOrigin non-empty, MaxAgeSeconds 0-86400, XML max 100 KB), but preflight OPTIONS behavior on the S3 endpoint is NOT confirmed: https://www.backblaze.com/docs/cloud-storage-enable-cors-with-the-s3-compatible-api . A preflight probe is the real check.
- UNCONFIRMED: which providers lack bucket CORS (not researched beyond R2/B2/S3).

## 4. Workers limits
- CONFIRMED request body: Free/Pro 100 MB, Business 200 MB, Enterprise 5 GB self-serve (the user brief said 500 MB; the docs page says 5 GB); 413 over the limit: https://developers.cloudflare.com/workers/platform/limits/
- CONFIRMED: no enforced response body limit (CDN cache limits 512 MB Free/Pro/Business, 5 GB Enterprise); 128 MB memory per isolate (error 1102 if buffered, so stream); CPU 10 ms Free, up to 5 min Paid (default 30 s), waiting on I/O doesn't count; no hard wall-clock limit while streaming to a connected client; subrequests 50 Free / 10,000 Paid: same page.
- CONFIRMED R2: single upload 5 GiB (4.995 GiB), object 5 TiB, multipart 10,000 parts; the Workers binding put is bound by Workers request size limits; max upload size doesn't apply to subrequests: https://developers.cloudflare.com/r2/platform/limits/
- UNCONFIRMED: proxying a 5 GB S3 download by `return new Response(upstream.body, ...)` stays under the memory limit. It follows from the streaming guidance but wasn't tested.

## 5. Dropbox Chooser (docs moved to https://docs.dropboxapi.com/dropbox-api/docs/pre-built-components/chooser)
- CONFIRMED script `https://www.dropbox.com/static/api/2/dropins.js`; `data-app-key`; web apps must register the hosting domains (the "Chooser domains" setting); no production approval needed.
- CONFIRMED options: `success(files)` (required), `cancel()`, `linkType` "preview" (default, sharing link) | "direct" (temporary download link), `multiselect` (false), `extensions` (['.pdf'] or groups images/audio/video/documents/text), `folderselect` (false; can't combine with direct), `sizeLimit` (bytes), `windowName`.
- CONFIRMED file object: `id`, `name`, `link`, `bytes`, `icon` (64x64), `thumbnailLink` (images/videos only), `isDir`.
- CONFIRMED direct links and thumbnail links expire after 4 hours; preview links aren't time-limited but the user can revoke them.
- CONFIRMED opens a pop-up, must be called from a user gesture; `Dropbox.isBrowserSupported()`.
- Still supported in 2026: the page has no deprecation notice (CONFIRMED absent). Active support isn't stated.
- CSP: NOT documented officially. The forum report is that dropins.js injects an inline script element. Likely needs script-src for www.dropbox.com and possibly frame-src/connect-src for www.dropbox.com. UNCONFIRMED. Test with the CSP report.

## 6. Dropbox links
- CONFIRMED formats `https://www.dropbox.com/s/<id>/<name>?dl=1` and `https://www.dropbox.com/scl/fi/<token>/<name>?rlkey=<key>&dl=1`; `dl=1` forces download, `dl=0` shows the preview page, `raw=1` renders directly via redirect; shared links don't render HTML: https://help.dropbox.com/share/force-download
- Not confirmed from official pages: `/sh/` (folders; the forum says the Embedder wants "/sh" view links), `/scl/fo/` folders, dl.dropboxusercontent.com (the article doesn't mention it), db.tt short links. UNCONFIRMED.
- oEmbed: no official Dropbox oEmbed endpoint found (search; UNCONFIRMED absence). Dropbox offers the Embedder (iframe): https://www.dropbox.com/developers/embedder
- Metadata without auth: the 2015 post says the v1 endpoint `POST https://api.dropbox.com/1/metadata/link` needs no user token (app key/secret instead): https://dropbox.tech/developers/new-api-endpoint-shared-link-metadata . That is the legacy v1 API, likely retired. The auth line for v2 `sharing/get_shared_link_metadata` could NOT be fetched. UNCONFIRMED. Plan on the Chooser's `name` and `bytes` captured at pick time instead.

## 6b. Branding
- CONFIRMED developer guide: the name/logo may be used in an app only to identify or direct to a Dropbox integration or feature (example: logo + "Save to Dropbox" button); only approved logos; no implied partnership; other uses need written approval from brand@dropbox.com; "Open in Dropbox" isn't mentioned (ask them): https://docs.dropboxapi.com/dropbox-api/docs/developer-resources/branding-guide
- CONFIRMED general: don't alter the logo; check in before using brand materials; "works with Dropbox" allowed if true: https://www.dropbox.com/branding . No glyph-specific rules on that page.
