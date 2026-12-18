import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { debounceTime } from 'rxjs';
import {
  ImagePlus,
  LucideAngularModule,
  Package,
  PackagePlus,
  Pencil,
  Send,
  Smartphone,
  Undo2,
} from 'lucide-angular';
import { errorMessage } from '../../core/api/api-error';
import { PublicApi } from '../../core/api/public.api';
import type { Listing, ListingStatus } from '../../core/api/types';
import { VendorsApi } from '../../core/api/vendors.api';
import {
  VENDOR_ERROR_MESSAGES,
  VENDOR_LISTING_LABELS,
  VENDOR_LISTING_TONES,
  itemTypeText,
} from '../../core/enums/vendor-labels';
import { formatSle } from '../../core/format/format';
import { useAction } from '../../core/state/action';
import { urlQuery } from '../../core/state/url-query';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassInput,
  GlassTab,
  GlassTabs,
  ModalService,
  PageHeader,
  Paginator,
  Skeleton,
  StatusPill,
} from '../../shared/ui';
import { KycBanner } from './kyc-banner';
import { SellerContext } from './seller-context';
import { SellerItemEditDialog } from './seller-item-form';
import { LocalPhotoPreviews, SellerPhotosDialog } from './seller-photos';

type Tab = '' | ListingStatus;

