import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, Injectable, inject } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router } from '@angular/router';
import { Observable, firstValueFrom } from 'rxjs';
import { isApiError } from '../../core/api/api-error';
import type {
  Negotiation,
  NegotiationSubjectType,
  StartNegotiationRequest,
} from '../../core/api/negotiation.types';
import { NegotiationsApi } from '../../core/api/negotiations.api';
import { useAction } from '../../core/state/action';
import { GlassButton, GlassInput, GlassModal, ModalService, ToastService } from '../../shared/ui';
import {
  INTAKE_PRICE_MAX,
  NEGOTIATION_ERRORS,
  REASON_MAX,
  TEXT_MAX,
  chatMoney,
} from './negotiation-utils';

function maxIntakePrice(c: AbstractControl): ValidationErrors | null {
  return Number(c.value) > INTAKE_PRICE_MAX ? { max: true } : null;
}

/** Two decimals at most, > 0. */
function priceValidator(c: AbstractControl): ValidationErrors | null {
  const v = String(c.value ?? '').trim();
  if (!v) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(v) || Number(v) <= 0) {
    return { price: 'Enter an amount in SLE, with at most 2 decimals.' };
  }
  return null;
}

export interface OfferSheetData {
  title: string;
  /** "Listed at SLE 1,000" context. */
  startingPriceSle: number | null;
  /** Selling to the Hub: offers above SLE 100,000 are refused. */
  intake: boolean;
  /** For a new chat: also allow an opening message. */
  withMessage?: boolean;
  confirmLabel?: string;
  submit: (priceSle: number, note: string) => Observable<unknown> | Promise<unknown>;
}

/** §5 offer sheet: SLE amount (2 decimals), optional note, starting price as a reference. */
@Component({
  selector: 'offer-sheet',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, GlassModal, GlassInput, GlassButton],
  template: `
    <glass-modal
      [heading]="data.title"
      [description]="
        data.startingPriceSle !== null
          ? (data.intake ? 'Asking price ' : 'Listed at ') + money(data.startingPriceSle)
          : undefined
      "
      (closed)="ref.close()"
    >
      <form id="offer-form" [formGroup]="form" (ngSubmit)="submit()" class="stack" novalidate>
        <glass-input
          label="Your offer (SLE)"
          type="text"
          inputmode="decimal"
          formControlName="price"
          placeholder="800"
          [required]="true"
          [messages]="{ max: 'Offers to the Hub can be up to SLE 100,000.' }"
        />
        <glass-input
          [label]="data.withMessage ? 'Message' : 'Note'"
          formControlName="note"
          [rows]="2"
          [maxlength]="data.withMessage ? textMax : 300"
          [optional]="true"
          [placeholder]="data.withMessage ? 'Would you take 800?' : 'The battery is weak'"
        />
        @if (action.error(); as e) {
          <p class="form-error" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container modal-footer>
        <button glass-button variant="ghost" type="button" (click)="ref.close()">Cancel</button>
        <button
          glass-button
          variant="primary"
          type="submit"
          form="offer-form"
          [loading]="action.busy()"
        >
          {{ data.confirmLabel ?? 'Send offer' }}
        </button>
      </ng-container>
    </glass-modal>
  `,
  styles: `
    .stack {
      --stack-gap: var(--s-4);
    }
  `,
})
export class OfferSheet {
  protected readonly data = inject<OfferSheetData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<unknown>>(DialogRef);
  protected readonly action = useAction();
  protected readonly textMax = TEXT_MAX;
  protected readonly form = new FormGroup({
    price: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        priceValidator,
        ...(this.data.intake ? [maxIntakePrice] : []),
      ],
    }),
    note: new FormControl('', { nonNullable: true }),
  });

  protected money(v: number): string {
    return chatMoney(v);
  }

  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const res = await this.action.run(() => this.data.submit(Number(v.price), v.note.trim()), {
      messages: NEGOTIATION_ERRORS,
    });
    if (res !== undefined) this.ref.close(res);
  }
}

