import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  Banknote,
  Hourglass,
  LucideAngularModule,
  PackageCheck,
  ReceiptText,
  RotateCcw,
  Wallet,
} from 'lucide-angular';
import { errorMessage } from '../../../core/api/api-error';
import { OrdersApi } from '../../../core/api/commerce.api';
import type { PayoutStatus } from '../../../core/api/types';
import type { VendorSale } from '../../../core/api/vendor.types';
import { StaffVendorsApi } from '../../../core/api/vendors.api';
import { options } from '../../../core/enums/labels';
import {
  VENDOR_ERROR_MESSAGES,
  payoutStaffHint,
  payoutState,
} from '../../../core/enums/vendor-labels';
import { F, NO_ACCESS } from '../../../core/features/feature-codes';
import { FeatureService } from '../../../core/features/feature.service';
import { formatSle } from '../../../core/format/format';
import { useAction } from '../../../core/state/action';
import { opt, urlQuery } from '../../../core/state/url-query';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassSelect,
  ModalService,
  PageHeader,
  Paginator,
  Skeleton,
  StatTile,
} from '../../../shared/ui';
import { withAll } from '../shared/ops-dialogs';
import { SaleCard } from '../../seller/sale-card';

/** S4 seller sales and payouts (GET /vendor-sales): fee income, held and failed payouts, retry. */
@Component({
  selector: 'ops-seller-sales',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    GlassSelect,
    StatTile,
    Paginator,
    Skeleton,
    EmptyState,
    SaleCard,
  ],
  template: `
    <page-header
      heading="Seller sales"
      subheading="Money for sellers is held until the buyer confirms receipt (or you mark the order handed over), then sent automatically."
    />
    @if (list.value(); as s) {
      <div class="kpi-grid">
        <stat-tile label="Seller sales" [icon]="i.ReceiptText" [value]="money(s.totalGrossSle)" />
        <stat-tile label="Fee income" [icon]="i.Banknote" [value]="money(s.totalCommissionSle)" />
        <stat-tile label="Paid out" [icon]="i.Wallet" [value]="money(s.totalPaidOutSle)" />
        <stat-tile label="Owed to sellers" [icon]="i.Hourglass" [value]="money(s.totalOwedSle)" />
      </div>
    }
    <form
      class="filter-bar glass"
      role="search"
      aria-label="Filter seller sales"
      (submit)="$event.preventDefault()"
    >
      <glass-select label="Payout" [options]="statusOptions" [formControl]="status" />
      @if (q.value().vendorId) {
        <div class="fb-actions">
          <span class="subtle">One seller only</span>
          <button type="button" class="link-btn" (click)="q.set({ vendorId: '' })">
            Show all sellers
          </button>
        </div>
      }
    </form>
    @if (action.error(); as e) {
      <p class="form-error" role="alert">{{ e }}</p>
    }

    <div [attr.aria-busy]="list.isLoading()">
      @if (list.isLoading() && !list.value()) {
        <skeleton [lines]="4" height="120px" />
      } @else if (list.error()) {
        <div class="form-error" role="alert">
          {{ errorText() }}
          <button glass-button size="sm" type="button" (click)="list.reload()">Retry</button>
        </div>
      } @else if (list.value()?.sales?.items?.length) {
        <ul class="sales">
          @for (s of list.value()!.sales.items; track s.id) {
            <li>
              <sale-card [sale]="s" [staff]="true">
                @if (hint(s); as h) {
                  <p class="banner warn">{{ h }}</p>
                }
                <div class="row actions">
                  <a
                    glass-button
                    size="sm"
                    variant="ghost"
                    [routerLink]="['/ops/sellers', s.vendorId]"
                    >Seller</a
                  >
                  @if (state(s).awaitingHandover) {
                    <button
                      glass-button
                      size="sm"
                      type="button"
                      [disabled]="!can.fulfil()"
                      [attr.title]="can.fulfil() ? null : noAccess"
                      [loading]="busy() === s.id"
                      (click)="handOver(s)"
                    >
                      <lucide-icon [img]="i.PackageCheck" [size]="15" aria-hidden="true" /> Mark
                      handed over
                    </button>
                  }
                  @if (state(s).retryable) {
                    <button
                      glass-button
                      size="sm"
                      variant="primary"
                      type="button"
                      [disabled]="!can.retry()"
                      [attr.title]="can.retry() ? null : noAccess"
                      [loading]="busy() === s.id"
                      (click)="retry(s)"
                    >
                      <lucide-icon [img]="i.RotateCcw" [size]="15" aria-hidden="true" /> Retry
                      payout
                    </button>
                  }
                </div>
              </sale-card>
            </li>
          }
        </ul>
        <glass-paginator
          [page]="list.value()!.sales.page"
          [pageSize]="list.value()!.sales.pageSize"
          [total]="list.value()!.sales.totalCount"
          [pages]="list.value()!.sales.totalPages"
          (pageChange)="q.setPage($event)"
        />
      } @else {
        <glass-card>
          <empty-state
            heading="No seller sales"
            message="Sales appear when buyers pay for sellers' items."
            [icon]="i.ReceiptText"
          />
        </glass-card>
      }
    </div>
  `,
  styles: `
    .kpi-grid,
    .form-error {
      margin-bottom: var(--s-4);
    }
    .sales {
      list-style: none;
      margin: 0 0 var(--s-3);
      padding: 0;
      display: grid;
      gap: var(--s-3);
    }
    .actions {
      flex-wrap: wrap;
      --row-gap: var(--s-2);
    }
  `,
})
export class OpsSellerSales {
  private readonly api = inject(StaffVendorsApi);
  private readonly orders = inject(OrdersApi);
  private readonly modal = inject(ModalService);
  private readonly features = inject(FeatureService);
  protected readonly noAccess = NO_ACCESS;
  protected readonly can = {
    retry: computed(() => this.features.has(F.VENDOR_PAYOUTS_RETRY)),
    fulfil: computed(() => this.features.has(F.ORDERS_FULFIL)),
  };
  protected readonly i = { Banknote, Hourglass, PackageCheck, ReceiptText, RotateCcw, Wallet };
  protected readonly action = useAction();
  protected readonly busy = signal<string | null>(null);
  protected readonly statusOptions = withAll(
    options<PayoutStatus>(['Pending', 'Paid', 'Failed'], {
      Pending: 'Held or sending',
      Paid: 'Paid out',
      Failed: 'Failed',
    }),
    'Any',
  );

