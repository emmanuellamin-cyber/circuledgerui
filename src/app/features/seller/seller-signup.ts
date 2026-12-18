import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  IdCard,
  KeyRound,
  LucideAngularModule,
  Mail,
  MapPin,
  Phone,
  Store,
  UserRound,
} from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { isApiError } from '../../core/api/api-error';
import { applyProblemToForm } from '../../core/api/problem-mapping';
import type { Gender } from '../../core/api/types';
import type { VendorPayoutMethod, VendorType } from '../../core/api/vendor.types';
import { VendorsApi } from '../../core/api/vendors.api';
import { AuthService } from '../../core/auth/auth.service';
import {
  VENDOR_ERROR_MESSAGES,
  VENDOR_FIELD_ALIASES,
  VENDOR_PAYOUT_LABELS,
  VENDOR_PAYOUT_METHODS,
  VENDOR_TYPES,
  VENDOR_TYPE_LABELS,
  ninValidator,
  normalizeNin,
  slPhoneValidator,
} from '../../core/enums/vendor-labels';
import { FeatureService } from '../../core/features/feature.service';
import { GlassButton, GlassCard, GlassInput, GlassSelect, SelectOption } from '../../shared/ui';
import { strongPassword } from '../auth/register';

const GENDERS: SelectOption<Gender>[] = [
  { value: 'Unspecified', label: 'Prefer not to say' },
  { value: 'Female', label: 'Female' },
  { value: 'Male', label: 'Male' },
  { value: 'Other', label: 'Other' },
];

const TYPE_HINTS: Record<VendorType, string> = {
  Technician: 'I repair phones and sell phones or parts.',
  PhoneOwner: 'I have a phone or parts of my own to sell.',
};

/**
 * V2 seller sign-up (`mode = 'register'`, signed out: POST /vendors/register signs the user in)
 * and V3 become a seller (`mode = 'apply'`, a signed-in buyer: POST /vendors/apply).
 * Both share the auth rate limit, so the button stays disabled while a request is in flight.
 */
