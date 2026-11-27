/**
 * `pnpm e2e:claim-race` (quickstart scenario 3): against a fresh `wrangler dev`, send two
 * simultaneous claims and require exactly one 201 and one 409 ALREADY_CLAIMED.
 * Usage: BASE_URL=http://localhost:8787 SETUP_CODE=test-code-123 pnpm e2e:claim-race
 */
const BASE_URL = process.env.BASE_URL ?? "http://localhost:8787";
const SETUP_CODE = process.env.SETUP_CODE ?? "test-code-123";
const PASSWORD = "correct horse battery";

function claim(email: string): Promise<Response> {
  return fetch(`${BASE_URL}/api/setup/claim`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE_URL },
    body: JSON.stringify({ code: SETUP_CODE, name: "Race", email, password: PASSWORD }),
  });
}

const [a, b] = await Promise.all([claim("race-a@example.com"), claim("race-b@example.com")]);
const statuses = [a.status, b.status].sort();
const loser = a.status === 409 ? a : b;
const loserCode =
  loser.status === 409 ? ((await loser.json()) as { code?: string }).code : undefined;

if (statuses[0] === 201 && statuses[1] === 409 && loserCode === "ALREADY_CLAIMED") {
  console.log("OK: exactly one claim succeeded; the other got 409 ALREADY_CLAIMED.");
} else {
  console.error(`FAIL: got statuses ${statuses.join(", ")} (loser code: ${loserCode ?? "none"}).`);
  process.exit(1);
}
