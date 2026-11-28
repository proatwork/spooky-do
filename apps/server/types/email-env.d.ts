// Feature 007 research R1: a development and e2e-only override that points both email adapters
// at a local fake provider. Unset in production, so it isn't a wrangler var.
interface Env {
  EMAIL_API_BASE_URL?: string;
}
