import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import {
  ArrowLeft,
  BadgeCheck,
  LucideAngularModule,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Smartphone,
  Store,
  CircleDollarSign,
} from 'lucide-angular';
import { errorMessage } from '../../core/api/api-error';
import { PublicApi } from '../../core/api/public.api';
import { SANITIZATION_METHOD_LABELS } from '../../core/enums/labels';
import { VENDOR_TYPE_LABELS, itemTypeText } from '../../core/enums/vendor-labels';
import { formatDate, formatSle } from '../../core/format/format';
import { EmptyState, GlassButton, GlassCard, Skeleton, ToastService } from '../../shared/ui';
import { CartService } from './cart.service';
import { Router } from '@angular/router';
import { catchError, of } from 'rxjs';
import type { Listing } from '../../core/api/types';
import { VendorsApi } from '../../core/api/vendors.api';
import { AuthService } from '../../core/auth/auth.service';
import { F } from '../../core/features/feature-codes';
import { FeatureService } from '../../core/features/feature.service';
import { NegotiationStarter } from '../negotiation/negotiation-dialogs';

/** Product page (§9 D): photos, details and a live certificate check as the trust badge. */
@Component({
  selector: 'marketplace-product',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, LucideAngularModule, GlassCard, GlassButton, Skeleton, EmptyState],
  template: `
    <a class="back" routerLink="/marketplace"
      ><lucide-icon [img]="i.ArrowLeft" [size]="16" aria-hidden="true" /> All items</a
    >
    @if (listing.value(); as l) {
      <div class="layout">
        <section class="gallery" aria-label="Photos">
          <div class="main glass">
            @if (photos()[active()]; as src) {
              <img
                [src]="src"
                [alt]="l.title + ', photo ' + (active() + 1) + ' of ' + photos().length"
              />
            } @else {
              <span class="ph" aria-hidden="true"
                ><lucide-icon [img]="i.Smartphone" [size]="56"
              /></span>
            }
          </div>
          @if (photos().length > 1) {
            <div class="thumbs" role="group" aria-label="Choose photo">
              @for (src of photos(); track src; let n = $index) {
                <button
                  type="button"
                  class="thumb"
                  [class.on]="n === active()"
                  [attr.aria-label]="'Photo ' + (n + 1)"
                  [attr.aria-pressed]="n === active()"
                  (click)="active.set(n)"
                >
                  <img [src]="src" alt="" />
                </button>
              }
            </div>
          }
        </section>

        <section class="info">
          <h1>{{ l.title }}</h1>
          <p class="price num">{{ money(l.priceSle) }}</p>
          <dl class="dl">
            <div>
              <dt>Brand</dt>
              <dd>{{ l.brand }}{{ l.model ? ' ' + l.model : '' }}</dd>
            </div>
            <div>
              <dt>Grade</dt>
              <dd>{{ l.condition }}</dd>
            </div>
            <div>
              <dt>Warranty</dt>
              <dd>{{ l.warrantyDays }} days</dd>
            </div>
            <div>
              <dt>Type</dt>
              <dd>{{ typeText(l) }}</dd>
            </div>
          </dl>
          <glass-card padding="sm" class="seller">
            @if (l.seller; as s) {
              <p class="eyebrow">Sold by</p>
              <p class="who">
                <lucide-icon [img]="i.Store" [size]="18" aria-hidden="true" />
                <strong>{{ s.displayName }}</strong>
                @if (s.kycVerified) {
                  <span class="verified"
                    ><lucide-icon [img]="i.BadgeCheck" [size]="14" aria-hidden="true" /> ID
                    verified</span
                  >
                }
              </p>
              <p class="small subtle">
                {{ sellerTypes[s.vendorType] }}{{ s.location ? ' · ' + s.location : '' }}
              </p>
              <p class="small escrow">
                <lucide-icon [img]="i.ShieldCheck" [size]="16" aria-hidden="true" />
                Your payment is held safely and only released to the seller after you confirm you've
                received the item.
              </p>
            } @else {
              <p class="eyebrow">Sold by</p>
              <p class="who">
                <lucide-icon [img]="i.Store" [size]="18" aria-hidden="true" />
                <strong>CircuHub</strong>
              </p>
            }
          </glass-card>
          @if (l.description) {
            <p class="desc">{{ l.description }}</p>
          }
          <button
            glass-button
            variant="primary"
            size="lg"
            type="button"
            [block]="true"
            [disabled]="cart.has(l.id)"
            (click)="add()"
          >
            <lucide-icon [img]="i.ShoppingBag" [size]="18" aria-hidden="true" />
            {{ cart.has(l.id) ? 'In your cart' : 'Add to cart' }}
          </button>
          @if (cart.has(l.id)) {
            <a class="go-cart" routerLink="/marketplace/cart">Go to cart</a>
          }
          @if (canNegotiate(l)) {
            <div class="negotiate">
              <button
                glass-button
                variant="ghost"
                size="lg"
                type="button"
                [block]="true"
                (click)="makeOffer(l)"
              >
                <lucide-icon [img]="i.CircleDollarSign" [size]="18" aria-hidden="true" /> Make an
                offer
              </button>
              <button type="button" class="link-btn" (click)="chat(l)">
                {{ l.seller ? 'Chat with seller' : 'Chat with CircuLedger' }}
              </button>
            </div>
          }

          @if (l.certificateNumber) {
            <glass-card padding="sm" class="trust" aria-live="polite">
              @if (cert.isLoading()) {
                <p class="row">
                  <span class="spin" aria-hidden="true"></span> Checking certificate
                  {{ l.certificateNumber }}…
                </p>
              } @else if (cert.value(); as c) {
                @if (c.isValid) {
                  <div class="t ok">
                    <lucide-icon [img]="i.ShieldCheck" [size]="26" aria-hidden="true" />
                    <div>
                      <strong>Data securely wiped ✓</strong>
                      <p class="small">
                        Certificate <span class="mono">{{ c.certificateNumber }}</span> ·
                        {{ c.method ? methodLabels[c.method] : '' }} · issued {{ date(c.issuedAt) }}
                      </p>
                    </div>
                  </div>
                } @else {
                  <div class="t bad">
                    <lucide-icon [img]="i.ShieldAlert" [size]="26" aria-hidden="true" />
                    <div>
                      <strong>Certificate {{ c.status.toLowerCase() }}</strong>
                      <p class="small">{{ c.reason ?? 'Ask the Hub before buying.' }}</p>
                    </div>
                  </div>
                }
                <a class="small" [routerLink]="['/verify', l.certificateNumber]"
                  >Verify it yourself</a
                >
              } @else {
                <p class="small">
                  <lucide-icon [img]="i.BadgeCheck" [size]="14" aria-hidden="true" /> Certificate
                  <span class="mono">{{ l.certificateNumber }}</span> ·
                  <a [routerLink]="['/verify', l.certificateNumber]">verify</a>
                </p>
              }
            </glass-card>
          }
        </section>
      </div>
    } @else if (listing.error()) {
      <empty-state heading="This item isn't available" [message]="errorText()">
        <a glass-button size="sm" routerLink="/marketplace">Browse other items</a>
      </empty-state>
    } @else {
      <div class="layout"><skeleton height="360px" radius="22px" /><skeleton [lines]="6" /></div>
    }
  `,
  styles: `
    .back {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      margin-bottom: var(--s-3);
      font-size: var(--fs-sm);
      font-weight: 600;
      text-decoration: none;
    }
    .layout {
      display: grid;
      gap: var(--s-5);
    }
    @media (min-width: 900px) {
      .layout {
        grid-template-columns: 1.1fr 0.9fr;
        align-items: start;
      }
    }
    .main {
      aspect-ratio: 4 / 3;
      padding: 8px;
      border-radius: var(--r-xl);
      overflow: hidden;
    }
    .main img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: var(--r-lg);
    }
    .ph {
      display: grid;
      place-items: center;
      height: 100%;
      color: var(--text-3);
    }
    .thumbs {
      display: flex;
      gap: var(--s-2);
      margin-top: var(--s-2);
      overflow-x: auto;
    }
    .thumb {
      flex: none;
      width: 72px;
      height: 56px;
      padding: 0;
      border: 0;
      border-radius: 12px;
      overflow: hidden;
      cursor: pointer;
      opacity: 0.7;
    }
    .thumb.on {
      opacity: 1;
      box-shadow: 0 0 0 2px var(--accent);
    }
    .thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .info {
      display: grid;
      gap: var(--s-3);
    }
    .info h1 {
      font-size: var(--fs-2xl);
    }
    .price {
      font-size: var(--fs-3xl);
      font-weight: 780;
      letter-spacing: -0.03em;
    }
    .desc {
      white-space: pre-wrap;
      color: var(--text-2);
    }
    .seller {
      display: grid;
      gap: 4px;
    }
    .who {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px 8px;
    }
    .verified {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      color: var(--success);
      font-size: var(--fs-xs);
      font-weight: 650;
    }
    .escrow {
      display: flex;
      gap: 6px;
      align-items: flex-start;
      margin-top: var(--s-2);
      color: var(--text-2);
    }
    .escrow lucide-icon {
      flex: none;
      color: var(--success);
    }
    .negotiate {
      display: grid;
      justify-items: center;
      gap: var(--s-2);
    }
    .go-cart {
      justify-self: center;
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    .t {
      display: flex;
      gap: var(--s-3);
      align-items: flex-start;
      margin-bottom: var(--s-2);
    }
    .t.ok lucide-icon {
      color: var(--success);
    }
    .t.bad lucide-icon {
      color: var(--danger);
    }
    .small {
      font-size: var(--fs-sm);
    }
    .spin {
      width: 14px;
      height: 14px;
      border-radius: 50%;
      border: 2px solid currentColor;
      border-right-color: transparent;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
  `,
})
export class MarketplaceProduct {
  readonly id = input.required<string>();
  private readonly api = inject(PublicApi);
  protected readonly cart = inject(CartService);
  private readonly toast = inject(ToastService);
  protected readonly i = {
    ArrowLeft,
    BadgeCheck,
    ShieldCheck,
    ShieldAlert,
    ShoppingBag,
    Smartphone,
    Store,
    CircleDollarSign,
  };
  protected readonly methodLabels = SANITIZATION_METHOD_LABELS;
  protected readonly typeText = itemTypeText;
  protected readonly sellerTypes = VENDOR_TYPE_LABELS;
  protected readonly active = signal(0);

