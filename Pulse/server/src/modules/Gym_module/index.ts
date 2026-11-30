export { createGymInvitationRoutes, createPlatformGymRoutes } from "./route.js";
export {
  archiveGym,
  listGyms,
  provisionGym,
  resendGymInvitation,
  updateGym,
  type PlatformAuditActor,
} from "./service.js";
export type {
  CreateGymInput,
  GymSummary,
  InvitationDeliveryInfo,
  ProvisionedGym,
  UpdateGymInput,
} from "./types.js";
