/**
 * A tiny stand-in for Resend in the browser tests (feature 007 research R14): it accepts
 * `POST /emails` as Resend does and keeps what it got, so a test can read the digest and follow
 * its links. The e2e Worker points its adapters here with `EMAIL_API_BASE_URL`. Never deployed.
 *
 * - `POST /emails`: Resend's send; answers `{ id }`.
 * - `GET /captured?to=<address>`: what was sent to that address, oldest first.
 * - `GET /health`: for Playwright's `webServer` wait.
 */
import { createServer } from "node:http";

export const FAKE_EMAIL_PORT = 8799;

interface Captured {
  id: string;
  to: string[];
  from: string;
  subject: string;
  text: string;
  html: string;
  headers: Record<string, string>;
  idempotencyKey: string | null;
}

const sent: Captured[] = [];
const keys = new Set<string>();

function main() {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", `http://localhost:${FAKE_EMAIL_PORT}`);
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (req.method === "GET" && url.pathname === "/health") return reply(200, { ok: true });
    if (req.method === "GET" && url.pathname === "/captured") {
      const to = url.searchParams.get("to");
      return reply(200, to ? sent.filter((m) => m.to.includes(to)) : sent);
    }
    if (req.method === "POST" && url.pathname === "/emails") {
      let raw = "";
      req.on("data", (chunk) => {
        raw += chunk;
      });
      req.on("end", () => {
        const body = JSON.parse(raw) as Omit<Captured, "id" | "idempotencyKey">;
        const key = req.headers["idempotency-key"];
        const idempotencyKey = typeof key === "string" ? key : null;
        // Resend drops a repeat of the same key (research R6).
        if (idempotencyKey && keys.has(idempotencyKey)) return reply(200, { id: idempotencyKey });
        if (idempotencyKey) keys.add(idempotencyKey);
        const id = `fake-${sent.length + 1}`;
        sent.push({ ...body, id, idempotencyKey });
        reply(200, { id });
      });
      return;
    }
    reply(404, { name: "not_found", message: "Unknown fake endpoint" });
  });
  server.listen(FAKE_EMAIL_PORT);
}

// Started by Playwright's webServer; importing this file (for the port) starts nothing.
if (import.meta.main) main();
