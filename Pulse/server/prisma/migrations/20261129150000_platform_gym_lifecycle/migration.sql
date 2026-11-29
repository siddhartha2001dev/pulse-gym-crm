CREATE TYPE "OrganizationStatus" AS ENUM ('PROVISIONING', 'ACTIVE', 'SUSPENDED', 'ARCHIVED');

ALTER TABLE "Organization"
  ADD COLUMN "status" "OrganizationStatus" NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN "archivedAt" TIMESTAMP(3);

ALTER TABLE "GymProvisioningInvitation" ADD COLUMN "revokedAt" TIMESTAMP(3);

CREATE INDEX "Organization_status_createdAt_idx"
  ON "Organization"("status", "createdAt");