/** V5 My items (GET /vendors/me/listings). */
@Component({
  selector: 'seller-items',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    GlassInput,
    GlassTabs,
    StatusPill,
    Paginator,
    Skeleton,
    EmptyState,
    KycBanner,
  ],
  template: `
    <page-header
      heading="My items"
      subheading="Drafts go live once the Hub has checked a photo and you publish them."
    >
      @if (ctx.canSell()) {
        <a page-actions glass-button variant="primary" routerLink="/seller/items/new">
          <lucide-icon [img]="i.PackagePlus" [size]="16" aria-hidden="true" /> Add an item
        </a>
      }
    </page-header>
    @if (ctx.profile.value(); as p) {
      @if (!p.canSell) {
        <kyc-banner [profile]="p" />
      }
    }

    <div class="filters">
      <glass-tabs
        [tabs]="tabs"
        [selected]="tab()"
        (selectedChange)="setTab($event)"
        ariaLabel="Item status"
      />
      <glass-input
        class="search"
        label="Search"
        placeholder="Title or code"
        [formControl]="search"
        type="search"
        autocomplete="off"
      />
    </div>
    @if (action.error(); as e) {
      <p class="form-error" role="alert">
        {{ e }}
        @if (action.status() === 409 && kycRejected()) {
          <a routerLink="/seller/profile" fragment="id-details">Update my details</a>
        }
      </p>
    }

    <div [attr.aria-busy]="list.isLoading()" aria-live="polite">
      @if (list.isLoading() && !list.value()) {
        <skeleton [lines]="4" height="88px" />
      } @else if (list.error()) {
        <div class="form-error" role="alert">
          {{ errorText() }}
          <button glass-button size="sm" type="button" (click)="list.reload()">Retry</button>
        </div>
      } @else if (list.value()?.items?.length) {
        <ul class="items">
          @for (l of list.value()!.items; track l.id) {
            <li class="item glass">
              <div class="thumb">
                @if (thumb(l); as src) {
                  <img [src]="src" alt="" />
                } @else {
                  <lucide-icon [img]="i.Smartphone" [size]="28" aria-hidden="true" />
                }
              </div>
              <div class="main">
                <div class="top">
                  <strong class="title">{{ l.title }}</strong>
                  <status-pill
                    [status]="l.status"
                    [label]="statusLabels[l.status]"
                    [tone]="statusTones[l.status]"
                  />
                </div>
                <p class="meta subtle">
                  <span class="mono">{{ l.listingCode }}</span> · {{ typeText(l) }} · Grade
                  {{ l.condition }}
                </p>
                <p class="price num">{{ money(l.priceSle) }}</p>
                @if (l.status === 'Draft' || l.status === 'Withdrawn') {
                  <p class="hint" [class.ready]="photoState(l) === 'ready'">
                    @switch (photoState(l)) {
                      @case ('none') {
                        Add at least one photo.
                      }
                      @case ('waiting') {
                        Waiting for the Hub to check your photo.
                      }
                      @case ('ready') {
                        Ready to publish.
                      }
                    }
                  </p>
                }
                @if (l.status === 'Reserved') {
                  <p class="hint">A buyer is checking out.</p>
                }
                @if (l.status === 'Sold') {
                  <p class="hint"><a routerLink="/seller/sales">See the sale</a></p>
                }
              </div>
              <div class="actions">
                @if (l.status === 'Draft' || l.status === 'Published' || l.status === 'Withdrawn') {
                  <button
                    glass-button
                    size="sm"
                    type="button"
                    [disabled]="!ctx.canSell()"
                    (click)="edit(l)"
                  >
                    <lucide-icon [img]="i.Pencil" [size]="15" aria-hidden="true" /> Edit
                  </button>
                }
                @if (l.status === 'Draft' || l.status === 'Withdrawn') {
                  <button glass-button size="sm" type="button" (click)="photos(l)">
                    <lucide-icon [img]="i.ImagePlus" [size]="15" aria-hidden="true" /> Photos
                  </button>
                  <button
                    glass-button
                    size="sm"
                    type="button"
                    [variant]="photoState(l) === 'ready' ? 'primary' : 'secondary'"
                    [disabled]="photoState(l) !== 'ready' || !ctx.canSell()"
                    [loading]="busyId() === l.id"
                    [attr.title]="
                      photoState(l) === 'ready'
                        ? null
                        : 'The Hub needs to check one of your photos first.'
                    "
                    (click)="publish(l)"
                  >
                    <lucide-icon [img]="i.Send" [size]="15" aria-hidden="true" />
                    {{ l.status === 'Withdrawn' ? 'Publish again' : 'Publish' }}
                  </button>
                }
                @if (l.status === 'Draft' || l.status === 'Published') {
                  <button
                    glass-button
                    size="sm"
                    variant="ghost"
                    type="button"
                    (click)="withdraw(l)"
                  >
                    <lucide-icon [img]="i.Undo2" [size]="15" aria-hidden="true" /> Hide
                  </button>
                }
              </div>
            </li>
          }
        </ul>
        <glass-paginator
          [page]="list.value()!.page"
          [pageSize]="list.value()!.pageSize"
          [total]="list.value()!.totalCount"
          [pages]="list.value()!.totalPages"
          (pageChange)="q.setPage($event)"
        />
      } @else {
        <glass-card>
          <empty-state
            [heading]="tab() || q.value().search ? 'No items here' : 'No items yet'"
            [message]="
              tab() || q.value().search
                ? 'Try another tab or search.'
                : 'List your first phone or part. It takes about two minutes.'
            "
            [icon]="i.Package"
          >
            @if (ctx.canSell() && !tab()) {
              <a glass-button size="sm" variant="primary" routerLink="/seller/items/new"
                >Add an item</a
              >
            }
          </empty-state>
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
    .filters {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s-3);
      align-items: flex-end;
      justify-content: space-between;
    }
    .search {
      flex: 1 1 220px;
      max-width: 320px;
    }
    .items {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--s-3);
    }
    .item {
      display: grid;
      grid-template-columns: 88px minmax(0, 1fr);
      gap: var(--s-3);
      padding: var(--s-3);
      border-radius: var(--r-lg);
    }
    @media (min-width: 900px) {
      .item {
        grid-template-columns: 88px minmax(0, 1fr) auto;
        align-items: center;
      }
    }
    .thumb {
      display: grid;
      place-items: center;
      width: 88px;
      height: 88px;
      border-radius: var(--r-md);
      overflow: hidden;
      background: var(--neutral-bg);
      color: var(--text-3);
    }
    .thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .main {
      display: grid;
      gap: 2px;
      min-width: 0;
    }
    .top {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s-2);
      align-items: center;
    }
    .title {
      overflow-wrap: anywhere;
    }
    .meta {
      font-size: var(--fs-xs);
    }
    .price {
      font-weight: 700;
    }
    .hint {
      font-size: var(--fs-xs);
      color: var(--text-2);
    }
    .hint.ready {
      color: var(--success);
      font-weight: 650;
    }
    .actions {
      grid-column: 1 / -1;
      display: flex;
      flex-wrap: wrap;
      gap: var(--s-2);
    }
    @media (min-width: 900px) {
      .actions {
        grid-column: auto;
        justify-content: flex-end;
      }
    }
  `,
})
export class SellerItems {
  protected readonly ctx = inject(SellerContext);
  private readonly api = inject(VendorsApi);
  private readonly publicApi = inject(PublicApi);
  private readonly local = inject(LocalPhotoPreviews);
  private readonly modal = inject(ModalService);
  protected readonly action = useAction();
  protected readonly busyId = signal<string | null>(null);
  protected readonly i = { ImagePlus, Package, PackagePlus, Pencil, Send, Smartphone, Undo2 };
  protected readonly statusLabels = VENDOR_LISTING_LABELS;
  protected readonly statusTones = VENDOR_LISTING_TONES;
  protected readonly typeText = itemTypeText;
  protected readonly tabs: GlassTab<Tab>[] = [
    { id: '', label: 'All' },
    { id: 'Draft', label: 'Drafts' },
    { id: 'Published', label: 'Live' },
    { id: 'Reserved', label: 'Reserved' },
    { id: 'Sold', label: 'Sold' },
    { id: 'Withdrawn', label: 'Hidden' },
  ];

