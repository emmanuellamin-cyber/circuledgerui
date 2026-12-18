import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import {
  CircleCheck,
  LucideAngularModule,
  MessagesSquare,
  Phone,
  Plus,
  Smartphone,
} from 'lucide-angular';
import { environment } from '../../../environments/environment';
import { ApiService } from '../../core/api/api.service';
import { errorMessage } from '../../core/api/api-error';
import type { IntakeRequest } from '../../core/api/types';
import { AuthService } from '../../core/auth/auth.service';
import { DEVICE_CONDITION_LABELS, FULFILMENT_LABELS, conditionText } from '../../core/enums/labels';
import { formatDateTime, formatSle, relativeTime } from '../../core/format/format';
import { F, NO_ACCESS } from '../../core/features/feature-codes';
import { FeatureService } from '../../core/features/feature.service';
import { EmptyState, GlassButton, GlassCard, Skeleton, StatusPill } from '../../shared/ui';
import { NegotiationStarter } from '../negotiation/negotiation-dialogs';

/** Citizen portal (§9 E): my sell requests (matched by the phone I registered with). */
@Component({
  selector: 'citizen-home',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    LucideAngularModule,
    GlassCard,
    GlassButton,
    StatusPill,
    Skeleton,
    EmptyState,
  ],
  template: `
    <section class="container section">
      <div class="head">
        <div>
          <p class="eyebrow">My phones</p>
          <h1>{{ greeting() }}</h1>
          <p class="muted">
            Requests you made online or by dialling {{ ussd }} from your registered number.
          </p>
        </div>
        <button
          glass-button
          variant="primary"
          size="lg"
          type="button"
          [disabled]="!can.sell()"
          [attr.title]="can.sell() ? null : noAccess"
          (click)="sell()"
        >
          <lucide-icon [img]="i.Plus" [size]="18" aria-hidden="true" /> Sell a phone
        </button>
      </div>

      @if (list.isLoading() && !list.value()) {
        <skeleton [lines]="3" height="100px" />
      } @else if (list.error()) {
        <div class="form-error" role="alert">
          {{ errorText() }}
          <button glass-button size="sm" type="button" (click)="list.reload()">Retry</button>
        </div>
      } @else if (list.value()?.length) {
        <ul class="items">
          @for (r of list.value(); track r.id) {
            <li>
              <glass-card>
                <div class="top">
                  <div>
                    <strong class="mono ref">{{ r.referenceCode }}</strong>
                    <p>
                      {{ r.brand }}{{ r.model ? ' ' + r.model : '' }} ·
                      {{ cond(r.reportedCondition, r.conditionDetails) }}
                    </p>
                    <p class="subtle small">
                      {{ fulfilmentLabels[r.fulfilmentMethod] }}:
                      {{
                        r.fulfilmentMethod === 'DropOff'
                          ? (r.dropOffPointName ?? '—')
                          : (r.pickupArea ?? '—')
                      }}
                      · {{ ago(r.createdAt) }}
                    </p>
                  </div>
                  <status-pill [status]="r.status" />
                </div>
                <ol class="track" aria-label="Progress">
                  @for (s of stages(r); track s.label) {
                    <li [class.done]="s.done">
                      <lucide-icon [img]="i.CircleCheck" [size]="15" aria-hidden="true" />
                      {{ s.label }}
                      @if (s.at) {
                        <span class="subtle"> · {{ when(s.at) }}</span>
                      }
                    </li>
                  }
                </ol>
                @if (r.askingPriceSle !== null) {
                  <p class="offer">
                    Your price <strong class="num">{{ money(r.askingPriceSle) }}</strong>
                  </p>
                }
                @if (r.closedReason) {
                  <p class="banner info">{{ r.closedReason }}</p>
                }
                @if (canNegotiate(r)) {
                  <div class="chat-row">
                    <button glass-button size="sm" type="button" (click)="negotiate(r)">
                      <lucide-icon [img]="i.MessagesSquare" [size]="16" aria-hidden="true" />
                      Negotiate price
                    </button>
                    <span class="subtle small">Chat with the Hub about the price.</span>
                  </div>
                }
              </glass-card>
            </li>
          }
        </ul>
      } @else {
        <glass-card>
          <empty-state
            heading="No sell requests yet"
            [message]="'Sell here, or dial ' + ussd + ' from your registered number.'"
            [icon]="i.Smartphone"
          >
            <button
              glass-button
              size="sm"
              variant="primary"
              type="button"
              [disabled]="!can.sell()"
              [attr.title]="can.sell() ? null : noAccess"
              (click)="sell()"
            >
              Sell a phone
            </button>
            <a glass-button size="sm" routerLink="/" fragment="sell">See prices</a>
          </empty-state>
        </glass-card>
      }
      <p class="subtle small help">
        <lucide-icon [img]="i.Phone" [size]="14" aria-hidden="true" /> Check any request by SMS:
        <span class="mono">STATUS &lt;reference&gt;</span>
      </p>
    </section>
  `,
  styles: `
    .head {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      align-items: flex-end;
      gap: var(--s-4);
      margin-bottom: var(--s-5);
    }
    .head h1 {
      font-size: var(--fs-3xl);
    }
    .items {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--s-3);
    }
    .top {
      display: flex;
      justify-content: space-between;
      gap: var(--s-3);
    }
    .ref {
      font-size: var(--fs-lg);
    }
    .small {
      font-size: var(--fs-sm);
    }
    .track {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 16px;
      margin: var(--s-3) 0 0;
      padding: 0;
      list-style: none;
      font-size: var(--fs-xs);
      color: var(--text-3);
    }
    .track li {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    .track li.done {
      color: var(--success);
      font-weight: 600;
    }
    .chat-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s-2);
      margin-top: var(--s-3);
    }
    .offer {
      margin-top: var(--s-3);
      font-size: var(--fs-sm);
    }
    .banner {
      margin-top: var(--s-3);
    }
    .help {
      display: flex;
      align-items: center;
      gap: 6px;
      margin-top: var(--s-5);
    }
  `,
})
export class CitizenHome {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly auth = inject(AuthService);
  private readonly features = inject(FeatureService);
  protected readonly noAccess = NO_ACCESS;
  protected readonly can = {
    sell: computed(() => this.features.has(F.INTAKE_CREATE)),
  };
  protected readonly i = { Plus, Smartphone, CircleCheck, Phone, MessagesSquare };
  private readonly starter = inject(NegotiationStarter);
  protected readonly ussd = environment.ussdServiceCode;
  protected readonly conditionLabels = DEVICE_CONDITION_LABELS;
  /** "Broken screen", or "Other: no sound" with the seller's own words. */
  protected readonly cond = conditionText;
  protected readonly fulfilmentLabels = FULFILMENT_LABELS;
  /** GET /users/me/intake-requests (plain array). */
  protected readonly list = rxResource({
    stream: () => this.api.get<IntakeRequest[]>('/users/me/intake-requests'),
  });
  protected readonly errorText = computed(() => errorMessage(this.list.error()));
  protected readonly greeting = computed(
    () => `Hello${this.auth.user() ? ', ' + this.auth.user()!.fullName.split(' ')[0] : ''}`,
  );

