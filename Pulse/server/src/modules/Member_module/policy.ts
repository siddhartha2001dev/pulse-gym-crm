import { AppError } from "../../errors/AppError.js";
import type { OrganizationStatus, PrismaClient } from "../../generated/prisma/client.js";
import * as memberRepository from "./repository.js";

/**
 * Layer 7 (Business-State): Ensures an organization is accessible for member operations.
 */
export function assertMemberOrganizationWritable<T extends { status: OrganizationStatus }>(
  organization: T | null,
): asserts organization is T {
  if (!organization || organization.status === "ARCHIVED") {
    throw new AppError("This gym is not available for member changes.", 403, "GYM_UNAVAILABLE");
  }
  if (organization.status === "SUSPENDED") {
    throw new AppError(
      "This gym organization is suspended. Contact your Master Admin.",
      403,
      "ORGANIZATION_SUSPENDED",
    );
  }
}

/**
 * Layer 6 (Resource Ownership): Verifies a member record exists inside the authorized organization.
 */
export async function requireMemberInOrganization(
  database: PrismaClient,
  organizationId: string,
  memberId: string,
) {
  const member = await memberRepository.findMember(database, organizationId, memberId);
  if (!member) {
    throw new AppError("The requested member was not found.", 404, "MEMBER_NOT_FOUND");
  }
  return member;
}

/**
 * Layer 6 (Self-Service Resource Ownership): Resolves the GymMember record owned by
 * the authenticated user inside the authorized organization. Never trusts a client-supplied memberId.
 */
export async function requireMemberOwnership(
  database: PrismaClient,
  organizationId: string,
  actorUserId: string,
) {
  const member = await memberRepository.findMemberByUserId(database, organizationId, actorUserId);
  if (!member) {
    throw new AppError(
      "No active member profile is linked to this account in this gym.",
      403,
      "RESOURCE_ACCESS_DENIED",
    );
  }
  return member;
}
