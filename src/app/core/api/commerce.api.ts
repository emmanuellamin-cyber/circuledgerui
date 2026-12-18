import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';
import type {
  Certificate,
  Component as RecoveredComponent,
  ComponentStatus,
  ComponentType,
  CreateListingRequest,
  DeviceCondition,
  FundTransactionReason,
  FundsOverview,
  JournalAccount,
  JournalEntry,
  JournalEntryKind,
  Listing,
  ListingPhoto,
  ListingSearchQuery,
  Order,
  OrderStatus,
  Paged,
  PriceQuote,
  PricingRule,
  TrialBalance,
} from './types';
import type {
  CancelOrderRequest,
  Checkout,
  CreateOrderRequest,
  MonimeTransfer,
  MonimeTransferKind,
  MonimeTransferPurpose,
  MonimeTransferStatus,
  OrderPaymentStatus,
  PaymentsConfig,
  UpdateListingRequest,
  UpsertPricingRule,
} from './types.extra';

/** §8.11 certificates. PDFs and QR codes are blob downloads (§5). */
@Injectable({ providedIn: 'root' })
export class CertificatesApi {
  private readonly api = inject(ApiService);

  list(page = 1, pageSize = 20): Observable<Paged<Certificate>> {
    return this.api.get<Paged<Certificate>>('/certificates', { query: { page, pageSize } });
  }
  get(no: string): Observable<Certificate> {
    return this.api.get<Certificate>(`/certificates/${encodeURIComponent(no)}`);
  }
  downloadPdf(no: string): Promise<string> {
    return this.api.download(`/certificates/${encodeURIComponent(no)}/pdf`);
  }
  qrObjectUrl(no: string): Promise<string> {
    return this.api.objectUrl(`/certificates/${encodeURIComponent(no)}/qr`);
  }
  downloadQr(no: string): Promise<string> {
    return this.api.download(`/certificates/${encodeURIComponent(no)}/qr`);
  }
  revoke(no: string, reason: string): Observable<Certificate> {
    return this.api.post<Certificate>(`/certificates/${encodeURIComponent(no)}/revoke`, { reason });
  }
}

/** §8.13 listings (staff). */
@Injectable({ providedIn: 'root' })
export class ListingsApi {
  private readonly api = inject(ApiService);

  list(query: ListingSearchQuery = {}): Observable<Paged<Listing>> {
    return this.api.get<Paged<Listing>>('/listings', { query: { ...query } });
  }
  get(id: string): Observable<Listing> {
    return this.api.get<Listing>(`/listings/${id}`);
  }
  create(body: CreateListingRequest): Observable<Listing> {
    return this.api.post<Listing>('/listings', body);
  }
  update(id: string, body: UpdateListingRequest): Observable<Listing> {
    return this.api.put<Listing>(`/listings/${id}`, body);
  }
  /** Field name must be `file`; the browser sets the multipart Content-Type (§5). */
  uploadPhoto(id: string, file: File): Observable<ListingPhoto> {
    const form = new FormData();
    form.append('file', file);
    return this.api.post<ListingPhoto>(`/listings/${id}/photos`, form);
  }
  verifyPhoto(id: string, photoId: string): Observable<ListingPhoto> {
    return this.api.post<ListingPhoto>(`/listings/${id}/photos/${photoId}/verify`);
  }
  photoObjectUrl(id: string, photoId: string): Promise<string> {
    return this.api.objectUrl(`/listings/${id}/photos/${photoId}`);
  }
  publish(id: string): Observable<Listing> {
    return this.api.post<Listing>(`/listings/${id}/publish`);
  }
  withdraw(id: string): Observable<Listing> {
    return this.api.post<Listing>(`/listings/${id}/withdraw`);
  }
}

/** §8.14 orders. */
@Injectable({ providedIn: 'root' })
export class OrdersApi {
  private readonly api = inject(ApiService);

