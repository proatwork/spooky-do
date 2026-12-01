/**
 * Every API error code and its HTTP status (contracts/http-api.md). The English sentence for
 * each code lives in the server translation catalog (constitution XIII).
 */
export const ERROR_STATUS = {
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  VALIDATION_FAILED: 422,
  RATE_LIMITED: 429,
  WORKSPACE_ARCHIVED: 409,
  MUST_CHANGE_PASSWORD: 403,
  SETUP_CODE_INVALID: 400,
  ALREADY_CLAIMED: 409,
  NO_SETUP_CODE: 409,
  PASSWORD_TOO_SHORT: 422,
  INVALID_CREDENTIALS: 401,
  ACCOUNT_DEACTIVATED: 403,
  DOMAIN_NOT_ALLOWED: 422,
  NO_ACCESS: 403,
  EMAIL_NOT_VERIFIED_FOR_LINK: 403,
  EMAIL_NOT_CONFIGURED: 409,
  AVATAR_TOO_LARGE: 413,
  AVATAR_TYPE: 415,
  NAME_TAKEN: 409,
  LAST_WORKSPACE_ADMIN: 409,
  LAST_DEPLOYMENT_ADMIN: 409,
  ALREADY_MEMBER: 409,
  INVITATION_EXPIRED: 410,
  INVITATION_REVOKED: 410,
  ACCOUNT_EXISTS_SIGN_IN: 409,
  CREDENTIALS_MISSING: 409,
  TEST_REQUIRED: 409,
  WOULD_LOCK_OUT_ADMINS: 409,
  // Feature 003 (contracts/http-api.md "New error codes").
  PROJECT_KEY_TAKEN: 409,
  PROJECT_ARCHIVED: 409,
  HIERARCHY_TOO_DEEP: 422,
  HIERARCHY_CYCLE: 422,
  PARENT_ARCHIVED: 409,
  NOT_A_MEMBER: 422,
  // Feature 004 (contracts/http-api.md "New error codes").
  TASK_ARCHIVED: 409,
  COMMENT_DELETED: 409,
  // Feature 007 (contracts/http-api.md "Email setup").
  EMAIL_NOT_SET_UP: 409,
  EMAIL_TEST_NEEDED: 409,
  // Feature 009 (contracts/http-api.md "Labels and workflows").
  LABEL_NAME_TAKEN: 409,
  LABEL_LIMIT: 409,
  TASK_LABEL_LIMIT: 409,
  TEMPLATE_NAME_TAKEN: 409,
  TEMPLATE_LIMIT: 409,
  TEMPLATE_IN_USE: 409,
  TEMPLATE_CHANGED: 409,
  COLUMN_LIMIT: 409,
  LAST_COLUMN: 409,
  COLUMN_TARGET_REQUIRED: 422,
  COLUMN_REMOVING: 409,
  WORKFLOW_CHANGE_RUNNING: 409,
  DETACH_LOCKED: 409,
  // Feature 011 (contracts/http-api.md "Plugins").
  ALREADY_INSTALLED: 409,
  PLUGIN_UNAVAILABLE: 409,
  STORAGE_FULL: 409,
  // Feature 012 (contracts/http-api.md).
  NOT_FINISHED: 409,
  INSTALLATION_LIMIT: 409,
  PLUGIN_DISABLED: 409,
  UNSAFE_URL: 422,
  // Feature 015 (contracts/http-api.md "Backups").
  BACKUP_RUNNING: 409,
  // Feature 008 (contracts/http-api.md "Attachments and rich comments").
  FILE_TOO_LARGE: 413,
  STORAGE_QUOTA_EXCEEDED: 409,
  UPLOAD_MISMATCH: 409,
  UPLOAD_MISSING: 409,
  ATTACHMENT_CONTENT_GONE: 410,
  STORAGE_UNAVAILABLE: 503,
  STORAGE_TEST_FAILED: 422,
  NOT_A_DROPBOX_LINK: 422,
  // Feature 013 (contracts/http-api.md "MCP").
  MCP_NOT_AVAILABLE: 403,
  NO_WORKSPACE: 403,
  QUERY_BUDGET_EXCEEDED: 429,
  INTERNAL_ERROR: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;
export const ERROR_CODES = Object.keys(ERROR_STATUS) as ErrorCode[];

/** Non-error notices returned alongside a successful response. */
export const NOTICE_CODES = ["AUTO_JOIN_NEEDS_PROVIDER"] as const;
export type NoticeCode = (typeof NOTICE_CODES)[number];

/** The shape of every API error body. */
export interface ApiError {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}
