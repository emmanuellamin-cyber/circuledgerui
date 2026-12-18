import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
import {
  Banknote,
  Hourglass,
  LucideAngularModule,
  Package,
  PackagePlus,
  ReceiptText,
  Wallet,
} from 'lucide-angular';
import { VendorsApi } from '../../core/api/vendors.api';
import { VENDOR_TYPE_LABELS } from '../../core/enums/vendor-labels';
import { F } from '../../core/features/feature-codes';
import { FeatureService } from '../../core/features/feature.service';
import { formatSle } from '../../core/format/format';
import { EmptyState, GlassButton, GlassCard, PageHeader, StatTile } from '../../shared/ui';
import { KycBanner } from './kyc-banner';
import { SellerContext } from './seller-context';

/** V4 seller home: KYC banner first, then money tiles and shortcuts. */
@Component({
  selector: 'seller-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    StatTile,
    EmptyState,
    KycBanner,
  ],
  template: `
    @if (ctx.profile.value(); as p) {
      <page-header
        [heading]="p.displayName"
        [subheading]="typeLabels[p.vendorType] + (p.location ? ' · ' + p.location : '')"
      />
      <kyc-banner [profile]="p" />

      @if (can.sales()) {
        <div class="kpi-grid tiles">
          <stat-tile
            label="Total sales"
            [icon]="i.ReceiptText"
            [value]="money(sales.value()?.totalGrossSle)"
          />
          <stat-tile
            label="Fees"
            [icon]="i.Banknote"
            [value]="money(sales.value()?.totalCommissionSle)"
            caption="1% platform fee"
          />
          <stat-tile
            label="Paid to you"
            [icon]="i.Wallet"
            [value]="money(sales.value()?.totalPaidOutSle)"
          />
          <stat-tile
            label="Waiting to be paid"
            [icon]="i.Hourglass"
            [value]="money(sales.value()?.totalOwedSle)"
            caption="Paid after each handover"
          />
        </div>
      }

      <div class="shortcuts">
        @if (can.items()) {
          @if (ctx.canSell()) {
            <a glass-button variant="primary" routerLink="/seller/items/new">
              <lucide-icon [img]="i.PackagePlus" [size]="17" aria-hidden="true" /> Add an item
            </a>
          } @else {
            <button
              glass-button
              variant="primary"
              type="button"
              [disabled]="true"
              title="You can add items once the Hub has verified your ID."
            >
              <lucide-icon [img]="i.PackagePlus" [size]="17" aria-hidden="true" /> Add an item
            </button>
          }
          <a glass-button variant="ghost" routerLink="/seller/items">
            <lucide-icon [img]="i.Package" [size]="17" aria-hidden="true" /> My items
          </a>
        }
        @if (can.sales()) {
          <a glass-button variant="ghost" routerLink="/seller/sales">
            <lucide-icon [img]="i.ReceiptText" [size]="17" aria-hidden="true" /> My sales
          </a>
        }
      </div>
      @if (!ctx.canSell() && can.items()) {
        <p class="subtle small">You can add items once the Hub has verified your ID.</p>
      }

      @if (ctx.canSell() && can.items() && listingCount() === 0) {
        <glass-card>
          <empty-state
            heading="List your first phone or part"
            message="It takes about two minutes."
            [icon]="i.PackagePlus"
          >
            <a glass-button size="sm" variant="primary" routerLink="/seller/items/new"
              >Add an item</a
            >
          </empty-state>
        </glass-card>
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s-4);
    }
    page-header {
      margin-bottom: 0;
    }
    .shortcuts {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s-2);
    }
    .small {
      font-size: var(--fs-xs);
    }
  `,
})
export class SellerHome {
  protected readonly ctx = inject(SellerContext);
  private readonly api = inject(VendorsApi);
  private readonly features = inject(FeatureService);
  protected readonly typeLabels = VENDOR_TYPE_LABELS;
  protected readonly i = { Banknote, Hourglass, Package, PackagePlus, ReceiptText, Wallet };
  protected readonly can = {
    items: computed(() => this.features.has(F.VENDOR_LISTINGS_MANAGE)),
    sales: computed(() => this.features.has(F.VENDOR_SALES_VIEW_OWN)),
  };
  protected readonly sales = rxResource({
    params: () => this.can.sales() || undefined,
    stream: () => this.api.sales({ pageSize: 1 }),
  });
  private readonly listings = rxResource({
    params: () => this.can.items() || undefined,
    stream: () => this.api.listings({ pageSize: 1 }).pipe(catchError(() => of(null))),
  });
  protected readonly listingCount = computed(() => this.listings.value()?.totalCount ?? null);

  protected money(v: number | undefined): string {
    return v === undefined ? '…' : formatSle(v);
  }
}
