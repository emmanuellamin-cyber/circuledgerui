import {
  Banknote,
  ToggleRight,
  Coins,
  FileText,
  GraduationCap,
  HandCoins,
  House,
  Inbox,
  LinkIcon,
  LucideIconData,
  MapPin,
  MapPinOff,
  Megaphone,
  MessagesSquare,
  Package,
  ReceiptText,
  Route,
  ShieldCheck,
  Smartphone,
  Store,
  TriangleAlert,
  UserRoundCheck,
  Users,
  Wallet,
} from 'lucide-angular';
import type { Role } from '../../core/api/types';
import { POLICY, hasAnyRole } from '../../core/auth/roles';
import { F } from '../../core/features/feature-codes';

export interface OpsNavItem {
  label: string;
  path: string;
  icon: LucideIconData;
  /** Extra words the command palette matches on. */
  keywords?: string;
  /** Shown to users holding ANY of these features (UX only; the route is guarded too). */
  features?: readonly string[];
  /** Admin switchboard only: shown to these roles (and `features`, if set, too). */
  roles?: readonly Role[];
  exact?: boolean;
}

export interface OpsNavGroup {
  label: string;
  items: OpsNavItem[];
}

/** Sidebar and command palette share this list. Each screen follows the §9 A endpoint map. */
export const OPS_NAV: readonly OpsNavGroup[] = [
  {
    label: 'Overview',
    items: [
      {
        label: 'Home',
        path: '/ops',
        icon: House,
        keywords: 'kpis dashboard targets',
        exact: true,
        features: [F.REPORTS_DASHBOARD_VIEW],
      },
      {
        label: 'Reports',
        path: '/ops/reports',
        icon: FileText,
        keywords: 'csv export m&e',
        features: [F.REPORTS_EXPORT],
      },
    ],
  },
  {
    label: 'Intake',
    items: [
      {
        label: 'Inbox',
        path: '/ops/intake',
        icon: Inbox,
        keywords: 'intake requests walk-in receive',
        features: [F.INTAKE_VIEW],
        exact: true,
      },
      {
        label: 'Unlocated pickups',
        path: '/ops/intake/unlocated',
        icon: MapPinOff,
        keywords: 'location gps coordinates',
        features: [F.INTAKE_VIEW],
      },
      {
        label: 'Dispatch planner',
        path: '/ops/dispatch',
        icon: Route,
        keywords: 'batches field agents pickup',
        features: [F.DISPATCH_VIEW_ALL],
      },
    ],
  },
  {
    label: 'Devices',
    items: [
      {
        label: 'Register',
        path: '/ops/devices',
        icon: Smartphone,
        keywords: 'devices tracking imei',
        features: [F.DEVICES_VIEW],
      },
      {
        label: 'Purchase desk',
        path: '/ops/purchase',
        icon: HandCoins,
        keywords: 'buy payout account balance',
        features: [F.PURCHASES_CREATE, F.PURCHASES_UPDATE_PAYOUT],
      },
      {
        label: 'Certificates',
        path: '/ops/certificates',
        icon: ShieldCheck,
        keywords: 'sanitization pdf qr revoke',
        features: [F.CERTIFICATES_VIEW],
      },
      {
        label: 'Ledger explorer',
        path: '/ops/ledger',
        icon: LinkIcon,
        keywords: 'hash chain integrity audit',
        features: [F.LEDGER_VIEW],
      },
    ],
  },
  {
    label: 'Commerce',
    items: [
      {
        label: 'Listings',
        path: '/ops/listings',
        icon: Store,
        keywords: 'marketplace photos publish',
        features: [F.LISTINGS_VIEW],
      },
      {
        label: 'Orders',
        path: '/ops/orders',
        icon: ReceiptText,
        keywords: 'pay fulfil cancel',
        features: [F.ORDERS_VIEW_ALL],
      },
      {
        label: 'Negotiations',
        path: '/ops/negotiations',
        icon: MessagesSquare,
        keywords: 'chat offers price haggle negotiate messages',
        features: [F.NEGOTIATIONS_MANAGE],
      },
      {
        label: 'Sellers',
        path: '/ops/sellers',
        icon: UserRoundCheck,
        keywords: 'vendors kyc nin verify suspend technicians phone owners',
        features: [F.VENDORS_VIEW],
      },
      {
        label: 'Seller sales',
        path: '/ops/seller-sales',
        icon: Wallet,
        keywords: 'vendor payouts escrow commission fee retry',
        features: [F.VENDOR_SALES_VIEW_ALL],
      },
      {
        label: 'Account',
        path: '/ops/funds',
        icon: Coins,
        keywords: 'account balance funds grant sales journal monime',
        features: [F.FUNDS_VIEW],
      },
      {
        label: 'Pricing',
        path: '/ops/pricing',
        icon: Banknote,
        keywords: 'matrix brand condition price',
        features: [F.PRICING_VIEW],
      },
    ],
  },
  {
    label: 'People & impact',
    items: [
      {
        label: 'Training & jobs',
        path: '/ops/training',
        icon: GraduationCap,
        keywords: 'cohort enrollment safety employment',
        features: [F.TRAINING_CYCLES_VIEW, F.EMPLOYMENT_VIEW],
      },
      {
        label: 'Awareness',
        path: '/ops/awareness',
        icon: Megaphone,
        keywords: 'schools campuses campaigns',
        features: [F.AWARENESS_VIEW],
      },
      {
        label: 'Hazardous materials',
        path: '/ops/hazardous',
        icon: TriangleAlert,
        keywords: 'battery lithium lead kg',
        features: [F.HAZARDOUS_LOG_VIEW],
      },
    ],
  },
  {
    label: 'Admin',
    items: [
      {
        label: 'Users',
        path: '/ops/users',
        icon: Users,
        keywords: 'staff roles accounts',
        features: [F.USERS_VIEW],
        roles: POLICY.Admin,
      },
      {
        label: 'Features & access',
        path: '/ops/access',
        icon: ToggleRight,
        keywords: 'feature flags permissions grants kill switch audit',
        roles: POLICY.Admin,
      },
      {
        label: 'Drop-off points',
        path: '/ops/drop-off-points',
        icon: MapPin,
        keywords: 'hub kiosk solar makit',
        features: [F.DROPOFF_POINTS_VIEW],
      },
    ],
  },
  {
    label: 'Tools',
    items: [
      {
        label: 'USSD simulator',
        path: '/ops/tools/ussd',
        icon: Package,
        keywords: 'sms demo phone',
        features: [F.CHANNEL_USSD],
      },
    ],
  },
];

/** Whether a nav item is shown: Admin-only items need the role (and their feature, if any). */
export function navAllowed(
  item: OpsNavItem,
  roles: readonly Role[],
  has: (...anyOf: string[]) => boolean,
): boolean {
  if (item.roles && !hasAnyRole(roles, item.roles)) return false;
  return !item.features || has(...item.features);
}

/** Longest nav path that prefixes `url`, with its group. */
export function activeNav(url: string): { group: OpsNavGroup; item: OpsNavItem } | null {
  const path = url.split(/[?#]/)[0];
  let best: { group: OpsNavGroup; item: OpsNavItem } | null = null;
  for (const group of OPS_NAV) {
    for (const item of group.items) {
      const hit = item.exact
        ? path === item.path
        : path === item.path || path.startsWith(`${item.path}/`);
      if (hit && (!best || item.path.length > best.item.path.length)) best = { group, item };
    }
  }
  return best;
}
