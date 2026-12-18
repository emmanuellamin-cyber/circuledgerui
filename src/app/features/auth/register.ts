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
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  KeyRound,
  LucideAngularModule,
  Mail,
  Phone,
  ShoppingBag,
  Smartphone,
  UserRound,
} from 'lucide-angular';
import { isApiError } from '../../core/api/api-error';
import { applyProblemToForm } from '../../core/api/problem-mapping';
import type { Gender } from '../../core/api/types';
import { AuthService } from '../../core/auth/auth.service';
import { safeReturnUrl } from '../../core/auth/roles';
import { FeatureService } from '../../core/features/feature.service';
import {
  BrandMark,
  GlassButton,
  GlassCard,
  GlassInput,
  GlassSelect,
  GlassTab,
  GlassTabs,
  SelectOption,
} from '../../shared/ui';

type AccountType = 'Buyer' | 'Citizen';

/** §8.1: ≥ 10 chars with upper-case, lower-case and a digit. */
export function strongPassword(c: AbstractControl<string>): ValidationErrors | null {
  const v = c.value ?? '';
  if (!v) return null;
  const missing: string[] = [];
  if (v.length < 10) missing.push('at least 10 characters');
  if (!/[A-Z]/.test(v)) missing.push('an upper-case letter');
  if (!/[a-z]/.test(v)) missing.push('a lower-case letter');
  if (!/\d/.test(v)) missing.push('a digit');
  return missing.length ? { password: `Password needs ${missing.join(', ')}.` } : null;
}

const GENDERS: SelectOption<Gender>[] = [
  { value: 'Unspecified', label: 'Prefer not to say' },
  { value: 'Female', label: 'Female' },
  { value: 'Male', label: 'Male' },
  { value: 'Other', label: 'Other' },
];

