import { AppError } from "../../errors/AppError.js";
import type { RequestValidationSchemas } from "../../middlewares/validateRequest.js";
import { isUuidV4, isValidEmail, trimText } from "../../utils/validation.js";
import type {
  AcceptGymInvitationInput,
  CreateGymInput,
  GymOrganizationParams,
  UpdateGymInput,
} from "./types.js";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class GymValidationError extends AppError {
  constructor(code: string, message: string) {
    super(message, 400, code);
  }
}

export function parseOrganizationId(value: unknown): string {
  const organizationId = typeof value === "string" ? value : "";
  if (!isUuidV4(organizationId)) {
    throw new GymValidationError("INVALID_GYM_ID", "The gym identifier is invalid.");
  }
  return organizationId;
}

export function parseOrganizationParams(rawParams: unknown): GymOrganizationParams {
  const params = (rawParams ?? {}) as Record<string, unknown>;
  return {
    organizationId: parseOrganizationId(params.organizationId),
  };
}

export function parseCreateGymInput(body: unknown): CreateGymInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const result: CreateGymInput = {
    gymName: trimText(input.gymName),
    slug: trimText(input.slug).toLowerCase() || undefined,
    adminEmail: trimText(input.adminEmail).toLowerCase(),
    adminFirstName: trimText(input.adminFirstName),
    adminLastName: trimText(input.adminLastName),
  };

  if (!result.gymName || result.gymName.length > 160 || !isValidEmail(result.adminEmail)) {
    throw new GymValidationError(
      "INVALID_INPUT",
      "Enter a gym name of up to 160 characters and a valid administrator email.",
    );
  }

  if (
    !result.adminFirstName ||
    !result.adminLastName ||
    result.adminFirstName.length > 80 ||
    result.adminLastName.length > 80
  ) {
    throw new GymValidationError(
      "INVALID_INPUT",
      "Enter the administrator’s first and last names, up to 80 characters each.",
    );
  }

  if (result.slug && !SLUG_PATTERN.test(result.slug)) {
    throw new GymValidationError(
      "INVALID_SLUG",
      "The gym slug may contain lowercase letters, numbers and hyphens only.",
    );
  }

  return result;
}

export function parseAcceptGymInvitationInput(body: unknown): AcceptGymInvitationInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const result: AcceptGymInvitationInput = {
    token: trimText(input.token),
    password: typeof input.password === "string" ? input.password : "",
    firstName: trimText(input.firstName) || undefined,
    lastName: trimText(input.lastName) || undefined,
  };

  if (!result.token) {
    throw new GymValidationError("INVALID_INVITATION", "This invitation link is invalid.");
  }
  if (!result.password) {
    throw new GymValidationError("INVALID_INPUT", "Enter your password to continue.");
  }
  if ((result.firstName?.length ?? 0) > 80 || (result.lastName?.length ?? 0) > 80) {
    throw new GymValidationError("INVALID_INPUT", "Use up to 80 characters per name.");
  }

  return result;
}

export function parseUpdateGymInput(body: unknown): UpdateGymInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const result: UpdateGymInput = {};
  const gymName = trimText(input.gymName);
  const slug = trimText(input.slug).toLowerCase();

  if (gymName) result.gymName = gymName;
  if (slug) result.slug = slug;
  if (input.status === "ACTIVE" || input.status === "SUSPENDED") result.status = input.status;

  if (!result.gymName && !result.slug && !result.status) {
    throw new GymValidationError("INVALID_INPUT", "Provide a gym name, slug or lifecycle status.");
  }

  if (result.slug && !SLUG_PATTERN.test(result.slug)) {
    throw new GymValidationError(
      "INVALID_SLUG",
      "The gym slug may contain lowercase letters, numbers and hyphens only.",
    );
  }

  return result;
}

export const organizationIdParamSchema: RequestValidationSchemas<GymOrganizationParams> = {
  params: parseOrganizationParams,
};

export const createGymSchema: RequestValidationSchemas<unknown, unknown, CreateGymInput> = {
  body: parseCreateGymInput,
};

export const updateGymSchema: RequestValidationSchemas<
  GymOrganizationParams,
  unknown,
  UpdateGymInput
> = {
  params: parseOrganizationParams,
  body: parseUpdateGymInput,
};

export const acceptGymInvitationSchema: RequestValidationSchemas<
  unknown,
  unknown,
  AcceptGymInvitationInput
> = {
  body: parseAcceptGymInvitationInput,
};
