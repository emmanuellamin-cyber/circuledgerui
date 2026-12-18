// Vendor marketplace shapes from VENDOR_MARKETPLACE_FRONTEND_README.md §9. They mirror the API exactly.
import type {
  ComponentType,
  Grade,
  Guid,
  IsoDateTime,
  OrderStatus,
  Paged,
  PayoutStatus,
} from './types';

export type VendorType = 'Technician' | 'PhoneOwner';
export type VendorKycStatus = 'Pending' | 'Verified' | 'Rejected' | 'Suspended';
/** Vendors are paid by mobile money only (never Cash). */
export type VendorPayoutMethod = 'OrangeMoney' | 'Afrimoney';
export type VendorItemType = 'VendorPhone' | 'VendorPart';

export interface VendorProfile {
  id: Guid;
  userId: string;
  ownerName: string | null;
  displayName: string;
  vendorType: VendorType;
  location: string | null;
  /** "****1234" */
  maskedNin: string;
  /** "****5678" */
  maskedPayoutPhone: string;
  payoutMethod: VendorPayoutMethod;
  kycStatus: VendorKycStatus;
  kycSubmittedAt: IsoDateTime;
  kycReviewedAt: IsoDateTime | null;
  /** Rejection or suspension reason, shown to the vendor. */
  kycNote: string | null;
  /** True only when Verified. */
  canSell: boolean;
  createdAt: IsoDateTime;
}

/** Staff only (VENDORS_KYC_REVIEW). Every request is logged. Never cache it or put it in a URL. */
export interface VendorKyc {
  profile: VendorProfile;
  nin: string;
  payoutPhone: string;
  ownerEmail: string | null;
}

/**
 * `payoutHoldReason` values (§5.3): `awaiting_handover`, `vendor_pending`, `vendor_suspended`,
 * `vendor_rejected`, `payouts_unavailable`, `payout_failed`, or null.
 */
export interface VendorSale {
  id: Guid;
  vendorId: Guid;
  vendorName: string;
  orderId: Guid;
  orderNumber: string;
  orderStatus: OrderStatus;
  /** "LST-000123, LST-000124" */
  listingCodes: string;
  grossSle: number;
  commissionRatePercent: number;
  commissionSle: number;
  netSle: number;
  payoutMethod: VendorPayoutMethod;
  maskedPayoutPhone: string;
  payoutStatus: PayoutStatus;
  payoutReference: string | null;
  payoutCompletedAt: IsoDateTime | null;
  payoutHoldReason: string | null;
  buyerName: string | null;
  buyerEmail: string | null;
  createdAt: IsoDateTime;
}

export interface VendorSalesSummary {
  totalGrossSle: number;
  totalCommissionSle: number;
  totalPaidOutSle: number;
  totalOwedSle: number;
  sales: Paged<VendorSale>;
}

// ---------- requests ----------
export interface VendorRegisterRequest {
  email: string;
  password: string;
  fullName: string;
  vendorType: VendorType;
  nin: string;
  payoutPhone: string;
  payoutMethod: VendorPayoutMethod;
  gender?: string;
  displayName?: string;
  location?: string;
}

export interface VendorApplicationRequest {
  vendorType: VendorType;
  nin: string;
  payoutPhone: string;
  payoutMethod: VendorPayoutMethod;
  displayName?: string;
  location?: string;
}

/** Send `nin`, `payoutPhone` and `payoutMethod` only when they changed: any of them re-opens KYC. */
export interface UpdateVendorDetailsRequest {
  displayName: string;
  location?: string | null;
  nin?: string | null;
  payoutPhone?: string | null;
  payoutMethod?: VendorPayoutMethod | null;
}

export interface CreateVendorListingRequest {
  itemType: VendorItemType;
  title: string;
  description?: string;
  brand: string;
  model?: string;
  partType?: ComponentType | null;
  priceSle: number;
  condition: Grade;
  warrantyDays?: number;
}

export interface VendorListingQuery {
  status?: string;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface VendorSearchQuery {
  kycStatus?: VendorKycStatus;
  vendorType?: VendorType;
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface VendorSalesQuery {
  vendorId?: Guid;
  payoutStatus?: PayoutStatus;
  page?: number;
  pageSize?: number;
}
