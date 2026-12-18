import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  ArrowRight,
  BadgeCheck,
  IdCard,
  LucideAngularModule,
  ShieldCheck,
  Smartphone,
  Store,
  Users,
  Wallet,
} from 'lucide-angular';
import { AuthService } from '../../core/auth/auth.service';
import { F } from '../../core/features/feature-codes';
import { FeatureService } from '../../core/features/feature.service';
import { GlassButton, GlassCard } from '../../shared/ui';

/**
 * V1 "Sell on CircuLedger": what sellers get and what they need. The call to action follows the
 * user's features: signed out → sign-up, a buyer with VENDOR_APPLY → become a seller, a seller → hub.
 */
@Component({
  selector: 'seller-join',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, LucideAngularModule, GlassCard, GlassButton],
  template: `
    <section class="container wrap">
      <header class="hero">
        <p class="eyebrow">For technicians and phone owners</p>
        <h1>Sell phones and parts on CircuLedger</h1>
        <p class="lead muted">
          List refurbished or used phones and spare parts next to the Hub's own stock. Buyers pay
          safely online and you're paid straight to your mobile money.
        </p>
        <div class="cta">
          @if (isSeller()) {
            <a glass-button variant="primary" size="lg" routerLink="/seller">
              Go to my seller hub
              <lucide-icon [img]="i.ArrowRight" [size]="18" aria-hidden="true" />
            </a>
          } @else if (canApply()) {
            <a glass-button variant="primary" size="lg" routerLink="/sell-on-circuledger/apply">
              Become a seller
              <lucide-icon [img]="i.ArrowRight" [size]="18" aria-hidden="true" />
            </a>
          } @else if (!signedIn()) {
            <a glass-button variant="primary" size="lg" routerLink="/sell-on-circuledger/register">
              Start selling
              <lucide-icon [img]="i.ArrowRight" [size]="18" aria-hidden="true" />
            </a>
            <a
              glass-button
              variant="ghost"
              size="lg"
              routerLink="/login"
              [queryParams]="{ returnUrl: '/sell-on-circuledger' }"
              >I already have an account</a
            >
          } @else {
            <p class="banner info">
              Selling isn't available for this account. Ask the Hub if you'd like to sell.
            </p>
          }
        </div>
      </header>

      <div class="grid">
        <glass-card heading="What you get">
          <ul class="list">
            <li>
              <lucide-icon [img]="i.Users" [size]="20" aria-hidden="true" />
              <span><strong>Reach more buyers.</strong> Your items appear in the marketplace.</span>
            </li>
            <li>
              <lucide-icon [img]="i.Wallet" [size]="20" aria-hidden="true" />
              <span
                ><strong>Paid to your mobile money.</strong> Sent automatically once the buyer
                confirms they have the item.</span
              >
            </li>
            <li>
              <lucide-icon [img]="i.Store" [size]="20" aria-hidden="true" />
              <span><strong>A 1% platform fee.</strong> You keep 99% of every sale.</span>
            </li>
            <li>
              <lucide-icon [img]="i.BadgeCheck" [size]="20" aria-hidden="true" />
              <span
                ><strong>An "ID verified" badge.</strong> Buyers know who they're buying from.</span
              >
            </li>
          </ul>
        </glass-card>
        <glass-card heading="What you need">
          <ul class="list">
            <li>
              <lucide-icon [img]="i.IdCard" [size]="20" aria-hidden="true" />
              <span
                ><strong>Your NIN</strong> (National Identification Number). We use it only to
                confirm who you are; buyers never see it.</span
              >
            </li>
            <li>
              <lucide-icon [img]="i.Smartphone" [size]="20" aria-hidden="true" />
              <span><strong>An Orange Money or Afrimoney number</strong> to be paid on.</span>
            </li>
            <li>
              <lucide-icon [img]="i.ShieldCheck" [size]="20" aria-hidden="true" />
              <span
                ><strong>A short wait.</strong> The Hub checks your ID, and one photo of each item,
                before it goes live.</span
              >
            </li>
          </ul>
        </glass-card>
      </div>

      <glass-card heading="How it works" class="how">
        <ol class="steps">
          <li><strong>Sign up</strong> with your NIN and payout number.</li>
          <li><strong>The Hub checks your ID.</strong> You can list as soon as it's verified.</li>
          <li>
            <strong>List an item</strong> and add photos. The Hub checks a photo, then you publish.
          </li>
          <li><strong>Someone buys it.</strong> We text you; hand the item to the buyer.</li>
          <li><strong>The buyer confirms</strong> and your money is sent to your phone.</li>
        </ol>
      </glass-card>
    </section>
  `,
  styles: `
    .wrap {
      display: grid;
      gap: var(--s-5);
      padding-block: clamp(24px, 6vw, 72px);
    }
    .hero {
      display: grid;
      gap: var(--s-3);
      max-width: 760px;
    }
    .hero h1 {
      font-size: clamp(2rem, 5vw, 3.25rem);
      letter-spacing: -0.03em;
      line-height: 1.08;
    }
    .lead {
      font-size: var(--fs-lg);
      max-width: 60ch;
    }
    .cta {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s-2);
      margin-top: var(--s-2);
    }
    .grid {
      display: grid;
      gap: var(--s-4);
    }
    @media (min-width: 860px) {
      .grid {
        grid-template-columns: 1fr 1fr;
      }
    }
    .list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--s-3);
    }
    .list li {
      display: flex;
      gap: var(--s-3);
      align-items: flex-start;
      color: var(--text-2);
    }
    .list lucide-icon {
      flex: none;
      color: var(--accent-ink);
      margin-top: 2px;
    }
    .list strong {
      color: var(--text-1);
    }
    .steps {
      margin: 0;
      padding-left: 1.4em;
      display: grid;
      gap: var(--s-2);
      color: var(--text-2);
    }
    .steps strong {
      color: var(--text-1);
    }
  `,
})
export class SellerJoin {
  private readonly auth = inject(AuthService);
  private readonly features = inject(FeatureService);
  protected readonly i = {
    ArrowRight,
    BadgeCheck,
    IdCard,
    ShieldCheck,
    Smartphone,
    Store,
    Users,
    Wallet,
  };
  protected readonly signedIn = computed(() => this.auth.isAuthenticated());
  protected readonly isSeller = computed(
    () => this.signedIn() && this.features.has(F.VENDOR_PROFILE_OWN),
  );
  protected readonly canApply = computed(
    () => this.signedIn() && this.features.has(F.VENDOR_APPLY),
  );
}
