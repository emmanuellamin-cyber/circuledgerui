import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { catchError, of } from 'rxjs';
import {
  ArrowLeft,
  BadgeCheck,
  CirclePause,
  Eye,
  EyeOff,
  LucideAngularModule,
  ShieldAlert,
} from 'lucide-angular';
import { errorMessage } from '../../../core/api/api-error';
import { ListingsApi } from '../../../core/api/commerce.api';
import type { VendorKyc, VendorProfile } from '../../../core/api/vendor.types';
import { StaffVendorsApi } from '../../../core/api/vendors.api';
import {
  KYC_LABELS,
  KYC_TONES,
  VENDOR_PAYOUT_LABELS,
  VENDOR_TYPE_LABELS,
  itemTypeText,
} from '../../../core/enums/vendor-labels';
import { F, NO_ACCESS } from '../../../core/features/feature-codes';
import { FeatureService } from '../../../core/features/feature.service';
import { formatDateTime, formatSle } from '../../../core/format/format';
import { useAction } from '../../../core/state/action';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  ModalService,
  PageHeader,
  Skeleton,
  StatusPill,
  ToastService,
} from '../../../shared/ui';
import { BreadcrumbService } from '../breadcrumb.service';
import { ReasonDialog, ReasonDialogData } from '../shared/ops-dialogs';
import { SaleCard } from '../../seller/sale-card';

/**
 * S2 seller detail and KYC review. The full NIN and payout phone stay hidden until the reviewer
 * asks (`GET /vendors/{id}/kyc`, logged). They live only in this component's memory: never cached,
 * never in the URL, and gone when the reviewer leaves the page.
 */
