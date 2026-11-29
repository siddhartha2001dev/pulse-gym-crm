export type SecurityEventType =
  | "AUTH_LOGIN_FAILED"
  | "AUTH_SESSION_REVOKED"
  | "REFRESH_TOKEN_REUSE"
  | "AUTHORIZATION_DENIED"
  | "RATE_LIMIT_EXCEEDED"
  | "INVITATION_CREATED"
  | "INVITATION_ACCEPTED"
  | "INVITATION_REVOKED"
  | "ORGANIZATION_STATUS_CHANGED";

export type SecurityEventMetadata = {
  actorUserId?: string;
  organizationId?: string;
  sessionId?: string;
  code?: string;
  route?: string;
  method?: string;
  ip?: string;
  targetType?: string;
  targetId?: string;
  outcome?: string;
};

/**
 * Logs security-relevant events using structured non-sensitive fields only.
 * Never log passwords, raw tokens, authorization headers, cookies, or secrets.
 */
export function logSecurityEvent(
  event: SecurityEventType,
  metadata: SecurityEventMetadata = {},
): void {
  const payload = {
    timestamp: new Date().toISOString(),
    event,
    ...metadata,
  };

  if (event === "REFRESH_TOKEN_REUSE" || event === "RATE_LIMIT_EXCEEDED") {
    console.warn("SECURITY_EVENT", payload);
    return;
  }

  console.info("SECURITY_EVENT", payload);
}
