import type { OrganizationStatus } from "../../generated/prisma/client.js";
import type { UserSession } from "../User_module/types.js";

export type GymOrganizationParams = {
  organizationId: string;
};

export type CreateGymInput = {
  gymName: string;
  slug?: string;
  adminEmail: string;
  adminFirstName: string;
  adminLastName: string;
};

export type AcceptGymInvitationInput = {
  token: string;
  password: string;
  firstName?: string;
  lastName?: string;
};

export type AcceptedInvitation = AcceptedGymInvitation & {
  role: "GYM_ADMIN" | "TRAINER" | "MEMBER" | "OWNER";
};

export type UpdateGymInput = {
  gymName?: string;
  slug?: string;
  status?: "ACTIVE" | "SUSPENDED";
};

export type GymSummary = {
  id: string;
  name: string;
  slug: string | null;
  status: OrganizationStatus;
  createdAt: Date;
  updatedAt: Date;
  adminEmail: string | null;
  invitationStatus: string | null;
  invitationExpiresAt: Date | null;
};

export type InvitationDeliveryInfo = {
  id: string;
  email: string;
  expiresAt: Date;
  deliveryStatus: "sent" | "development_link" | "not_configured" | "failed";
  inviteUrl?: string;
};

export type ProvisionedGym = {
  id: string;
  name: string;
  slug: string | null;
  invitation: InvitationDeliveryInfo;
};

export type AcceptedGymInvitation = {
  session: UserSession;
  organizationId: string;
  organizationSlug: string | null;
};
