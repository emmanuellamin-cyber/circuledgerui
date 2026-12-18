import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import {
  ArrowLeft,
  BadgeCheck,
  CreditCard,
  LucideAngularModule,
  PackageCheck,
  ReceiptText,
} from 'lucide-angular';
import { catchError, of, switchMap, take, takeWhile, tap, timer } from 'rxjs';
import { errorMessage } from '../../core/api/api-error';
import { OrdersApi, PaymentsApi } from '../../core/api/commerce.api';
import type { Order } from '../../core/api/types';
import { formatDateTime, formatSle, relativeTime } from '../../core/format/format';
import { F, NO_ACCESS } from '../../core/features/feature-codes';
import { FeatureService } from '../../core/features/feature.service';
import { useAction } from '../../core/state/action';
import { AuthService } from '../../core/auth/auth.service';
import {
  BUYER_ORDER_LABELS,
  BUYER_ORDER_SHORT_LABELS,
  VENDOR_ERROR_MESSAGES,
} from '../../core/enums/vendor-labels';
import { urlQuery } from '../../core/state/url-query';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  ModalService,
  Paginator,
  Skeleton,
  StatusPill,
  ToastService,
} from '../../shared/ui';
import { ORDER_CANCEL, ReasonDialog, ReasonDialogData } from '../ops/shared/ops-dialogs';

/** My orders (§9 D): GET /orders/mine. */
@Component({
  selector: 'my-orders',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    LucideAngularModule,
    GlassCard,
    GlassButton,
    StatusPill,
    Paginator,
    Skeleton,
    EmptyState,
  ],
  template: `
    <h1 class="h1">My orders</h1>
    @if (list.isLoading() && !list.value()) {
      <skeleton [lines]="4" height="64px" />
    } @else if (list.error()) {
      <p class="form-error" role="alert">{{ errorText() }}</p>
    } @else if (list.value()?.items?.length) {
      <ul class="items">
        @for (o of list.value()!.items; track o.id) {
          <li>
            <a class="item glass" [routerLink]="['/marketplace/orders', o.id]">
              <span class="main">
                <strong class="mono">{{ o.orderNumber }}</strong>
                <span class="subtle small"
                  >{{ o.items.length }} item{{ o.items.length === 1 ? '' : 's' }} ·
                  {{ ago(o.createdAt) }}</span
                >
              </span>
              <span class="num total">{{ money(o.totalSle) }}</span>
              <status-pill [status]="o.status" [label]="shortLabels[o.status]" />
            </a>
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
          heading="No orders yet"
          message="Orders you place appear here."
          [icon]="i.ReceiptText"
        >
          <a glass-button size="sm" variant="primary" routerLink="/marketplace">Browse</a>
        </empty-state>
      </glass-card>
    }
  `,
  styles: `
    .h1 {
      font-size: var(--fs-2xl);
      margin-bottom: var(--s-4);
    }
    .items {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--s-2);
    }
    .item {
      display: flex;
      align-items: center;
      gap: var(--s-3);
      min-height: 68px;
      padding: var(--s-3) var(--s-4);
      border-radius: var(--r-lg);
      color: var(--text-1);
      text-decoration: none;
    }
    .main {
      flex: 1;
      display: grid;
      gap: 2px;
    }
    .small {
      font-size: var(--fs-xs);
    }
    .total {
      font-weight: 700;
    }
  `,
})
export class MyOrders {
  private readonly orders = inject(OrdersApi);
  protected readonly shortLabels = BUYER_ORDER_SHORT_LABELS;
  protected readonly i = { ReceiptText };
  protected readonly q = urlQuery({});
  protected readonly list = rxResource({
    params: () => this.q.page(),
    stream: ({ params: page }) => this.orders.mine({ page, pageSize: 10 }),
  });
  protected readonly errorText = computed(() => errorMessage(this.list.error()));
  protected money(v: number): string {
    return formatSle(v);
  }
  protected ago(v: string): string {
    return relativeTime(v);
  }
}

