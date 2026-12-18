import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Observable, catchError, map, of } from 'rxjs';
import { NegotiationsApi } from '../../../core/api/negotiations.api';
import { DropOffApi } from '../../../core/api/admin.api';
import { FundsApi, PaymentsApi, PricingApi } from '../../../core/api/commerce.api';
import { DevicesApi } from '../../../core/api/devices.api';
import { IntakeApi } from '../../../core/api/intake.api';
import type {
  Device,
  DeviceCondition,
  IntakeRequest,
  PayoutMethod,
  PayoutStatus,
  Purchase,
} from '../../../core/api/types';
import {
  DEVICE_CONDITIONS,
  DEVICE_CONDITION_LABELS,
  conditionText,
  PAYOUT_METHODS,
  PAYOUT_METHOD_LABELS,
  options,
} from '../../../core/enums/labels';
import { formatSle } from '../../../core/format/format';
import { F } from '../../../core/features/feature-codes';
import { FeatureService } from '../../../core/features/feature.service';
import { useAction } from '../../../core/state/action';
import {
  GlassButton,
  GlassInput,
  GlassModal,
  GlassSelect,
  SelectOption,
  ToastService,
} from '../../../shared/ui';

/** Prepends an "All" option for filter selects. */
export function withAll<T extends string>(opts: SelectOption<T>[], label = 'All'): SelectOption[] {
  return [{ value: '', label }, ...opts];
}

/** 15 digits + Luhn check digit (§8.5). Spaces and dashes ignored. Empty is allowed. */
export function imeiValidator(c: { value: string | null }): { imei: string } | null {
  const v = (c.value ?? '').replace(/[\s-]/g, '');
  if (!v) return null;
  if (!/^\d{15}$/.test(v)) return { imei: 'IMEI must be 15 digits.' };
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let d = Number(v[i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0 ? null : { imei: "IMEI check digit doesn't match. Re-check *#06#." };
}

// ---------------------------------------------------------------------------------------------

export interface ReasonDialogData {
  title: string;
  message?: string;
  confirmLabel: string;
  danger?: boolean;
  /** Quick picks that fill the reason box; "Other…" clears it for free text. */
  presets?: readonly string[];
  /** Per-code friendly messages for failures (see `ActionOptions.messages`). */
  messages?: Record<string, string>;
  /** Failures that mean the item changed under us: toast, then close with `null` so the caller refreshes. */
  staleStatuses?: readonly number[];
  /** Runs with the typed reason; the dialog closes with its result on success. */
  submit: (reason: string) => Promise<unknown> | Observable<unknown>;
}

/** §8.14 order cancel: quick reasons, friendly errors, and 404/422 mean the order changed. */
export const ORDER_CANCEL: Pick<ReasonDialogData, 'presets' | 'messages' | 'staleStatuses'> = {
  presets: ['Changed my mind', 'Found a better price', 'Ordered by mistake'],
  messages: {
    forbidden: 'Only the buyer who placed this order, or Operations, can cancel it.',
    not_found: 'This order no longer exists.',
    invalid_state_transition: "This order is no longer pending, so it can't be cancelled.",
  },
  staleStatuses: [404, 422],
};

/** Cancel / reject / revoke with a required reason. */
@Component({
  selector: 'reason-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, GlassModal, GlassInput, GlassButton],
  template: `
    <glass-modal [heading]="data.title" [description]="data.message" (closed)="ref.close()">
      <form id="reason-form" [formGroup]="form" (ngSubmit)="submit()">
        @if (data.presets?.length) {
          <div class="presets" role="group" aria-label="Common reasons">
            @for (p of data.presets; track p) {
              <button
                type="button"
                class="chip"
                [attr.aria-pressed]="reason.value === p"
                (click)="pick(p)"
              >
                {{ p }}
              </button>
            }
            <button type="button" class="chip" [attr.aria-pressed]="isOther()" (click)="pick('')">
              Other…
            </button>
          </div>
        }
        <glass-input
          label="Reason"
          [rows]="3"
          [maxlength]="300"
          formControlName="reason"
          [required]="true"
        />
        @if (action.error(); as e) {
          <p class="form-error" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container modal-footer>
        <button glass-button variant="ghost" type="button" (click)="ref.close()">Back</button>
        <button
          glass-button
          type="submit"
          form="reason-form"
          [variant]="data.danger ? 'danger' : 'primary'"
          [loading]="action.busy()"
        >
          {{ data.confirmLabel }}
        </button>
      </ng-container>
    </glass-modal>
  `,
  styles: `
    .presets {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s-2);
      margin-bottom: var(--s-3);
    }
    .chip {
      min-height: 40px;
      padding: 0 14px;
      border: 1px solid var(--field-border);
      border-radius: var(--r-pill);
      background: var(--glass-fill-nested);
      color: var(--text-2);
      font: inherit;
      font-size: var(--fs-sm);
      font-weight: 600;
      cursor: pointer;
    }
    .chip[aria-pressed='true'] {
      border-color: var(--accent);
      background: var(--glass-fill-strong);
      color: var(--text-1);
    }
    .form-error {
      margin-top: var(--s-3);
    }
  `,
})
export class ReasonDialog {
  protected readonly data = inject<ReasonDialogData>(DIALOG_DATA);
  protected readonly ref = inject(DialogRef);
  private readonly toast = inject(ToastService);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  protected readonly action = useAction();
  protected readonly form = new FormGroup({
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(300)],
    }),
  });
  protected readonly reason = this.form.controls.reason;
  private readonly reasonValue = toSignal(this.reason.valueChanges, {
    initialValue: this.reason.value,
  });
  private readonly otherPicked = signal(false);
  protected readonly isOther = computed(
    () => this.otherPicked() && !this.data.presets?.includes(this.reasonValue()),
  );

  protected pick(preset: string): void {
    this.otherPicked.set(!preset);
    this.reason.setValue(preset);
    if (!preset) this.host.nativeElement.querySelector<HTMLElement>('textarea')?.focus();
  }

  async submit(): Promise<void> {
    this.reason.setValue(this.reason.value.trim());
    this.reason.markAsTouched();
    if (this.reason.invalid) return;
    const work = this.data.submit(this.reason.value);
    const res = await this.action.run(() => work, {
      form: this.form,
      messages: this.data.messages,
    });
    if (res !== undefined) {
      this.ref.close(res);
    } else if (this.data.staleStatuses?.includes(this.action.status() ?? -1)) {
      this.toast.show(this.action.error() ?? 'This changed in the meantime.', 'warning');
      this.ref.close(null);
    }
  }
}

