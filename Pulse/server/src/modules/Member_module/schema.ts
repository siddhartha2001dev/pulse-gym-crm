import { AppError } from "../../errors/AppError.js";
import type { RequestValidationSchemas } from "../../middlewares/validateRequest.js";
import { isUuid, isValidEmail, optionalBoundedText, trimText } from "../../utils/validation.js";
import type {
  CreateMemberInput,
  MemberOrganizationParams,
  MemberParams,
  UpdateMemberInput,
} from "./types.js";

export class MemberValidationError extends AppError {
  constructor(code: string, message: string) {
    super(message, 400, code);
  }
}

function parseOptionalEmail(value: unknown): string | undefined {
  const normalized = trimText(value).toLowerCase();
  if (normalized && !isValidEmail(normalized)) {
    throw new MemberValidationError("INVALID_EMAIL", "Enter a valid email address.");
  }
  return normalized || undefined;
}

function parseOptionalDate(value: unknown): string | undefined {
  const normalized = trimText(value);
  if (!normalized) return undefined;
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(normalized) ||
    Number.isNaN(Date.parse(`${normalized}T00:00:00Z`))
  ) {
    throw new MemberValidationError("INVALID_DATE", "Use a valid join date.");
  }
  return normalized;
}

export function parseOrganizationId(value: unknown): string {
  const organizationId = trimText(value);
  if (!isUuid(organizationId)) {
    throw new MemberValidationError("INVALID_ORGANIZATION", "The gym identifier is invalid.");
  }
  return organizationId;
}

export function parseMemberId(value: unknown): string {
  const memberId = trimText(value);
  if (!isUuid(memberId)) {
    throw new MemberValidationError("INVALID_MEMBER", "The member identifier is invalid.");
  }
  return memberId;
}

export function parseOrganizationParams(rawParams: unknown): MemberOrganizationParams {
  const params = (rawParams ?? {}) as Record<string, unknown>;
  return {
    organizationId: parseOrganizationId(params.organizationId),
  };
}

export function parseMemberParams(rawParams: unknown): MemberParams {
  const params = (rawParams ?? {}) as Record<string, unknown>;
  return {
    organizationId: parseOrganizationId(params.organizationId),
    memberId: parseMemberId(params.memberId),
  };
}

export function parseCreateMemberInput(body: unknown): CreateMemberInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const firstName = trimText(input.firstName);
  const lastName = trimText(input.lastName);
  const result: CreateMemberInput = {
    firstName,
    lastName,
    email: parseOptionalEmail(input.email),
    phone: optionalBoundedText(input.phone, 40),
    joinedOn: parseOptionalDate(input.joinedOn),
    notes: optionalBoundedText(input.notes, 2_000),
    sendInvite: input.sendInvite === true,
  };

  if (!firstName || !lastName) {
    throw new MemberValidationError("INVALID_INPUT", "First name and last name are required.");
  }
  if (firstName.length > 80 || lastName.length > 80) {
    throw new MemberValidationError("INVALID_INPUT", "Use up to 80 characters per name.");
  }
  if (result.sendInvite && !result.email) {
    throw new MemberValidationError(
      "INVITE_EMAIL_REQUIRED",
      "An email is required to send an invite.",
    );
  }

  return result;
}

export function parseUpdateMemberInput(body: unknown): UpdateMemberInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const result: UpdateMemberInput = {};

  if (input.firstName !== undefined) result.firstName = trimText(input.firstName);
  if (input.lastName !== undefined) result.lastName = trimText(input.lastName);
  if (input.email !== undefined) result.email = parseOptionalEmail(input.email);
  if (input.phone !== undefined) result.phone = optionalBoundedText(input.phone, 40);
  if (input.notes !== undefined) result.notes = optionalBoundedText(input.notes, 2_000);
  if (input.status !== undefined) {
    if (input.status !== "ACTIVE" && input.status !== "INACTIVE") {
      throw new MemberValidationError("INVALID_STATUS", "Use ACTIVE or INACTIVE status.");
    }
    result.status = input.status;
  }

  if (result.firstName !== undefined && !result.firstName) {
    throw new MemberValidationError("INVALID_INPUT", "First name cannot be empty.");
  }
  if (result.lastName !== undefined && !result.lastName) {
    throw new MemberValidationError("INVALID_INPUT", "Last name cannot be empty.");
  }
  if (!Object.keys(result).length) {
    throw new MemberValidationError(
      "INVALID_INPUT",
      "Provide at least one member field to update.",
    );
  }

  return result;
}

export const listMembersSchema: RequestValidationSchemas<MemberOrganizationParams> = {
  params: parseOrganizationParams,
};

export const createMemberSchema: RequestValidationSchemas<
  MemberOrganizationParams,
  unknown,
  CreateMemberInput
> = {
  params: parseOrganizationParams,
  body: parseCreateMemberInput,
};

export const updateMemberSchema: RequestValidationSchemas<
  MemberParams,
  unknown,
  UpdateMemberInput
> = {
  params: parseMemberParams,
  body: parseUpdateMemberInput,
};
