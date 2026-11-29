import { Router } from "express";
import type { PrismaClient } from "../../generated/prisma/client.js";
import { attachDatabase, requireDatabase } from "../../middlewares/databaseContext.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  requireTenantAccess,
  requireTenantPermission,
  requireUser,
} from "../User_module/policy.js";
import { createMember, listMembers, updateMember } from "./controller.js";
import { createMemberSchema, listMembersSchema, updateMemberSchema } from "./schema.js";

const MEMBER_UNAVAILABLE_MESSAGE =
  "Member management is unavailable until the database is configured.";

const requireMemberTenant = [
  requireDatabase(MEMBER_UNAVAILABLE_MESSAGE),
  requireUser(),
  requireTenantAccess(),
];

export function createMemberRoutes(database: PrismaClient | null): Router {
  const router = Router();
  router.use(attachDatabase(database));

  router.get(
    "/:organizationId/members",
    ...requireMemberTenant,
    requireTenantPermission("member.read"),
    validateRequest(listMembersSchema),
    listMembers,
  );
  router.post(
    "/:organizationId/members",
    ...requireMemberTenant,
    requireTenantPermission("member.manage"),
    validateRequest(createMemberSchema),
    createMember,
  );
  router.patch(
    "/:organizationId/members/:memberId",
    ...requireMemberTenant,
    requireTenantPermission("member.manage"),
    validateRequest(updateMemberSchema),
    updateMember,
  );

  return router;
}
