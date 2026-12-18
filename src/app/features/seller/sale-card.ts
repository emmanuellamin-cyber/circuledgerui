import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { VendorSale } from '../../core/api/vendor.types';
import { VENDOR_PAYOUT_LABELS, payoutState } from '../../core/enums/vendor-labels';
import { formatDate, formatDateTime, formatSle } from '../../core/format/format';
import { StatusPill } from '../../shared/ui';

/**
 * One vendor sale (V9, and staff S4 with `staff`). Money is shown exactly as the API returns it:
 * the fee and net are never recomputed here.
 */
@Component({
  selector: 'sale-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StatusPill],
  host: { class: 'glass' },
  template: `
    <div class="top">
      <div>
        <strong class="mono">{{ sale().orderNumber }}</strong>
        @if (staff()) {
          <span class="seller"> · {{ sale().vendorName }}</span>
        }
        <p class="subtle small">
          <span class="mono">{{ sale().listingCodes }}</span> · {{ date(sale().createdAt) }}
        </p>
      </div>
      <status-pill [status]="sale().payoutStatus" [label]="state().label" [tone]="state().tone" />
    </div>

    <p class="sum num">
      {{ money(sale().grossSle) }} − {{ money(sale().commissionSle) }} fee ({{
        sale().commissionRatePercent
      }}%) =
      <strong>{{ money(sale().netSle) }} {{ staff() ? 'to the seller' : 'to you' }}</strong>
    </p>

    @if (state().awaitingHandover && !staff()) {
      <p class="banner info">
        The buyer has paid. Hand the item over; you'll be paid as soon as they confirm they received
        it.
      </p>
    }

    <dl class="dl">
      <div>
        <dt>Buyer</dt>
        <dd>
          {{ sale().buyerName ?? '—' }}
          @if (sale().buyerEmail; as email) {
            <br /><a [href]="'mailto:' + email">{{ email }}</a>
          }
        </dd>
      </div>
      <div>
        <dt>Paid to</dt>
        <dd>
          <span class="mono">{{ sale().maskedPayoutPhone }}</span> ·
          {{ methodLabels[sale().payoutMethod] }}
        </dd>
      </div>
      @if (sale().payoutCompletedAt) {
        <div>
          <dt>Paid out</dt>
          <dd>{{ when(sale().payoutCompletedAt) }}</dd>
        </div>
      }
      @if (sale().payoutReference && staff()) {
        <div>
          <dt>Reference</dt>
          <dd class="mono">{{ sale().payoutReference }}</dd>
        </div>
      }
    </dl>
    <ng-content />
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s-3);
      padding: var(--s-4);
      border-radius: var(--r-lg);
    }
    .top {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s-2);
      align-items: flex-start;
      justify-content: space-between;
    }
    .small {
      font-size: var(--fs-xs);
    }
    .seller {
      font-weight: 600;
    }
    .sum {
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    .sum strong {
      color: var(--text-1);
    }
  `,
})
export class SaleCard {
  readonly sale = input.required<VendorSale>();
  /** Staff view: shows the seller's name and the payout reference. */
  readonly staff = input(false);
  protected readonly methodLabels = VENDOR_PAYOUT_LABELS;
  protected readonly state = computed(() => payoutState(this.sale()));
  protected money(v: number): string {
    return formatSle(v);
  }
  protected date(v: string): string {
    return formatDate(v);
  }
  protected when(v: string | null): string {
    return formatDateTime(v);
  }
}