// ---------------------------------------------------------------------------------------------

/** POST /intake-requests/{id}/receive: the phone physically arrived (creates the Device). */
@Component({
  selector: 'receive-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, GlassModal, GlassInput, GlassSelect, GlassButton],
  template: `
    <glass-modal
      heading="Receive at hub"
      [description]="data.referenceCode + ' · ' + data.brand + (data.model ? ' ' + data.model : '')"
      (closed)="ref.close()"
    >
      <form id="receive-form" [formGroup]="form" (ngSubmit)="submit()" class="form-grid">
        <glass-select
          class="full"
          label="Received at"
          formControlName="dropOffPointId"
          [options]="points()"
          placeholder="Choose a hub or kiosk"
        />
        <glass-input
          class="full"
          label="IMEI"
          formControlName="imei"
          inputmode="numeric"
          [optional]="true"
          hint="Dial *#06# on the phone. 15 digits."
          [maxlength]="20"
        />
        <glass-input
          label="Brand"
          formControlName="brand"
          [optional]="true"
          [hint]="'Seller said: ' + data.brand"
        />
        <glass-input label="Model" formControlName="model" [optional]="true" />
        <glass-select
          class="full"
          label="Assessed condition"
          formControlName="assessedCondition"
          [options]="conditions"
          [hint]="'Seller said: ' + sellerSaid"
        />
        @if (action.error(); as e) {
          <p class="form-error full" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container modal-footer>
        <button glass-button variant="ghost" type="button" (click)="ref.close()">Cancel</button>
        <button
          glass-button
          variant="primary"
          type="submit"
          form="receive-form"
          [loading]="action.busy()"
        >
          Receive & create device
        </button>
      </ng-container>
    </glass-modal>
  `,
})
export class ReceiveDialog {
  protected readonly data = inject<IntakeRequest>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<Device>>(DialogRef);
  private readonly intake = inject(IntakeApi);
  private readonly dropOffs = inject(DropOffApi);
  protected readonly action = useAction();
  protected readonly sellerSaid = conditionText(
    this.data.reportedCondition,
    this.data.conditionDetails,
  );
  protected readonly conditions = withAll(
    options(DEVICE_CONDITIONS, DEVICE_CONDITION_LABELS),
    "Keep seller's value",
  );

