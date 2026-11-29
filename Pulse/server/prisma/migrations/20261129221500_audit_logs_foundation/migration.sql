-- Forward-only centralized AuditLog table.
-- Preserves existing Activity records and uses ON DELETE SET NULL so user/organization
-- deactivation or removal never erases audit history.

CREATE TYPE "AuditScope" AS ENUM ('PLATFORM', 'TENANT');

CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'FAILURE', 'DENIED');

CREATE TYPE "AuditSeverity" AS ENUM ('INFO', 'WARNING', 'CRITICAL');

CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "scope" "AuditScope" NOT NULL,
    "organizationId" UUID,
    "actorUserId" UUID,
    "actorRole" VARCHAR(40),
    "actorDisplayName" VARCHAR(160),
    "action" VARCHAR(80) NOT NULL,
    "resourceType" VARCHAR(80) NOT NULL,
    "resourceId" VARCHAR(120),
    "resourceLabel" VARCHAR(200),
    "description" VARCHAR(500),
    "previousValue" JSONB,
    "newValue" JSONB,
    "metadata" JSONB,
    "outcome" "AuditOutcome" NOT NULL DEFAULT 'SUCCESS',
    "severity" "AuditSeverity" NOT NULL DEFAULT 'INFO',
    "requestId" VARCHAR(80),
    "ipAddress" VARCHAR(64),
    "userAgent" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AuditLog_tenant_requires_org_chk" CHECK ("scope" = 'PLATFORM' OR "organizationId" IS NOT NULL)
);

CREATE INDEX "AuditLog_scope_createdAt_idx" ON "AuditLog"("scope", "createdAt");
CREATE INDEX "AuditLog_organizationId_createdAt_idx" ON "AuditLog"("organizationId", "createdAt");
CREATE INDEX "AuditLog_actorUserId_createdAt_idx" ON "AuditLog"("actorUserId", "createdAt");
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");
CREATE INDEX "AuditLog_resourceType_resourceId_createdAt_idx" ON "AuditLog"("resourceType", "resourceId", "createdAt");

ALTER TABLE "AuditLog"
  ADD CONSTRAINT "AuditLog_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "AuditLog"
  ADD CONSTRAINT "AuditLog_actorUserId_fkey"
  FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