/** One of my orders: items, status, cancel while Pending. */
@Component({
  selector: 'my-order',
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
    <a class="back" routerLink="/marketplace/orders"
      ><lucide-icon [img]="i.ArrowLeft" [size]="16" aria-hidden="true" /> My orders</a
    >
    @if (order.value(); as o) {
      @if (paymentReturn() === 'success' && o.status === 'Pending') {
        <p class="banner info" role="status" aria-live="polite">
          @if (paymentCheck.isLoading() || paymentCheck.value()?.paymentStatus === 'Pending') {
            Confirming your payment with Monime…
          } @else {
            We haven't received the payment yet. If money left your account it will show here
            shortly; otherwise pay again.
          }
        </p>
      } @else if (paymentReturn() === 'success' && o.status === 'Paid') {
        <p class="banner ok" role="status">Payment received. Thank you!</p>
      } @else if (paymentReturn() === 'cancelled' && o.status === 'Pending') {
        <p class="banner warn" role="status">
          The payment was not completed. Your items are still reserved: pay again when you're ready.
        </p>
      } @else if (justPlaced() && o.status === 'Pending') {
        <p class="banner ok" role="status">
          Order placed and items reserved.
          @if (online()) {
            Pay online now (card, Orange Money, Afrimoney), or pay cash at the hub quoting
            {{ o.orderNumber }}.
          } @else {
            Pay by Orange Money, Afrimoney or cash at the hub, quoting {{ o.orderNumber }}.
          }
        </p>
      }
      <glass-card variant="strong">
        <div class="row head">
          <div>
            <p class="eyebrow">Order</p>
            <h1 class="mono">{{ o.orderNumber }}</h1>
          </div>
          <status-pill [status]="o.status" [label]="labels[o.status]" />
        </div>
        @if (o.status !== 'Cancelled') {
          <ol class="timeline" aria-label="Order progress">
            <li class="done">Ordered</li>
            <li [class.done]="o.status === 'Paid' || o.status === 'Fulfilled'">Paid</li>
            <li [class.done]="o.status === 'Fulfilled'">Received</li>
          </ol>
        }
        <ul class="items">
          @for (it of o.items; track it.listingId) {
            <li>
              <span
                >{{ it.title }}
                @if (it.certificateNumber) {
                  <br /><a class="trust" [routerLink]="['/verify', it.certificateNumber]"
                    ><lucide-icon [img]="i.BadgeCheck" [size]="12" aria-hidden="true" />
                    {{ it.certificateNumber }}</a
                  >
                }
              </span>
              <span class="num">{{ money(it.priceSle) }}</span>
            </li>
          }
          <li class="total">
            <span>Total</span><span class="num">{{ money(o.totalSle) }}</span>
          </li>
        </ul>
        <dl class="dl">
          <div>
            <dt>Placed</dt>
            <dd>{{ when(o.createdAt) }}</dd>
          </div>
          @if (o.paidAt) {
            <div>
              <dt>Paid</dt>
              <dd>{{ when(o.paidAt) }}</dd>
            </div>
          }
          @if (o.fulfilledAt) {
            <div>
              <dt>Received</dt>
              <dd>{{ when(o.fulfilledAt) }}</dd>
            </div>
          }
          @if (o.cancelledAt) {
            <div>
              <dt>Cancelled</dt>
              <dd>{{ when(o.cancelledAt) }}</dd>
            </div>
            <div class="wide">
              <dt>Reason</dt>
              <dd>{{ o.cancellationReason }}</dd>
            </div>
          }
        </dl>
        @if (o.status === 'Paid') {
          <div class="banner info how">
            <div>
              <strong>How to get your item</strong>
              <p>
                Items from CircuHub: collect them at the hub, quoting {{ o.orderNumber }}. Items
                from an independent seller: the seller contacts you by email to arrange the
                handover.
              </p>
              <p>
                Your payment is held safely and only released to the seller after you confirm you've
                received the item.
              </p>
            </div>
          </div>
          @if (canConfirm(o)) {
            @if (confirm.error(); as e) {
              <p class="form-error" role="alert">{{ e }}</p>
            }
            <div class="row actions">
              <button
                glass-button
                variant="primary"
                type="button"
                [loading]="confirm.busy()"
                (click)="confirmReceived(o)"
              >
                <lucide-icon [img]="i.PackageCheck" [size]="16" aria-hidden="true" />
                I've received it
              </button>
            </div>
          }
        }
        @if (o.status === 'Fulfilled') {
          <p class="banner ok">Order completed. Thank you for buying on CircuLedger.</p>
        }
        @if (pay.error(); as e) {
          <p class="form-error" role="alert">{{ e }}</p>
        }
        @if (o.status === 'Pending') {
          <div class="row actions">
            @if (online()) {
              <button
                glass-button
                variant="primary"
                type="button"
                [loading]="pay.busy()"
                (click)="payOnline(o)"
              >
                <lucide-icon [img]="i.CreditCard" [size]="16" aria-hidden="true" />
                Pay {{ money(o.totalSle) }} online
              </button>
            }
            <button
              glass-button
              variant="danger"
              type="button"
              [disabled]="!can.cancel()"
              [attr.title]="can.cancel() ? null : noAccess"
              (click)="cancel(o)"
            >
              Cancel order
            </button>
          </div>
          @if (online()) {
            <p class="subtle small note">
              You pay on Monime's secure page and come straight back here.
            </p>
          }
        }
      </glass-card>
    } @else if (order.error()) {
      <empty-state heading="Order not found" [message]="errorText()" />
    } @else {
      <skeleton [lines]="6" />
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
    .banner {
      margin-bottom: var(--s-3);
    }
    .head {
      justify-content: space-between;
      align-items: flex-start;
      margin-bottom: var(--s-3);
    }
    .head h1 {
      font-size: var(--fs-2xl);
    }
    .items {
      list-style: none;
      margin: 0 0 var(--s-4);
      padding: 0;
      display: grid;
    }
    .items li {
      display: flex;
      justify-content: space-between;
      gap: var(--s-2);
      padding: 10px 0;
      border-bottom: 1px solid var(--field-border);
      font-size: var(--fs-sm);
    }
    .items .total {
      border-bottom: 0;
      font-weight: 700;
      font-size: var(--fs-base);
    }
    .trust {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: var(--fs-xs);
      color: var(--success);
    }
    dl {
      margin-bottom: var(--s-4);
    }
    .actions {
      --row-gap: var(--s-2);
      flex-wrap: wrap;
    }
    .timeline {
      list-style: none;
      display: flex;
      gap: var(--s-2);
      margin: 0 0 var(--s-4);
      padding: 0;
      font-size: var(--fs-xs);
      font-weight: 650;
      color: var(--text-3);
    }
    .timeline li {
      flex: 1;
      padding-top: 8px;
      border-top: 3px solid var(--field-border);
    }
    .timeline li.done {
      border-top-color: var(--accent);
      color: var(--text-1);
    }
    .how {
      margin-bottom: var(--s-3);
    }
    .how p {
      margin-top: 4px;
      font-weight: 400;
    }
    .note {
      margin-top: var(--s-2);
    }
  `,
})
export class MyOrder {
  readonly id = input.required<string>();
  /** `?placed=1` right after checkout. */
  readonly placed = input<string>();
  /** `?payment=success|cancelled` when Monime sends the buyer back. Never proof of payment: the API is asked. */
  readonly payment = input<string>();
  private readonly orders = inject(OrdersApi);
  private readonly payments = inject(PaymentsApi);
  private readonly document = inject(DOCUMENT);
  protected readonly pay = useAction();
  private readonly modal = inject(ModalService);
  private readonly features = inject(FeatureService);
  protected readonly noAccess = NO_ACCESS;
  protected readonly can = {
    cancel: computed(() => this.features.has(F.ORDERS_CANCEL)),
    confirmReceipt: computed(() => this.features.has(F.ORDERS_CONFIRM_RECEIPT)),
  };
  private readonly toast = inject(ToastService);
  protected readonly i = { ArrowLeft, BadgeCheck, CreditCard, PackageCheck };
  protected readonly labels = BUYER_ORDER_LABELS;
  private readonly auth = inject(AuthService);
  protected readonly confirm = useAction();
  protected readonly justPlaced = computed(() => this.placed() === '1');
  protected readonly paymentReturn = computed(() => this.payment() ?? null);
  protected readonly order = rxResource({
    params: () => this.id(),
    stream: ({ params: id }) => this.orders.get(id),
  });
  /** Online payment is offered only when the API has Monime switched on. */
  private readonly config = rxResource({
    stream: () => this.payments.config().pipe(catchError(() => of(null))),
  });
  protected readonly online = computed(() => !!this.config.value()?.enabled);
  /** After Monime's redirect: ask the API every 3 s (up to a minute) until the payment settles either way. */
  protected readonly paymentCheck = rxResource({
    params: () => (this.paymentReturn() === 'success' ? this.id() : undefined),
    stream: ({ params: id }) =>
      timer(0, 3000).pipe(
        take(20),
        switchMap(() => this.payments.orderStatus(id)),
        tap((s) => {
          if (s.orderStatus !== 'Pending') this.order.reload();
        }),
        takeWhile((s) => s.paymentStatus === 'Pending' && s.orderStatus === 'Pending', true),
      ),
  });
  protected readonly errorText = computed(() => errorMessage(this.order.error()));

  /** B4: Paid, the user holds ORDERS_CONFIRM_RECEIPT, and it's their own order. */
  protected canConfirm(o: Order): boolean {
    return (
      o.status === 'Paid' && this.can.confirmReceipt() && o.buyerUserId === this.auth.user()?.id
    );
  }

  /** Releases money to every seller in the order and can't be undone: always confirm first. */
  protected async confirmReceived(o: Order): Promise<void> {
    const several = o.items.length > 1;
    const ok = await this.modal.confirm({
      title: 'Have you received everything in this order?',
      message:
        "Confirming sends the payment to the seller. Only confirm once you have the item(s) and you've checked them." +
        (several ? ' This confirms the whole order, including items from every seller in it.' : ''),
      confirmLabel: "Yes, I've received it",
      cancelLabel: 'Not yet',
    });
    if (!ok) return;
    const res = await this.confirm.run(this.orders.confirmReceived(o.id), {
      messages: {
        order_not_paid: VENDOR_ERROR_MESSAGES['order_not_paid'],
        invalid_state_transition: VENDOR_ERROR_MESSAGES['invalid_state_transition'],
      },
    });
    if (res) {
      this.order.set(res);
      this.toast.success('Thanks! The seller has been paid.');
    } else if (this.confirm.status() === 422) {
      this.order.reload();
    }
  }

  protected cancel(o: Order): void {
    const data: ReasonDialogData = {
      title: `Cancel ${o.orderNumber}?`,
      message: 'The items go back on sale for other buyers.',
      confirmLabel: 'Cancel order',
      ...ORDER_CANCEL,
      danger: true,
      submit: (reason) => this.orders.cancel(o.id, reason),
    };
    this.modal.open<Order | null>(ReasonDialog, data).closed.subscribe((res) => {
      if (res === undefined) return;
      if (res) this.toast.success('Order cancelled.');
      this.order.reload();
    });
  }
  protected async payOnline(o: Order): Promise<void> {
    const res = await this.pay.run(this.payments.checkout(o.id), {
      messages: {
        payments_disabled: 'Online payment is not available right now. Pay at the hub instead.',
        order_not_pending: 'This order can no longer be paid.',
        payment_provider_error: 'Monime could not start the payment. Try again in a moment.',
      },
    });
    if (res?.redirectUrl) this.document.location.href = res.redirectUrl;
  }
  protected money(v: number): string {
    return formatSle(v);
  }
  protected when(v: string | null): string {
    return formatDateTime(v);
  }
}
