import { HttpClient, HttpEvent } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService, v1Url } from './api.service';
import type { AuthResponse, Guid, Listing, ListingPhoto, Paged } from './types';
import type { UpdateListingRequest } from './types.extra';
import type {
  CreateVendorListingRequest,
  UpdateVendorDetailsRequest,
  VendorApplicationRequest,
  VendorKyc,
  VendorListingQuery,
  VendorProfile,
  VendorRegisterRequest,
  VendorSale,
  VendorSalesQuery,
  VendorSalesSummary,
  VendorSearchQuery,
} from './vendor.types';

/**
 * The signed-in seller's own area (VENDOR_MARKETPLACE_FRONTEND_README §10, "Vendor").
 * Sign-up and apply share the auth rate limit: keep the submit button disabled while in flight.
 */
@Injectable({ providedIn: 'root' })
export class VendorsApi {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);

  /** Public. Returns the same tokens as login; the caller stores them (AuthService.setSession). */
  register(body: VendorRegisterRequest): Observable<AuthResponse> {
    return this.api.post<AuthResponse>('/vendors/register', body, { auth: false });
  }
  apply(body: VendorApplicationRequest): Observable<VendorProfile> {
    return this.api.post<VendorProfile>('/vendors/apply', body);
  }
  me(): Observable<VendorProfile> {
    return this.api.get<VendorProfile>('/vendors/me');
  }
  updateMe(body: UpdateVendorDetailsRequest): Observable<VendorProfile> {
    return this.api.put<VendorProfile>('/vendors/me', body);
  }
  listings(query: VendorListingQuery = {}): Observable<Paged<Listing>> {
    return this.api.get<Paged<Listing>>('/vendors/me/listings', { query: { ...query } });
  }
  createListing(body: CreateVendorListingRequest): Observable<Listing> {
    return this.api.post<Listing>('/vendors/me/listings', body);
  }
  updateListing(id: Guid, body: UpdateListingRequest): Observable<Listing> {
    return this.api.put<Listing>(`/vendors/me/listings/${id}`, body);
  }
  /** Multipart field `file`, with upload progress events for the per-file bar. */
  uploadPhoto(id: Guid, file: File): Observable<HttpEvent<ListingPhoto>> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<ListingPhoto>(v1Url(`/vendors/me/listings/${id}/photos`), form, {
      reportProgress: true,
      observe: 'events',
    });
  }
  publish(id: Guid): Observable<Listing> {
    return this.api.post<Listing>(`/vendors/me/listings/${id}/publish`);
  }
  withdraw(id: Guid): Observable<Listing> {
    return this.api.post<Listing>(`/vendors/me/listings/${id}/withdraw`);
  }
  sales(query: Omit<VendorSalesQuery, 'vendorId'> = {}): Observable<VendorSalesSummary> {
    return this.api.get<VendorSalesSummary>('/vendors/me/sales', { query: { ...query } });
  }
}

/** Staff: seller list, KYC review and seller sales (§10, "Staff"). */
@Injectable({ providedIn: 'root' })
export class StaffVendorsApi {
  private readonly api = inject(ApiService);

  /** Pending first, oldest first by default, so it works as a review queue. */
  list(query: VendorSearchQuery = {}): Observable<Paged<VendorProfile>> {
    return this.api.get<Paged<VendorProfile>>('/vendors', { query: { ...query } });
  }
  get(id: Guid): Observable<VendorProfile> {
    return this.api.get<VendorProfile>(`/vendors/${id}`);
  }
  /** Full NIN and payout phone. Each call is logged on the server. */
  kyc(id: Guid): Observable<VendorKyc> {
    return this.api.get<VendorKyc>(`/vendors/${id}/kyc`);
  }
  /** Also reinstates a suspended seller. */
  verify(id: Guid): Observable<VendorProfile> {
    return this.api.post<VendorProfile>(`/vendors/${id}/verify`);
  }
  /** The reason is shown to the seller. */
  reject(id: Guid, reason: string): Observable<VendorProfile> {
    return this.api.post<VendorProfile>(`/vendors/${id}/reject`, { reason });
  }
  suspend(id: Guid, reason: string): Observable<VendorProfile> {
    return this.api.post<VendorProfile>(`/vendors/${id}/suspend`, { reason });
  }
  sales(query: VendorSalesQuery = {}): Observable<VendorSalesSummary> {
    return this.api.get<VendorSalesSummary>('/vendor-sales', { query: { ...query } });
  }
  retryPayout(saleId: Guid): Observable<VendorSale> {
    return this.api.post<VendorSale>(`/vendor-sales/${saleId}/retry-payout`);
  }
}
