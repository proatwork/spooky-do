/** The provider sender for the saved setup (feature 007 research R1, FR-008). */

import { emailSenderFor, type ProviderSender } from "../ports/email";
import { decryptSecret } from "../ports/secrets";
import type { SetupRow } from "../repositories/email-setup";

export async function senderForSetup(
  setup: SetupRow,
  secretsKey: string,
  baseUrl: string | undefined,
): Promise<ProviderSender> {
  return emailSenderFor({
    provider: setup.provider,
    apiKey: await decryptSecret(secretsKey, setup.api_key_enc),
    messageStream: setup.message_stream,
    baseUrl: baseUrl || undefined,
  });
}

export function fromOf(setup: SetupRow): { name: string; address: string } {
  return { name: setup.from_name, address: setup.from_address };
}