@Component({
  selector: 'ops-seller-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    StatusPill,
    Skeleton,
    EmptyState,
    SaleCard,
  ],
  template: `
    @if (vendor.value(); as v) {
      <page-header
        [heading]="v.displayName"
        [subheading]="typeLabels[v.vendorType] + (v.location ? ' · ' + v.location : '')"
      >
        <ng-container page-actions>
          <a glass-button size="sm" routerLink="/ops/sellers"
            ><lucide-icon [img]="i.ArrowLeft" [size]="15" aria-hidden="true" /> Sellers</a
          >
          @if (v.kycStatus === 'Pending' || v.kycStatus === 'Suspended') {
            <button
              glass-button
              variant="primary"
              type="button"
              [disabled]="!can.review()"
              [attr.title]="can.review() ? null : noAccess"
              [loading]="action.busy()"
              (click)="verify(v)"
            >
              <lucide-icon [img]="i.BadgeCheck" [size]="15" aria-hidden="true" />
              {{ v.kycStatus === 'Suspended' ? 'Reinstate' : 'Verify' }}
            </button>
          }
          @if (v.kycStatus === 'Pending') {
            <button
              glass-button
              variant="danger"
              type="button"
              [disabled]="!can.review()"
              [attr.title]="can.review() ? null : noAccess"
              (click)="reject(v)"
            >
              <lucide-icon [img]="i.ShieldAlert" [size]="15" aria-hidden="true" /> Reject
            </button>
          }
          @if (v.kycStatus === 'Pending' || v.kycStatus === 'Verified') {
            <button
              glass-button
              type="button"
              [disabled]="!can.review()"
              [attr.title]="can.review() ? null : noAccess"
              (click)="suspend(v)"
            >
              <lucide-icon [img]="i.CirclePause" [size]="15" aria-hidden="true" /> Pause seller
            </button>
          }
        </ng-container>
      </page-header>
      @if (action.error(); as e) {
        <p class="form-error" role="alert">{{ e }}</p>
      }

      <div class="split">
        <glass-card heading="ID check">
          <status-pill
            card-actions
            [status]="v.kycStatus"
            [label]="kycLabels[v.kycStatus]"
            [tone]="kycTones[v.kycStatus]"
          />
          <dl class="dl">
            <div>
              <dt>Owner</dt>
              <dd>{{ v.ownerName ?? '—' }}</dd>
            </div>
            <div>
              <dt>Owner email</dt>
              <dd>{{ kyc()?.ownerEmail ?? '—' }}</dd>
            </div>
            <div>
              <dt>NIN</dt>
              <dd class="mono">{{ kyc()?.nin ?? v.maskedNin }}</dd>
            </div>
            <div>
              <dt>Payout phone</dt>
              <dd class="mono">{{ kyc()?.payoutPhone ?? v.maskedPayoutPhone }}</dd>
            </div>
            <div>
              <dt>Network</dt>
              <dd>{{ methodLabels[v.payoutMethod] }}</dd>
            </div>
            <div>
              <dt>Submitted</dt>
              <dd>{{ when(v.kycSubmittedAt) }}</dd>
            </div>
            <div>
              <dt>Reviewed</dt>
              <dd>{{ when(v.kycReviewedAt) }}</dd>
            </div>
            @if (v.kycNote) {
              <div class="wide">
                <dt>Note shown to the seller</dt>
                <dd>{{ v.kycNote }}</dd>
              </div>
            }
          </dl>
          @if (can.review()) {
            <div class="reveal">
              @if (kyc()) {
                <button glass-button size="sm" type="button" (click)="kyc.set(null)">
                  <lucide-icon [img]="i.EyeOff" [size]="15" aria-hidden="true" /> Hide ID details
                </button>
              } @else {
                <button
                  glass-button
                  size="sm"
                  type="button"
                  [loading]="revealing.busy()"
                  (click)="reveal(v)"
                >
                  <lucide-icon [img]="i.Eye" [size]="15" aria-hidden="true" /> Reveal ID details
                </button>
              }
              <span class="subtle tiny">Viewing is logged.</span>
            </div>
            @if (revealing.error(); as e) {
              <p class="form-error" role="alert">{{ e }}</p>
            }
          }
        </glass-card>

        <glass-card heading="Listings">
          @if (listings.value(); as page) {
            @if (page.items.length) {
              <ul class="rows">
                @for (l of page.items; track l.id) {
                  <li>
                    <a [routerLink]="['/ops/listings', l.id]">{{ l.title }}</a>
                    <span class="subtle tiny"
                      ><span class="mono">{{ l.listingCode }}</span> · {{ typeText(l) }} ·
                      {{ money(l.priceSle) }}</span
                    >
                    <status-pill [status]="l.status" />
                  </li>
                }
              </ul>
              @if (page.totalCount > page.items.length) {
                <p class="tiny">
                  <a routerLink="/ops/listings" [queryParams]="{ vendorId: v.id }"
                    >All {{ page.totalCount }} listings</a
                  >
                </p>
              }
            } @else {
              <p class="subtle">No listings yet.</p>
            }
          } @else if (listings.isLoading()) {
            <skeleton [lines]="3" />
          } @else {
            <p class="subtle">Listings need the Listings view permission.</p>
          }
        </glass-card>
      </div>

      @if (can.sales()) {
        <glass-card heading="Sales" class="sales">
          @if (sales.value(); as s) {
            @if (s.sales.items.length) {
              <ul class="sale-list">
                @for (sale of s.sales.items; track sale.id) {
                  <li><sale-card [sale]="sale" [staff]="true" /></li>
                }
              </ul>
              <p class="tiny">
                <a routerLink="/ops/seller-sales" [queryParams]="{ vendorId: v.id }"
                  >All sales and payouts for this seller</a
                >
              </p>
            } @else {
              <p class="subtle">No sales yet.</p>
            }
          } @else {
            <skeleton [lines]="3" />
          }
        </glass-card>
      }
    } @else if (vendor.error()) {
      <empty-state heading="Seller not found" [message]="errorText()">
        <a glass-button size="sm" routerLink="/ops/sellers">All sellers</a>
      </empty-state>
    } @else {
      <skeleton [lines]="8" />
    }
  `,
  styles: `
    .form-error {
      margin-bottom: var(--s-3);
    }
    .reveal {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s-2);
      margin-top: var(--s-4);
    }
    .tiny {
      font-size: var(--fs-xs);
    }
    .rows {
      list-style: none;
      margin: 0 0 var(--s-3);
      padding: 0;
      display: grid;
      gap: var(--s-2);
    }
    .rows li {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 2px var(--s-2);
      padding-bottom: var(--s-2);
      border-bottom: 1px solid var(--field-border);
    }
    .rows li > .subtle {
      grid-column: 1;
    }
    .rows status-pill {
      grid-column: 2;
      grid-row: 1 / span 2;
      align-self: center;
    }
    .sales {
      display: block;
      margin-top: var(--s-4);
    }
    .sale-list {
      list-style: none;
      margin: 0 0 var(--s-3);
      padding: 0;
      display: grid;
      gap: var(--s-3);
    }
  `,
})
export class OpsSellerDetail {
  readonly id = input.required<string>();
  private readonly api = inject(StaffVendorsApi);
  private readonly listingsApi = inject(ListingsApi);
  private readonly modal = inject(ModalService);
  private readonly toast = inject(ToastService);
  private readonly features = inject(FeatureService);
  private readonly crumbs = inject(BreadcrumbService);
  protected readonly noAccess = NO_ACCESS;
  protected readonly can = {
    review: computed(() => this.features.has(F.VENDORS_KYC_REVIEW)),
    listings: computed(() => this.features.has(F.LISTINGS_VIEW)),
    sales: computed(() => this.features.has(F.VENDOR_SALES_VIEW_ALL)),
  };
  protected readonly i = { ArrowLeft, BadgeCheck, CirclePause, Eye, EyeOff, ShieldAlert };
  protected readonly kycLabels = KYC_LABELS;
  protected readonly kycTones = KYC_TONES;
  protected readonly typeLabels = VENDOR_TYPE_LABELS;
  protected readonly methodLabels = VENDOR_PAYOUT_LABELS;
  protected readonly typeText = itemTypeText;
  protected readonly action = useAction();
  protected readonly revealing = useAction();
  /** Full KYC details, in memory only. */
  protected readonly kyc = signal<VendorKyc | null>(null);

