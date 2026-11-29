-- Forward-only, non-destructive performance indexes for Pulse CRM read queries

CREATE INDEX IF NOT EXISTS "GymProvisioningInvitation_organizationId_createdAt_idx"
  ON "GymProvisioningInvitation"("organizationId", "createdAt");

CREATE INDEX IF NOT EXISTS "Membership_organizationId_role_idx"
  ON "Membership"("organizationId", "role");

CREATE INDEX IF NOT EXISTS "WorkspaceInvitation_organizationId_role_status_expiresAt_idx"
  ON "WorkspaceInvitation"("organizationId", "role", "status", "expiresAt");

CREATE INDEX IF NOT EXISTS "WorkspaceInvitation_memberId_createdAt_idx"
  ON "WorkspaceInvitation"("memberId", "createdAt");

CREATE INDEX IF NOT EXISTS "GymMember_organizationId_status_lastName_firstName_idx"
  ON "GymMember"("organizationId", "status", "lastName", "firstName");
