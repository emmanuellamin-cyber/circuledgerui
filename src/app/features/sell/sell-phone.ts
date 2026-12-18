import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleCheck,
  Copy,
  LucideAngularModule,
  MapPin,
  Phone,
  Store,
  Truck,
} from 'lucide-angular';
import { catchError, map, of } from 'rxjs';
import { environment } from '../../../environments/environment';
import { IntakeApi } from '../../core/api/intake.api';
import { PublicApi } from '../../core/api/public.api';
import type { DeviceCondition, FulfilmentMethod, IntakeRequest } from '../../core/api/types';
import { AuthService } from '../../core/auth/auth.service';
import {
  CONDITION_DETAILS_MAX,
  DEVICE_CONDITIONS,
  DEVICE_CONDITION_LABELS,
  PHONE_BRANDS,
  conditionText as describeCondition,
} from '../../core/enums/labels';
import { F } from '../../core/features/feature-codes';
import { FeatureService } from '../../core/features/feature.service';
import { formatSle } from '../../core/format/format';
import {
  ASKING_PRICE_MAX,
  askingPriceValidator,
  toAskingPrice,
} from '../../core/forms/asking-price';
import { useAction } from '../../core/state/action';
import { GlassButton, GlassCard, GlassInput, ToastService } from '../../shared/ui';

type Step = 'brand' | 'condition' | 'price' | 'handover' | 'confirm';

/** Same order as the USSD sell menu (§8.19): brand → condition → price → hand-over → confirm. */
const STEPS: readonly { id: Step; label: string }[] = [
  { id: 'brand', label: 'Brand' },
  { id: 'condition', label: 'Condition' },
  { id: 'price', label: 'Your price' },
  { id: 'handover', label: 'Hand over' },
  { id: 'confirm', label: 'Confirm' },
];

/** Which form controls each step owns, to validate a step and to jump back to a server error. */
const STEP_FIELDS: Record<Step, readonly string[]> = {
  brand: ['brand', 'model'],
  condition: ['condition', 'conditionDetails'],
  price: ['askingPriceSle'],
  handover: ['fulfilmentMethod', 'dropOffPointId', 'pickupArea'],
  confirm: ['phone'],
};

const CONDITION_HINTS: Record<DeviceCondition, string> = {
  Dead: 'It does not turn on at all.',
  BrokenScreen: 'Cracked or dead display; the phone still turns on.',
  WorkingFaulty: 'It works, but something is wrong (battery, camera, buttons…).',
  Other: 'Something else: tell us in your own words.',
};

/**
 * Answers kept in sessionStorage while the seller logs in or creates an account, so they come
 * back to the confirm step. The phone number is never stored: it's asked after signing in.
 */
const DRAFT_KEY = 'cl.sell-draft';
interface SellDraft {
  brand: string;
  model: string;
  condition: DeviceCondition | '';
  conditionDetails: string;
  askingPriceSle: string;
  fulfilmentMethod: FulfilmentMethod;
  dropOffPointId: string;
  pickupArea: string;
  step: Step;
}

/**
 * Sell a phone on the web (§9 "Sell your phone"), the web twin of the USSD sell menu. Anyone can
 * fill in the steps; sending needs a seller (Citizen) account because `POST /intake-requests`
 * accepts Staff or Citizen only. The seller names their own price (`askingPriceSle`).
 */
