import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { catchError, debounceTime, of } from 'rxjs';
import { LucideAngularModule, UserRoundCheck } from 'lucide-angular';
import { errorMessage } from '../../../core/api/api-error';
import type { VendorKycStatus, VendorType } from '../../../core/api/vendor.types';
import { StaffVendorsApi } from '../../../core/api/vendors.api';
import {
  KYC_LABELS,
  KYC_TONES,
  VENDOR_TYPES,
  VENDOR_TYPE_LABELS,
} from '../../../core/enums/vendor-labels';
import { formatDate, relativeTime } from '../../../core/format/format';
import { opt, urlQuery } from '../../../core/state/url-query';
import { options } from '../../../core/enums/labels';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassInput,
  GlassSelect,
  GlassTab,
  GlassTabs,
  PageHeader,
  Paginator,
  Skeleton,
  StatusPill,
} from '../../../shared/ui';
import { withAll } from '../shared/ops-dialogs';

/** 'all' rather than '': an empty value means the default tab (Needs review) in the URL. */
type Tab = VendorKycStatus | 'all';

/** S1 sellers and KYC queue (GET /vendors). Pending first, oldest first: it works as a queue. */
@Component({
  selector: 'ops-sellers-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    GlassInput,
    GlassSelect,
    GlassTabs,
    StatusPill,
    Paginator,
    Skeleton,
    EmptyState,
  ],
  template: `
    <page-header
      heading="Sellers"
      subheading="Independent sellers (technicians and phone owners). Check each NIN before they can sell."
    />
    <div class="tabs">
      <glass-tabs
        [tabs]="tabs()"
        [selected]="tab()"
        (selectedChange)="q.set({ kycStatus: $event })"
        ariaLabel="ID check status"
      />
    </div>
    <form
      class="filter-bar glass"
      role="search"
      aria-label="Filter sellers"
      (submit)="$event.preventDefault()"
    >
      <glass-input
        label="Search"
        placeholder="Shop or owner name"
        [formControl]="search"
        autocomplete="off"
      />
      <glass-select label="Selling as" [options]="typeOptions" [formControl]="type" />
    </form>
    <glass-card padding="sm">
      <div [attr.aria-busy]="list.isLoading()">
        @if (list.isLoading() && !list.value()) {
          <skeleton [lines]="8" height="22px" />
        } @else if (list.error()) {
          <div class="form-error" role="alert">
            {{ errorText() }}
            <button glass-button size="sm" type="button" (click)="list.reload()">Retry</button>
          </div>
        } @else if (list.value()?.items?.length) {
          <table class="data">
            <caption class="sr-only">
              Sellers
            </caption>
            <thead>
              <tr>
                <th scope="col">Shop</th>
                <th scope="col">Owner</th>
                <th scope="col">Type</th>
                <th scope="col">Location</th>
                <th scope="col">ID check</th>
                <th scope="col">Submitted</th>
                <th scope="col">Reviewed</th>
              </tr>
            </thead>
            <tbody>
              @for (v of list.value()!.items; track v.id) {
                <tr>
                  <td data-label="Shop">
                    <a class="row-link" [routerLink]="['/ops/sellers', v.id]">{{
                      v.displayName
                    }}</a>
                  </td>
                  <td data-label="Owner">{{ v.ownerName ?? '—' }}</td>
                  <td data-label="Type">{{ typeLabels[v.vendorType] }}</td>
                  <td data-label="Location">{{ v.location ?? '—' }}</td>
                  <td data-label="ID check">
                    <status-pill
                      [status]="v.kycStatus"
                      [label]="kycLabels[v.kycStatus]"
                      [tone]="kycTones[v.kycStatus]"
                    />
                  </td>
                  <td data-label="Submitted" [title]="date(v.kycSubmittedAt)">
                    {{ ago(v.kycSubmittedAt) }}
                  </td>
                  <td data-label="Reviewed">{{ v.kycReviewedAt ? date(v.kycReviewedAt) : '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
          <glass-paginator
            [page]="list.value()!.page"
            [pageSize]="list.value()!.pageSize"
            [total]="list.value()!.totalCount"
            [pages]="list.value()!.totalPages"
            (pageChange)="q.setPage($event)"
          />
        } @else {
          <empty-state
            [heading]="tab() === 'Pending' ? 'No sellers waiting for review' : 'No sellers'"
            message="Sellers appear here when they sign up with their NIN."
            [icon]="i.UserRoundCheck"
          />
        }
      </div>
    </glass-card>
  `,
  styles: `
    .tabs {
      margin-bottom: var(--s-3);
    }
  `,
})
export class OpsSellersList {
  private readonly api = inject(StaffVendorsApi);
  protected readonly i = { UserRoundCheck };
  protected readonly kycLabels = KYC_LABELS;
  protected readonly kycTones = KYC_TONES;
  protected readonly typeLabels = VENDOR_TYPE_LABELS;
  protected readonly typeOptions = withAll(options(VENDOR_TYPES, VENDOR_TYPE_LABELS), 'Anyone');

  protected readonly q = urlQuery({ kycStatus: 'Pending', vendorType: '', search: '' });
  protected readonly tab = computed(() => this.q.value().kycStatus as Tab);
  protected readonly search = new FormControl(this.q.value().search, { nonNullable: true });
  protected readonly type = new FormControl(this.q.value().vendorType, { nonNullable: true });
  protected readonly list = rxResource({
    params: () => ({ ...this.q.value(), page: this.q.page() }),
    stream: ({ params: p }) =>
      this.api.list({
        kycStatus: p.kycStatus === 'all' ? undefined : opt<VendorKycStatus>(p.kycStatus),
        vendorType: opt<VendorType>(p.vendorType),
        search: p.search.trim() || undefined,
        page: p.page,
        pageSize: 20,
      }),
  });
  /** Count on "Needs review", whatever tab is open. */
  private readonly pending = rxResource({
    stream: () =>
      this.api.list({ kycStatus: 'Pending', pageSize: 1 }).pipe(catchError(() => of(null))),
  });
  protected readonly tabs = computed<GlassTab<Tab>[]>(() => [
    { id: 'Pending', label: 'Needs review', badge: this.pending.value()?.totalCount || undefined },
    { id: 'Verified', label: 'Verified' },
    { id: 'Rejected', label: 'Rejected' },
    { id: 'Suspended', label: 'Suspended' },
    { id: 'all', label: 'All' },
  ]);
  protected readonly errorText = computed(() => errorMessage(this.list.error()));

  constructor() {
    this.search.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe((search) => this.q.set({ search }));
    this.type.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((vendorType) => this.q.set({ vendorType }));
  }

  protected date(v: string): string {
    return formatDate(v);
  }
  protected ago(v: string): string {
    return relativeTime(v);
  }
}
