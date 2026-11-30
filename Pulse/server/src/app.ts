import express from "express";
import type { HealthStatus } from "@workspira/shared";
import type { PrismaClient } from "./generated/prisma/client.js";
import { getPrisma } from "./db/prisma.js";
import { getRedisHealth } from "./infrastructure/redis/redis.health.js";
import { allowedOrigins } from "./middlewares/csrfOriginCheck.js";
import { attachDatabase } from "./middlewares/databaseContext.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandler.js";
import { parseTrustProxySetting } from "./middlewares/rateLimiter.js";
import { requestContextMiddleware } from "./middlewares/requestContext.js";
import { createGymInvitationRoutes } from "./modules/Gym_module/index.js";
import { createMasterAdminRoutes } from "./modules/MasterAdmin_module/index.js";
import { createMemberRoutes } from "./modules/Member_module/index.js";
import { createTrainerRoutes } from "./modules/Trainer_module/index.js";
import {
  createUserRoutes,
  requireTenantAccess,
  requireTenantPermission,
  requireUser,
} from "./modules/User_module/index.js";

export function createApp(database: PrismaClient | null = getPrisma() ?? null) {
  const application = express();
  application.disable("x-powered-by");
  application.set("trust proxy", parseTrustProxySetting(process.env.TRUST_PROXY));

  application.use((request, response, next) => {
    const origins = allowedOrigins();
    const requestOrigin = request.headers.origin?.replace(/\/$/, "");
    if (requestOrigin && origins.includes(requestOrigin)) {
      response.setHeader("Access-Control-Allow-Origin", request.headers.origin as string);
      response.setHeader("Access-Control-Allow-Credentials", "true");
      response.setHeader("Vary", "Origin");
    }
    response.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-Tenant-Id, X-Tenant-Role",
    );
    response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    if (request.method === "OPTIONS") {
      response.status(204).end();
      return;
    }
    next();
  });

  application.use(requestContextMiddleware);
  application.use(express.json({ limit: "1mb" }));
  application.use(attachDatabase(database));
  application.use(
    ["/api/v1/auth", "/api/v1/platform", "/api/v1/gym-invitations"],
    (_request, response, next) => {
      response.setHeader("Cache-Control", "no-store");
      next();
    },
  );

  application.use("/api/v1/auth", createUserRoutes(database));
  application.use("/api/v1/platform", createMasterAdminRoutes(database));
  application.use("/api/v1/gym-invitations", createGymInvitationRoutes(database));
  application.use("/api/v1/organizations", createMemberRoutes(database));
  application.use("/api/v1/organizations", createTrainerRoutes(database));

  if (database) {
    application.get(
      "/api/v1/tenants/:organizationId/access-check",
      requireUser(database),
      requireTenantAccess(),
      requireTenantPermission("tenant.read"),
      (request, response) => {
        response.json({
          data: { organizationId: request.params.organizationId, access: "granted" },
        });
      },
    );
  }

  application.get("/api/v1/health", async (_request, response) => {
    const status: HealthStatus = "ok";
    if (!database) {
      response
        .status(200)
        .json({ data: { status, service: "pulse-api", database: "not_configured" } });
      return;
    }
    try {
      await database.$queryRaw`SELECT 1`;
      response.status(200).json({ data: { status, service: "pulse-api", database: "ok" } });
    } catch {
      response.status(503).json({
        error: {
          code: "DATABASE_UNAVAILABLE",
          message: "The API is running but the database is unavailable.",
        },
      });
    }
  });

  application.get("/api/v1/health/ready", async (_request, response) => {
    const status: HealthStatus = "ok";
    const redis = await getRedisHealth();
    if (!database) {
      response.status(200).json({
        data: { status, service: "pulse-api", database: "not_configured", redis },
      });
      return;
    }
    try {
      await database.$queryRaw`SELECT 1`;
      response.status(200).json({
        data: { status, service: "pulse-api", database: "ok", redis },
      });
    } catch {
      response.status(503).json({
        error: {
          code: "DATABASE_UNAVAILABLE",
          message: "The API is running but the database is unavailable.",
        },
        redis,
      });
    }
  });

  application.use(notFoundHandler);
  application.use(errorHandler);

  return application;
}

export const app = createApp();