  protected readonly q = urlQuery({ vendorId: '', payoutStatus: '' });
  protected readonly status = new FormControl(this.q.value().payoutStatus, { nonNullable: true });
  protected readonly list = rxResource({
    params: () => ({ ...this.q.value(), page: this.q.page() }),
    stream: ({ params: p }) =>
      this.api.sales({
        vendorId: p.vendorId || undefined,
        payoutStatus: opt<PayoutStatus>(p.payoutStatus),
        page: p.page,
        pageSize: 20,
      }),
  });
  protected readonly errorText = computed(() => errorMessage(this.list.error()));

  constructor() {
    this.status.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((payoutStatus) => this.q.set({ payoutStatus }));
  }

  protected state(s: VendorSale) {
    return payoutState(s);
  }
  protected hint(s: VendorSale): string | null {
    return s.payoutStatus === 'Paid' ? null : payoutStaffHint(s.payoutHoldReason);
  }

  protected async retry(s: VendorSale): Promise<void> {
    this.busy.set(s.id);
    const res = await this.action.run(this.api.retryPayout(s.id), {
      messages: VENDOR_ERROR_MESSAGES,
      success: `Payout of ${formatSle(s.netSle)} sent to ${s.vendorName} again.`,
    });
    this.busy.set(null);
    if (res || this.action.status() === 409) this.list.reload();
  }

  /** Releases the held payout on the buyer's behalf (POST /orders/{id}/fulfil). */
  protected async handOver(s: VendorSale): Promise<void> {
    const ok = await this.modal.confirm({
      title: `Mark ${s.orderNumber} handed over?`,
      message:
        'Only do this when the buyer has the item(s). The sellers in this order are paid straight away, and it covers the whole order.',
      confirmLabel: 'Mark handed over',
      danger: true,
    });
    if (!ok) return;
    this.busy.set(s.id);
    const res = await this.action.run(this.orders.fulfil(s.orderId), {
      messages: VENDOR_ERROR_MESSAGES,
      success: 'Order marked handed over. The seller payout is on its way.',
    });
    this.busy.set(null);
    if (res || this.action.status() === 422) this.list.reload();
  }

  protected money(v: number): string {
    return formatSle(v);
  }
}
