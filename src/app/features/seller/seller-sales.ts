import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Banknote, Hourglass, LucideAngularModule, ReceiptText, Wallet } from 'lucide-angular';
import { errorMessage } from '../../core/api/api-error';
import type { PayoutStatus } from '../../core/api/types';
import { VendorsApi } from '../../core/api/vendors.api';
import { formatSle } from '../../core/format/format';
import { opt, urlQuery } from '../../core/state/url-query';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassTab,
  GlassTabs,
  PageHeader,
  Paginator,
  Skeleton,
  StatTile,
} from '../../shared/ui';
import { SaleCard } from './sale-card';

type Filter = '' | PayoutStatus;

/** V9 My sales and payouts (GET /vendors/me/sales). */
@Component({
  selector: 'seller-sales',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    GlassTabs,
    StatTile,
    Paginator,
    Skeleton,
    EmptyState,
    SaleCard,
  ],
  template: `
    <page-header
      heading="My sales"
      subheading="Hand each item to its buyer. You're paid to your mobile money as soon as they confirm."
    />
    @if (list.value(); as s) {
      <div class="kpi-grid">
        <stat-tile label="Total sales" [icon]="i.ReceiptText" [value]="money(s.totalGrossSle)" />
        <stat-tile label="Fees" [icon]="i.Banknote" [value]="money(s.totalCommissionSle)" />
        <stat-tile label="Paid to you" [icon]="i.Wallet" [value]="money(s.totalPaidOutSle)" />
        <stat-tile
          label="Waiting to be paid"
          [icon]="i.Hourglass"
          [value]="money(s.totalOwedSle)"
        />
      </div>
    }
    <glass-tabs
      [tabs]="tabs"
      [selected]="filter()"
      (selectedChange)="q.set({ payoutStatus: $event })"
      ariaLabel="Payout status"
    />

    <div [attr.aria-busy]="list.isLoading()" aria-live="polite">
      @if (list.isLoading() && !list.value()) {
        <skeleton [lines]="3" height="140px" />
      } @else if (list.error()) {
        <div class="form-error" role="alert">
          {{ errorText() }}
          <button glass-button size="sm" type="button" (click)="list.reload()">Retry</button>
        </div>
      } @else if (list.value()?.sales?.items?.length) {
        <ul class="sales">
          @for (s of list.value()!.sales.items; track s.id) {
            <li><sale-card [sale]="s" /></li>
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
            [heading]="filter() ? 'Nothing here' : 'No sales yet'"
            [message]="
              filter()
                ? 'Try another tab.'
                : 'When someone buys one of your items it appears here, and we text you.'
            "
            [icon]="i.ReceiptText"
          />
        </glass-card>
      }
    </div>
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s-4);
    }
    page-header {
      margin-bottom: 0;
    }
    .sales {
      list-style: none;
      margin: 0 0 var(--s-3);
      padding: 0;
      display: grid;
      gap: var(--s-3);
    }
  `,
})
export class SellerSales {
  private readonly api = inject(VendorsApi);
  protected readonly i = { Banknote, Hourglass, ReceiptText, Wallet };
  protected readonly tabs: GlassTab<Filter>[] = [
    { id: '', label: 'All' },
    { id: 'Pending', label: 'Waiting' },
    { id: 'Paid', label: 'Paid out' },
    { id: 'Failed', label: 'Problem' },
  ];
  protected readonly q = urlQuery({ payoutStatus: '' });
  protected readonly filter = computed(() => this.q.value().payoutStatus as Filter);
  protected readonly list = rxResource({
    params: () => ({ status: this.q.value().payoutStatus, page: this.q.page() }),
    stream: ({ params: p }) =>
      this.api.sales({ payoutStatus: opt<PayoutStatus>(p.status), page: p.page, pageSize: 10 }),
  });
  protected readonly errorText = computed(() => errorMessage(this.list.error()));
  protected money(v: number): string {
    return formatSle(v);
  }
}
