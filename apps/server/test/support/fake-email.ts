import type { EmailMessage, EmailSender } from "../../src/ports/email";

/** A configured EmailSender that records what it would have sent. */
export function fakeEmailSender(): EmailSender & { sent: EmailMessage[] } {
  const sent: EmailMessage[] = [];
  return {
    sent,
    isConfigured: () => true,
    send: async (message) => {
      sent.push(message);
    },
  };
}
