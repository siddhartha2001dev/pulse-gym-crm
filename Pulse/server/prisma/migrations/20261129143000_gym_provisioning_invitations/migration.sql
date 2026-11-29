-- Platform gym provisioning: a Master Admin can create a tenant before its
-- first gym user exists. This is intentionally separate from tenant invites,
-- whose invitedBy relation requires an existing tenant membership.
ALTER TABLE "Organization" ADD COLUMN "slug" VARCHAR(120);
CREATE UNIQUE INDEX "Organization_slug_key" ON "Organization"("slug");

ALTER TABLE "User" ADD COLUMN "emailVerifiedAt" TIMESTAMP(3);

CREATE TABLE "GymProvisioningInvitation" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "invitedByUserId" UUID NOT NULL,
    "email" VARCHAR(320) NOT NULL,
    "firstName" VARCHAR(80) NOT NULL,
    "lastName" VARCHAR(80) NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'GYM_ADMIN',
    "tokenHash" VARCHAR(128) NOT NULL,
    "status" "InvitationStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GymProvisioningInvitation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GymProvisioningInvitation_tokenHash_key"
  ON "GymProvisioningInvitation"("tokenHash");
CREATE INDEX "GymProvisioningInvitation_organizationId_status_idx"
  ON "GymProvisioningInvitation"("organizationId", "status");
CREATE INDEX "GymProvisioningInvitation_email_status_idx"
  ON "GymProvisioningInvitation"("email", "status");

ALTER TABLE "GymProvisioningInvitation"
  ADD CONSTRAINT "GymProvisioningInvitation_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GymProvisioningInvitation"
  ADD CONSTRAINT "GymProvisioningInvitation_invitedByUserId_fkey"
  FOREIGN KEY ("invitedByUserId") REFERENCES "User"("id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
