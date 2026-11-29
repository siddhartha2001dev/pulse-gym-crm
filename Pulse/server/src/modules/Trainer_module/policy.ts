import { AppError } from "../../errors/AppError.js";
import type { OrganizationStatus, PrismaClient } from "../../generated/prisma/client.js";
import * as trainerRepository from "./repository.js";

/**
 * Layer 7 (Business-State): Ensures an organization is accessible for trainer operations.
 */
export function assertTrainerOrganizationWritable<T extends { status: OrganizationStatus }>(
  organization: T | null,
): asserts organization is T {
  if (!organization || organization.status === "ARCHIVED") {
    throw new AppError("This gym is not available for trainer changes.", 403, "GYM_UNAVAILABLE");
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
 * Layer 6 (Resource Ownership): Resolves the active TrainerProfile owned by the
 * authenticated membership inside the authorized organization.
 */
export async function requireTrainerOwnership(
  database: PrismaClient,
  organizationId: string,
  actorMembershipId: string,
) {
  const profile = await trainerRepository.findTrainerProfileByMembershipId(
    database,
    organizationId,
    actorMembershipId,
  );
  if (!profile || profile.status !== "ACTIVE") {
    throw new AppError(
      "An active trainer profile is required for this resource.",
      403,
      "RESOURCE_ACCESS_DENIED",
    );
  }
  return profile;
}

/**
 * Layer 6 (Assignment Authorization): Fail-closed policy stub for future trainer-to-member
 * assignments. Assignment-dependent access remains denied until the TrainerAssignment model exists.
 */
export async function requireTrainerAssignment(
  database: PrismaClient,
  organizationId: string,
  trainerMembershipId: string,
  memberId: string,
): Promise<never> {
  void database;
  void organizationId;
  void trainerMembershipId;
  void memberId;
  throw new AppError(
    "Trainer assignment authorization is not available until assignments are configured.",
    403,
    "RESOURCE_ACCESS_DENIED",
  );
}
