/**
 * Feature 013 (MCP server): AI clients signing in through the OAuth provider, and the person's
 * Connected apps (contracts/http-api.md "MCP", research R10, R11). The provider signs the query
 * it sends people to the sign-in and consent pages with, so that query is passed back exactly
 * as received.
 */
import { queryOptions } from "@tanstack/react-query";
import { api, unwrap } from "./api";
import { goTo } from "./redirect";

/** The provider's signature parameter: its presence marks a query from the OAuth provider. */
const SIGNATURE_PARAM = "sig";

/** The raw query (without `?`) when it is a signed OAuth query, else null. */
export function signedOAuthQuery(searchStr: string): string | null {
  const raw = searchStr.startsWith("?") ? searchStr.slice(1) : searchStr;
  return new URLSearchParams(raw).has(SIGNATURE_PARAM) ? raw : null;
}

export const consentInfoQuery = (clientId: string) =>
  queryOptions({
    queryKey: ["oauth", "consent", clientId],
    queryFn: () =>
      unwrap<{ name: string; redirectHost: string }>(
        api.api.me.oauth.consent.$get({ query: { client_id: clientId } }),
      ),
    retry: false,
  });

/** Allows or refuses the client, then goes where the provider sends the browser next. */
export async function answerConsent(accept: boolean, oauthQuery: string): Promise<void> {
  const { url } = await unwrap<{ url: string }>(
    fetch("/api/auth/oauth2/consent", {
      method: "POST",
      credentials: "same-origin",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accept, oauth_query: oauthQuery }),
    }),
  );
  goTo(url);
}

export interface McpClient {
  clientId: string;
  name: string;
  redirectHost: string;
  connectedAt: number;
}

export const mcpClientsQuery = queryOptions({
  queryKey: ["me", "mcp-clients"],
  queryFn: () => unwrap<{ clients: McpClient[] }>(api.api.me["mcp-clients"].$get()),
});

export function disconnectMcpClient(clientId: string): Promise<void> {
  return unwrap<void>(api.api.me["mcp-clients"][":clientId"].$delete({ param: { clientId } }));
}
