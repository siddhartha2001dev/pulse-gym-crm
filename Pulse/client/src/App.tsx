import { type FormEvent, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { APP_NAME, PORTALS, type PortalKey } from "@workspira/shared";
import {
  apiUrl,
  authenticatedFetch,
  clearAuthSessionState,
  getAuthUserId,
  refreshSession,
  setAuthSessionState,
  type GymRole,
  type Membership,
  type PortalDestination,
  type Session,
} from "./lib/apiClient";
import { queryKeys } from "./lib/queryClient";
import {
  fetchMasterAdminContext,
  MasterAdminApiError,
} from "./portals/platform/api/masterAdminApi";
import { AuditLogsPage } from "./portals/platform/pages/AuditLogsPage";

type IconName =
  "grid" | "users" | "calendar" | "wallet" | "dumbbell" | "settings" | "shield" | "log-out";
type NavItem = { label: string; slug: string; icon: IconName };

const platformNav: NavItem[] = [
  { label: "Overview", slug: "dashboard", icon: "grid" },
  { label: "Gyms", slug: "gyms", icon: "users" },
  { label: "Onboarding", slug: "onboarding", icon: "calendar" },
  { label: "Platform billing", slug: "billing", icon: "wallet" },
  { label: "Audit Logs", slug: "audit-logs", icon: "shield" },
];

const superAdminNav: NavItem[] = [
  { label: "Overview", slug: "dashboard", icon: "grid" },
  { label: "Leads", slug: "leads", icon: "users" },
  { label: "Members", slug: "members", icon: "users" },
  { label: "Plans", slug: "plans", icon: "wallet" },
  { label: "Attendance", slug: "attendance", icon: "calendar" },
  { label: "Trainers", slug: "trainers", icon: "dumbbell" },
  { label: "Settings", slug: "settings", icon: "settings" },
];

const trainerNav: NavItem[] = [
  { label: "Today", slug: "dashboard", icon: "grid" },
  { label: "My members", slug: "members", icon: "users" },
  { label: "Schedule", slug: "schedule", icon: "calendar" },
  { label: "Workout plans", slug: "workouts", icon: "dumbbell" },
  { label: "Progress", slug: "progress", icon: "wallet" },
];

const memberNav: NavItem[] = [
  { label: "Home", slug: "dashboard", icon: "grid" },
  { label: "Membership", slug: "membership", icon: "wallet" },
  { label: "Book a session", slug: "bookings", icon: "calendar" },
  { label: "My workouts", slug: "workouts", icon: "dumbbell" },
  { label: "Progress", slug: "progress", icon: "users" },
];

function navFor(portal: PortalKey, role?: GymRole) {
  if (portal === "platform") return platformNav;
  if (role === "TRAINER") return trainerNav;
  if (role === "MEMBER") return memberNav;
  return superAdminNav;
}

function roleLabel(role?: GymRole) {
  if (role === "TRAINER") return "Trainer";
  if (role === "MEMBER") return "Member";
  if (role === "OWNER" || role === "GYM_ADMIN") return "Super Admin";
  return "Master Admin";
}

const pageCopy: Record<string, { eyebrow: string; title: string; description: string }> = {
  dashboard: {
    eyebrow: "Workspace overview",
    title: "Overview",
    description: "A calm view of what needs your attention across the gym.",
  },
  gyms: {
    eyebrow: "Platform operations",
    title: "Provision a gym",
    description: "Create a tenant and send its first administrator a secure setup link.",
  },
  onboarding: {
    eyebrow: "Platform operations",
    title: "Onboarding",
    description: "Keep new gyms moving from invite to setup.",
  },
  billing: {
    eyebrow: "Platform operations",
    title: "Platform billing",
    description: "SaaS subscription metadata will appear here when enabled.",
  },
  "audit-logs": {
    eyebrow: "Platform operations",
    title: "Audit Logs",
    description: "Monitor administrative activities and security events.",
  },
  audit: {
    eyebrow: "Platform operations",
    title: "Audit Logs",
    description: "Monitor administrative activities and security events.",
  },
  leads: {
    eyebrow: "Business operations",
    title: "Leads",
    description: "Turn conversations into confident next steps.",
  },
  members: {
    eyebrow: "Business operations",
    title: "Members",
    description: "Manage your member directory and profiles.",
  },
  plans: {
    eyebrow: "Business operations",
    title: "Plans",
    description: "Create and version the plans your gym offers.",
  },
  attendance: {
    eyebrow: "Business operations",
    title: "Attendance",
    description: "Record check-ins and keep the front desk moving.",
  },
  trainers: {
    eyebrow: "Business operations",
    title: "Trainers",
    description: "Manage staff access and member assignments.",
  },
  schedule: {
    eyebrow: "Coaching workspace",
    title: "Schedule",
    description: "See your availability and upcoming sessions.",
  },
  workouts: {
    eyebrow: "Coaching workspace",
    title: "Workout plans",
    description: "Build and publish plans for assigned members.",
  },
  progress: {
    eyebrow: "Coaching workspace",
    title: "Progress",
    description: "Track coaching progress with consent-aware data.",
  },
  membership: {
    eyebrow: "Your membership",
    title: "Membership",
    description: "View your active plan, renewal date and entitlements.",
  },
  bookings: {
    eyebrow: "Your schedule",
    title: "Book a session",
    description: "Find an eligible slot with your trainer.",
  },
  settings: {
    eyebrow: "Gym administration",
    title: "Settings",
    description: "Configure your gym, branches and team access.",
  },
};

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, string> = {
    grid: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z",
    users:
      "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm13 10v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75",
    calendar: "M7 3v4M17 3v4M4 9h16M5 5h14a1 1 0 0 1 1 1v14H4V6a1 1 0 0 1 1-1Z",
    wallet: "M3 7h18v13H3zM3 7l2-4h14l2 4M16 13h5",
    dumbbell: "M6.5 6.5v11M17.5 6.5v11M3 9v6M21 9v6M6.5 12h11",
    settings:
      "M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-3.5a7.7 7.7 0 0 0-.1-1l2-1.5-2-3.4-2.3.9a8 8 0 0 0-1.7-1L15 3.6h-4l-.4 2.4a8 8 0 0 0-1.7 1l-2.3-.9-2 3.4 2 1.5a7.7 7.7 0 0 0 0 2l-2 1.5 2 3.4 2.3-.9a8 8 0 0 0 1.7 1l.4 2.4h4l.4-2.4a8 8 0 0 0 1.7-1l2.3.9 2-3.4-2-1.5c.1-.3.1-.7.1-1Z",
    shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z",
    "log-out": "M10 17l5-5-5-5M15 12H3M21 19V5a2 2 0 0 0-2-2h-4",
  };
  return (
    <svg aria-hidden="true" className="icon" viewBox="0 0 24 24">
      <path d={paths[name]} />
    </svg>
  );
}