  protected readonly vendor = rxResource({
    params: () => this.id(),
    stream: ({ params: id }) => this.api.get(id),
  });
  protected readonly listings = rxResource({
    params: () => (this.can.listings() ? this.id() : undefined),
    stream: ({ params: id }) =>
      this.listingsApi.list({ vendorId: id, pageSize: 10 }).pipe(catchError(() => of(null))),
  });
  protected readonly sales = rxResource({
    params: () => (this.can.sales() ? this.id() : undefined),
    stream: ({ params: id }) => this.api.sales({ vendorId: id, pageSize: 5 }),
  });
  protected readonly errorText = computed(() => errorMessage(this.vendor.error()));

  constructor() {
    effect(() => this.crumbs.detail.set(this.vendor.value()?.displayName ?? null));
    inject(DestroyRef).onDestroy(() => {
      this.kyc.set(null);
      this.crumbs.detail.set(null);
    });
  }

  protected async reveal(v: VendorProfile): Promise<void> {
    const res = await this.revealing.run(this.api.kyc(v.id));
    if (res) this.kyc.set(res);
  }

  protected async verify(v: VendorProfile): Promise<void> {
    const reinstate = v.kycStatus === 'Suspended';
    const res = await this.action.run(this.api.verify(v.id), {
      success: reinstate
        ? `${v.displayName} reinstated.`
        : `${v.displayName} verified. They can sell now.`,
    });
    if (res) this.updated(res);
  }

  protected reject(v: VendorProfile): void {
    const data: ReasonDialogData = {
      title: 'Reject this seller?',
      message: 'The reason is shown to the seller, so write it for them.',
      confirmLabel: 'Reject',
      danger: true,
      presets: [
        "The NIN doesn't match the name on the account.",
        "We couldn't find this NIN.",
        "The payout number isn't registered to you.",
      ],
      submit: (reason) => this.api.reject(v.id, reason),
    };
    this.modal.open<VendorProfile | null>(ReasonDialog, data).closed.subscribe((res) => {
      if (!res) return;
      this.toast.success(`${v.displayName} rejected.`);
      this.updated(res);
    });
  }

  protected suspend(v: VendorProfile): void {
    const data: ReasonDialogData = {
      title: 'Pause this seller?',
      message:
        'Their live items will be hidden from buyers and their payouts paused. The reason is shown to them.',
      confirmLabel: 'Pause seller',
      danger: true,
      submit: (reason) => this.api.suspend(v.id, reason),
    };
    this.modal.open<VendorProfile | null>(ReasonDialog, data).closed.subscribe((res) => {
      if (!res) return;
      this.toast.success(`${v.displayName} paused.`);
      this.updated(res);
    });
  }

  private updated(p: VendorProfile): void {
    this.vendor.set(p);
    this.listings.reload();
    this.sales.reload();
  }

  protected money(v: number): string {
    return formatSle(v);
  }
  protected when(v: string | null): string {
    return formatDateTime(v);
  }
}