@Component({
  selector: 'seller-signup',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    GlassCard,
    GlassInput,
    GlassSelect,
    GlassButton,
  ],
  template: `
    <section class="wrap container">
      <glass-card variant="strong" padding="lg" class="card">
        <div class="head">
          <p class="eyebrow">Sell on CircuLedger</p>
          <h1>{{ isApply() ? 'Become a seller' : 'Create a seller account' }}</h1>
          <p class="muted">
            The Hub checks your ID before you can list. It's free to join; we keep a 1% fee when you
            sell.
          </p>
        </div>

        <form [formGroup]="form" (ngSubmit)="submit()" class="stack" novalidate>
          @if (!isApply()) {
            <fieldset class="group">
              <legend>Your account</legend>
              <glass-input
                label="Full name"
                formControlName="fullName"
                autocomplete="name"
                [icon]="i.UserRound"
                [maxlength]="150"
                [required]="true"
              />
              <glass-input
                label="Email"
                type="email"
                formControlName="email"
                autocomplete="email"
                [icon]="i.Mail"
                [maxlength]="256"
                [required]="true"
              />
              <glass-input
                label="Password"
                type="password"
                formControlName="password"
                autocomplete="new-password"
                hint="At least 10 characters with upper-case, lower-case and a digit."
                [icon]="i.KeyRound"
                [maxlength]="128"
                [required]="true"
              />
              <glass-select
                label="Gender"
                formControlName="gender"
                [options]="genders"
                hint="Optional."
              />
            </fieldset>
          }

          <fieldset class="group">
            <legend>Your shop</legend>
            <div class="radios" role="radiogroup" aria-label="Selling as">
              <p class="label">Selling as</p>
              @for (t of types; track t) {
                <label class="radio" [class.on]="vendorType() === t">
                  <input type="radio" formControlName="vendorType" [value]="t" />
                  <span>
                    <strong>{{ typeLabels[t] }}</strong>
                    <span class="subtle small">{{ typeHints[t] }}</span>
                  </span>
                </label>
              }
            </div>
            <glass-input
              label="Shop or trading name"
              formControlName="displayName"
              [icon]="i.Store"
              [maxlength]="100"
              [optional]="true"
              hint="Buyers see this. Your full name is used if you leave it blank."
            />
            <glass-input
              label="Location or town"
              formControlName="location"
              [icon]="i.MapPin"
              [maxlength]="100"
              [optional]="true"
              placeholder="Bo"
            />
          </fieldset>

          <fieldset class="group">
            <legend>ID and payout</legend>
            <glass-input
              label="NIN (National Identification Number)"
              formControlName="nin"
              autocomplete="off"
              [icon]="i.IdCard"
              [maxlength]="30"
              [required]="true"
              hint="We use your NIN only to confirm who you are. Buyers never see it."
            />
            <glass-input
              label="Payout phone number"
              type="tel"
              inputmode="tel"
              formControlName="payoutPhone"
              autocomplete="tel"
              placeholder="076 123 456"
              [icon]="i.Phone"
              [required]="true"
              hint="Your earnings are sent here automatically. Make sure the network matches the number."
            />
            <div class="radios" role="radiogroup" aria-label="Payout network">
              <p class="label">Payout network</p>
              <div class="row-radios">
                @for (m of methods; track m) {
                  <label class="radio compact" [class.on]="payoutMethod() === m">
                    <input type="radio" formControlName="payoutMethod" [value]="m" />
                    <strong>{{ methodLabels[m] }}</strong>
                  </label>
                }
              </div>
            </div>
          </fieldset>

          @if (!isApply()) {
            <label class="check">
              <input type="checkbox" formControlName="acceptTerms" />
              <span>
                I agree to the
                <a routerLink="/terms" target="_blank" rel="noopener">terms and conditions</a>.
              </span>
            </label>
            @if (submitted() && form.controls.acceptTerms.invalid) {
              <p class="msg-error" role="alert">Accept the terms and conditions to continue.</p>
            }
          }

          @if (formError(); as e) {
            <p class="form-error" role="alert">
              {{ e }}
              @if (duplicateEmail()) {
                <a routerLink="/login" [queryParams]="{ returnUrl: '/sell-on-circuledger/apply' }"
                  >Log in</a
                >
              }
            </p>
          }
          <button
            glass-button
            variant="primary"
            size="lg"
            type="submit"
            [block]="true"
            [loading]="busy()"
            [disabled]="busy()"
          >
            {{ isApply() ? 'Send my details' : 'Create seller account' }}
          </button>
        </form>

        @if (!isApply()) {
          <p class="foot muted">
            Already have a buyer account?
            <a routerLink="/login" [queryParams]="{ returnUrl: '/sell-on-circuledger/apply' }"
              >Log in</a
            >
            and use "Become a seller".
          </p>
        }
      </glass-card>
    </section>
  `,
  styles: `
    .wrap {
      display: grid;
      justify-items: center;
      padding-block: clamp(24px, 6vw, 72px);
    }
    .card {
      width: 100%;
      max-width: 560px;
    }
    .head {
      display: grid;
      gap: var(--s-2);
      margin-bottom: var(--s-5);
    }
    .head p.muted {
      font-size: var(--fs-sm);
    }
    .stack {
      --stack-gap: var(--s-5);
    }
    .group {
      display: grid;
      gap: var(--s-4);
      margin: 0;
      padding: 0;
      border: 0;
      min-width: 0;
    }
    legend {
      padding: 0;
      margin-bottom: var(--s-3);
      font-size: var(--fs-xs);
      font-weight: 650;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--text-3);
    }
    .label {
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    .radios {
      display: grid;
      gap: var(--s-2);
    }
    .row-radios {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--s-2);
    }
    .radio {
      display: flex;
      gap: var(--s-3);
      align-items: flex-start;
      min-height: 48px;
      padding: var(--s-3);
      border: 1px solid var(--field-border);
      border-radius: var(--r-md);
      background: var(--glass-fill-nested);
      cursor: pointer;
    }
    .radio.compact {
      align-items: center;
    }
    .radio.on {
      border-color: var(--accent);
      background: var(--glass-fill-strong);
    }
    .radio input {
      flex: none;
      width: 18px;
      height: 18px;
      margin-top: 2px;
      accent-color: var(--accent);
    }
    .radio.compact input {
      margin-top: 0;
    }
    .radio span {
      display: grid;
      gap: 2px;
    }
    .radio:has(input:focus-visible) {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    .small {
      font-size: var(--fs-xs);
    }
    .check {
      display: flex;
      align-items: flex-start;
      gap: var(--s-2);
      font-size: var(--fs-sm);
      cursor: pointer;
    }
    .check input {
      flex: none;
      width: 18px;
      height: 18px;
      margin-top: 1px;
      accent-color: var(--accent);
    }
    .msg-error {
      font-size: var(--fs-xs);
      color: var(--danger);
      font-weight: 550;
    }
    .foot {
      margin-top: var(--s-5);
      text-align: center;
      font-size: var(--fs-sm);
    }
  `,
})
export class SellerSignup implements OnInit {
  /** Route data: `register` (signed out) or `apply` (signed-in buyer). */
  readonly mode = input<'register' | 'apply'>('register');

  private readonly vendors = inject(VendorsApi);
  private readonly auth = inject(AuthService);
  private readonly features = inject(FeatureService);
  private readonly router = inject(Router);

