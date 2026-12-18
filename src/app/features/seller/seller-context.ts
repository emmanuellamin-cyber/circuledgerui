import { Injectable, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { VendorsApi } from '../../core/api/vendors.api';
import type { VendorProfile } from '../../core/api/vendor.types';

/**
 * The signed-in seller's profile (`GET /vendors/me`), loaded once by the seller shell and shared
 * with every seller page under it. Pages that change the profile call `set` or `reload`.
 */
@Injectable()
export class SellerContext {
  private readonly api = inject(VendorsApi);

  readonly profile = rxResource({ stream: () => this.api.me() });
  /** Verified sellers only: everyone else can't create, edit or publish (409 `kyc_*`). */
  readonly canSell = computed(() => this.profile.value()?.canSell ?? false);

  set(p: VendorProfile): void {
    this.profile.set(p);
  }
  reload(): void {
    this.profile.reload();
  }
}
