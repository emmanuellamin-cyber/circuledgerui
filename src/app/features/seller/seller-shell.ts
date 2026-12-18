import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import {
  House,
  LucideAngularModule,
  MessagesSquare,
  Package,
  ReceiptText,
  UserRound,
} from 'lucide-angular';
import { ChatUnread } from '../negotiation/chat-unread';
import { errorMessage } from '../../core/api/api-error';
import { F } from '../../core/features/feature-codes';
import { FeatureService } from '../../core/features/feature.service';
import { EmptyState, GlassButton, Skeleton } from '../../shared/ui';
import { SellerContext } from './seller-context';

/** Seller hub: Home · My items · Sales · Profile. Tabs follow the seller's features. */
@Component({
  selector: 'seller-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [SellerContext],
  imports: [
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    LucideAngularModule,
    Skeleton,
    EmptyState,
    GlassButton,
  ],
  template: `
    <div class="container wrap">
      <nav class="sub glass glass--subtle" aria-label="Seller hub">
        <a
          routerLink="/seller"
          routerLinkActive="on"
          [routerLinkActiveOptions]="{ exact: true }"
          ariaCurrentWhenActive="page"
        >
          <lucide-icon [img]="i.House" [size]="17" aria-hidden="true" /> Home
        </a>
        @if (can.items()) {
          <a routerLink="/seller/items" routerLinkActive="on" ariaCurrentWhenActive="page">
            <lucide-icon [img]="i.Package" [size]="17" aria-hidden="true" /> My items
          </a>
        }
        @if (can.sales()) {
          <a routerLink="/seller/sales" routerLinkActive="on" ariaCurrentWhenActive="page">
            <lucide-icon [img]="i.ReceiptText" [size]="17" aria-hidden="true" /> Sales
          </a>
        }
        @if (chats.enabled()) {
          <a routerLink="/chats" routerLinkActive="on" ariaCurrentWhenActive="page">
            <lucide-icon [img]="i.MessagesSquare" [size]="17" aria-hidden="true" /> Chats
            @if (chats.count()) {
              <span class="badge num" [attr.aria-label]="chats.count() + ' unread'">{{
                chats.count()
              }}</span>
            }
          </a>
        }
        <a routerLink="/seller/profile" routerLinkActive="on" ariaCurrentWhenActive="page">
          <lucide-icon [img]="i.UserRound" [size]="17" aria-hidden="true" /> Profile
        </a>
      </nav>
      @if (ctx.profile.value()) {
        <router-outlet />
      } @else if (ctx.profile.error()) {
        <empty-state heading="Your seller profile didn't load" [message]="errorText()">
          <button glass-button size="sm" type="button" (click)="ctx.reload()">Try again</button>
        </empty-state>
      } @else {
        <skeleton height="96px" radius="22px" />
        <skeleton [lines]="4" />
      }
    </div>
  `,
  styles: `
    .wrap {
      display: grid;
      gap: var(--s-4);
      padding-block: var(--s-4) var(--s-7);
    }
    .sub {
      display: flex;
      width: fit-content;
      gap: 4px;
      padding: 4px;
      border-radius: var(--r-pill);
      max-width: 100%;
      overflow-x: auto;
    }
    .sub a {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 40px;
      padding: 0 16px;
      border-radius: var(--r-pill);
      color: var(--text-2);
      font-size: var(--fs-sm);
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
    }
    @media (max-width: 479.98px) {
      .sub a {
        padding: 0 12px;
      }
      .sub a lucide-icon {
        display: none;
      }
    }
    .badge {
      min-width: 20px;
      padding: 0 6px;
      border-radius: 999px;
      background: var(--accent);
      color: #fff;
      font-size: 11px;
      line-height: 20px;
      text-align: center;
    }
    .sub a.on {
      background: var(--glass-fill-strong);
      color: var(--text-1);
      box-shadow: inset 0 1px 0 var(--glass-rim);
    }
  `,
})
export class SellerShell {
  protected readonly ctx = inject(SellerContext);
  private readonly features = inject(FeatureService);
  protected readonly i = { House, Package, ReceiptText, UserRound, MessagesSquare };
  protected readonly chats = inject(ChatUnread);
  protected readonly can = {
    items: computed(() => this.features.has(F.VENDOR_LISTINGS_MANAGE)),
    sales: computed(() => this.features.has(F.VENDOR_SALES_VIEW_OWN)),
  };
  protected readonly errorText = computed(() => errorMessage(this.ctx.profile.error()));
}