  protected stages(r: IntakeRequest): { label: string; done: boolean; at: string | null }[] {
    const order = ['Pending', 'Scheduled', 'Collected', 'Received'];
    const idx = order.indexOf(r.status);
    const closed = r.status === 'Cancelled' || r.status === 'Rejected';
    const base: { label: string; done: boolean; at: string | null }[] = [
      { label: 'Requested', done: true, at: r.createdAt },
    ];
    if (r.fulfilmentMethod === 'Pickup') {
      base.push({ label: 'Pickup scheduled', done: !closed && idx >= 1, at: r.scheduledAt });
      base.push({ label: 'Collected', done: !closed && idx >= 2, at: r.collectedAt });
    }
    base.push({ label: 'Received at hub', done: !closed && idx >= 3, at: r.receivedAt });
    return base;
  }
  /** Shown while the Hub could still buy the phone (the API refuses with already_purchased after). */
  protected canNegotiate(r: IntakeRequest): boolean {
    return (
      this.features.has(F.NEGOTIATIONS_PARTICIPATE) &&
      r.status !== 'Rejected' &&
      r.status !== 'Cancelled'
    );
  }
  protected negotiate(r: IntakeRequest): void {
    void this.starter.open({
      subjectType: 'Intake',
      id: r.id,
      title: r.brand + (r.model ? ' ' + r.model : ''),
      startingPriceSle: r.askingPriceSle,
    });
  }
  /** The step-by-step web sell flow (same steps as USSD). */
  protected sell(): void {
    void this.router.navigateByUrl('/sell');
  }
  protected money(v: number): string {
    return formatSle(v);
  }
  protected ago(v: string): string {
    return relativeTime(v);
  }
  protected when(v: string | null): string {
    return formatDateTime(v);
  }
}
