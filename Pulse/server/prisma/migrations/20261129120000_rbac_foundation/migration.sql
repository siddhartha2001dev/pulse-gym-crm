-- Forward-only RBAC foundation. Legacy OWNER/MEMBER values remain valid.
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'GYM_ADMIN';
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'TRAINER';

CREATE TYPE "PlatformRole" AS ENUM ('PLATFORM_ADMIN');

CREATE TABLE "PlatformRoleGrant" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "PlatformRole" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PlatformRoleGrant_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PlatformRoleGrant_userId_role_key" ON "PlatformRoleGrant"("userId", "role");
CREATE INDEX "PlatformRoleGrant_role_idx" ON "PlatformRoleGrant"("role");
ALTER TABLE "PlatformRoleGrant" ADD CONSTRAINT "PlatformRoleGrant_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DROP INDEX IF EXISTS "Membership_userId_key";
