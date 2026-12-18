import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  BadgeCheck,
  CirclePause,
  LucideAngularModule,
  ShieldAlert,
  ShieldEllipsis,
} from 'lucide-angular';
import type { VendorProfile } from '../../core/api/vendor.types';

/**
 * The seller's ID-check (KYC) state, the most important element of the seller home (V4).
 * `compact` turns the Verified state into a small badge once the seller has seen it.
 */
@Component({
  selector: 'kyc-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, LucideAngularModule],
  template: `
    @switch (profile().kycStatus) {
      @case ('Pending') {
        <div class="kyc info" role="status">
          <lucide-icon [img]="i.ShieldEllipsis" [size]="26" aria-hidden="true" />
          <div>
            <strong>We're checking your ID.</strong>
            <p>You'll be able to list items as soon as it's done.</p>
          </div>
        </div>
      }
      @case ('Verified') {
        @if (compact()) {
          <p class="badge" role="status">
            <lucide-icon [img]="i.BadgeCheck" [size]="16" aria-hidden="true" /> ID verified. You can
            sell.
          </p>
        } @else {
          <div class="kyc ok" role="status">
            <lucide-icon [img]="i.BadgeCheck" [size]="26" aria-hidden="true" />
            <div>
              <strong>ID verified. You can sell.</strong>
              <p>Buyers see an "ID verified" badge next to your shop name.</p>
            </div>
          </div>
        }
      }
      @case ('Rejected') {
        <div class="kyc bad" role="alert">
          <lucide-icon [img]="i.ShieldAlert" [size]="26" aria-hidden="true" />
          <div>
            <strong>We couldn't verify your ID.</strong>
            @if (profile().kycNote) {
              <p>Reason: {{ profile().kycNote }}</p>
            }
            <p>Check your NIN and payout details. If they were already correct, contact the Hub.</p>
            <a class="cta" routerLink="/seller/profile" fragment="id-details">Update my details</a>
          </div>
        </div>
      }
      @case ('Suspended') {
        <div class="kyc warn" role="alert">
          <lucide-icon [img]="i.CirclePause" [size]="26" aria-hidden="true" />
          <div>
            <strong>Your seller account is paused.</strong>
            @if (profile().kycNote) {
              <p>Reason: {{ profile().kycNote }}</p>
            }
            <p>Your items are hidden from buyers. Contact the Hub.</p>
          </div>
        </div>
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .kyc {
      display: flex;
      gap: var(--s-3);
      align-items: flex-start;
      padding: var(--s-4) var(--s-5);
      border-radius: var(--r-lg);
      color: var(--c);
      background: var(--b);
      box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c) 20%, transparent);
    }
    .kyc lucide-icon {
      flex: none;
      margin-top: 2px;
    }
    .kyc strong {
      display: block;
      font-size: var(--fs-lg);
      color: var(--text-1);
    }
    .kyc p {
      margin-top: 4px;
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    .info {
      --c: var(--info);
      --b: var(--info-bg);
    }
    .ok {
      --c: var(--success);
      --b: var(--success-bg);
    }
    .bad {
      --c: var(--danger);
      --b: var(--danger-bg);
    }
    .warn {
      --c: var(--warning);
      --b: var(--warning-bg);
    }
    .cta {
      display: inline-flex;
      align-items: center;
      min-height: 40px;
      margin-top: var(--s-2);
      padding: 0 16px;
      border-radius: var(--r-pill);
      background: var(--danger);
      color: #fff;
      font-size: var(--fs-sm);
      font-weight: 650;
      text-decoration: none;
    }
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 12px;
      border-radius: var(--r-pill);
      background: var(--success-bg);
      color: var(--success);
      font-size: var(--fs-sm);
      font-weight: 650;
    }
  `,
})
export class KycBanner {
  readonly profile = input.required<VendorProfile>();
  readonly compact = input(false);
  protected readonly i = { BadgeCheck, CirclePause, ShieldAlert, ShieldEllipsis };
}
