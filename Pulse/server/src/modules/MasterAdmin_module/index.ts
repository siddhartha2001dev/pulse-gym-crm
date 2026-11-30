export { createMasterAdminRoutes } from "./route.js";
export {
  archiveManagedGym,
  getMasterAdminContext,
  listManagedGyms,
  provisionManagedGym,
  resendManagedGymInvitation,
  updateManagedGym,
} from "./service.js";
export {
  assertPlatformAdminActor,
  assertPlatformPermission,
  resolvePlatformCapabilities,
  resolvePlatformPermissions,
} from "./policy.js";
export type { MasterAdminCapabilities, MasterAdminContextDto } from "./types.js";
