/**
 * Email port (research R14). Configuring an email service is a later feature, so the only
 * adapter here reports "not configured", and every email-dependent branch is tested with a fake.
 */
export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

export interface EmailSender {
  isConfigured(): boolean;
  send(message: EmailMessage): Promise<void>;
}

export const notConfiguredEmailSender: EmailSender = {
  isConfigured: () => false,
  send: async () => {
    throw new Error("Email sending is not configured.");
  },
};

let override: EmailSender | undefined;

export function emailSender(): EmailSender {
  return override ?? notConfiguredEmailSender;
}

/** Test-only: install a fake sender. Returns a function that removes it. */
export function setEmailSender(sender: EmailSender | undefined): () => void {
  const previous = override;
  override = sender;
  return () => {
    override = previous;
  };
}