function routeState() {
  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  const parts = pathname.split("/").filter(Boolean);
  const firstPart = parts[0] ?? "";
  const isTrainerNamespace = firstPart === "trainer";
  const isMemberNamespace = firstPart === "member";
  const portal: PortalKey = firstPart === "platform" ? "platform" : "gym";
  const slug = parts[portal === "platform" ? 1 : 2] ?? "dashboard";
  const role: GymRole | null = isTrainerNamespace
    ? "TRAINER"
    : isMemberNamespace
      ? "MEMBER"
      : (params.get("role") as GymRole | null);
  return {
    portal,
    namespace: firstPart,
    slug,
    gymAddress: portal === "platform" ? undefined : parts[1],
    role,
    pathname,
    search,
  };
}

function changeLocation(path: string, replace = false) {
  if (replace) window.history.replaceState({}, "", path);
  else window.history.pushState({}, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function gymAddress(gym: Membership) {
  return gym.organizationSlug ?? gym.organizationId;
}

function portalPath({ gym }: PortalDestination, page = "dashboard") {
  if (!gym) return `/platform/${page}`;
  const address = encodeURIComponent(gymAddress(gym));
  if (gym.role === "TRAINER") return `/trainer/${address}/${page}`;
  if (gym.role === "MEMBER") return `/member/${address}/${page}`;
  return `/gym/${address}/${page}?role=${gym.role}`;
}

function portalDestinations(session: Session): PortalDestination[] {
  const destinations: PortalDestination[] = [];
  if (session.platformRoles.includes("PLATFORM_ADMIN")) destinations.push({ portal: "platform" });
  for (const gym of session.contexts) destinations.push({ portal: "gym", gym });
  return destinations;
}

function loginPath(portal: PortalKey, address?: string) {
  if (portal === "platform") return "/platform/login";
  if (address && address !== "demo") return `/gym/${address}/login`;
  return "/login";
}

function publicRoute(pathname: string) {
  return (
    pathname === "/accept-invite" ||
    /^\/gym\/[^/]+\/login$/.test(pathname) ||
    /^\/gym\/[^/]+\/superadmin\/login$/.test(pathname) ||
    pathname === "/login" ||
    pathname === "/register" ||
    pathname === "/platform/login"
  );
}

export function App() {
  const [route, setRoute] = useState(routeState);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [session, setSession] = useState<Session | null>();
  const [restoreError, setRestoreError] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const onAuthenticated = (nextSession: Session) => {
    setAuthSessionState(nextSession);
    setSession(nextSession);
  };
  useEffect(() => {
    const onPopState = () => setRoute(routeState());
    const onSessionExpired = () => {
      clearAuthSessionState();
      setSession(null);
    };
    window.addEventListener("popstate", onPopState);
    window.addEventListener("pulse:session-expired", onSessionExpired);
    return () => {
      window.removeEventListener("popstate", onPopState);
      window.removeEventListener("pulse:session-expired", onSessionExpired);
    };
  }, []);
  const publicPath = route.pathname;
  const isPublicRoute = publicRoute(publicPath);
  useEffect(() => {
    if (isPublicRoute || session !== undefined || restoreError) return;
    let active = true;
    void refreshSession()
      .then((restored) => {
        if (!active) return;
        if (restored) onAuthenticated(restored);
        else setSession(null);
      })
      .catch(() => {
        if (active) setRestoreError(true);
      });
    return () => {
      active = false;
    };
  }, [isPublicRoute, restoreError, session]);
  const params = new URLSearchParams(route.search);
  const destinations = session ? portalDestinations(session) : [];
  const routeDestinations = destinations.filter((item) => item.portal === route.portal);
  const destination =
    routeDestinations.find(({ gym }) => {
      if (!gym) return route.portal === "platform";
      const addressMatches = encodeURIComponent(gymAddress(gym)) === route.gymAddress;
      return addressMatches && (!route.role || gym.role === route.role);
    }) ??
    (!route.gymAddress || route.gymAddress === "demo" || !route.role
      ? routeDestinations.find(
          ({ gym }) =>
            !gym || encodeURIComponent(gymAddress(gym)) === route.gymAddress || !route.gymAddress,
        )
      : undefined);

  useEffect(() => {
    if (isPublicRoute || route.pathname === "/403") return;
    if (session === null) changeLocation(loginPath(route.portal, route.gymAddress), true);
    else if (destination?.gym) {
      const targetPath = portalPath(destination, route.slug);
      const currentFullPath = `${route.pathname}${route.search}`;
      if (
        route.gymAddress !== encodeURIComponent(gymAddress(destination.gym)) ||
        route.role !== destination.gym.role ||
        (destination.gym.role === "TRAINER" && route.namespace !== "trainer") ||
        (destination.gym.role === "MEMBER" && route.namespace !== "member") ||
        ((destination.gym.role === "GYM_ADMIN" || destination.gym.role === "OWNER") &&
          route.namespace !== "gym")
      ) {
        if (currentFullPath !== targetPath) changeLocation(targetPath, true);
      }
    }
  }, [destination, isPublicRoute, route, session]);
  const portal = PORTALS[route.portal];
  const isPlatformPortalActive =
    !isPublicRoute &&
    Boolean(session) &&
    destination?.portal === "platform" &&
    route.pathname !== "/403";
  const masterAdminQuery = useQuery({
    queryKey: queryKeys.masterAdminContext(session?.user.id),
    queryFn: fetchMasterAdminContext,
    enabled: isPlatformPortalActive,
    retry: (failureCount, error) =>
      error instanceof MasterAdminApiError && error.status === 403 ? false : failureCount < 1,
  });
  const isPlatformDeniedByServer =
    isPlatformPortalActive &&
    masterAdminQuery.error instanceof MasterAdminApiError &&
    masterAdminQuery.error.status === 403;
  const activeRole = destination?.gym?.role;
  const isSuperAdmin = activeRole === "GYM_ADMIN" || activeRole === "OWNER";
  const navItems = navFor(route.portal, activeRole);
  const normalizedSlug =
    route.portal === "platform" && route.slug === "audit" ? "audit-logs" : route.slug;
  const activeItem: NavItem = navItems.find((item) => item.slug === normalizedSlug) ??
    navItems[0] ?? { label: "Overview", slug: "dashboard", icon: "grid" };
  const copy = pageCopy[activeItem.slug] ?? pageCopy.dashboard!;
  const isDashboard = activeItem.slug === "dashboard";
  const gymLogin = publicPath.match(/^\/gym\/([^/]+)\/(?:superadmin\/)?login$/);
  const inviteToken = params.get("invite") || params.get("token") || "";
  if (
    publicPath === "/accept-invite" ||
    (gymLogin && (params.has("invite") || params.has("token")))
  )
    return (
      <AcceptInvitePage
        key={`${publicPath}${route.search}`}
        token={inviteToken}
        onAuthenticated={onAuthenticated}
      />
    );
  if (isPublicRoute) {
    return (
      <AuthPage
        key={publicPath}
        mode={publicPath === "/register" ? "register" : "login"}
        portal={publicPath === "/platform/login" ? "platform" : "gym"}
        gymAddress={gymLogin?.[1]}
        onAuthenticated={onAuthenticated}
      />
    );
  }
  if (!session) {
    return (
      <main className="session-loading">
        {restoreError ? (
          <div role="alert">
            Couldn’t restore your session.{" "}
            <button type="button" onClick={() => setRestoreError(false)}>
              Retry
            </button>
          </div>
        ) : (
          "Restoring your secure session…"
        )}
      </main>
    );
  }
  if (!destination || route.pathname === "/403" || isPlatformDeniedByServer) {
    return (
      <main className="session-loading">
        <div>
          <p>This account does not have access to this portal.</p>
          {destinations[0] && (
            <p>
              <a href={portalPath(destinations[0])}>Open your workspace</a>
            </p>
          )}
          <a href={loginPath(route.portal, route.gymAddress)}>Sign in with a different account</a>
        </div>
      </main>
    );
  }
  const navigate = (page: string) => changeLocation(portalPath(destination, page));
  const logout = async () => {
    setLoggingOut(true);
    setLogoutError(false);
    try {
      const response = await fetch(apiUrl("/api/v1/auth/logout"), {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) throw new Error("Sign-out failed");
      clearAuthSessionState();
      setSession(null);
      changeLocation(loginPath(route.portal, route.gymAddress), true);
    } catch {
      setLogoutError(true);
    } finally {
      setLoggingOut(false);
    }
  };
  return (
    <div className="app-shell">
      <aside
        className={mobileNavOpen ? "sidebar sidebar-open" : "sidebar"}
        aria-label="Primary navigation"
      >
        <div className="brand-mark" aria-label={`${APP_NAME} home`}>
          <span className="brand-pulse" aria-hidden="true">
            <span />
          </span>
          <span className="brand-wordmark">
            PULSE<span>.</span>
          </span>
        </div>
        <div className="portal-picker">
          <span className="portal-picker-label">Current workspace</span>
          <select
            value={portalPath(destination)}
            onChange={(event) => changeLocation(event.target.value)}
            aria-label="Switch portal"
          >
            {destinations.map((item) => (
              <option key={portalPath(item)} value={portalPath(item)}>
                {PORTALS[item.portal].name}
                {item.gym ? ` · ${item.gym.organizationName} · ${roleLabel(item.gym.role)}` : ""}
              </option>
            ))}
          </select>
        </div>
        <nav>
          <span className="nav-section-label">Workspace</span>
          <ul>
            {navItems.map((item) => (
              <li key={item.slug}>
                <button
                  className={activeItem.slug === item.slug ? "nav-item active" : "nav-item"}
                  onClick={() => {
                    navigate(item.slug);
                    setMobileNavOpen(false);
                  }}
                  type="button"
                >
                  <Icon name={item.icon} />
                  <span>{item.label}</span>
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="sidebar-footer">
          {(route.portal === "platform" || isSuperAdmin) && (
            <button className="nav-item" type="button" onClick={() => navigate("settings")}>
              <Icon name="settings" />
              <span>Settings</span>
            </button>
          )}
          <button
            className="profile-chip"
            type="button"
            onClick={() => void logout()}
            disabled={loggingOut}
            aria-label="Sign out"
          >
            <span className="avatar">
              {session.user.firstName[0]}
              {session.user.lastName[0]}
            </span>
            <span>
              <strong>
                {session.user.firstName} {session.user.lastName}
              </strong>
              <small>{loggingOut ? "Signing out…" : roleLabel(activeRole)}</small>
            </span>
            <Icon name="log-out" />
          </button>
        </div>
      </aside>
      <main className="main-content">
        <header className="topbar">
          <button
            className="mobile-menu"
            type="button"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            aria-label="Toggle navigation"
          >
            ☰
          </button>
          <div className="breadcrumbs">
            <span>{portal.name}</span>
            <span>/</span>
            <strong>{activeItem.label}</strong>
          </div>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Notifications" type="button">
              ◌<span className="notification-dot" />
            </button>
            <div className="topbar-context">
              <span className="context-dot" />{" "}
              {destination.gym?.organizationName ??
                (masterAdminQuery.data?.displayName
                  ? `${masterAdminQuery.data.displayName} · Master Admin`
                  : "Platform workspace")}
              {destination.gym ? ` · ${roleLabel(activeRole)}` : ""}
              <span className="chevron">⌄</span>
            </div>
          </div>
        </header>
        <div className="page-content">
          {logoutError && (
            <p className="form-error" role="alert">
              Couldn’t sign out. Try again.
            </p>
          )}
          <div className="page-heading">
            <div>
              <p className="eyebrow">{copy.eyebrow}</p>
              <h1>{copy.title}</h1>
              <p className="page-description">{copy.description}</p>
            </div>
            {isDashboard && (
              <button
                className="primary-button"
                type="button"
                onClick={() => {
                  if (route.portal === "platform") navigate(navItems[1]?.slug ?? "dashboard");
                  else if (isSuperAdmin) navigate("members");
                  else if (activeRole === "TRAINER") navigate("schedule");
                  else navigate("membership");
                }}
              >
                <span>
                  {route.portal === "platform"
                    ? "Open workspace"
                    : isSuperAdmin
                      ? "＋ Add member"
                      : activeRole === "TRAINER"
                        ? "Open schedule"
                        : "View membership"}
                </span>
              </button>
            )}
          </div>
          {isDashboard ? (
            <Dashboard
              key={`${destination.gym?.organizationId ?? "platform"}:${activeRole ?? "platform"}`}
              portal={route.portal}
              role={activeRole}
              onNavigate={navigate}
            />
          ) : route.portal === "platform" && activeItem.slug === "gyms" ? (
            <PlatformGymProvisioning key="platform-gyms" />
          ) : route.portal === "platform" && activeItem.slug === "audit-logs" ? (
            <AuditLogsPage key="platform-audit-logs" />
          ) : route.portal === "gym" && isSuperAdmin && activeItem.slug === "members" ? (
            <GymMembersPage
              key={`${destination.gym?.organizationId ?? ""}:${activeRole ?? ""}:members`}
              organizationId={destination.gym?.organizationId ?? ""}
              role={activeRole}
            />
          ) : route.portal === "gym" && isSuperAdmin && activeItem.slug === "trainers" ? (
            <GymTrainersPage
              key={`${destination.gym?.organizationId ?? ""}:${activeRole ?? ""}:trainers`}
              organizationId={destination.gym?.organizationId ?? ""}
              role={activeRole}
            />
          ) : (
            <EmptyModule title={activeItem.label} />
          )}
        </div>
      </main>
    </div>
  );
}

function AuthPage({
  mode,
  portal,
  gymAddress: address,
  onAuthenticated,
}: {
  mode: "login" | "register";
  portal: PortalKey;
  gymAddress?: string;
  onAuthenticated: (session: Session) => void;
}) {
  const [form, setForm] = useState({
    email: "",
    password: "",
    firstName: "",
    lastName: "",
    organizationName: "",
  });
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const isRegister = mode === "register";
  const isPlatform = portal === "platform";
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const response = await fetch(apiUrl(`/api/v1/auth/${mode}`), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ ...form, portal, gymAddress: address }),
      });
      const body = (await response.json()) as {
        data?: Session;
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setError(body.error?.message ?? "We couldn’t complete that request.");
        return;
      }
      const destination = portalDestinations(body.data).find((item) =>
        isPlatform
          ? item.portal === "platform"
          : item.portal === portal &&
            item.gym &&
            (!address ||
              encodeURIComponent(gymAddress(item.gym)) === address ||
              item.gym.organizationId === address),
      );
      if (!destination) {
        setError("This account has no accessible workspace for this sign-in.");
        return;
      }
      onAuthenticated(body.data);
      changeLocation(portalPath(destination), true);
    } catch {
      setError("The service is unavailable. Check that the API is running and try again.");
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <main className="auth-shell">
      <section className={isPlatform ? "auth-brand auth-brand-platform" : "auth-brand"}>
        <div className="brand-mark auth-mark">
          <span className="brand-pulse" aria-hidden="true">
            <span />
          </span>
          <span className="brand-wordmark">
            PULSE<span>.</span>
          </span>
        </div>
        <p>
          {isPlatform
            ? "The command center for every PULSE gym."
            : "The heartbeat of fitness management."}
        </p>
        <div className="auth-quote">
          {isPlatform
            ? "Provision, support and grow every gym from one control panel."
            : "One clear view of your gym, your team and the people you coach."}
        </div>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <p className="eyebrow">
            {isPlatform
              ? "Pulse Control · Master Admin"
              : isRegister
                ? "Start your gym workspace"
                : "PULSE Gym · Secure sign-in"}
          </p>
          <h1>
            {isPlatform
              ? "Run the network."
              : isRegister
                ? "Build a better rhythm."
                : "Enter your gym."}
          </h1>
          <p className="auth-description">
            {isPlatform
              ? "Sign in to provision gyms, manage platform access and monitor PULSE operations."
              : isRegister
                ? "Create a PULSE workspace for your gym. You can invite your team after setup."
                : "Super Admins, trainers and members use this login. Your gym role determines the workspace you see."}
          </p>
          <form onSubmit={submit} noValidate>
            {isRegister && !isPlatform && (
              <div className="form-grid">
                <label>
                  First name
                  <input
                    autoComplete="given-name"
                    value={form.firstName}
                    onChange={(event) => setForm({ ...form, firstName: event.target.value })}
                    required
                  />
                </label>
                <label>
                  Last name
                  <input
                    autoComplete="family-name"
                    value={form.lastName}
                    onChange={(event) => setForm({ ...form, lastName: event.target.value })}
                    required
                  />
                </label>
              </div>
            )}
            {isRegister && !isPlatform && (
              <label>
                Gym name
                <input
                  autoComplete="organization"
                  value={form.organizationName}
                  onChange={(event) => setForm({ ...form, organizationName: event.target.value })}
                  required
                />
              </label>
            )}
            <label>
              Email
              <input
                type="email"
                autoComplete="email"
                value={form.email}
                onChange={(event) => setForm({ ...form, email: event.target.value })}
                required
              />
            </label>
            <label>
              Password
              <input
                type="password"
                autoComplete={isRegister ? "new-password" : "current-password"}
                minLength={8}
                value={form.password}
                onChange={(event) => setForm({ ...form, password: event.target.value })}
                required
              />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <button className="primary-button auth-submit" disabled={submitting} type="submit">
              {submitting
                ? "Please wait…"
                : isRegister
                  ? "Create workspace"
                  : isPlatform
                    ? "Enter Pulse Control"
                    : "Sign in"}
            </button>
          </form>
          {!isPlatform && portal === "gym" && !address && (
            <p className="auth-switch">
              {isRegister ? "Already have an account?" : "New to PULSE?"}{" "}
              <button
                type="button"
                onClick={() => changeLocation(isRegister ? "/login" : "/register")}
              >
                {isRegister ? "Sign in" : "Create a workspace"}
              </button>
            </p>
          )}
          {!isPlatform && portal === "gym" && (
            <p className="auth-admin-link">
              <button type="button" onClick={() => changeLocation("/platform/login")}>
                Pulse Control administrator login →
              </button>
            </p>
          )}
          <p className="auth-footnote">
            By continuing, you agree to use PULSE only for authorized gym operations.
          </p>
        </div>
      </section>
    </main>
  );
}

type PlatformGymRow = {
  id: string;
  name: string;
  slug: string | null;
  status: "PROVISIONING" | "ACTIVE" | "SUSPENDED" | "ARCHIVED";
  createdAt: string;
  adminEmail: string | null;
  invitationStatus: string | null;
  invitationExpiresAt: string | null;
};

function PlatformGymProvisioning() {
  const queryClient = useQueryClient();
  const userId = getAuthUserId();
  const [form, setForm] = useState({
    gymName: "",
    slug: "",
    adminFirstName: "",
    adminLastName: "",
    adminEmail: "",
  });
  const [inviteUrl, setInviteUrl] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [success, setSuccess] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [editingGymId, setEditingGymId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState({ gymName: "", slug: "" });
  const [actionId, setActionId] = useState<string | null>(null);

  const gymsQuery = useQuery({
    queryKey: queryKeys.platformGyms(userId),
    queryFn: async ({ signal }) => {
      const response = await authenticatedFetch(apiUrl("/api/v1/platform/gyms"), { signal });
      const body = (await response.json()) as {
        data?: PlatformGymRow[];
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        throw new Error(body.error?.message ?? "Unable to load gyms.");
      }
      return body.data;
    },
    staleTime: 60_000,
  });

  const gyms = gymsQuery.data ?? [];
  const loadingGyms = gymsQuery.isPending;
  const error = mutationError || (gymsQuery.error instanceof Error ? gymsQuery.error.message : "");
  const setError = setMutationError;

  const loadGyms = async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.platformGyms(userId) });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSuccess("");
    setInviteUrl("");
    setSubmitting(true);
    try {
      const response = await authenticatedFetch(apiUrl("/api/v1/platform/gyms"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const body = (await response.json()) as {
        data?: {
          name: string;
          invitation: { email: string; inviteUrl?: string; deliveryStatus: string };
        };
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        setError(body.error?.message ?? "We couldn’t provision that gym.");
        return;
      }
      setSuccess(
        body.data.invitation.deliveryStatus === "failed"
          ? `${body.data.name} is provisioned, but Brevo could not deliver the invitation. Use the development link below or resend after fixing Brevo.`
          : `${body.data.name} is provisioned. The initial administrator can finish setup from the invitation link.`,
      );
      setInviteUrl(body.data.invitation.inviteUrl ?? "");
      setForm({ gymName: "", slug: "", adminFirstName: "", adminLastName: "", adminEmail: "" });
      await loadGyms();
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : "The service is unavailable.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const saveEdit = async (organizationId: string) => {
    setActionId(organizationId);
    setError("");
    try {
      const response = await authenticatedFetch(apiUrl(`/api/v1/platform/gyms/${organizationId}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editForm),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Unable to update gym.");
      setSuccess("Gym details updated.");
      setEditingGymId(null);
      await loadGyms();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to update gym.");
    } finally {
      setActionId(null);
    }
  };

  const setGymStatus = async (organizationId: string, status: "ACTIVE" | "SUSPENDED") => {
    setActionId(organizationId);
    setError("");
    try {
      const response = await authenticatedFetch(apiUrl(`/api/v1/platform/gyms/${organizationId}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Unable to change gym status.");
      setSuccess(status === "SUSPENDED" ? "Gym suspended." : "Gym reactivated.");
      await loadGyms();
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : "Unable to change gym status.",
      );
    } finally {
      setActionId(null);
    }
  };

  const archive = async (gym: PlatformGymRow) => {
    if (
      !window.confirm(
        `Archive ${gym.name}? Its records will be preserved, but access will be disabled.`,
      )
    )
      return;
    setActionId(gym.id);
    setError("");
    try {
      const response = await authenticatedFetch(apiUrl(`/api/v1/platform/gyms/${gym.id}`), {
        method: "DELETE",
      });
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Unable to archive gym.");
      setSuccess(`${gym.name} archived. The data was preserved.`);
      await loadGyms();
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Unable to archive gym.");
    } finally {
      setActionId(null);
    }
  };

  const resendInvitation = async (gym: PlatformGymRow) => {
    setActionId(gym.id);
    setError("");
    try {
      const response = await authenticatedFetch(
        apiUrl(`/api/v1/platform/gyms/${gym.id}/invitation/resend`),
        { method: "POST" },
      );
      const body = (await response.json()) as {
        data?: { invitation?: { deliveryStatus?: string; inviteUrl?: string } };
        error?: { message?: string };
      };
      if (!response.ok || !body.data)
        throw new Error(body.error?.message ?? "Unable to resend invitation.");
      setInviteUrl(body.data.invitation?.inviteUrl ?? "");
      setSuccess(
        `Invitation resent with delivery status: ${body.data.invitation?.deliveryStatus ?? "unknown"}.`,
      );
      await loadGyms();
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : "Unable to resend invitation.",
      );
    } finally {
      setActionId(null);
    }
  };

  return (
    <>
      <section className="provision-layout">
        <form className="module-form" onSubmit={submit}>
          <div className="module-form-heading">
            <p className="eyebrow">New tenant</p>
            <h2>Create a gym workspace</h2>
            <p>Provision the gym record and its first GYM_ADMIN invitation in one transaction.</p>
          </div>
          <label>
            Gym name
            <input
              value={form.gymName}
              onChange={(event) => setForm({ ...form, gymName: event.target.value })}
              required
            />
          </label>
          <label>
            Slug <span className="field-hint">optional</span>
            <input
              placeholder="auto-generated-from-name"
              value={form.slug}
              onChange={(event) => setForm({ ...form, slug: event.target.value })}
            />
          </label>
          <div className="form-grid">
            <label>
              Admin first name
              <input
                value={form.adminFirstName}
                onChange={(event) => setForm({ ...form, adminFirstName: event.target.value })}
                required
              />
            </label>
            <label>
              Admin last name
              <input
                value={form.adminLastName}
                onChange={(event) => setForm({ ...form, adminLastName: event.target.value })}
                required
              />
            </label>
          </div>
          <label>
            Verified admin email
            <input
              type="email"
              autoComplete="email"
              value={form.adminEmail}
              onChange={(event) => setForm({ ...form, adminEmail: event.target.value })}
              required
            />
          </label>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          {success && (
            <p className="form-success" role="status">
              {success}
            </p>
          )}
          <button className="primary-button" disabled={submitting} type="submit">
            {submitting ? "Provisioning…" : "Provision gym"}
          </button>
        </form>
        <aside className="module-card invite-result">
          <span className="module-label">Invitation handoff</span>
          <h2>Secure setup link</h2>
          <p>
            Brevo sends a one-time link that expires in seven days. In development the same link is
            also shown here for testing.
          </p>
          {inviteUrl ? (
            <>
              <input
                className="invite-url"
                readOnly
                value={inviteUrl}
                aria-label="Gym invitation link"
              />
              <div className="invite-actions">
                <a className="primary-button" href={inviteUrl}>
                  Open invitation
                </a>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(inviteUrl)}
                >
                  Copy link
                </button>
              </div>
            </>
          ) : (
            <span className="state-note">Create a gym to send its Super Admin setup link</span>
          )}
        </aside>
      </section>
      <section className="gym-directory">
        <div className="directory-heading">
          <div>
            <p className="eyebrow">Tenant registry</p>
            <h2>Registered gyms</h2>
            <p>Update details, control access, resend invitations, or archive a tenant safely.</p>
          </div>
          <button className="text-button" type="button" onClick={() => void loadGyms()}>
            Refresh list ↻
          </button>
        </div>
        {loadingGyms ? (
          <p className="directory-empty">Loading registered gyms…</p>
        ) : gyms.length === 0 ? (
          <p className="directory-empty">No gyms have been registered yet.</p>
        ) : (
          <div className="gym-table" role="list">
            {gyms.map((gym) => {
              const editing = editingGymId === gym.id;
              const busy = actionId === gym.id;
              return (
                <article className="gym-row" key={gym.id} role="listitem">
                  <div className="gym-row-main">
                    {editing ? (
                      <div className="gym-edit-fields">
                        <input
                          value={editForm.gymName}
                          onChange={(event) =>
                            setEditForm({ ...editForm, gymName: event.target.value })
                          }
                          aria-label="Gym name"
                        />
                        <input
                          value={editForm.slug}
                          onChange={(event) =>
                            setEditForm({ ...editForm, slug: event.target.value })
                          }
                          aria-label="Gym slug"
                        />
                      </div>
                    ) : (
                      <>
                        <strong>{gym.name}</strong>
                        <span>{gym.slug ? `/${gym.slug}` : "No slug"}</span>
                      </>
                    )}
                    <span className={`status-pill status-${gym.status.toLowerCase()}`}>
                      {gym.status}
                    </span>
                  </div>
                  <div className="gym-row-meta">
                    <span>
                      <b>Super Admin</b>
                      {gym.adminEmail ?? "Not assigned"}
                    </span>
                    <span>
                      <b>Invitation</b>
                      {gym.invitationStatus ?? "Not created"}
                    </span>
                    <span>
                      <b>Created</b>
                      {new Date(gym.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  <div className="gym-row-actions">
                    {editing ? (
                      <>
                        <button
                          className="text-button"
                          type="button"
                          disabled={busy}
                          onClick={() => void saveEdit(gym.id)}
                        >
                          Save
                        </button>
                        <button
                          className="text-button muted-button"
                          type="button"
                          onClick={() => setEditingGymId(null)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        className="text-button"
                        type="button"
                        disabled={busy || gym.status === "ARCHIVED"}
                        onClick={() => {
                          setEditingGymId(gym.id);
                          setEditForm({ gymName: gym.name, slug: gym.slug ?? "" });
                        }}
                      >
                        Edit
                      </button>
                    )}
                    {gym.status !== "ARCHIVED" && gym.invitationStatus !== "ACCEPTED" && (
                      <button
                        className="text-button"
                        type="button"
                        disabled={busy}
                        onClick={() => void resendInvitation(gym)}
                      >
                        Resend invite
                      </button>
                    )}
                    {gym.status === "ACTIVE" && (
                      <button
                        className="text-button danger-button"
                        type="button"
                        disabled={busy}
                        onClick={() => void setGymStatus(gym.id, "SUSPENDED")}
                      >
                        Suspend
                      </button>
                    )}
                    {gym.status === "SUSPENDED" && (
                      <button
                        className="text-button"
                        type="button"
                        disabled={busy}
                        onClick={() => void setGymStatus(gym.id, "ACTIVE")}
                      >
                        Reactivate
                      </button>
                    )}
                    {gym.status !== "ARCHIVED" && (
                      <button
                        className="text-button danger-button"
                        type="button"
                        disabled={busy}
                        onClick={() => void archive(gym)}
                      >
                        Delete
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </>
  );
}

type GymMemberRow = {
  id: string;
  memberCode: string;
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
  joinedOn: string;
  status: "ACTIVE" | "INACTIVE";
  invitationStatus: string | null;
};

function GymMembersPage({ organizationId, role }: { organizationId: string; role?: GymRole }) {
  const queryClient = useQueryClient();
  const userId = getAuthUserId();
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    phone: "",
    joinedOn: "",
    notes: "",
    sendInvite: false,
  });
  const [busy, setBusy] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [success, setSuccess] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");

  const membersQuery = useQuery({
    queryKey: queryKeys.gymMembers(userId, organizationId, role),
    enabled: Boolean(organizationId),
    queryFn: async ({ signal }) => {
      const response = await authenticatedFetch(
        apiUrl(`/api/v1/organizations/${organizationId}/members`),
        { signal },
        { organizationId, role },
      );
      const body = (await response.json()) as {
        data?: GymMemberRow[];
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        throw new Error(body.error?.message ?? "Unable to load members.");
      }
      return body.data;
    },
    staleTime: 30_000,
  });

  const members = membersQuery.data ?? [];
  const loading = membersQuery.isPending;
  const error =
    mutationError || (membersQuery.error instanceof Error ? membersQuery.error.message : "");
  const setError = setMutationError;

  const load = async () => {
    await queryClient.invalidateQueries({
      queryKey: queryKeys.gymMembers(userId, organizationId, role),
    });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    setInviteUrl("");
    try {
      const response = await authenticatedFetch(
        apiUrl(`/api/v1/organizations/${organizationId}/members`),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        },
        { organizationId, role },
      );
      const body = (await response.json()) as {
        data?: { invitation?: { inviteUrl?: string }; member?: GymMemberRow };
        error?: { message?: string };
      };
      if (!response.ok || !body.data)
        throw new Error(body.error?.message ?? "Unable to create the member.");
      setSuccess(`${body.data.member?.memberCode ?? "Member"} was added.`);
      if (body.data.invitation?.inviteUrl) setInviteUrl(body.data.invitation.inviteUrl);
      setForm({
        firstName: "",
        lastName: "",
        email: "",
        phone: "",
        joinedOn: "",
        notes: "",
        sendInvite: false,
      });
      await load();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Unable to create the member.");
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (member: GymMemberRow) => {
    setBusy(true);
    setError("");
    try {
      const response = await authenticatedFetch(
        apiUrl(`/api/v1/organizations/${organizationId}/members/${member.id}`),
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: member.status === "ACTIVE" ? "INACTIVE" : "ACTIVE" }),
        },
        { organizationId, role },
      );
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Unable to update the member.");
      await load();
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Unable to update the member.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="people-layout">
      <form className="module-form" onSubmit={submit} noValidate>
        <div className="module-form-heading">
          <p className="eyebrow">Member onboarding</p>
          <h2>Add a member</h2>
          <p>
            Create the tenant-owned member record first. Account access is optional and
            invitation-based.
          </p>
        </div>
        <div className="form-grid">
          <label>
            First name
            <input
              value={form.firstName}
              onChange={(event) => setForm({ ...form, firstName: event.target.value })}
              required
            />
          </label>
          <label>
            Last name
            <input
              value={form.lastName}
              onChange={(event) => setForm({ ...form, lastName: event.target.value })}
              required
            />
          </label>
        </div>
        <label>
          Email
          <input
            type="email"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
            placeholder="member@example.com"
          />
        </label>
        <label>
          Phone
          <input
            value={form.phone}
            onChange={(event) => setForm({ ...form, phone: event.target.value })}
          />
        </label>
        <label>
          Join date
          <input
            type="date"
            value={form.joinedOn}
            onChange={(event) => setForm({ ...form, joinedOn: event.target.value })}
          />
        </label>
        <label>
          Notes
          <textarea
            value={form.notes}
            onChange={(event) => setForm({ ...form, notes: event.target.value })}
            rows={3}
          />
        </label>
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={form.sendInvite}
            onChange={(event) => setForm({ ...form, sendInvite: event.target.checked })}
          />{" "}
          Send an account invitation
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className="form-success" role="status">
            {success}
          </p>
        )}
        {inviteUrl && (
          <div className="invite-result-inline">
            <span>Development invite link</span>
            <a href={inviteUrl}>{inviteUrl}</a>
          </div>
        )}
        <button className="primary-button" disabled={busy} type="submit">
          {busy ? "Saving…" : "Add member"}
        </button>
      </form>
      <section className="people-directory" aria-labelledby="members-heading">
        <div className="directory-heading">
          <div>
            <p className="eyebrow">Tenant directory</p>
            <h2 id="members-heading">Members</h2>
            <p>One record per member, scoped to this gym.</p>
          </div>
          <button className="text-button" type="button" onClick={() => void load()}>
            Refresh ↻
          </button>
        </div>
        {loading ? (
          <p className="directory-empty">Loading members…</p>
        ) : members.length === 0 ? (
          <p className="directory-empty">No members yet. Add the first member from the form.</p>
        ) : (
          <div className="people-table">
            {members.map((member) => (
              <article className="people-row" key={member.id}>
                <div className="people-row-main">
                  <strong>
                    {member.firstName} {member.lastName}
                  </strong>
                  <span>
                    {member.memberCode} · {member.email ?? "No email"}
                  </span>
                </div>
                <div className="people-row-meta">
                  <span className={`status-pill status-${member.status.toLowerCase()}`}>
                    {member.status}
                  </span>
                  <span>Joined {new Date(member.joinedOn).toLocaleDateString()}</span>
                  {member.invitationStatus === "PENDING" && (
                    <span className="invite-state">Invite pending</span>
                  )}
                </div>
                <div className="people-row-actions">
                  <button
                    className="text-button"
                    disabled={busy}
                    type="button"
                    onClick={() => void toggleStatus(member)}
                  >
                    {member.status === "ACTIVE" ? "Deactivate" : "Activate"}
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

type GymTrainerRow = {
  id: string;
  membershipId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  specialties: string | null;
  bio: string | null;
  status: "INVITED" | "ACTIVE" | "DEACTIVATED" | "PENDING_INVITE";
  invitationStatus: string | null;
};

function GymTrainersPage({ organizationId, role }: { organizationId: string; role?: GymRole }) {
  const queryClient = useQueryClient();
  const userId = getAuthUserId();
  const [form, setForm] = useState({
    firstName: "",
    lastName: "",
    email: "",
    specialties: "",
    bio: "",
  });
  const [busy, setBusy] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [success, setSuccess] = useState("");
  const [inviteUrl, setInviteUrl] = useState("");

  const trainersQuery = useQuery({
    queryKey: queryKeys.gymTrainers(userId, organizationId, role),
    enabled: Boolean(organizationId),
    queryFn: async ({ signal }) => {
      const response = await authenticatedFetch(
        apiUrl(`/api/v1/organizations/${organizationId}/trainers`),
        { signal },
        { organizationId, role },
      );
      const body = (await response.json()) as {
        data?: GymTrainerRow[];
        error?: { message?: string };
      };
      if (!response.ok || !body.data) {
        throw new Error(body.error?.message ?? "Unable to load trainers.");
      }
      return body.data;
    },
    staleTime: 60_000,
  });

  const trainers = trainersQuery.data ?? [];
  const loading = trainersQuery.isPending;
  const error =
    mutationError || (trainersQuery.error instanceof Error ? trainersQuery.error.message : "");
  const setError = setMutationError;

  const load = async () => {
    await queryClient.invalidateQueries({
      queryKey: queryKeys.gymTrainers(userId, organizationId, role),
    });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setSuccess("");
    setInviteUrl("");
    try {
      const response = await authenticatedFetch(
        apiUrl(`/api/v1/organizations/${organizationId}/trainers`),
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(form),
        },
        { organizationId, role },
      );
      const body = (await response.json()) as {
        data?: { invitation?: { inviteUrl?: string } };
        error?: { message?: string };
      };
      if (!response.ok || !body.data)
        throw new Error(body.error?.message ?? "Unable to invite the trainer.");
      setSuccess("Trainer invitation created.");
      if (body.data.invitation?.inviteUrl) setInviteUrl(body.data.invitation.inviteUrl);
      setForm({ firstName: "", lastName: "", email: "", specialties: "", bio: "" });
      await load();
    } catch (submitError) {
      setError(
        submitError instanceof Error ? submitError.message : "Unable to invite the trainer.",
      );
    } finally {
      setBusy(false);
    }
  };

  const toggleStatus = async (trainer: GymTrainerRow) => {
    if (!trainer.membershipId || trainer.status === "PENDING_INVITE") return;
    setBusy(true);
    setError("");
    try {
      const response = await authenticatedFetch(
        apiUrl(`/api/v1/organizations/${organizationId}/trainers/${trainer.id}`),
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: trainer.status === "ACTIVE" ? "DEACTIVATED" : "ACTIVE" }),
        },
        { organizationId, role },
      );
      const body = (await response.json()) as { error?: { message?: string } };
      if (!response.ok) throw new Error(body.error?.message ?? "Unable to update the trainer.");
      await load();
    } catch (toggleError) {
      setError(
        toggleError instanceof Error ? toggleError.message : "Unable to update the trainer.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="people-layout">
      <form className="module-form" onSubmit={submit} noValidate>
        <div className="module-form-heading">
          <p className="eyebrow">Staff access</p>
          <h2>Invite a trainer</h2>
          <p>
            Trainers receive a one-time link and only see assigned coaching work after activation.
          </p>
        </div>
        <div className="form-grid">
          <label>
            First name
            <input
              value={form.firstName}
              onChange={(event) => setForm({ ...form, firstName: event.target.value })}
              required
            />
          </label>
          <label>
            Last name
            <input
              value={form.lastName}
              onChange={(event) => setForm({ ...form, lastName: event.target.value })}
              required
            />
          </label>
        </div>
        <label>
          Email
          <input
            type="email"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
            required
          />
        </label>
        <label>
          Specialties
          <input
            value={form.specialties}
            onChange={(event) => setForm({ ...form, specialties: event.target.value })}
            placeholder="Strength, mobility"
          />
        </label>
        <label>
          Bio
          <textarea
            value={form.bio}
            onChange={(event) => setForm({ ...form, bio: event.target.value })}
            rows={3}
          />
        </label>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {success && (
          <p className="form-success" role="status">
            {success}
          </p>
        )}
        {inviteUrl && (
          <div className="invite-result-inline">
            <span>Development invite link</span>
            <a href={inviteUrl}>{inviteUrl}</a>
          </div>
        )}
        <button className="primary-button" disabled={busy} type="submit">
          {busy ? "Sending…" : "Invite trainer"}
        </button>
      </form>
      <section className="people-directory" aria-labelledby="trainers-heading">
        <div className="directory-heading">
          <div>
            <p className="eyebrow">Tenant directory</p>
            <h2 id="trainers-heading">Trainers</h2>
            <p>Invited and active trainers in this gym.</p>
          </div>
          <button className="text-button" type="button" onClick={() => void load()}>
            Refresh ↻
          </button>
        </div>
        {loading ? (
          <p className="directory-empty">Loading trainers…</p>
        ) : trainers.length === 0 ? (
          <p className="directory-empty">
            No trainers yet. Send the first invitation from the form.
          </p>
        ) : (
          <div className="people-table">
            {trainers.map((trainer) => (
              <article className="people-row" key={trainer.id}>
                <div className="people-row-main">
                  <strong>
                    {trainer.firstName} {trainer.lastName}
                  </strong>
                  <span>
                    {trainer.email}
                    {trainer.specialties ? ` · ${trainer.specialties}` : ""}
                  </span>
                </div>
                <div className="people-row-meta">
                  <span className={`status-pill status-${trainer.status.toLowerCase()}`}>
                    {trainer.status.replaceAll("_", " ")}
                  </span>
                </div>
                <div className="people-row-actions">
                  {trainer.membershipId && (
                    <button
                      className="text-button"
                      disabled={busy}
                      type="button"
                      onClick={() => void toggleStatus(trainer)}
                    >
                      {trainer.status === "ACTIVE" ? "Deactivate" : "Activate"}
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function AcceptInvitePage({
  token,
  onAuthenticated,
}: {
  token: string;
  onAuthenticated: (session: Session) => void;
}) {
  const [form, setForm] = useState({ firstName: "", lastName: "", password: "" });
  const [error, setError] = useState("");
  const [alreadyAccepted, setAlreadyAccepted] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const response = await fetch(apiUrl("/api/v1/gym-invitations/accept"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ token, ...form }),
      });
      const body = (await response.json()) as {
        data?: Session & { organizationId: string; role?: string };
        error?: { code?: string; message?: string };
      };
      if (!response.ok || !body.data) {
        setError(body.error?.message ?? "This invitation could not be accepted.");
        setAlreadyAccepted(body.error?.code === "INVITATION_ACCEPTED");
        return;
      }
      const acceptedRole = body.data.role as GymRole | undefined;
      const gym = body.data.contexts.find(
        (item) =>
          item.organizationId === body.data?.organizationId &&
          (!acceptedRole || item.role === acceptedRole),
      );
      onAuthenticated(body.data);
      const path = gym ? portalPath({ portal: "gym", gym }) : "/login";
      changeLocation(path, true);
    } catch {
      setError("The service is unavailable. Check that the API is running and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="auth-shell">
      <section className="auth-brand">
        <div className="brand-mark auth-mark">
          <span className="brand-pulse" aria-hidden="true">
            <span />
          </span>
          <span className="brand-wordmark">
            PULSE<span>.</span>
          </span>
        </div>
        <p>Welcome to your PULSE gym workspace.</p>
        <div className="auth-quote">Set your access. Start your rhythm.</div>
      </section>
      <section className="auth-panel">
        <div className="auth-card">
          <p className="eyebrow">PULSE workspace invitation</p>
          <h1>Finish your setup.</h1>
          <p className="auth-description">
            Confirm your name and choose a password. Your email is verified by this one-time
            invitation.
          </p>
          {alreadyAccepted ? (
            <p role="status">
              {error} <a href="/login">Go to gym sign-in</a>
            </p>
          ) : !token ? (
            <p className="form-error" role="alert">
              This invitation link is missing or invalid.
            </p>
          ) : (
            <form onSubmit={submit} noValidate>
              <div className="form-grid">
                <label>
                  First name
                  <input
                    autoComplete="given-name"
                    value={form.firstName}
                    onChange={(event) => setForm({ ...form, firstName: event.target.value })}
                  />
                </label>
                <label>
                  Last name
                  <input
                    autoComplete="family-name"
                    value={form.lastName}
                    onChange={(event) => setForm({ ...form, lastName: event.target.value })}
                  />
                </label>
              </div>
              <label>
                Password
                <input
                  type="password"
                  autoComplete="new-password"
                  value={form.password}
                  onChange={(event) => setForm({ ...form, password: event.target.value })}
                  required
                />
              </label>
              {error && (
                <p className="form-error" role="alert">
                  {error}
                </p>
              )}
              <button className="primary-button auth-submit" disabled={submitting} type="submit">
                {submitting ? "Activating…" : "Activate workspace access"}
              </button>
            </form>
          )}
          <p className="auth-footnote">
            This link can only be used once and expires after seven days.
          </p>
          {!alreadyAccepted && (
            <p className="auth-switch">
              Already set up? <a href="/login">Sign in</a>
            </p>
          )}
        </div>
      </section>
    </main>
  );
}

function Dashboard({
  portal,
  role,
  onNavigate,
}: {
  portal: PortalKey;
  role?: GymRole;
  onNavigate: (slug: string) => void;
}) {
  type DashboardExperience = "platform" | "superadmin" | "trainer" | "member";
  const experience: DashboardExperience =
    portal === "platform"
      ? "platform"
      : role === "TRAINER"
        ? "trainer"
        : role === "MEMBER"
          ? "member"
          : "superadmin";
  const cards: Record<
    DashboardExperience,
    { label: string; title: string; detail: string; action: string; slug: string }[]
  > = {
    platform: [
      {
        label: "Active gyms",
        title: "Connect your first tenant",
        detail: "Gym provisioning will surface here.",
        action: "View gyms",
        slug: "gyms",
      },
      {
        label: "Onboarding",
        title: "No gyms in progress",
        detail: "Invited gyms will appear here.",
        action: "Review onboarding",
        slug: "onboarding",
      },
      {
        label: "Platform events",
        title: "Audit trail is ready",
        detail: "Platform administrative and security events.",
        action: "Open audit logs",
        slug: "audit-logs",
      },
    ],
    superadmin: [
      {
        label: "Members",
        title: "Your member directory is ready",
        detail: "Add your first member to start building your gym view.",
        action: "Add a member",
        slug: "members",
      },
      {
        label: "Today’s attendance",
        title: "No check-ins yet",
        detail: "Front desk activity will appear here in real time.",
        action: "Open attendance",
        slug: "attendance",
      },
      {
        label: "Leads to follow up",
        title: "Your pipeline is clear",
        detail: "New prospects will show up here with next steps.",
        action: "View leads",
        slug: "leads",
      },
    ],
    trainer: [
      {
        label: "Today",
        title: "Your schedule is clear",
        detail: "Assigned sessions will appear here.",
        action: "Open schedule",
        slug: "schedule",
      },
      {
        label: "Assigned members",
        title: "No assignments yet",
        detail: "Member access is limited to active assignments.",
        action: "View members",
        slug: "members",
      },
      {
        label: "Workout plans",
        title: "Ready when you are",
        detail: "Create a plan after a member is assigned.",
        action: "Open plans",
        slug: "workouts",
      },
    ],
    member: [
      {
        label: "Membership",
        title: "Your membership will appear here",
        detail: "Your gym will share plan and renewal details.",
        action: "View membership",
        slug: "membership",
      },
      {
        label: "Next session",
        title: "No bookings yet",
        detail: "Book an eligible training session when you’re ready.",
        action: "Book a session",
        slug: "bookings",
      },
      {
        label: "Workout plan",
        title: "Your coach has space for you",
        detail: "Published workouts will appear here.",
        action: "View workouts",
        slug: "workouts",
      },
    ],
  };
  return (
    <section className="dashboard-grid" aria-label="Dashboard modules">
      {cards[experience].map((card) => (
        <article className="module-card" key={card.label}>
          <div className="module-card-top">
            <span className="module-icon">
              <Icon
                name={
                  experience === "member" ? "dumbbell" : portal === "platform" ? "shield" : "grid"
                }
              />
            </span>
            <span className="module-label">{card.label}</span>
          </div>
          <h2>{card.title}</h2>
          <p>{card.detail}</p>
          <button className="text-button" onClick={() => onNavigate(card.slug)} type="button">
            {card.action} <span>↗</span>
          </button>
        </article>
      ))}
    </section>
  );
}

function EmptyModule({ title }: { title: string }) {
  return (
    <section className="empty-state">
      <div className="empty-illustration">
        <span>✦</span>
      </div>
      <p className="eyebrow">PULSE workspace</p>
      <h2>{title} is ready for the next slice</h2>
      <p>
        This route is wired to the role-specific shell. Its API-backed workflow will be added in the
        phased implementation roadmap.
      </p>
      <span className="state-note">No live data is being shown yet</span>
    </section>
  );
}
