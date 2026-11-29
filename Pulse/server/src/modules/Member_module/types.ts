import type { GymMemberStatus } from "../../generated/prisma/client.js";

export type MemberOrganizationParams = {
  organizationId: string;
};

export type MemberParams = {
  organizationId: string;
  memberId: string;
};

export type CreateMemberInput = {
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  joinedOn?: string;
  notes?: string;
  sendInvite: boolean;
};

export type UpdateMemberInput = Partial<
  Pick<CreateMemberInput, "firstName" | "lastName" | "email" | "phone" | "notes">
> & { status?: GymMemberStatus };

export type MemberSummary = {
  id: string;
  memberCode: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  joinedOn: Date;
  status: GymMemberStatus;
  invitationStatus: string | null;
};

export type MemberMutationResult = {
  member: MemberSummary;
  invitation?: {
    id: string;
    email: string;
    expiresAt: Date;
    deliveryStatus: "sent" | "development_link" | "not_configured" | "failed";
    inviteUrl?: string;
  };
};