@Component({
  selector: 'register-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    GlassCard,
    GlassInput,
    GlassSelect,
    GlassButton,
    GlassTabs,
    BrandMark,
  ],
  template: `
    <section class="wrap container">
      <glass-card variant="strong" padding="lg" class="card" [lens]="true">
        <div class="head">
          <brand-mark [wordmark]="false" [size]="44" />
          <h1>Create an account</h1>
          <p class="muted">Staff accounts are created by a Hub administrator.</p>
        </div>

        <form [formGroup]="form" (ngSubmit)="submit()" class="stack" novalidate>
          <div class="type">
            <p class="label">I want to</p>
            <glass-tabs
              #typeTabs="glassTabs"
              [tabs]="types"
              [selected]="accountType()"
              (selectedChange)="setType($event)"
              ariaLabel="Account type"
            />
            <p
              class="subtle small"
              role="tabpanel"
              [id]="typeTabs.panelId"
              [attr.aria-labelledby]="typeTabs.tabId(accountType())"
            >
              @if (accountType() === 'Buyer') {
                Buy certified refurbished phones and parts, and track my orders.
              } @else {
                Sell phones and follow my requests. Use the number you dial the USSD code from, so
                your earlier requests appear in your account.
              }
            </p>
          </div>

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
            [required]="true"
          />
          @if (accountType() === 'Citizen') {
            <glass-input
              label="Phone number"
              type="tel"
              formControlName="phone"
              autocomplete="tel"
              inputmode="tel"
              placeholder="076 123 456"
              hint="Local (076123456) or international (+23276123456) format."
              [icon]="i.Phone"
              [required]="true"
            />
          }
          <glass-input
            label="Password"
            type="password"
            formControlName="password"
            autocomplete="new-password"
            hint="At least 10 characters with upper-case, lower-case and a digit."
            [icon]="i.KeyRound"
            [required]="true"
          />
          <glass-select
            label="Gender"
            formControlName="gender"
            [options]="genders"
            hint="Helps us report on women's inclusion. Optional."
          />

          <div class="terms">
            <label class="check">
              <input
                type="checkbox"
                formControlName="acceptTerms"
                [attr.aria-invalid]="termsError() ? true : null"
                [attr.aria-describedby]="termsError() ? 'terms-error' : null"
              />
              <span>
                I have read and agree to the
                <a routerLink="/terms" target="_blank" rel="noopener">terms and conditions</a>.
              </span>
            </label>
            @if (termsError()) {
              <p class="msg error" id="terms-error" role="alert">
                You need to accept the terms and conditions to create an account.
              </p>
            }
          </div>

          @if (formError(); as e) {
            <p class="form-error" role="alert">{{ e }}</p>
          }
          <button
            glass-button
            variant="primary"
            size="lg"
            type="submit"
            [block]="true"
            [loading]="loading()"
          >
            Create account
          </button>
        </form>

        <p class="foot muted">
          Already have an account?
          <a routerLink="/login" [queryParams]="returnUrl() ? { returnUrl: returnUrl() } : null"
            >Log in</a
          >
        </p>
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
      max-width: 480px;
    }
    .head {
      display: grid;
      justify-items: center;
      gap: var(--s-2);
      text-align: center;
      margin-bottom: var(--s-5);
    }
    .head p {
      font-size: var(--fs-sm);
    }
    .stack {
      --stack-gap: var(--s-4);
    }
    .type {
      display: grid;
      gap: var(--s-2);
    }
    .label {
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    .small {
      font-size: var(--fs-xs);
    }
    .terms {
      display: grid;
      gap: 6px;
    }
    .check {
      display: flex;
      align-items: flex-start;
      gap: var(--s-2);
      font-size: var(--fs-sm);
      line-height: 1.45;
      cursor: pointer;
    }
    .check input {
      flex: none;
      width: 18px;
      height: 18px;
      margin-top: 1px;
      accent-color: var(--accent);
      cursor: pointer;
    }
    .msg.error {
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
export class Register implements OnInit {
  /** `?type=Citizen` opens on "Sell phones" (e.g. from the web sell flow at /sell). */
  readonly type = input<string>();
  /** Where to go after registering, e.g. `/sell` to finish a sale. */
  readonly returnUrl = input<string>();

  private readonly auth = inject(AuthService);
  private readonly features = inject(FeatureService);
  private readonly router = inject(Router);

  protected readonly i = { Mail, KeyRound, UserRound, Phone };
  protected readonly genders = GENDERS;
  protected readonly types: GlassTab<AccountType>[] = [
    { id: 'Buyer', label: 'Buy phones', icon: ShoppingBag },
    { id: 'Citizen', label: 'Sell phones', icon: Smartphone },
  ];

  protected readonly form = new FormGroup({
    accountType: new FormControl<AccountType>('Buyer', { nonNullable: true }),
    fullName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(150)],
    }),
    email: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.email],
    }),
    phone: new FormControl('', { nonNullable: true }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, strongPassword],
    }),
    gender: new FormControl<Gender>('Unspecified', { nonNullable: true }),
    acceptTerms: new FormControl(false, {
      nonNullable: true,
      validators: [Validators.requiredTrue],
    }),
  });
  private readonly termsStatus = toSignal(this.form.controls.acceptTerms.statusChanges, {
    initialValue: this.form.controls.acceptTerms.status,
  });
  /** The terms error shows only after a submit attempt, and clears as soon as the box is ticked. */
  protected readonly submitted = signal(false);
  protected readonly termsError = computed(
    () => this.submitted() && this.termsStatus() === 'INVALID',
  );
  protected readonly accountType = toSignal(this.form.controls.accountType.valueChanges, {
    initialValue: this.form.controls.accountType.value,
  });
  protected readonly loading = signal(false);
  protected readonly formError = signal<string | null>(null);

  ngOnInit(): void {
    if (this.type() === 'Citizen') this.setType('Citizen');
  }

  protected setType(type: AccountType): void {
    this.form.controls.accountType.setValue(type);
    const phone = this.form.controls.phone;
    phone.setValidators(type === 'Citizen' ? [Validators.required] : []);
    phone.updateValueAndValidity();
  }

  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    this.submitted.set(true);
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    this.loading.set(true);
    this.formError.set(null);
    try {
      await this.auth.register({
        email: v.email.trim(),
        password: v.password,
        fullName: v.fullName.trim(),
        gender: v.gender,
        accountType: v.accountType,
        phone: v.accountType === 'Citizen' ? v.phone.trim() : null,
      });
      await this.features.ensureLoaded();
      await this.router.navigateByUrl(safeReturnUrl(this.returnUrl()) ?? this.features.homePath());
    } catch (e) {
      if (isApiError(e) && e.status === 400) {
        const general = applyProblemToForm(this.form, e);
        this.formError.set(general.length ? general.join(' ') : null);
      } else {
        this.formError.set(e instanceof Error ? e.message : 'Could not create the account.');
      }
    } finally {
      this.loading.set(false);
    }
  }
}
