import type { AuditSeverity } from "../../generated/prisma/client.js";

export const AUDIT_ACTIONS = {
  // Authentication events
  AUTH_LOGIN_SUCCESS: "AUTH_LOGIN_SUCCESS",
  AUTH_LOGIN_FAILED: "AUTH_LOGIN_FAILED",
  AUTH_LOGOUT: "AUTH_LOGOUT",
  AUTH_SESSION_REVOKED: "AUTH_SESSION_REVOKED",
  AUTH_REFRESH_TOKEN_REUSE_DETECTED: "AUTH_REFRESH_TOKEN_REUSE_DETECTED",
  AUTH_ACCESS_DENIED: "AUTH_ACCESS_DENIED",

  // Gym management events
  GYM_CREATED: "GYM_CREATED",
  GYM_UPDATED: "GYM_UPDATED",
  GYM_SUSPENDED: "GYM_SUSPENDED",
  GYM_REACTIVATED: "GYM_REACTIVATED",
  GYM_ARCHIVED: "GYM_ARCHIVED",

  // Invitation events
  GYM_ADMIN_INVITED: "GYM_ADMIN_INVITED",
  INVITATION_CREATED: "INVITATION_CREATED",
  INVITATION_RESENT: "INVITATION_RESENT",
  INVITATION_ACCEPTED: "INVITATION_ACCEPTED",
  INVITATION_REVOKED: "INVITATION_REVOKED",
  INVITATION_EXPIRED: "INVITATION_EXPIRED",

  // Member management events
  MEMBER_CREATED: "MEMBER_CREATED",
  MEMBER_UPDATED: "MEMBER_UPDATED",
  MEMBER_DEACTIVATED: "MEMBER_DEACTIVATED",
  MEMBER_REACTIVATED: "MEMBER_REACTIVATED",

  // Trainer management events
  TRAINER_INVITED: "TRAINER_INVITED",
  TRAINER_UPDATED: "TRAINER_UPDATED",
  TRAINER_DEACTIVATED: "TRAINER_DEACTIVATED",
  TRAINER_REACTIVATED: "TRAINER_REACTIVATED",

  // Authorization events
  ROLE_GRANTED: "ROLE_GRANTED",
  ROLE_REVOKED: "ROLE_REVOKED",
  PERMISSION_CHANGED: "PERMISSION_CHANGED",
  ACCOUNT_DISABLED: "ACCOUNT_DISABLED",
  ACCOUNT_ENABLED: "ACCOUNT_ENABLED",
} as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[keyof typeof AUDIT_ACTIONS];

export const ALL_AUDIT_ACTIONS: readonly AuditAction[] = Object.values(AUDIT_ACTIONS);

/**
 * Documented category prefixes reserved for future PULSE business modules.
 */
export const FUTURE_AUDIT_CATEGORIES = [
  "PLATFORM_PLAN",
  "PLATFORM_BILLING",
  "MEMBERSHIP",
  "PAYMENT",
  "ATTENDANCE",
  "BOOKING",
  "WORKOUT",
  "PROGRESS",
  "SUPPORT",
  "SETTINGS",
] as const;

export const AUDIT_RESOURCE_TYPES = {
  GYM: "GYM",
  USER: "USER",
  SESSION: "SESSION",
  GYM_INVITATION: "GYM_INVITATION",
  WORKSPACE_INVITATION: "WORKSPACE_INVITATION",
  GYM_MEMBER: "GYM_MEMBER",
  TRAINER_PROFILE: "TRAINER_PROFILE",
  MEMBERSHIP: "MEMBERSHIP",
  AUTHORIZATION: "AUTHORIZATION",
} as const;

export type AuditActionMetadata = {
  label: string;
  defaultSeverity: AuditSeverity;
};

export const AUDIT_ACTION_METADATA: Record<AuditAction, AuditActionMetadata> = {
  AUTH_LOGIN_SUCCESS: { label: "User signed in", defaultSeverity: "INFO" },
  AUTH_LOGIN_FAILED: { label: "Failed sign-in attempt", defaultSeverity: "WARNING" },
  AUTH_LOGOUT: { label: "User signed out", defaultSeverity: "INFO" },
  AUTH_SESSION_REVOKED: { label: "Session revoked", defaultSeverity: "WARNING" },
  AUTH_REFRESH_TOKEN_REUSE_DETECTED: {
    label: "Refresh token reuse detected",
    defaultSeverity: "CRITICAL",
  },
  AUTH_ACCESS_DENIED: { label: "Access denied", defaultSeverity: "WARNING" },

  GYM_CREATED: { label: "Gym provisioned", defaultSeverity: "INFO" },
  GYM_UPDATED: { label: "Gym details updated", defaultSeverity: "INFO" },
  GYM_SUSPENDED: { label: "Gym suspended", defaultSeverity: "WARNING" },
  GYM_REACTIVATED: { label: "Gym reactivated", defaultSeverity: "INFO" },
  GYM_ARCHIVED: { label: "Gym archived", defaultSeverity: "CRITICAL" },

  GYM_ADMIN_INVITED: { label: "Gym Super Admin invited", defaultSeverity: "INFO" },
  INVITATION_CREATED: { label: "Invitation created", defaultSeverity: "INFO" },
  INVITATION_RESENT: { label: "Invitation resent", defaultSeverity: "INFO" },
  INVITATION_ACCEPTED: { label: "Invitation accepted", defaultSeverity: "INFO" },
  INVITATION_REVOKED: { label: "Invitation revoked", defaultSeverity: "WARNING" },
  INVITATION_EXPIRED: { label: "Invitation expired", defaultSeverity: "INFO" },

  MEMBER_CREATED: { label: "Member created", defaultSeverity: "INFO" },
  MEMBER_UPDATED: { label: "Member updated", defaultSeverity: "INFO" },
  MEMBER_DEACTIVATED: { label: "Member deactivated", defaultSeverity: "WARNING" },
  MEMBER_REACTIVATED: { label: "Member reactivated", defaultSeverity: "INFO" },

  TRAINER_INVITED: { label: "Trainer invited", defaultSeverity: "INFO" },
  TRAINER_UPDATED: { label: "Trainer updated", defaultSeverity: "INFO" },
  TRAINER_DEACTIVATED: { label: "Trainer deactivated", defaultSeverity: "WARNING" },
  TRAINER_REACTIVATED: { label: "Trainer reactivated", defaultSeverity: "INFO" },

  ROLE_GRANTED: { label: "Role granted", defaultSeverity: "WARNING" },
  ROLE_REVOKED: { label: "Role revoked", defaultSeverity: "WARNING" },
  PERMISSION_CHANGED: { label: "Permissions changed", defaultSeverity: "WARNING" },
  ACCOUNT_DISABLED: { label: "Account disabled", defaultSeverity: "CRITICAL" },
  ACCOUNT_ENABLED: { label: "Account enabled", defaultSeverity: "INFO" },
};