@Component({
  selector: 'sell-phone',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    GlassCard,
    GlassButton,
    GlassInput,
  ],
  template: `
    <section class="container section wrap">
      <header class="head">
        <p class="eyebrow">Sell your phone</p>
        <h1>Sell a broken or used phone</h1>
        <p class="muted">
          The same steps as dialling <span class="mono">{{ ussd }}</span
          >: tell us about the phone, name your price, and choose how to hand it over.
        </p>
      </header>

      @if (done(); as r) {
        <glass-card variant="strong" padding="lg" class="done">
          <span class="done-icon"
            ><lucide-icon [img]="i.CircleCheck" [size]="34" aria-hidden="true"
          /></span>
          <h2 #heading tabindex="-1">Thank you! Your request was sent.</h2>
          <p class="muted">Your reference code</p>
          <p class="ref mono">{{ r.referenceCode }}</p>
          <button glass-button size="sm" type="button" (click)="copy(r.referenceCode)">
            <lucide-icon [img]="i.Copy" [size]="14" aria-hidden="true" /> Copy code
          </button>
          <dl class="summary">
            <div>
              <dt>Phone</dt>
              <dd>{{ r.brand }}{{ r.model ? ' ' + r.model : '' }}</dd>
            </div>
            <div>
              <dt>Condition</dt>
              <dd>{{ describe(r.reportedCondition, r.conditionDetails) }}</dd>
            </div>
            <div>
              <dt>Your price</dt>
              <dd class="num">{{ money(r.askingPriceSle) }}</dd>
            </div>
          </dl>
          <p class="banner info next">
            @if (r.fulfilmentMethod === 'DropOff') {
              Bring the phone to <strong>{{ r.dropOffPointName }}</strong> and show the reference
              code. Staff check it, agree the price with you and pay you.
            } @else {
              A field agent will call {{ r.citizenPhoneMasked }} before coming to
              <strong>{{ r.pickupArea }}</strong> to collect it.
            }
            We've also sent the code by SMS. Check it any time by texting
            <span class="mono">STATUS {{ r.referenceCode }}</span
            >.
          </p>
          <div class="row actions center">
            @if (canTrack()) {
              <a glass-button variant="primary" routerLink="/citizen">Track it in My phones</a>
            }
            <button glass-button variant="ghost" type="button" (click)="startOver()">
              Sell another phone
            </button>
          </div>
        </glass-card>
      } @else {
        <ol class="stepper" aria-label="Progress">
          @for (s of steps; track s.id; let n = $index) {
            <li
              [class.now]="s.id === step()"
              [class.done]="n < stepIndex()"
              [attr.aria-current]="s.id === step() ? 'step' : null"
            >
              <button
                type="button"
                class="dot"
                [disabled]="n >= stepIndex()"
                [attr.aria-label]="'Step ' + (n + 1) + ': ' + s.label"
                (click)="goTo(s.id)"
              >
                @if (n < stepIndex()) {
                  <lucide-icon [img]="i.Check" [size]="14" aria-hidden="true" />
                } @else {
                  {{ n + 1 }}
                }
              </button>
              <span class="step-label">{{ s.label }}</span>
            </li>
          }
        </ol>

        <glass-card variant="strong" padding="lg">
          <form [formGroup]="form" (ngSubmit)="primary()" novalidate>
            @switch (step()) {
              @case ('brand') {
                <h2 #heading tabindex="-1">Which phone are you selling?</h2>
                <fieldset class="choices">
                  <legend class="sr-only">Brand</legend>
                  <div class="options brands">
                    @for (b of brands; track b) {
                      <label class="option" [class.checked]="v().brand === b">
                        <input type="radio" formControlName="brand" [value]="b" name="brand" />
                        <span>{{ b }}</span>
                      </label>
                    }
                  </div>
                </fieldset>
                <div class="form-grid">
                  <glass-input
                    label="Brand"
                    formControlName="brand"
                    [maxlength]="50"
                    placeholder="Not listed? Type it here"
                    [required]="true"
                  />
                  <glass-input
                    label="Model"
                    formControlName="model"
                    [maxlength]="50"
                    placeholder="e.g. Galaxy A14"
                    [optional]="true"
                  />
                </div>
              }
              @case ('condition') {
                <h2 #heading tabindex="-1">What's wrong with it?</h2>
                <fieldset class="choices">
                  <legend class="sr-only">Condition</legend>
                  <div class="options stack-options">
                    @for (c of conditions; track c) {
                      <label class="option tall" [class.checked]="v().condition === c">
                        <input
                          type="radio"
                          formControlName="condition"
                          [value]="c"
                          name="condition"
                        />
                        <span>
                          <strong>{{ conditionLabels[c] }}</strong>
                          <span class="hint">{{ conditionHints[c] }}</span>
                        </span>
                      </label>
                    }
                  </div>
                </fieldset>
                @if (form.controls.condition.touched && form.controls.condition.invalid) {
                  <p class="form-error" role="alert">Choose what's wrong with the phone.</p>
                }
                @if (v().condition) {
                  <div class="form-grid details">
                    <glass-input
                      class="full"
                      [label]="
                        v().condition === 'Other'
                          ? 'What is wrong with the phone?'
                          : 'Anything else we should know?'
                      "
                      formControlName="conditionDetails"
                      [maxlength]="detailsMax"
                      [required]="v().condition === 'Other'"
                      [optional]="v().condition !== 'Other'"
                      placeholder="e.g. no sound, camera broken, water damage"
                      [hint]="
                        v().condition === 'Other'
                          ? 'A few words help staff check the phone. 2 to 160 characters.'
                          : 'Optional. Up to 160 characters.'
                      "
                    />
                  </div>
                }
              }
              @case ('price') {
                <h2 #heading tabindex="-1">How much do you want for it?</h2>
                <p class="muted lead">
                  Enter the amount you want for your phone. Staff confirm the price when they check
                  it.
                </p>
                <div class="price-field">
                  <glass-input
                    label="Your price (SLE)"
                    type="number"
                    inputmode="decimal"
                    formControlName="askingPriceSle"
                    [min]="0.01"
                    [max]="askingPriceMax"
                    step="0.01"
                    placeholder="250"
                    [required]="true"
                  />
                </div>
                @if (guide(); as g) {
                  <p class="subtle small">
                    Similar phones usually sell for about <strong>{{ money(g) }}</strong
                    >. It's only a guide: you choose your price.
                  </p>
                }
              }
              @case ('handover') {
                <h2 #heading tabindex="-1">How will you hand it over?</h2>
                <fieldset class="choices">
                  <legend class="sr-only">Hand-over</legend>
                  <div class="options two">
                    <label class="option tall" [class.checked]="v().fulfilmentMethod === 'DropOff'">
                      <input
                        type="radio"
                        formControlName="fulfilmentMethod"
                        value="DropOff"
                        name="fulfilmentMethod"
                      />
                      <lucide-icon [img]="i.Store" [size]="20" aria-hidden="true" />
                      <span>
                        <strong>Drop-off point</strong>
                        <span class="hint">Bring it to a hub or kiosk.</span>
                      </span>
                    </label>
                    <label class="option tall" [class.checked]="v().fulfilmentMethod === 'Pickup'">
                      <input
                        type="radio"
                        formControlName="fulfilmentMethod"
                        value="Pickup"
                        name="fulfilmentMethod"
                      />
                      <lucide-icon [img]="i.Truck" [size]="20" aria-hidden="true" />
                      <span>
                        <strong>Request pickup</strong>
                        <span class="hint">An agent calls, then collects it.</span>
                      </span>
                    </label>
                  </div>
                </fieldset>

                @if (v().fulfilmentMethod === 'DropOff') {
                  <fieldset class="choices">
                    <legend class="label">Choose a drop-off point</legend>
                    @if (points.isLoading()) {
                      <p class="subtle small">Loading drop-off points…</p>
                    } @else if (points.value()?.length) {
                      <div class="options stack-options">
                        @for (p of points.value(); track p.id) {
                          <label class="option tall" [class.checked]="v().dropOffPointId === p.id">
                            <input
                              type="radio"
                              formControlName="dropOffPointId"
                              [value]="p.id"
                              name="dropOffPointId"
                            />
                            <lucide-icon [img]="i.MapPin" [size]="18" aria-hidden="true" />
                            <span>
                              <strong>{{ p.name }}</strong>
                              <span class="hint"
                                >{{ p.landmark ? p.landmark + ' · ' : ''
                                }}{{ p.openingHours }}</span
                              >
                            </span>
                          </label>
                        }
                      </div>
                    } @else {
                      <p class="form-error" role="alert">
                        No drop-off points are open right now. Choose pickup instead.
                      </p>
                    }
                  </fieldset>
                  @if (
                    form.controls.dropOffPointId.touched && form.controls.dropOffPointId.invalid
                  ) {
                    <p class="form-error" role="alert">Choose a drop-off point.</p>
                  }
                } @else {
                  <glass-input
                    label="Your area or landmark"
                    formControlName="pickupArea"
                    [maxlength]="160"
                    placeholder="Towama layout, near the mosque"
                    hint="Known towns (Njala, Bo, Towama, Kowama…) are found on the map automatically."
                    [required]="true"
                  />
                }
              }
              @case ('confirm') {
                <h2 #heading tabindex="-1">Confirm sale</h2>
                <dl class="summary">
                  <div>
                    <dt>Phone</dt>
                    <dd>{{ v().brand }}{{ v().model ? ' ' + v().model : '' }}</dd>
                  </div>
                  <div>
                    <dt>Condition</dt>
                    <dd>{{ conditionText() }}</dd>
                  </div>
                  <div>
                    <dt>Your price</dt>
                    <dd class="num">{{ money(priceValue()) }}</dd>
                  </div>
                  <div>
                    <dt>{{ v().fulfilmentMethod === 'DropOff' ? 'Drop-off' : 'Pickup' }}</dt>
                    <dd>{{ handoverText() }}</dd>
                  </div>
                </dl>

                @if (!signedIn()) {
                  <div class="banner info gate">
                    <p>
                      <strong>One last step:</strong> log in or create a free seller account to send
                      your request. Your answers are kept.
                    </p>
                    <div class="row actions">
                      <button
                        glass-button
                        variant="primary"
                        type="button"
                        (click)="toAuth('register')"
                      >
                        Create a seller account
                      </button>
                      <button glass-button variant="ghost" type="button" (click)="toAuth('login')">
                        Log in
                      </button>
                    </div>
                    <p class="subtle small">
                      No account? Dial <span class="mono">{{ ussd }}</span> from any phone instead.
                    </p>
                  </div>
                } @else if (!canSell()) {
                  <p class="banner bad" role="alert">
                    This account can't send sell requests (it isn't a seller account). Log out and
                    create a seller account, or dial <span class="mono">{{ ussd }}</span
                    >.
                  </p>
                } @else {
                  <glass-input
                    label="Your phone number"
                    type="tel"
                    inputmode="tel"
                    autocomplete="tel"
                    formControlName="phone"
                    placeholder="076123456"
                    hint="Use the number you registered with, so the request shows in My phones. We send your reference code to it."
                    [icon]="i.Phone"
                    [required]="true"
                  />
                }
              }
            }

            @if (action.error(); as e) {
              <p class="form-error" role="alert">{{ e }}</p>
            }

            <div class="nav">
              @if (stepIndex() > 0) {
                <button glass-button variant="ghost" type="button" (click)="back()">
                  <lucide-icon [img]="i.ArrowLeft" [size]="16" aria-hidden="true" /> Back
                </button>
              } @else {
                <span></span>
              }
              @if (step() !== 'confirm') {
                <button glass-button variant="primary" type="submit">
                  Next <lucide-icon [img]="i.ArrowRight" [size]="16" aria-hidden="true" />
                </button>
              } @else if (signedIn() && canSell()) {
                <button glass-button variant="primary" type="submit" [loading]="action.busy()">
                  Confirm sale
                </button>
              }
            </div>
          </form>
        </glass-card>
      }
    </section>
  `,
  styles: `
    .wrap {
      max-width: 760px;
    }
    .head {
      margin-bottom: var(--s-5);
    }
    .head h1 {
      font-size: var(--fs-3xl);
      margin: 4px 0 var(--s-2);
    }
    h2 {
      font-size: var(--fs-xl);
      margin: 0 0 var(--s-4);
      outline: none;
    }
    .lead {
      margin: calc(-1 * var(--s-2)) 0 var(--s-4);
    }
    .small {
      font-size: var(--fs-sm);
    }
    .label {
      font-size: var(--fs-sm);
      font-weight: 600;
      padding: 0;
      margin-bottom: var(--s-2);
    }

    /* Progress */
    .stepper {
      display: flex;
      justify-content: space-between;
      gap: var(--s-2);
      list-style: none;
      margin: 0 0 var(--s-4);
      padding: 0;
    }
    .stepper li {
      flex: 1;
      display: grid;
      justify-items: center;
      gap: 6px;
      position: relative;
      font-size: var(--fs-xs);
      color: var(--text-3);
    }
    .stepper li + li::before {
      content: '';
      position: absolute;
      top: 15px;
      right: calc(50% + 20px);
      width: calc(100% - 40px);
      height: 2px;
      background: var(--field-border);
    }
    .stepper li.done + li::before,
    .stepper li.done::before {
      background: var(--accent);
    }
    .dot {
      width: 32px;
      height: 32px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      border: 0;
      background: var(--field-bg);
      box-shadow: inset 0 0 0 1px var(--field-border);
      color: inherit;
      font: inherit;
      font-weight: 700;
    }
    .dot:not(:disabled) {
      cursor: pointer;
    }
    .now .dot {
      box-shadow: inset 0 0 0 2px var(--accent);
      color: var(--accent-ink);
    }
    .done .dot {
      background: var(--accent);
      box-shadow: none;
      color: #fff;
    }
    .now,
    .done {
      color: var(--text-1);
      font-weight: 600;
    }
    @media (max-width: 520px) {
      .step-label {
        display: none;
      }
      .now .step-label {
        display: block;
      }
    }

    /* Choice cards (same look as the price guide) */
    .choices {
      border: 0;
      margin: 0 0 var(--s-4);
      padding: 0;
      min-width: 0;
    }
    .options {
      display: grid;
      gap: var(--s-2);
    }
    .brands {
      grid-template-columns: repeat(2, 1fr);
    }
    @media (min-width: 560px) {
      .brands {
        grid-template-columns: repeat(4, 1fr);
      }
      .two {
        grid-template-columns: 1fr 1fr;
      }
    }
    .option {
      position: relative;
      display: flex;
      align-items: center;
      gap: var(--s-3);
      min-height: 48px;
      padding: 10px 14px;
      border-radius: var(--r-md);
      background: var(--field-bg);
      box-shadow: inset 0 0 0 1px var(--field-border);
      font-size: var(--fs-sm);
      font-weight: 600;
      cursor: pointer;
      transition:
        box-shadow var(--dur-2),
        background var(--dur-2),
        transform var(--dur-2) var(--ease-spring);
    }
    .option.tall {
      min-height: 64px;
    }
    .option > span {
      display: grid;
      gap: 2px;
    }
    .option .hint {
      font-weight: 400;
      font-size: var(--fs-xs);
      color: var(--text-2);
    }
    .option:active {
      transform: scale(0.98);
    }
    .option.checked {
      background: var(--accent-soft);
      box-shadow: inset 0 0 0 2px var(--accent);
      color: var(--accent-ink);
    }
    .option input {
      position: absolute;
      opacity: 0;
      inset: 0;
      margin: 0;
      cursor: pointer;
    }
    .option:has(input:focus-visible) {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    .details {
      margin-top: var(--s-4);
    }
    .price-field {
      max-width: 280px;
      margin-bottom: var(--s-3);
    }

    /* Summary */
    .summary {
      display: grid;
      gap: var(--s-2);
      margin: 0 0 var(--s-4);
      padding: var(--s-4);
      border-radius: var(--r-md);
      background: var(--glass-fill-nested);
    }
    .summary div {
      display: flex;
      justify-content: space-between;
      gap: var(--s-3);
    }
    .summary dt {
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    .summary dd {
      margin: 0;
      font-weight: 600;
      text-align: right;
    }
    .gate {
      display: grid;
      gap: var(--s-3);
    }
    .gate p {
      margin: 0;
    }

    .nav {
      display: flex;
      justify-content: space-between;
      gap: var(--s-3);
      margin-top: var(--s-5);
    }
    .actions {
      --row-gap: var(--s-2);
    }

    /* Done */
    .done {
      display: grid;
      justify-items: center;
      text-align: center;
      gap: var(--s-2);
    }
    .done-icon {
      color: var(--success);
    }
    .ref {
      margin: 0 0 var(--s-2);
      font-size: clamp(1.75rem, 6vw, 2.5rem);
      font-weight: 700;
      letter-spacing: 0.06em;
    }
    .done .summary {
      width: 100%;
      margin-top: var(--s-3);
      text-align: left;
    }
    .next {
      text-align: left;
    }
    .center {
      justify-content: center;
    }
  `,
})
export class SellPhone {
  private readonly intake = inject(IntakeApi);
  private readonly publicApi = inject(PublicApi);
  private readonly auth = inject(AuthService);
  private readonly features = inject(FeatureService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);
  private readonly heading = viewChild<ElementRef<HTMLElement>>('heading');

