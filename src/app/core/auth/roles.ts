import type { Role } from '../api/types';
import { F } from '../features/feature-codes';

/** Used when a user has several roles (Admin wins). */
export const ROLE_PRIORITY: readonly Role[] = [
  'Admin',
  'OperationsLead',
  'Technician',
  'FieldAgent',
  'Vendor',
  'Buyer',
  'Citizen',
];

/**
 * Default role groups from §2. Since the feature-flag release the UI gates on features
 * (`FeatureService`); only the Admin switchboard (Users, Features & access) is still a role check.
 */
export const POLICY = {
  Ops: ['Admin', 'OperationsLead'],
  Workshop: ['Admin', 'OperationsLead', 'Technician'],
  Field: ['Admin', 'OperationsLead', 'FieldAgent'],
  Staff: ['Admin', 'OperationsLead', 'Technician', 'FieldAgent'],
  Buyer: ['Buyer', 'Admin', 'OperationsLead'],
  Admin: ['Admin'],
  Citizen: ['Citizen'],
} as const satisfies Record<string, readonly Role[]>;

export const ROLE_LABELS: Record<Role, string> = {
  Admin: 'Administrator',
  OperationsLead: 'Operations lead',
  Technician: 'Technician',
  FieldAgent: 'Field agent',
  Buyer: 'Buyer',
  Citizen: 'Citizen',
  // Shown as "Seller": "Technician" already means the Hub's workshop staff.
  Vendor: 'Seller',
};

/**
 * Web workspaces. Workshop (Technician) and Field (FieldAgent) live in the separate Flutter app
 * `circuledger_mobile`; on the web those roles get the "mobile" info page instead.
 */
export type WorkspaceId = 'ops' | 'mobile' | 'marketplace' | 'citizen' | 'seller';

export interface Workspace {
  id: WorkspaceId;
  label: string;
  description: string;
  path: string;
  /** Opens for users holding ANY of these features (from `GET /users/me/features`). */
  features?: readonly string[];
  /** Role-based workspace (the Flutter info page is not an API feature). */
  roles?: readonly Role[];
  /**
   * Roles kept out whatever their features, unless they also hold one of `unlessRoles`.
   * Technicians and field agents work in the Flutter app, never in the web Operations workspace.
   */
  excludeRoles?: readonly Role[];
  unlessRoles?: readonly Role[];
}

/** Every Operations screen has one of these as its "view" feature (see `ops-nav.ts`). */
export const OPS_FEATURES: readonly string[] = [
  F.REPORTS_DASHBOARD_VIEW,
  F.REPORTS_EXPORT,
  F.INTAKE_VIEW,
  F.DISPATCH_VIEW_ALL,
  F.DEVICES_VIEW,
  F.PURCHASES_CREATE,
  F.PURCHASES_UPDATE_PAYOUT,
  F.CERTIFICATES_VIEW,
  F.LEDGER_VIEW,
  F.LISTINGS_VIEW,
  F.ORDERS_VIEW_ALL,
  F.FUNDS_VIEW,
  F.PRICING_VIEW,
  F.TRAINING_CYCLES_VIEW,
  F.EMPLOYMENT_VIEW,
  F.AWARENESS_VIEW,
  F.HAZARDOUS_LOG_VIEW,
  F.DROPOFF_POINTS_VIEW,
  F.USERS_VIEW,
  F.VENDORS_VIEW,
  F.VENDOR_SALES_VIEW_ALL,
  F.NEGOTIATIONS_MANAGE,
];

export const WORKSPACES: readonly Workspace[] = [
  {
    id: 'ops',
    label: 'Operations',
    description: 'KPIs, intake, devices, commerce',
    path: '/ops',
    features: OPS_FEATURES,
    excludeRoles: ['Technician', 'FieldAgent'],
    unlessRoles: ['Admin', 'OperationsLead'],
  },
  {
    id: 'mobile',
    label: 'Mobile app',
    description: 'Workshop and Field tools',
    path: '/mobile-app',
    roles: ['Technician', 'FieldAgent'],
  },
  {
    id: 'marketplace',
    label: 'Marketplace',
    description: 'Shop and my orders',
    path: '/marketplace',
    features: [F.ORDERS_PLACE, F.ORDERS_VIEW_OWN],
  },
  {
    id: 'citizen',
    label: 'My phones',
    description: 'My sell requests',
    path: '/citizen',
    features: [F.INTAKE_VIEW_OWN],
  },
  {
    id: 'seller',
    label: 'Seller hub',
    description: 'My items, sales and payouts',
    path: '/seller',
    features: [F.VENDOR_PROFILE_OWN],
    // Admins hold every feature but have no seller profile: only real sellers get the hub.
    excludeRoles: ['Admin', 'OperationsLead'],
    unlessRoles: ['Vendor'],
  },
];

/** Each role's own home workspace. */
const HOME_OF: Record<Role, WorkspaceId> = {
  Admin: 'ops',
  OperationsLead: 'ops',
  Technician: 'mobile',
  FieldAgent: 'mobile',
  Buyer: 'marketplace',
  Citizen: 'citizen',
  Vendor: 'seller',
};

/** Answers "does the user hold any of these features?". */
export type HasFeature = (...anyOf: string[]) => boolean;

export function hasAnyRole(roles: readonly Role[], allowed: readonly Role[]): boolean {
  return roles.some((r) => allowed.includes(r));
}

/** Highest-priority role, or null for a user with no known roles. */
export function primaryRole(roles: readonly Role[]): Role | null {
  return ROLE_PRIORITY.find((r) => roles.includes(r)) ?? null;
}

export function workspaceById(id: WorkspaceId): Workspace {
  return WORKSPACES.find((w) => w.id === id) as Workspace;
}

/** The workspace that owns a URL, if any. */
export function workspaceForUrl(url: string): Workspace | undefined {
  return WORKSPACES.find((w) => url === w.path || url.startsWith(`${w.path}/`));
}

export function canOpen(ws: Workspace, roles: readonly Role[], has: HasFeature): boolean {
  if (
    ws.excludeRoles &&
    hasAnyRole(roles, ws.excludeRoles) &&
    !hasAnyRole(roles, ws.unlessRoles ?? [])
  ) {
    return false;
  }
  if (ws.roles && hasAnyRole(roles, ws.roles)) return true;
  return !!ws.features && has(...ws.features);
}

/** Every workspace the user can open, their role's home first (profile-menu switcher). */
export function workspacesFor(roles: readonly Role[], has: HasFeature): Workspace[] {
  const all = WORKSPACES.filter((w) => canOpen(w, roles, has));
  const role = primaryRole(roles);
  const home = role ? all.find((w) => w.id === HOME_OF[role]) : undefined;
  return home ? [home, ...all.filter((w) => w.id !== home.id)] : all;
}

/**
 * Where a user lands after login: their highest role's home (Admin > OperationsLead > … >
 * Citizen) while their features still open it, otherwise the first workspace they can open.
 */
export function primaryWorkspace(roles: readonly Role[], has: HasFeature): Workspace | null {
  return workspacesFor(roles, has)[0] ?? null;
}

/** Path to redirect to after login. Users who can't open any workspace go to the landing page. */
export function homePathFor(roles: readonly Role[], has: HasFeature): string {
  return primaryWorkspace(roles, has)?.path ?? '/';
}

/** Only same-app absolute paths are allowed as a post-login return URL. */
export function safeReturnUrl(url: string | null | undefined): string | null {
  if (!url || !url.startsWith('/') || url.startsWith('//') || url.startsWith('/login')) return null;
  return url;
}
