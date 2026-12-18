import type { AbstractControl, ValidationErrors } from '@angular/forms';
import type {
  ComponentType,
  Grade,
  Listing,
  ListingItemType,
  ListingStatus,
  OrderStatus,
} from '../api/types';
import type {
  VendorKycStatus,
  VendorPayoutMethod,
  VendorSale,
  VendorType,
} from '../api/vendor.types';
import type { Tone } from '../../shared/ui/status-pill';
import { humanize } from './labels';

// Copy and statuses from VENDOR_MARKETPLACE_FRONTEND_README §5–§8.
// The role is "Vendor" in the API; the UI says "Seller" (never "Technician").

export const VENDOR_TYPES: readonly VendorType[] = ['Technician', 'PhoneOwner'];
export const VENDOR_TYPE_LABELS: Record<VendorType, string> = {
  Technician: 'Technician',
  PhoneOwner: 'Phone owner',
};

export const VENDOR_PAYOUT_METHODS: readonly VendorPayoutMethod[] = ['OrangeMoney', 'Afrimoney'];
export const VENDOR_PAYOUT_LABELS: Record<VendorPayoutMethod, string> = {
  OrangeMoney: 'Orange Money',
  Afrimoney: 'Afrimoney',
};

/** §5.1 */
export const KYC_STATUSES: readonly VendorKycStatus[] = [
  'Pending',
  'Verified',
  'Rejected',
  'Suspended',
];
export const KYC_LABELS: Record<VendorKycStatus, string> = {
  Pending: 'Under review',
  Verified: 'ID verified',
  Rejected: 'Not verified',
  Suspended: 'Paused',
};
export const KYC_TONES: Record<VendorKycStatus, Tone> = {
  Pending: 'info',
  Verified: 'success',
  Rejected: 'danger',
  Suspended: 'warning',
};

/** §5.2 listing status as the seller sees it. */
export const VENDOR_LISTING_LABELS: Record<ListingStatus, string> = {
  Draft: 'Draft',
  Published: 'Live',
  Reserved: 'Buyer checking out',
  Sold: 'Sold',
  Withdrawn: 'Hidden',
};
export const VENDOR_LISTING_TONES: Record<ListingStatus, Tone> = {
  Draft: 'neutral',
  Published: 'success',
  Reserved: 'info',
  Sold: 'accent',
  Withdrawn: 'neutral',
};

/** §5.4 order status, buyer-facing. */
export const BUYER_ORDER_LABELS: Record<OrderStatus, string> = {
  Pending: 'Awaiting payment',
  Paid: 'Paid: waiting for you to receive it',
  Fulfilled: 'Completed',
  Cancelled: 'Cancelled',
};
/** Shorter labels for list rows. */
export const BUYER_ORDER_SHORT_LABELS: Record<OrderStatus, string> = {
  Pending: 'Awaiting payment',
  Paid: 'Paid',
  Fulfilled: 'Completed',
  Cancelled: 'Cancelled',
};

export interface PayoutState {
  label: string;
  tone: Tone;
  /** The sale is held until the buyer confirms receipt (or staff mark it handed over). */
  awaitingHandover: boolean;
  /** Staff can retry: failed, or held for another reason after the handover. */
  retryable: boolean;
}

/** §5.3: combines `payoutStatus` and `payoutHoldReason` into one badge. */
export function payoutState(s: Pick<VendorSale, 'payoutStatus' | 'payoutHoldReason'>): PayoutState {
  const reason = s.payoutHoldReason;
  if (s.payoutStatus === 'Paid') {
    return { label: 'Paid out', tone: 'success', awaitingHandover: false, retryable: false };
  }
  if (s.payoutStatus === 'Failed') {
    return {
      label: 'Payment failed: check your payout number',
      tone: 'danger',
      awaitingHandover: false,
      retryable: true,
    };
  }
  switch (reason) {
    case 'awaiting_handover':
      return {
        label: 'Waiting for handover',
        tone: 'info',
        awaitingHandover: true,
        retryable: false,
      };
    case null:
    case undefined:
    case '':
      return { label: 'Sending…', tone: 'info', awaitingHandover: false, retryable: false };
    case 'vendor_pending':
      return {
        label: 'On hold: ID details under review',
        tone: 'warning',
        awaitingHandover: false,
        retryable: true,
      };
    case 'vendor_suspended':
    case 'vendor_rejected':
      return {
        label: 'On hold: account paused',
        tone: 'warning',
        awaitingHandover: false,
        retryable: true,
      };
    case 'payout_failed':
      return {
        label: 'Payment failed: check your payout number',
        tone: 'danger',
        awaitingHandover: false,
        retryable: true,
      };
    default:
      return { label: 'On hold', tone: 'warning', awaitingHandover: false, retryable: true };
  }
}