  protected readonly i = {
    ArrowLeft,
    ArrowRight,
    Check,
    CircleCheck,
    Copy,
    MapPin,
    Phone,
    Store,
    Truck,
  };
  protected readonly ussd = environment.ussdServiceCode;
  protected readonly steps = STEPS;
  protected readonly brands = PHONE_BRANDS;
  protected readonly conditions = DEVICE_CONDITIONS;
  protected readonly conditionLabels = DEVICE_CONDITION_LABELS;
  protected readonly conditionHints = CONDITION_HINTS;
  protected readonly detailsMax = CONDITION_DETAILS_MAX;
  protected readonly askingPriceMax = ASKING_PRICE_MAX;
  protected readonly action = useAction();

  protected readonly form = new FormGroup({
    brand: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(50)],
    }),
    model: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(50)] }),
    condition: new FormControl<DeviceCondition | ''>('', {
      nonNullable: true,
      validators: [Validators.required],
    }),
    // Required (2–160 chars) when the condition is Other; checked in validate('condition').
    conditionDetails: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(CONDITION_DETAILS_MAX)],
    }),
    // The seller names the price, like the USSD price step; there is no estimated offer.
    askingPriceSle: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, askingPriceValidator],
    }),
    fulfilmentMethod: new FormControl<FulfilmentMethod>('DropOff', { nonNullable: true }),
    dropOffPointId: new FormControl('', { nonNullable: true }),
    pickupArea: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(160)] }),
    phone: new FormControl('', { nonNullable: true, validators: [Validators.required] }),
  });
  protected readonly v = toSignal(this.form.valueChanges.pipe(map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  protected readonly step = signal<Step>('brand');
  protected readonly stepIndex = computed(() => STEPS.findIndex((s) => s.id === this.step()));
  protected readonly done = signal<IntakeRequest | null>(null);

  protected readonly signedIn = this.auth.isAuthenticated;
  protected readonly canSell = computed(() => this.features.has(F.INTAKE_CREATE));
  protected readonly canTrack = computed(() => this.features.has(F.INTAKE_VIEW_OWN));

  protected readonly points = rxResource({
    stream: () => this.publicApi.dropOffPoints().pipe(catchError(() => of([]))),
  });
  /** Optional guidance on the price step only (§8.3): the matrix price is not an offer. */
  private readonly quote = rxResource({
    params: () => {
      const { brand, condition } = this.v();
      return this.step() === 'price' && brand.trim() && condition
        ? { brand: brand.trim(), condition }
        : undefined;
    },
    stream: ({ params: p }) =>
      this.publicApi.quote(p.brand, p.condition).pipe(catchError(() => of(null))),
  });
  protected readonly guide = computed(() => this.quote.value()?.priceSle ?? null);
  protected readonly priceValue = computed(() => toAskingPrice(this.v().askingPriceSle));
  protected readonly conditionText = computed(() => {
    const { condition, conditionDetails } = this.v();
    return condition ? describeCondition(condition, conditionDetails.trim()) : '—';
  });
  protected readonly handoverText = computed(() => {
    const v = this.v();
    if (v.fulfilmentMethod === 'Pickup') return v.pickupArea.trim() || '—';
    return this.points.value()?.find((p) => p.id === v.dropOffPointId)?.name ?? '—';
  });

  constructor() {
    this.restoreDraft();
    // Move focus to the new step's heading so keyboard and screen-reader users follow along.
    effect(() => {
      this.step();
      this.done();
      untracked(() => queueMicrotask(() => this.heading()?.nativeElement.focus()));
    });
  }

  protected primary(): void {
    if (this.step() === 'confirm') void this.submit();
    else this.next();
  }

  protected next(): void {
    if (!this.validate(this.step())) return;
    this.action.error.set(null);
    this.step.set(STEPS[this.stepIndex() + 1].id);
  }

  protected back(): void {
    this.action.error.set(null);
    this.step.set(STEPS[Math.max(0, this.stepIndex() - 1)].id);
  }

  protected goTo(step: Step): void {
    if (STEPS.findIndex((s) => s.id === step) < this.stepIndex()) this.step.set(step);
  }

  /** Saves the answers (not the phone) and sends the seller to log in or register, then back here. */
  protected toAuth(where: 'login' | 'register'): void {
    this.saveDraft();
    const queryParams =
      where === 'register' ? { type: 'Citizen', returnUrl: '/sell' } : { returnUrl: '/sell' };
    void this.router.navigate([`/${where}`], { queryParams });
  }

  protected startOver(): void {
    sessionStorage.removeItem(DRAFT_KEY);
    this.form.reset();
    this.done.set(null);
    this.step.set('brand');
  }

  protected async copy(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      this.toast.success('Reference code copied.');
    } catch {
      this.toast.show('Copy failed. Write the code down instead.', 'warning');
    }
  }

  protected describe(c: DeviceCondition, details: string | null): string {
    return describeCondition(c, details);
  }

  protected money(v: number | null): string {
    return formatSle(v);
  }

  private async submit(): Promise<void> {
    if (!this.signedIn() || !this.canSell()) return;
    for (const s of STEPS) {
      if (!this.validate(s.id)) {
        this.step.set(s.id);
        return;
      }
    }
    const v = this.form.getRawValue();
    const pickup = v.fulfilmentMethod === 'Pickup';
    const res = await this.action.run(
      this.intake.create({
        phone: v.phone.trim(),
        brand: v.brand.trim(),
        model: v.model.trim() || null,
        condition: v.condition as DeviceCondition,
        fulfilmentMethod: v.fulfilmentMethod,
        dropOffPointId: pickup ? null : v.dropOffPointId,
        pickupArea: pickup ? v.pickupArea.trim() : null,
        channel: 'Web',
        askingPriceSle: toAskingPrice(v.askingPriceSle),
        conditionDetails: v.conditionDetails.trim() || null,
      }),
      {
        form: this.form,
        messages: {
          feature_disabled: 'Selling online is switched off right now. Dial the USSD code instead.',
        },
      },
    );
    if (res) {
      sessionStorage.removeItem(DRAFT_KEY);
      this.done.set(res);
      return;
    }
    // A 400 on an earlier step's field (e.g. errors.AskingPriceSle): take the seller back to it.
    const bad = STEPS.find((s) => STEP_FIELDS[s.id].some((f) => this.form.get(f)?.invalid));
    if (bad && bad.id !== 'confirm') this.step.set(bad.id);
  }

  /** Validates one step's fields, including the drop-off / pickup rule. */
  private validate(step: Step): boolean {
    const c = this.form.controls;
    for (const f of STEP_FIELDS[step]) this.form.get(f)?.markAsTouched();
    if (step === 'condition') {
      const details = c.conditionDetails.value.trim();
      c.conditionDetails.setErrors(
        c.condition.value === 'Other' && details.length < 2
          ? { required: true }
          : details.length > CONDITION_DETAILS_MAX
            ? { maxlength: { requiredLength: CONDITION_DETAILS_MAX } }
            : null,
      );
    }
    if (step === 'handover') {
      const pickup = c.fulfilmentMethod.value === 'Pickup';
      c.dropOffPointId.setErrors(!pickup && !c.dropOffPointId.value ? { required: true } : null);
      c.pickupArea.setErrors(
        pickup && !c.pickupArea.value.trim()
          ? { required: true }
          : c.pickupArea.value.length > 160
            ? { maxlength: { requiredLength: 160 } }
            : null,
      );
    }
    if (step === 'confirm' && !(this.signedIn() && this.canSell())) return true;
    return STEP_FIELDS[step].every((f) => !this.form.get(f)?.invalid);
  }

  private saveDraft(): void {
    // The phone number is deliberately left out.
    const v = this.form.getRawValue();
    const draft: SellDraft = {
      brand: v.brand,
      model: v.model,
      condition: v.condition,
      conditionDetails: v.conditionDetails,
      askingPriceSle: v.askingPriceSle,
      fulfilmentMethod: v.fulfilmentMethod,
      dropOffPointId: v.dropOffPointId,
      pickupArea: v.pickupArea,
      step: this.step(),
    };
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }

  private restoreDraft(): void {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (!raw) return;
    try {
      const { step, ...answers } = JSON.parse(raw) as SellDraft;
      this.form.patchValue(answers);
      this.step.set(STEPS.some((s) => s.id === step) ? step : 'brand');
    } catch {
      sessionStorage.removeItem(DRAFT_KEY);
    }
  }
}