/** "End negotiation": confirmation with an optional reason (≤ 300). */
@Component({
  selector: 'end-negotiation-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, GlassModal, GlassInput, GlassButton],
  template: `
    <glass-modal
      heading="End this negotiation?"
      description="Neither side can send messages or offers afterwards. You can start again later."
      (closed)="ref.close()"
    >
      <form id="end-form" [formGroup]="form" (ngSubmit)="submit()">
        <glass-input
          label="Reason"
          formControlName="reason"
          [rows]="2"
          [maxlength]="reasonMax"
          [optional]="true"
          placeholder="Found one elsewhere"
        />
        @if (action.error(); as e) {
          <p class="form-error" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container modal-footer>
        <button glass-button variant="ghost" type="button" (click)="ref.close()">
          Keep talking
        </button>
        <button
          glass-button
          variant="danger"
          type="submit"
          form="end-form"
          [loading]="action.busy()"
        >
          End negotiation
        </button>
      </ng-container>
    </glass-modal>
  `,
})
export class EndNegotiationDialog {
  protected readonly data = inject<{ id: string }>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<Negotiation>>(DialogRef);
  private readonly api = inject(NegotiationsApi);
  protected readonly action = useAction();
  protected readonly reasonMax = REASON_MAX;
  protected readonly form = new FormGroup({
    reason: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(REASON_MAX)],
    }),
  });
  async submit(): Promise<void> {
    const res = await this.action.run(
      this.api.close(this.data.id, this.form.getRawValue().reason.trim()),
      {
        messages: NEGOTIATION_ERRORS,
      },
    );
    if (res) this.ref.close(res);
  }
}

export interface StartTarget {
  subjectType: NegotiationSubjectType;
  /** Listing id or intake request id. */
  id: string;
  title: string;
  startingPriceSle: number | null;
}

/**
 * Entry points (§5.1): open (or reopen) the chat on an item and go to it. A double-tapped start
 * (409 `duplicate`) finds the existing thread instead.
 */
@Injectable({ providedIn: 'root' })
export class NegotiationStarter {
  private readonly api = inject(NegotiationsApi);
  private readonly modal = inject(ModalService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  /** "Chat with seller" / "Negotiate price": opens the thread without an offer. */
  async open(t: StartTarget, basePath = '/chats'): Promise<boolean> {
    try {
      const n = await this.startOrFind(t, {}, basePath.startsWith('/ops'));
      await this.router.navigate([basePath, n.id]);
      return true;
    } catch (e) {
      this.toast.show(this.message(e), 'warning');
      return false;
    }
  }

  /** "Make an offer": the offer sheet first, then the thread opens with that offer. */
  offer(t: StartTarget, basePath = '/chats'): void {
    const data: OfferSheetData = {
      title: `Make an offer · ${t.title}`,
      startingPriceSle: t.startingPriceSle,
      intake: t.subjectType === 'Intake',
      withMessage: true,
      submit: (priceSle, note) =>
        this.startOrFind(t, { offerPriceSle: priceSle, message: note || undefined }),
    };
    this.modal
      .open<Negotiation>(OfferSheet, data, 'glass-modal-title', 'narrow')
      .closed.subscribe((n) => n && void this.router.navigate([basePath, n.id]));
  }

  private async startOrFind(
    t: StartTarget,
    extra: Pick<StartNegotiationRequest, 'message' | 'offerPriceSle'>,
    staff = false,
  ): Promise<Negotiation> {
    const body: StartNegotiationRequest = {
      subjectType: t.subjectType,
      ...(t.subjectType === 'Listing' ? { listingId: t.id } : { intakeRequestId: t.id }),
      ...extra,
    };
    try {
      return await firstValueFrom(this.api.start(body));
    } catch (e) {
      if (isApiError(e) && e.code === 'duplicate') {
        const q = t.subjectType === 'Listing' ? { listingId: t.id } : { intakeRequestId: t.id };
        const page = await firstValueFrom(
          staff ? this.api.hub({ ...q, pageSize: 1 }) : this.api.mine({ ...q, pageSize: 1 }),
        );
        if (page.items[0]) return page.items[0];
      }
      throw e;
    }
  }

  private message(e: unknown): string {
    if (isApiError(e)) return (e.code && NEGOTIATION_ERRORS[e.code]) || e.message;
    return e instanceof Error ? e.message : 'Could not open the chat.';
  }
}
