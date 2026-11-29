import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { requireTrustedOrigin } from "../../middlewares/csrfOriginCheck.js";
import { attachDatabase, requireDatabase } from "../../middlewares/databaseContext.js";
import { createAuthRateLimiters } from "../../middlewares/rateLimiter.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  getCurrentUser,
  loginUser,
  logoutUser,
  refreshUserSession,
  registerUser,
} from "./controller.js";
import { requireUser } from "./policy.js";
import { loginUserSchema, registerUserSchema } from "./schema.js";

const AUTH_UNAVAILABLE_MESSAGE = "Authentication is unavailable until the database is configured.";

export function createUserRoutes(database: PrismaClient | null): Router {
  const router = Router();
  const limiters = createAuthRateLimiters();
  router.use(attachDatabase(database));

  router.post(
    "/register",
    limiters.registerLimiter,
    requireDatabase(AUTH_UNAVAILABLE_MESSAGE),
    validateRequest(registerUserSchema),
    registerUser,
  );
  router.post(
    "/login",
    limiters.loginLimiter,
    requireDatabase(AUTH_UNAVAILABLE_MESSAGE),
    validateRequest(loginUserSchema),
    loginUser,
  );
  router.post(
    "/refresh",
    requireTrustedOrigin,
    limiters.refreshLimiter,
    requireDatabase(AUTH_UNAVAILABLE_MESSAGE),
    refreshUserSession,
  );
  router.post("/logout", requireTrustedOrigin, logoutUser);
  router.get("/me", requireDatabase(AUTH_UNAVAILABLE_MESSAGE), requireUser(), getCurrentUser);

  return router;
}