  private readonly pointsRes = rxResource({ stream: () => this.dropOffs.list() });
  protected readonly points = computed<SelectOption[]>(() =>
    (this.pointsRes.value() ?? []).map((p) => ({ value: p.id, label: p.name })),
  );

  protected readonly form = new FormGroup({
    dropOffPointId: new FormControl(this.data.dropOffPointId ?? '', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    imei: new FormControl('', { nonNullable: true, validators: [imeiValidator] }),
    brand: new FormControl('', { nonNullable: true }),
    model: new FormControl(this.data.model ?? '', { nonNullable: true }),
    assessedCondition: new FormControl<DeviceCondition | ''>('', { nonNullable: true }),
  });

  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const device = await this.action.run(
      this.intake.receive(this.data.id, {
        dropOffPointId: v.dropOffPointId,
        imei: v.imei.replace(/[\s-]/g, '') || null,
        brand: v.brand.trim() || null,
        model: v.model.trim() || null,
        assessedCondition: v.assessedCondition || null,
      }),
      {
        form: this.form,
        success: 'Phone received. Device created.',
        messages: {
          duplicate_imei:
            'Another active device already has this IMEI. Check for a duplicate or a stolen phone.',
        },
      },
    );
    if (device) this.ref.close(device);
  }
}

// ---------------------------------------------------------------------------------------------

/**
 * POST /devices/{id}/purchase (§8.8). The seller names their own price (`device.askingPriceSle`);
 * the dialog starts from it and staff can change it, which is sent as `agreedPriceSle`. Only when
 * the seller gave no price does it fall back to the pricing matrix. Sellers are paid by mobile money
 * through Monime only (no cash): the payout comes out of the Monime financial account, whose live
 * balance is shown alongside and is what the API checks the price against.
 */
@Component({
  selector: 'purchase-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, GlassModal, GlassInput, GlassSelect, GlassButton],
  template: `
    <glass-modal
      heading="Buy this phone"
      [description]="data.trackingId + ' · ' + data.brand + (data.model ? ' ' + data.model : '')"
      (closed)="ref.close()"
    >
      <div class="summary">
        <div>
          @if (asking !== null) {
            <span class="k">Seller asks</span>
            <strong class="num">{{ money(asking) }}</strong>
            <span class="s">{{ conditionLabel }} · their own price</span>
          } @else {
            <span class="k">Matrix price</span>
            <strong class="num">{{ quoteText() }}</strong>
            <span class="s">{{ conditionLabel }} · the seller gave no price</span>
          }
        </div>
        <div>
          <span class="k">Monime balance</span>
          <strong class="num">{{ balanceText() }}</strong>
          @if (after() !== null) {
            <span class="s" [class.neg]="after()! < 0">After purchase: {{ afterText() }}</span>
          }
        </div>
      </div>
      @if (chatPrice() !== null) {
        <p class="banner ok" role="status">
          Price agreed in chat with the seller: {{ money(chatPrice()) }}. It is paid automatically;
          leave the amount as it is.
        </p>
      }
      @if (balanceError(); as err) {
        <p class="banner warn" role="status">Monime balance unavailable: {{ err }}</p>
      }
      <form id="purchase-form" [formGroup]="form" (ngSubmit)="submit()" class="form-grid">
        <glass-select label="Payout method" formControlName="payoutMethod" [options]="methods" />
        <glass-input
          label="Price to pay (SLE)"
          type="number"
          inputmode="decimal"
          formControlName="agreedPriceSle"
          [required]="asking === null && quote.value()?.priceSle === null"
          [hint]="priceHint()"
          [min]="0.01"
          step="0.01"
        />
        @if (paymentsOff()) {
          <p class="banner warn full" role="status">
            Monime is switched off on the API, so sellers can't be paid and purchases are
            unavailable.
          </p>
        } @else if (!monimePays()) {
          <p class="banner warn full" role="status">
            Monime has no provider set up for {{ methodLabel() }}. Choose another payout method.
          </p>
        } @else {
          <p class="banner info full">
            Monime sends the money to the seller's {{ methodLabel() }} wallet as soon as you buy.
            The payout settles itself when Monime confirms it.
          </p>
        }
        @if (action.error(); as e) {
          <p class="form-error full" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container modal-footer>
        <button glass-button variant="ghost" type="button" (click)="ref.close()">Cancel</button>
        <button
          glass-button
          variant="primary"
          type="submit"
          form="purchase-form"
          [loading]="action.busy()"
          [disabled]="paymentsOff() || !monimePays()"
        >
          Buy for {{ priceText() }}
        </button>
      </ng-container>
    </glass-modal>
  `,
  styles: `
    .summary {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--s-3);
      margin-bottom: var(--s-4);
    }
    .summary > div {
      display: grid;
      gap: 2px;
      padding: var(--s-3);
      border-radius: var(--r-md);
      background: var(--glass-fill-nested);
    }
    .k {
      font-size: var(--fs-xs);
      color: var(--text-3);
      font-weight: 600;
    }
    strong {
      font-size: var(--fs-xl);
    }
    .s {
      font-size: var(--fs-xs);
      color: var(--text-2);
    }
  `,
})
export class PurchaseDialog {
  protected readonly data = inject<Device>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<Purchase>>(DialogRef);
  private readonly devices = inject(DevicesApi);
  private readonly pricing = inject(PricingApi);
  private readonly funds = inject(FundsApi);
  private readonly payments = inject(PaymentsApi);
  private readonly features = inject(FeatureService);
  private readonly negotiations = inject(NegotiationsApi);
  protected readonly action = useAction();
  protected readonly conditionLabel = conditionText(
    this.data.condition,
    this.data.conditionDetails,
  );
  protected readonly methods = options(PAYOUT_METHODS, PAYOUT_METHOD_LABELS);