  protected readonly i = { IdCard, KeyRound, Mail, MapPin, Phone, Store, UserRound };
  protected readonly genders = GENDERS;
  protected readonly types = VENDOR_TYPES;
  protected readonly typeLabels = VENDOR_TYPE_LABELS;
  protected readonly typeHints = TYPE_HINTS;
  protected readonly methods = VENDOR_PAYOUT_METHODS;
  protected readonly methodLabels = VENDOR_PAYOUT_LABELS;
  protected readonly isApply = computed(() => this.mode() === 'apply');

  protected readonly form = new FormGroup({
    fullName: new FormControl('', { nonNullable: true }),
    email: new FormControl('', { nonNullable: true }),
    password: new FormControl('', { nonNullable: true }),
    gender: new FormControl<Gender>('Unspecified', { nonNullable: true }),
    vendorType: new FormControl<VendorType>('PhoneOwner', { nonNullable: true }),
    displayName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(100)],
    }),
    location: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(100)] }),
    nin: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, ninValidator],
    }),
    payoutPhone: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, slPhoneValidator],
    }),
    payoutMethod: new FormControl<VendorPayoutMethod>('OrangeMoney', { nonNullable: true }),
    acceptTerms: new FormControl(false, { nonNullable: true }),
  });
  protected readonly vendorType = toSignal(this.form.controls.vendorType.valueChanges, {
    initialValue: this.form.controls.vendorType.value,
  });
  protected readonly payoutMethod = toSignal(this.form.controls.payoutMethod.valueChanges, {
    initialValue: this.form.controls.payoutMethod.value,
  });
  protected readonly busy = signal(false);
  protected readonly submitted = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly duplicateEmail = signal(false);

  ngOnInit(): void {
    // Account fields only matter when signing up signed out.
    {
      if (this.isApply()) return;
      const c = this.form.controls;
      c.fullName.setValidators([Validators.required, Validators.maxLength(150)]);
      c.email.setValidators([Validators.required, Validators.email, Validators.maxLength(256)]);
      c.password.setValidators([Validators.required, Validators.maxLength(128), strongPassword]);
      c.acceptTerms.setValidators([Validators.requiredTrue]);
      for (const k of ['fullName', 'email', 'password', 'acceptTerms'] as const) {
        c[k].updateValueAndValidity({ emitEvent: false });
      }
    }
  }

  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    this.submitted.set(true);
    if (this.form.invalid || this.busy()) return;
    const v = this.form.getRawValue();
    const shop = {
      vendorType: v.vendorType,
      nin: normalizeNin(v.nin),
      payoutPhone: v.payoutPhone.trim(),
      payoutMethod: v.payoutMethod,
      displayName: v.displayName.trim() || undefined,
      location: v.location.trim() || undefined,
    };
    this.busy.set(true);
    this.formError.set(null);
    this.duplicateEmail.set(false);
    try {
      if (this.isApply()) {
        await firstValueFrom(this.vendors.apply(shop));
        // The vendor features unlock at once: refetch, no need to sign in again.
        await this.features.refresh();
      } else {
        const res = await firstValueFrom(
          this.vendors.register({
            ...shop,
            email: v.email.trim(),
            password: v.password,
            fullName: v.fullName.trim(),
            gender: v.gender,
          }),
        );
        this.auth.setSession(res);
        await this.features.ensureLoaded();
      }
      await this.router.navigateByUrl('/seller');
    } catch (e) {
      this.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  private fail(e: unknown): void {
    if (!isApiError(e)) {
      this.formError.set(e instanceof Error ? e.message : 'Could not send your details.');
      return;
    }
    if (e.code === 'already_vendor') {
      void this.features.refresh().then(() => this.router.navigateByUrl('/seller'));
      return;
    }
    if (e.code === 'nin_in_use') {
      const nin = this.form.controls.nin;
      nin.setErrors({ server: VENDOR_ERROR_MESSAGES['nin_in_use'] });
      nin.markAsTouched();
      this.formError.set(VENDOR_ERROR_MESSAGES['nin_in_use']);
      return;
    }
    if (e.status === 400) {
      if (e.fieldErrors['DuplicateEmail'] || e.fieldErrors['DuplicateUserName']) {
        this.duplicateEmail.set(true);
        this.formError.set(
          "An account with this email already exists. Log in and use 'Become a seller'.",
        );
        return;
      }
      const general = applyProblemToForm(this.form, e, VENDOR_FIELD_ALIASES);
      this.formError.set(general.length ? general.join(' ') : 'Check the highlighted fields.');
      return;
    }
    this.formError.set((e.code && VENDOR_ERROR_MESSAGES[e.code]) || e.message);
  }
}
