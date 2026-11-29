import type { PortalKey } from "@workspira/shared";
import { queryClient } from "./queryClient";

export type GymRole = "OWNER" | "GYM_ADMIN" | "TRAINER" | "MEMBER";

export type Membership = {
  organizationId: string;
  organizationSlug: string | null;
  organizationName: string;
  role: GymRole;
};

export type Session = {
  accessToken: string;
  user: { id: string; firstName: string; lastName: string };
  contexts: Membership[];
  platformRoles: string[];
};

export type PortalDestination = { portal: PortalKey; gym?: Membership };

let accessToken: string | null = null;
let sessionUserId: string | null = null;
let pendingRefresh: Promise<Session | null> | null = null;
let sessionGeneration = 0;

export function getAuthUserId(): string | null {
  return sessionUserId;
}

export function setAuthSessionState(nextSession: Session): void {
  const previousUserId = sessionUserId;
  sessionGeneration += 1;
  sessionUserId = nextSession.user.id;
  accessToken = nextSession.accessToken;
  if (previousUserId && previousUserId !== nextSession.user.id) {
    queryClient.clear();
  }
}

export function clearAuthSessionState(): void {
  sessionGeneration += 1;
  sessionUserId = null;
  accessToken = null;
  pendingRefresh = null;
  queryClient.clear();
}

export function apiUrl(path: string): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return `${configured ?? (window.location.hostname === "localhost" ? "http://localhost:4000" : "")}${path}`;
}

export function refreshSession(): Promise<Session | null> {
  pendingRefresh ??= fetch(apiUrl("/api/v1/auth/refresh"), {
    method: "POST",
    credentials: "include",
  })
    .then(async (response) => {
      if (response.status === 401 || response.status === 403) return null;
      if (!response.ok) throw new Error("Unable to restore the session.");
      const { data } = (await response.json()) as { data: Session };
      return data;
    })
    .finally(() => {
      pendingRefresh = null;
    });
  return pendingRefresh;
}

export async function authenticatedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
  tenantContext?: { organizationId: string; role?: GymRole },
): Promise<Response> {
  const token = accessToken;
  const generation = sessionGeneration;
  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (tenantContext?.organizationId) headers.set("X-Tenant-Id", tenantContext.organizationId);
  if (tenantContext?.role) headers.set("X-Tenant-Role", tenantContext.role);

  const response = await fetch(input, {
    cache: "no-store",
    ...init,
    headers,
    credentials: "include",
  });

  if (response.status !== 401 || sessionGeneration !== generation) return response;

  if (accessToken === token) {
    const renewed = await refreshSession();
    if (sessionGeneration !== generation) return response;
    if (accessToken === token) {
      accessToken = renewed?.user.id === sessionUserId ? renewed.accessToken : null;
    }
  }

  if (!accessToken) {
    window.dispatchEvent(new Event("pulse:session-expired"));
    return response;
  }

  headers.set("Authorization", `Bearer ${accessToken}`);
  return fetch(input, { cache: "no-store", ...init, headers, credentials: "include" });
}