  protected readonly q = urlQuery({ status: '', search: '' });
  protected readonly tab = computed(() => this.q.value().status as Tab);
  protected readonly search = new FormControl(this.q.value().search, { nonNullable: true });
  protected readonly list = rxResource({
    params: () => ({ ...this.q.value(), page: this.q.page() }),
    stream: ({ params: p }) =>
      this.api.listings({
        status: p.status || undefined,
        search: p.search.trim() || undefined,
        page: p.page,
        pageSize: 10,
      }),
  });
  protected readonly errorText = computed(() => errorMessage(this.list.error()));
  protected readonly kycRejected = computed(
    () => this.ctx.profile.value()?.kycStatus === 'Rejected',
  );

  constructor() {
    this.search.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe((search) => this.q.set({ search }));
  }

  protected setTab(t: Tab): void {
    this.q.set({ status: t });
  }

  protected photoState(l: Listing): 'none' | 'waiting' | 'ready' {
    if (!l.photos.length) return 'none';
    return l.photos.some((p) => p.isVerified) ? 'ready' : 'waiting';
  }

  protected thumb(l: Listing): string | null {
    for (const p of l.photos) {
      const local = this.local.get(p.id);
      if (local) return local;
    }
    const live = l.status === 'Published' ? l.photos.find((p) => p.isVerified) : undefined;
    return live ? this.publicApi.photoSrc(live.url) : null;
  }

  protected edit(l: Listing): void {
    this.modal
      .open<Listing>(SellerItemEditDialog, l)
      .closed.subscribe((res) => res && this.list.reload());
  }

  protected photos(l: Listing): void {
    this.modal
      .open<boolean>(SellerPhotosDialog, l)
      .closed.subscribe((changed) => changed && this.list.reload());
  }

  protected async publish(l: Listing): Promise<void> {
    this.busyId.set(l.id);
    const res = await this.action.run(this.api.publish(l.id), {
      messages: VENDOR_ERROR_MESSAGES,
      success: `${l.title} is live in the marketplace.`,
    });
    this.busyId.set(null);
    this.afterChange(res);
  }

  protected async withdraw(l: Listing): Promise<void> {
    const ok = await this.modal.confirm({
      title: 'Hide this item from buyers?',
      message: 'It leaves the marketplace. You can publish it again later.',
      confirmLabel: 'Hide item',
    });
    if (!ok) return;
    const res = await this.action.run(this.api.withdraw(l.id), {
      messages: VENDOR_ERROR_MESSAGES,
      success: 'Item hidden.',
    });
    this.afterChange(res);
  }

  private afterChange(res: Listing | undefined): void {
    // A 409 kyc_* means the seller's status changed under us: refresh the banner too.
    if (!res && this.action.status() === 409) this.ctx.reload();
    this.list.reload();
  }

  protected money(v: number): string {
    return formatSle(v);
  }
}