  /** The seller's own price from their sell request; `null` if they gave none. */
  protected readonly asking = this.data.askingPriceSle ?? null;
  /** The pricing matrix is only the fallback for a seller who gave no price. */
  protected readonly quote = rxResource({
    params: () => (this.asking === null ? this.data : undefined),
    stream: ({ params: d }) => this.pricing.quote(d.brand, d.condition),
  });
  /** The balance preview needs FUNDS_VIEW; without it the dialog just omits the balance. */
  private readonly fundsRes = rxResource({
    params: () => this.features.has(F.FUNDS_VIEW) || undefined,
    stream: () => this.funds.overview({ pageSize: 1 }),
  });

  protected readonly form = new FormGroup({
    payoutMethod: new FormControl<PayoutMethod>('OrangeMoney', { nonNullable: true }),
    // Prefilled with the seller's asking price (§8.8); a changed value is sent as agreedPriceSle.
    agreedPriceSle: new FormControl(this.asking === null ? '' : String(this.asking), {
      nonNullable: true,
      validators: [Validators.min(0.01), Validators.max(99999.99)],
    }),
  });
  private readonly agreed = toSignal(this.form.controls.agreedPriceSle.valueChanges, {
    initialValue: this.form.controls.agreedPriceSle.value,
  });
  /**
   * A price agreed in the negotiation chat (NEGOTIATION_CHAT_FRONTEND §1): the API pays it
   * automatically when no agreedPriceSle is sent. Matched by the device's intake reference.
   */
  private readonly chatDeal = rxResource({
    params: () =>
      this.features.has(F.NEGOTIATIONS_MANAGE) && this.data.intakeReference
        ? this.data.intakeReference
        : undefined,
    stream: ({ params: ref }) =>
      this.negotiations
        .hub({ subjectType: 'Intake', status: 'Agreed', hubOnly: true, pageSize: 100 })
        .pipe(
          map((p) => p.items.find((n) => n.subject.code === ref)?.agreedPriceSle ?? null),
          catchError(() => of(null)),
        ),
  });
  protected readonly chatPrice = computed(() => this.chatDeal.value() ?? null);
  /** What the API pays when no agreed price is sent: the chat price, the asking price, else the matrix. */
  private readonly basePrice = computed(
    () => this.chatPrice() ?? this.asking ?? this.quote.value()?.priceSle ?? null,
  );

