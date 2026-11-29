import { AppError } from "../../errors/AppError.js";
import type { RequestValidationSchemas } from "../../middlewares/validateRequest.js";
import { isValidEmail, trimText } from "../../utils/validation.js";
import type { LoginInput, RegisterInput } from "./types.js";

export class UserValidationError extends AppError {
  constructor(code: string, message: string) {
    super(message, 400, code);
  }
}

export function validateNewPassword(password: string): void {
  if (password.length < 8) {
    throw new UserValidationError("WEAK_PASSWORD", "Password must be at least 8 characters.");
  }
  if (Buffer.byteLength(password, "utf8") > 72) {
    throw new UserValidationError("PASSWORD_TOO_LONG", "Password must be 72 bytes or fewer.");
  }
}

export function parseRegisterInput(body: unknown): RegisterInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const result: RegisterInput = {
    email: trimText(input.email).toLowerCase(),
    password: typeof input.password === "string" ? input.password : "",
    firstName: trimText(input.firstName),
    lastName: trimText(input.lastName),
    organizationName: trimText(input.organizationName),
  };

  if (
    !isValidEmail(result.email) ||
    !result.firstName ||
    !result.lastName ||
    !result.organizationName
  ) {
    throw new UserValidationError("INVALID_INPUT", "Name, email and organization are required.");
  }

  if (
    result.firstName.length > 80 ||
    result.lastName.length > 80 ||
    result.organizationName.length > 160
  ) {
    throw new UserValidationError(
      "INVALID_INPUT",
      "Use up to 80 characters per name and 160 for the gym name.",
    );
  }

  validateNewPassword(result.password);
  return result;
}

export function parseLoginInput(body: unknown): LoginInput {
  const input = (body ?? {}) as Record<string, unknown>;
  const portal: LoginInput["portal"] = input.portal === "platform" ? "platform" : "gym";
  const result: LoginInput = {
    email: trimText(input.email).toLowerCase(),
    password: typeof input.password === "string" ? input.password : "",
    portal,
    gymAddress: portal === "gym" ? trimText(input.gymAddress) || undefined : undefined,
  };

  if (!result.email || !result.password) {
    throw new UserValidationError("INVALID_INPUT", "Email and password are required.");
  }

  return result;
}

export const registerUserSchema: RequestValidationSchemas<unknown, unknown, RegisterInput> = {
  body: parseRegisterInput,
};

export const loginUserSchema: RequestValidationSchemas<unknown, unknown, LoginInput> = {
  body: parseLoginInput,
};
