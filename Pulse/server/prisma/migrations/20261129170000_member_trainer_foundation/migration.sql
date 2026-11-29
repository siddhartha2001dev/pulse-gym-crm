-- Tenant people foundation: separate gym member records and trainer profiles
-- from global identity and role memberships.
ALTER TABLE "Membership" DROP CONSTRAINT IF EXISTS "Membership_organizationId_userId_key";
CREATE UNIQUE INDEX "Membership_organizationId_userId_role_key"
  ON "Membership"("organizationId", "userId", "role");

ALTER TABLE "WorkspaceInvitation"
  ADD COLUMN "firstName" VARCHAR(80),
  ADD COLUMN "lastName" VARCHAR(80),
  ADD COLUMN "memberId" UUID;

CREATE TYPE "GymMemberStatus" AS ENUM ('ACTIVE', 'INACTIVE');
CREATE TYPE "TrainerProfileStatus" AS ENUM ('INVITED', 'ACTIVE', 'DEACTIVATED');

CREATE TABLE "GymMember" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "userId" UUID,
    "memberCode" VARCHAR(32) NOT NULL,
    "firstName" VARCHAR(80) NOT NULL,
    "lastName" VARCHAR(80) NOT NULL,
    "email" VARCHAR(320),
    "phone" VARCHAR(40),
    "joinedOn" DATE NOT NULL,
    "status" "GymMemberStatus" NOT NULL DEFAULT 'ACTIVE',
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "GymMember_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "GymMember_organizationId_id_key" ON "GymMember"("organizationId", "id");
CREATE UNIQUE INDEX "GymMember_organizationId_memberCode_key" ON "GymMember"("organizationId", "memberCode");
CREATE INDEX "GymMember_organizationId_status_idx" ON "GymMember"("organizationId", "status");
CREATE INDEX "GymMember_organizationId_lastName_firstName_idx" ON "GymMember"("organizationId", "lastName", "firstName");

CREATE TABLE "TrainerProfile" (
    "id" UUID NOT NULL,
    "organizationId" UUID NOT NULL,
    "membershipId" UUID NOT NULL,
    "specialties" TEXT,
    "bio" TEXT,
    "status" "TrainerProfileStatus" NOT NULL DEFAULT 'INVITED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TrainerProfile_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TrainerProfile_organizationId_id_key" ON "TrainerProfile"("organizationId", "id");
CREATE UNIQUE INDEX "TrainerProfile_organizationId_membershipId_key" ON "TrainerProfile"("organizationId", "membershipId");
CREATE INDEX "TrainerProfile_organizationId_status_idx" ON "TrainerProfile"("organizationId", "status");

ALTER TABLE "GymMember"
  ADD CONSTRAINT "GymMember_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GymMember"
  ADD CONSTRAINT "GymMember_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "WorkspaceInvitation"
  ADD CONSTRAINT "WorkspaceInvitation_memberId_fkey"
  FOREIGN KEY ("memberId") REFERENCES "GymMember"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TrainerProfile"
  ADD CONSTRAINT "TrainerProfile_organizationId_fkey"
  FOREIGN KEY ("organizationId") REFERENCES "Organization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TrainerProfile"
  ADD CONSTRAINT "TrainerProfile_organizationId_membershipId_fkey"
  FOREIGN KEY ("organizationId", "membershipId") REFERENCES "Membership"("organizationId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "WorkspaceInvitation_organizationId_role_status_idx"
  ON "WorkspaceInvitation"("organizationId", "role", "status");