  private readonly auth = inject(AuthService);
  private readonly features = inject(FeatureService);
  private readonly router = inject(Router);
  private readonly starter = inject(NegotiationStarter);
  private readonly vendors = inject(VendorsApi);
  /** The signed-in seller's own vendor id, to hide negotiation on their own listing. */
  private readonly myVendor = rxResource({
    params: () =>
      (this.features.has(F.VENDOR_PROFILE_OWN) && !this.features.has(F.VENDORS_VIEW)) || undefined,
    stream: () => this.vendors.me().pipe(catchError(() => of(null))),
  });

  /**
   * Signed out: shown, and asks to log in. Hidden on the seller's own listing and for staff on Hub
   * stock (409 own_listing / 422 staff_on_hub_stock otherwise).
   */
  protected canNegotiate(l: Listing): boolean {
    if (l.status !== 'Published') return false;
    if (!this.auth.isAuthenticated()) return true;
    if (!this.features.has(F.NEGOTIATIONS_PARTICIPATE)) return false;
    if (!l.seller && this.features.has(F.NEGOTIATIONS_MANAGE)) return false;
    const mine = this.myVendor.value()?.id;
    return !(l.seller && mine && l.seller.vendorId === mine);
  }
  protected makeOffer(l: Listing): void {
    if (this.toLogin()) return;
    this.starter.offer(this.target(l));
  }
  protected chat(l: Listing): void {
    if (this.toLogin()) return;
    void this.starter.open(this.target(l));
  }
  private target(l: Listing) {
    return {
      subjectType: 'Listing' as const,
      id: l.id,
      title: l.title,
      startingPriceSle: l.priceSle,
    };
  }
  private toLogin(): boolean {
    if (this.auth.isAuthenticated()) return false;
    void this.router.navigate(['/login'], { queryParams: { returnUrl: this.router.url } });
    return true;
  }

  protected readonly listing = rxResource({
    params: () => this.id(),
    stream: ({ params: id }) => this.api.listing(id),
  });
  /** Trust badge backed by the public verify endpoint (§9 D). */
  protected readonly cert = rxResource({
    params: () => this.listing.value()?.certificateNumber ?? undefined,
    stream: ({ params: no }) => this.api.verifyCertificate(no),
  });
  /** Public responses only include verified photos (§5). */
  protected readonly photos = computed(() =>
    (this.listing.value()?.photos ?? []).map((p) => this.api.photoSrc(p.url)),
  );
  protected readonly errorText = computed(() =>
    errorMessage(this.listing.error(), 'It may have been sold.'),
  );

  protected add(): void {
    const l = this.listing.value();
    if (!l) return;
    if (this.cart.full()) {
      this.toast.show('A cart holds up to 20 items.', 'warning');
      return;
    }
    if (this.cart.add(l, this.photos()[0] ?? null)) this.toast.success('Added to your cart.');
  }
  protected money(v: number): string {
    return formatSle(v);
  }
  protected date(v: string | null): string {
    return formatDate(v);
  }
}