/** What staff should do before retrying (§5.3 "Staff action"). */
export function payoutStaffHint(reason: string | null): string | null {
  switch (reason) {
    case 'vendor_pending':
      return 'Verify the seller’s new details, then retry.';
    case 'vendor_suspended':
    case 'vendor_rejected':
      return 'Resolve the seller’s account, then retry.';
    case 'payouts_unavailable':
      return 'Check the Monime setup, then retry.';
    case 'payout_failed':
      return 'Check the payout number with the seller, then retry.';
    default:
      return null;
  }
}

// ---------- items ----------
export const VENDOR_ITEM_TYPES = ['VendorPhone', 'VendorPart'] as const;

/** Every item type, for marketplace and staff filters. */
export const ALL_ITEM_TYPES: readonly ListingItemType[] = [
  'RefurbishedDevice',
  'Component',
  'VendorPhone',
  'VendorPart',
];

export const ITEM_TYPE_LABELS: Record<ListingItemType, string> = {
  RefurbishedDevice: 'Refurbished phone',
  Component: 'Part',
  VendorPhone: 'Phone from a seller',
  VendorPart: 'Part from a seller',
};

export const PART_LABELS: Partial<Record<ComponentType, string>> = {
  ChargingPort: 'Charging port',
};

export function partLabel(type: ComponentType | null | undefined): string {
  return type ? (PART_LABELS[type] ?? humanize(type)) : '';
}

export function isPart(l: Pick<Listing, 'itemType'>): boolean {
  return l.itemType === 'Component' || l.itemType === 'VendorPart';
}

/** "Refurbished phone", "Screen (part)", "Phone", … for one listing. */
export function itemTypeText(l: Pick<Listing, 'itemType' | 'componentType'>): string {
  switch (l.itemType) {
    case 'Component':
    case 'VendorPart':
      return l.componentType ? `${partLabel(l.componentType)} (part)` : 'Part';
    case 'VendorPhone':
      return 'Phone';
    default:
      return 'Refurbished phone';
  }
}

/** §6.2 V6 condition grades with the seller-facing explanation. */
export const GRADE_LABELS: Record<Grade, string> = {
  A: 'A · like new',
  B: 'B · good',
  C: 'C · worn but works',
  Salvage: 'Salvage · for parts or repair',
};

/** Until a config endpoint exists the create-item preview uses 1% (§12 gap 5). */
export const PREVIEW_FEE_PERCENT = 1;

/** `price − round(price × 1%, 2)`, the "You'll receive" preview. Never used on sale rows. */
export function previewNet(price: number, percent = PREVIEW_FEE_PERCENT): number {
  const fee = Math.round(price * percent) / 100;
  return Math.round((price - fee) * 100) / 100;
}

// ---------- validators (§8) ----------

/** NIN without spaces or dashes, upper-cased, as the API stores it. */
export function normalizeNin(v: string): string {
  return v.replace(/[\s-]/g, '').toUpperCase();
}

export function ninValidator(c: AbstractControl<string | null>): ValidationErrors | null {
  const v = normalizeNin(c.value ?? '');
  if (!v) return null;
  return /^[A-Z0-9]{6,20}$/.test(v) ? null : { nin: 'A NIN has 6 to 20 letters and digits.' };
}

/** `076 123 456`, `+23276123456` and `76123456` are all accepted. */
export function slPhoneValidator(c: AbstractControl<string | null>): ValidationErrors | null {
  const v = (c.value ?? '').replace(/[\s-()]/g, '');
  if (!v) return null;
  return /^(\+?232|0)?\d{8}$/.test(v)
    ? null
    : { phone: 'Enter a Sierra Leone mobile number, for example 076 123 456.' };
}

// ---------- errors (§7) ----------
export const VENDOR_ERROR_MESSAGES: Record<string, string> = {
  kyc_pending: "We're still checking your ID. You can list once it's verified.",
  kyc_rejected: "Your ID check wasn't successful. Update your details to try again.",
  vendor_suspended: 'Your seller account is paused. Contact the Hub.',
  nin_in_use: 'This NIN is already registered to a seller account.',
  already_vendor: "You're already a seller.",
  photo_required: 'The Hub needs to check one of your photos before this item can go live.',
  own_listing: "You can't buy your own item.",
  order_not_paid: "This order hasn't been paid yet.",
  invalid_state_transition: 'This order is already completed.',
  awaiting_handover: "The buyer hasn't received this order yet.",
  vendor_not_verified: "Verify this seller's new details first.",
  payout_in_progress: 'A payment is already being sent.',
  payout_completed: 'This seller has already been paid.',
};

/** Validation keys the API sends in PascalCase that differ from our control names. */
export const VENDOR_FIELD_ALIASES: Readonly<Record<string, string>> = {
  duplicateEmail: 'email',
  duplicateUserName: 'email',
  invalidEmail: 'email',
  passwordTooShort: 'password',
  passwordRequiresUpper: 'password',
  passwordRequiresLower: 'password',
  passwordRequiresDigit: 'password',
  passwordRequiresNonAlphanumeric: 'password',
};