  constructor() {
    // A chat-agreed price replaces the prefill, unless staff already typed one.
    effect(() => {
      const deal = this.chatPrice();
      if (deal === null) return;
      untracked(() => {
        const c = this.form.controls.agreedPriceSle;
        if (!c.dirty) c.setValue(String(deal));
      });
    });
    // No asking price: prefill from the matrix once it loads, unless staff already typed a price.
    effect(() => {
      const matrix = this.quote.value()?.priceSle;
      if (this.asking !== null || matrix === null || matrix === undefined) return;
      untracked(() => {
        const c = this.form.controls.agreedPriceSle;
        if (!c.dirty && c.value === '') c.setValue(String(matrix));
      });
    });
  }
  private readonly method = toSignal(this.form.controls.payoutMethod.valueChanges, {
    initialValue: this.form.controls.payoutMethod.value,
  });
  /** Monime pays mobile-money payouts automatically when the API has it switched on. */
  private readonly paymentsConfig = rxResource({
    stream: () => this.payments.config().pipe(catchError(() => of(null))),
  });
  protected readonly monimePays = computed(
    () => !!this.paymentsConfig.value()?.payoutMethods.includes(this.method()),
  );
  /** Config read and Monime off: purchases are refused (409 `payments_disabled`). */
  protected readonly paymentsOff = computed(() => this.paymentsConfig.value()?.enabled === false);
  protected readonly methodLabel = computed(() => PAYOUT_METHOD_LABELS[this.method()]);

  /** The API checks purchases against Monime's live balance (less payouts not yet sent). */
  private readonly balance = computed(() => this.fundsRes.value()?.account.balanceSle ?? null);
  protected readonly balanceError = computed(() => {
    const a = this.fundsRes.value()?.account;
    return a && a.balanceSle === null ? (a.error ?? 'unknown error') : null;
  });
  private readonly price = computed(() => {
    const a = Number(this.agreed());
    return this.agreed() !== '' && a > 0 ? a : this.basePrice();
  });
  protected readonly priceHint = computed(() => {
    const deal = this.chatPrice();
    if (deal !== null) return `Agreed in chat: ${formatSle(deal)}.`;
    if (this.asking !== null) {
      return `Seller asks ${formatSle(this.asking)}. Change it only if you agreed a different price.`;
    }
    if (this.quote.isLoading()) return 'Loading the matrix price…';
    return this.quote.value()?.priceSle === null
      ? 'The seller gave no price and the matrix has none: enter the agreed price.'
      : 'Matrix price: the seller gave no price.';
  });
  protected readonly after = computed(() => {
    const b = this.balance();
    const p = this.price();
    return b === null || p === null ? null : b - p;
  });
  protected readonly quoteText = computed(() =>
    this.quote.isLoading()
      ? '…'
      : this.quote.value()?.priceSle === null
        ? 'No price'
        : formatSle(this.quote.value()?.priceSle),
  );
  protected readonly balanceText = computed(() =>
    this.fundsRes.isLoading() ? '…' : formatSle(this.balance()),
  );
  protected readonly afterText = computed(() => formatSle(this.after()));
  protected readonly priceText = computed(() =>
    this.price() === null ? 'agreed price' : formatSle(this.price()),
  );
  protected money(v: number | null): string {
    return formatSle(v);
  }

  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const typed = v.agreedPriceSle === '' ? null : Number(v.agreedPriceSle);
    // Same as the seller's asking price (or the matrix fallback) → let the API apply it itself.
    const agreedPriceSle = typed === null || typed === this.basePrice() ? null : typed;
    const purchase = await this.action.run(
      this.devices.purchase(this.data.id, {
        payoutMethod: v.payoutMethod,
        agreedPriceSle,
      }),
      {
        form: this.form,
        success: 'Phone purchased. Monime is paying the seller; they also get an SMS.',
        messages: {
          already_purchased: 'This device was already bought. Refresh the page.',
          no_price:
            'The seller gave no price and the matrix has none for this brand and condition. Enter the agreed price.',
          insufficient_funds: `The Monime balance is too low (${formatSle(this.balance())}). Deposit money into the Monime account first.`,
          payments_disabled: 'Monime is switched off on the API, so sellers cannot be paid.',
          payout_method_unavailable: `Monime has no provider set up for ${this.methodLabel()}.`,
        },
      },
    );
    if (purchase) this.ref.close(purchase);
  }
}

// ---------------------------------------------------------------------------------------------

/**
 * PUT /devices/{id}/purchase/payout. Monime settles mobile-money payouts itself (webhook), so for
 * those staff can only retry a failed one (Failed → Pending), which sends it out through Monime
 * again. Older cash purchases are still recorded by hand: reference required when Paid; Paid is final.
 */
