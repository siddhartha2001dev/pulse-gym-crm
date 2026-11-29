import type { TrainerProfileStatus } from "../../generated/prisma/client.js";

export type TrainerOrganizationParams = {
  organizationId: string;
};

export type TrainerParams = {
  organizationId: string;
  trainerId: string;
};

export type CreateTrainerInput = {
  firstName: string;
  lastName: string;
  email: string;
  specialties?: string;
  bio?: string;
};

export type UpdateTrainerInput = {
  specialties?: string;
  bio?: string;
  status?: Exclude<TrainerProfileStatus, "INVITED">;
};

export type TrainerSummary = {
  id: string;
  membershipId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  specialties: string | null;
  bio: string | null;
  status: TrainerProfileStatus | "PENDING_INVITE";
  invitationStatus: string | null;
};

export type TrainerMutationResult = {
  trainer: TrainerSummary;
  invitation: {
    id: string;
    email: string;
    expiresAt: Date;
    deliveryStatus: "sent" | "development_link" | "not_configured" | "failed";
    inviteUrl?: string;
  };
};
