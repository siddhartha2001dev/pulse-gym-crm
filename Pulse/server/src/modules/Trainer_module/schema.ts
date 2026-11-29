import { AppError } from "../../errors/AppError.js";
import type { RequestValidationSchemas } from "../../middlewares/validateRequest.js";
import { isUuid, isValidEmail, optionalBoundedText, trimText } from "../../utils/validation.js";
import type {
  CreateTrainerInput,
  TrainerOrganizationParams,
  TrainerParams,
  UpdateTrainerInput,
} from "./types.js";

export class TrainerValidationError extends AppError {
  constructor(code: string, message: string) {
    super(message, 400, code);
  }
}

function parseRequiredEmail(value: unknown): string {
  const normalized = trimText(value).toLowerCase();
  if (!isValidEmail(normalized)) {
    throw new TrainerValidationError("INVALID_EMAIL", "A valid trainer email is required.");
  }
  return normalized;
}

export function parseOrganizationId(value: unknown): string {
  const organizationId = trimText(value);
  if (!isUuid(organizationId)) {
    throw new TrainerValidationError("INVALID_ORGANIZATION", "The gym identifier is invalid.");
  }
  return organizationId;
}

export function parseTrainerId(value: unknown): string {
  const trainerId = trimText(value);
  if (!isUuid(trainerId)) {
    throw new TrainerValidationError("INVALID_TRAINER", "The trainer identifier is invalid.");
  }
  return trainerId;
}

export function parseOrganizationParams(rawParams: unknown): TrainerOrganizationParams {
  const params = (rawParams ?? {}) as Record<string, unknown>;
  return {
    organizationId: parseOrganizationId(params.organizationId),
  };
}

export function parseTrainerParams(rawParams: unknown): TrainerParams {
  const params = (rawParams ?? {}) as Record<string, unknown>;
  return {
    organizationId: parseOrganizationId(params.organizationId),
    trainerId: parseTrainerId(params.trainerId),
  };
}

export function parseCreateTrainerInput(body: unknown): CreateTrainerInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const firstName = trimText(input.firstName);
  const lastName = trimText(input.lastName);

  if (!firstName || !lastName) {
    throw new TrainerValidationError("INVALID_INPUT", "First name and last name are required.");
  }
  if (firstName.length > 80 || lastName.length > 80) {
    throw new TrainerValidationError("INVALID_INPUT", "Use up to 80 characters per name.");
  }

  return {
    firstName,
    lastName,
    email: parseRequiredEmail(input.email),
    specialties: optionalBoundedText(input.specialties, 500),
    bio: optionalBoundedText(input.bio, 2_000),
  };
}

export function parseUpdateTrainerInput(body: unknown): UpdateTrainerInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const result: UpdateTrainerInput = {};

  if (input.specialties !== undefined)
    result.specialties = optionalBoundedText(input.specialties, 500);
  if (input.bio !== undefined) result.bio = optionalBoundedText(input.bio, 2_000);
  if (input.status !== undefined) {
    if (input.status !== "ACTIVE" && input.status !== "DEACTIVATED") {
      throw new TrainerValidationError("INVALID_STATUS", "Use ACTIVE or DEACTIVATED status.");
    }
    result.status = input.status;
  }

  if (!Object.keys(result).length) {
    throw new TrainerValidationError(
      "INVALID_INPUT",
      "Provide at least one trainer field to update.",
    );
  }

  return result;
}

export const listTrainersSchema: RequestValidationSchemas<TrainerOrganizationParams> = {
  params: parseOrganizationParams,
};

export const createTrainerSchema: RequestValidationSchemas<
  TrainerOrganizationParams,
  unknown,
  CreateTrainerInput
> = {
  params: parseOrganizationParams,
  body: parseCreateTrainerInput,
};

export const updateTrainerSchema: RequestValidationSchemas<
  TrainerParams,
  unknown,
  UpdateTrainerInput
> = {
  params: parseTrainerParams,
  body: parseUpdateTrainerInput,
};
