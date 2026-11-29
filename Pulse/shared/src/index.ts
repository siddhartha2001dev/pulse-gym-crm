export const APP_NAME = "PULSE";
export const API_VERSION = "v1";

export const PORTALS = {
  platform: { name: "Pulse Control", role: "Master Admin" },
  gym: { name: "PULSE Gym", role: "Gym User" },
} as const;

export type PortalKey = keyof typeof PORTALS;

export type HealthStatus = "ok";