  list(
    query: { status?: OrderStatus; page?: number; pageSize?: number } = {},
  ): Observable<Paged<Order>> {
    return this.api.get<Paged<Order>>('/orders', { query: { ...query } });
  }
  mine(
    query: { status?: OrderStatus; page?: number; pageSize?: number } = {},
  ): Observable<Paged<Order>> {
    return this.api.get<Paged<Order>>('/orders/mine', { query: { ...query } });
  }
  get(id: string): Observable<Order> {
    return this.api.get<Order>(`/orders/${id}`);
  }
  create(body: CreateOrderRequest): Observable<Order> {
    return this.api.post<Order>('/orders', body);
  }
  // No manual "mark paid": orders are paid by Monime checkout only (PaymentsApi.checkout).
  fulfil(id: string): Observable<Order> {
    return this.api.post<Order>(`/orders/${id}/fulfil`);
  }
  /**
   * The buyer confirms they have the item(s): the order becomes `Fulfilled` and every seller in it
   * is paid. Covers the whole order and can't be undone. 409 `order_not_paid`, 422 already done.
   */
  confirmReceived(id: string): Observable<Order> {
    return this.api.post<Order>(`/orders/${id}/confirm-received`);
  }
  /** Pending only. 400 `errors.Reason`, 403 not the buyer, 422 no longer Pending. */
  cancel(id: string, reason: string): Observable<Order> {
    const body: CancelOrderRequest = { reason };
    return this.api.post<Order>(`/orders/${id}/cancel`, body);
  }
}

/**
 * §8.15 the account: the Monime financial account. Sales come in by checkout session, phone
 * purchases go out by payout; `account.balanceSle` is Monime's live balance.
 */
@Injectable({ providedIn: 'root' })
export class FundsApi {
  private readonly api = inject(ApiService);

  overview(
    query: {
      reason?: FundTransactionReason;
      page?: number;
      pageSize?: number;
    } = {},
  ): Observable<FundsOverview> {
    return this.api.get<FundsOverview>('/funds', { query: { ...query } });
  }
  /** Double-entry journal, newest first. `referenceId` = a device or order ID (money trail). */
  journal(
    query: {
      kind?: JournalEntryKind;
      account?: JournalAccount;
      referenceId?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ): Observable<Paged<JournalEntry>> {
    return this.api.get<Paged<JournalEntry>>('/funds/journal', { query: { ...query } });
  }
  trialBalance(): Observable<TrialBalance> {
    return this.api.get<TrialBalance>('/funds/trial-balance');
  }
  // No manual movements: grants and adjustments were removed. Money is added by depositing into
  // the Monime financial account, and the balance shown is always Monime's.
}

/**
 * §8.21 Monime payments. The API learns whether money moved from Monime's signed webhook or by asking Monime;
 * the browser returning from Monime's page proves nothing, so after a redirect always ask `orderStatus`.
 */
@Injectable({ providedIn: 'root' })
export class PaymentsApi {
  private readonly api = inject(ApiService);

  config(): Observable<PaymentsConfig> {
    return this.api.get<PaymentsConfig>('/payments/config');
  }
  /** Starts (or reuses) a checkout for the caller's own pending order. */
  checkout(orderId: string): Observable<Checkout> {
    return this.api.post<Checkout>(`/payments/orders/${orderId}/checkout`);
  }
  orderStatus(orderId: string): Observable<OrderPaymentStatus> {
    return this.api.get<OrderPaymentStatus>(`/payments/orders/${orderId}/status`);
  }
  transfers(
    query: {
      kind?: MonimeTransferKind;
      purpose?: MonimeTransferPurpose;
      status?: MonimeTransferStatus;
      referenceId?: string;
      page?: number;
      pageSize?: number;
    } = {},
  ): Observable<Paged<MonimeTransfer>> {
    return this.api.get<Paged<MonimeTransfer>>('/payments/transfers', { query: { ...query } });
  }
  sync(id: string): Observable<MonimeTransfer> {
    return this.api.post<MonimeTransfer>(`/payments/transfers/${id}/sync`);
  }
  // No retry: `POST /payments/transfers/{id}/retry` always answers 409 `retry_not_supported` (one account).
}

/** §8.9 pricing matrix. */
@Injectable({ providedIn: 'root' })
export class PricingApi {
  private readonly api = inject(ApiService);

  matrix(): Observable<PricingRule[]> {
    return this.api.get<PricingRule[]>('/pricing/matrix');
  }
  upsert(body: UpsertPricingRule): Observable<PricingRule> {
    return this.api.put<PricingRule>('/pricing/matrix', body);
  }
  quote(brand: string, condition: DeviceCondition): Observable<PriceQuote> {
    return this.api.get<PriceQuote>('/public/pricing/quote', {
      auth: false,
      query: { brand, condition },
    });
  }
}

/** §8.12 recovered components (for listing parts). */
@Injectable({ providedIn: 'root' })
export class ComponentsApi {
  private readonly api = inject(ApiService);

  list(
    query: {
      type?: ComponentType;
      status?: ComponentStatus;
      page?: number;
      pageSize?: number;
    } = {},
  ): Observable<Paged<RecoveredComponent>> {
    return this.api.get<Paged<RecoveredComponent>>('/recovery/components', { query: { ...query } });
  }
}
