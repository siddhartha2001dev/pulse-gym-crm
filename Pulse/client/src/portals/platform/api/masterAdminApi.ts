import { apiUrl, authenticatedFetch } from "../../../lib/apiClient";

export type MasterAdminCapabilities = {
  canManageGyms: boolean;
  canInviteGyms: boolean;
  canArchiveGyms: boolean;
  canReadAuditLogs: boolean;
  canReadCacheMetrics: boolean;
};

export type MasterAdminContext = {
  id: string;
  displayName: string;
  firstName: string;
  lastName: string;
  email: string;
  isActive: boolean;
  role: string;
  roles: string[];
  permissions: string[];
  capabilities: MasterAdminCapabilities;
};

export class MasterAdminApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "MasterAdminApiError";
  }
}

export async function fetchMasterAdminContext(): Promise<MasterAdminContext> {
  const response = await authenticatedFetch(apiUrl("/api/v1/platform/me"));
  const body = (await response.json().catch(() => null)) as {
    data?: MasterAdminContext;
    message?: string;
  } | null;

  if (!response.ok || !body?.data) {
    throw new MasterAdminApiError(
      body?.message ?? "Unable to load Master Admin context.",
      response.status,
    );
  }

  return body.data;
}
