import {
  platformGymsNamespaceKey,
  tenantMembersNamespaceKey,
  tenantTrainersNamespaceKey,
} from "./cache.keys.js";
import { cacheService, type CacheService } from "./cache.service.js";

export async function invalidatePlatformGymsCache(
  service: CacheService = cacheService,
): Promise<void> {
  await service.invalidateNamespaces([platformGymsNamespaceKey()]);
}

export async function invalidateTenantMembersCache(
  organizationId: string,
  service: CacheService = cacheService,
): Promise<void> {
  await service.invalidateNamespaces([tenantMembersNamespaceKey(organizationId)]);
}

export async function invalidateTenantTrainersCache(
  organizationId: string,
  service: CacheService = cacheService,
): Promise<void> {
  await service.invalidateNamespaces([tenantTrainersNamespaceKey(organizationId)]);
}

export async function invalidateTenantRosterCaches(
  organizationId: string,
  service: CacheService = cacheService,
): Promise<void> {
  await service.invalidateNamespaces([
    tenantMembersNamespaceKey(organizationId),
    tenantTrainersNamespaceKey(organizationId),
  ]);
}