@Component({
  selector: 'payout-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, GlassModal, GlassInput, GlassSelect, GlassButton],
  template: `
    <glass-modal
      [heading]="byMonime ? 'Retry payout' : 'Record payout'"
      [description]="data.trackingId + ' · ' + paid()"
      (closed)="ref.close()"
    >
      <form id="payout-form" [formGroup]="form" (ngSubmit)="submit()" class="form-grid">
        @if (byMonime) {
          <p class="banner info full">
            Monime sends {{ amount() }} to the seller's {{ methodLabel }} wallet again. The price is
            held from the Monime balance until Monime confirms the payout.
          </p>
        } @else {
          <glass-select label="Result" formControlName="status" [options]="statuses" />
          <glass-input
            label="Payout reference"
            formControlName="payoutReference"
            [maxlength]="100"
            placeholder="OM-TXN-445566"
            hint="Required when paid."
          />
          <p class="banner info full">
            @if (form.controls.status.value === 'Failed') {
              The {{ amount() }} held for this payout goes back to the account. You can retry later.
            } @else if (data.purchase?.payoutStatus === 'Failed') {
              {{ amount() }} is taken from the account again.
            } @else {
              An older cash purchase. Once marked Paid, the payout can't be changed.
            }
          </p>
        }
        @if (action.error(); as e) {
          <p class="form-error full" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container modal-footer>
        <button glass-button variant="ghost" type="button" (click)="ref.close()">Cancel</button>
        <button
          glass-button
          variant="primary"
          type="submit"
          form="payout-form"
          [loading]="action.busy()"
        >
          {{ byMonime ? 'Retry through Monime' : 'Save' }}
        </button>
      </ng-container>
    </glass-modal>
  `,
})
export class PayoutDialog {
  protected readonly data = inject<Device>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<Purchase>>(DialogRef);
  private readonly devices = inject(DevicesApi);
  protected readonly action = useAction();
  /** Everything but older cash purchases is paid, and settled, by Monime. */
  protected readonly byMonime = this.data.purchase?.payoutMethod !== 'Cash';
  protected readonly methodLabel = this.data.purchase
    ? PAYOUT_METHOD_LABELS[this.data.purchase.payoutMethod]
    : '—';
  /** After a Failed payout the money is back in the account: retry holds it again or pays it. */
  protected readonly statuses: SelectOption<PayoutStatus>[] =
    this.data.purchase?.payoutStatus === 'Failed'
      ? [
          { value: 'Pending', label: 'Retry: hold again (Pending)' },
          { value: 'Paid', label: 'Paid' },
        ]
      : [
          { value: 'Paid', label: 'Paid' },
          { value: 'Failed', label: 'Failed' },
        ];
  protected readonly paid = signal(
    `${formatSle(this.data.purchase?.paidPriceSle)} by ${this.methodLabel}`,
  );

  protected readonly amount = signal(formatSle(this.data.purchase?.paidPriceSle));
  protected readonly form = new FormGroup({
    status: new FormControl<PayoutStatus>(
      this.byMonime || this.data.purchase?.payoutStatus === 'Failed' ? 'Pending' : 'Paid',
      { nonNullable: true },
    ),
    payoutReference: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(100)],
    }),
  });

  async submit(): Promise<void> {
    const v = this.form.getRawValue();
    if (!this.byMonime && v.status === 'Paid' && !v.payoutReference.trim()) {
      this.form.controls.payoutReference.setErrors({ required: true });
      this.form.controls.payoutReference.markAsTouched();
      return;
    }
    const res = await this.action.run(
      this.devices.updatePayout(this.data.id, {
        status: this.byMonime ? 'Pending' : v.status,
        payoutReference: this.byMonime ? null : v.payoutReference.trim() || null,
      }),
      {
        form: this.form,
        success: this.byMonime
          ? 'Payout sent to Monime again.'
          : v.status === 'Failed'
            ? `Payout failed: ${this.amount()} returned to the account.`
            : 'Payout recorded.',
        messages: {
          payout_completed: 'This payout is already marked Paid.',
          payout_in_progress: 'Monime is still sending this payout; its result will update it.',
          payout_managed_by_monime:
            'Monime settles mobile-money payouts. You can only retry a failed one.',
          payments_disabled: 'Monime is switched off on the API, so the seller cannot be paid.',
          payout_method_unavailable: `Monime has no provider set up for ${this.methodLabel}.`,
          insufficient_funds:
            'The Monime balance is too low to pay this out again. Deposit money into the Monime account first.',
        },
      },
    );
    if (res) this.ref.close(res);
  }
}
