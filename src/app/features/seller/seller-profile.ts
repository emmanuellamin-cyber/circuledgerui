import { ChangeDetectionStrategy, Component, effect, inject, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { IdCard, LucideAngularModule, MapPin, Phone, Store } from 'lucide-angular';
import type { VendorPayoutMethod } from '../../core/api/vendor.types';
import { VendorsApi } from '../../core/api/vendors.api';
import {
  KYC_LABELS,
  KYC_TONES,
  VENDOR_ERROR_MESSAGES,
  VENDOR_PAYOUT_LABELS,
  VENDOR_PAYOUT_METHODS,
  VENDOR_TYPE_LABELS,
  ninValidator,
  normalizeNin,
  slPhoneValidator,
} from '../../core/enums/vendor-labels';
import { formatDateTime } from '../../core/format/format';
import { useAction } from '../../core/state/action';
import {
  GlassButton,
  GlassCard,
  GlassInput,
  GlassSelect,
  ModalService,
  PageHeader,
  SelectOption,
  StatusPill,
} from '../../shared/ui';
import { KycBanner } from './kyc-banner';
import { SellerContext } from './seller-context';

/**
 * V8 seller profile (PUT /vendors/me). Changing the NIN, payout phone or network sends the seller
 * back to ID review and hides their items, so it lives in its own section behind a warning, and
 * only fields that actually changed are sent.
 */
@Component({
  selector: 'seller-profile',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassInput,
    GlassSelect,
    GlassButton,
    StatusPill,
    KycBanner,
  ],
  template: `
    @if (ctx.profile.value(); as p) {
      <page-header
        heading="My seller profile"
        subheading="How buyers see your shop, and where we send your money."
      />
      @if (p.kycStatus !== 'Verified') {
        <kyc-banner [profile]="p" />
      }

      <glass-card heading="Details">
        <status-pill
          card-actions
          [status]="p.kycStatus"
          [label]="kycLabels[p.kycStatus]"
          [tone]="kycTones[p.kycStatus]"
        />
        <dl class="dl">
          <div>
            <dt>Selling as</dt>
            <dd>{{ typeLabels[p.vendorType] }}</dd>
          </div>
          <div>
            <dt>NIN</dt>
            <dd class="mono">{{ p.maskedNin }}</dd>
          </div>
          <div>
            <dt>Payout number</dt>
            <dd class="mono">{{ p.maskedPayoutPhone }}</dd>
          </div>
          <div>
            <dt>Network</dt>
            <dd>{{ methodLabels[p.payoutMethod] }}</dd>
          </div>
          <div>
            <dt>Submitted for review</dt>
            <dd>{{ when(p.kycSubmittedAt) }}</dd>
          </div>
          @if (p.kycReviewedAt) {
            <div>
              <dt>Reviewed</dt>
              <dd>{{ when(p.kycReviewedAt) }}</dd>
            </div>
          }
        </dl>
      </glass-card>

      <glass-card heading="Shop">
        <form [formGroup]="shop" (ngSubmit)="saveShop()" class="form-grid" novalidate>
          <glass-input
            label="Shop or trading name"
            formControlName="displayName"
            [icon]="i.Store"
            [maxlength]="100"
            [required]="true"
          />
          <glass-input
            label="Location or town"
            formControlName="location"
            [icon]="i.MapPin"
            [maxlength]="100"
            [optional]="true"
          />
          @if (shopAction.error(); as e) {
            <p class="form-error full" role="alert">{{ e }}</p>
          }
          <div class="full">
            <button glass-button variant="primary" type="submit" [loading]="shopAction.busy()">
              Save shop details
            </button>
          </div>
        </form>
      </glass-card>

      <glass-card heading="Change ID or payout details" id="id-details">
        <p class="banner warn">
          Changing any of these sends your account back to ID review. Until the Hub checks them,
          your items are hidden from buyers and no money is sent to you.
        </p>
        <form [formGroup]="idForm" (ngSubmit)="saveId()" class="form-grid" novalidate>
          <glass-input
            class="full"
            label="New NIN"
            formControlName="nin"
            autocomplete="off"
            [icon]="i.IdCard"
            [maxlength]="30"
            [optional]="true"
            [placeholder]="'Current: ' + p.maskedNin"
            hint="Leave blank to keep it. Buyers never see your NIN."
          />
          <glass-input
            label="New payout phone"
            type="tel"
            inputmode="tel"
            formControlName="payoutPhone"
            [icon]="i.Phone"
            [optional]="true"
            [placeholder]="'Current: ' + p.maskedPayoutPhone"
            hint="Leave blank to keep it."
          />
          <glass-select
            label="Payout network"
            formControlName="payoutMethod"
            [options]="methods"
            hint="Must match the payout number's network."
          />
          @if (idAction.error(); as e) {
            <p class="form-error full" role="alert">{{ e }}</p>
          }
          <div class="full">
            <button glass-button type="submit" [loading]="idAction.busy()">Change details</button>
          </div>
        </form>
      </glass-card>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s-4);
    }
    page-header {
      margin-bottom: 0;
    }
    .banner {
      margin-bottom: var(--s-4);
    }
  `,
})
export class SellerProfile {
  protected readonly ctx = inject(SellerContext);
  private readonly api = inject(VendorsApi);
  private readonly modal = inject(ModalService);
  protected readonly shopAction = useAction();
  protected readonly idAction = useAction();
  protected readonly i = { IdCard, MapPin, Phone, Store };
  protected readonly kycLabels = KYC_LABELS;
  protected readonly kycTones = KYC_TONES;
  protected readonly typeLabels = VENDOR_TYPE_LABELS;
  protected readonly methodLabels = VENDOR_PAYOUT_LABELS;
  protected readonly methods: SelectOption<VendorPayoutMethod>[] = VENDOR_PAYOUT_METHODS.map(
    (m) => ({
      value: m,
      label: VENDOR_PAYOUT_LABELS[m],
    }),
  );

  protected readonly shop = new FormGroup({
    displayName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100)],
    }),
    location: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(100)] }),
  });
  protected readonly idForm = new FormGroup({
    nin: new FormControl('', { nonNullable: true, validators: [ninValidator] }),
    payoutPhone: new FormControl('', { nonNullable: true, validators: [slPhoneValidator] }),
    payoutMethod: new FormControl<VendorPayoutMethod>('OrangeMoney', { nonNullable: true }),
  });

  constructor() {
    // Fill the forms from the profile whenever it (re)loads.
    effect(() => {
      const p = this.ctx.profile.value();
      if (!p) return;
      untracked(() => {
        this.shop.reset({ displayName: p.displayName, location: p.location ?? '' });
        this.idForm.reset({ nin: '', payoutPhone: '', payoutMethod: p.payoutMethod });
      });
    });
  }

  async saveShop(): Promise<void> {
    this.shop.markAllAsTouched();
    const p = this.ctx.profile.value();
    if (this.shop.invalid || !p) return;
    const v = this.shop.getRawValue();
    // Shop name and location only: ID and payout fields are left out so KYC stays as it is.
    const res = await this.shopAction.run(
      this.api.updateMe({ displayName: v.displayName.trim(), location: v.location.trim() || null }),
      { form: this.shop, messages: VENDOR_ERROR_MESSAGES, success: 'Shop details saved.' },
    );
    if (res) this.ctx.set(res);
  }

  async saveId(): Promise<void> {
    this.idForm.markAllAsTouched();
    const p = this.ctx.profile.value();
    if (this.idForm.invalid || !p) return;
    const v = this.idForm.getRawValue();
    const nin = v.nin.trim() ? normalizeNin(v.nin) : null;
    const payoutPhone = v.payoutPhone.trim() || null;
    const payoutMethod = v.payoutMethod !== p.payoutMethod ? v.payoutMethod : null;
    if (!nin && !payoutPhone && !payoutMethod) {
      this.idAction.error.set(
        'Nothing changed. Enter a new NIN or payout number, or pick another network.',
      );
      return;
    }
    const ok = await this.modal.confirm({
      title: 'Change your payout details?',
      message:
        'For your safety the Hub must check your details again. Until then your items are hidden from buyers and no money is sent to you.',
      confirmLabel: 'Change details',
      danger: true,
    });
    if (!ok) return;
    const res = await this.idAction.run(
      this.api.updateMe({
        displayName: p.displayName,
        location: p.location,
        nin,
        payoutPhone,
        payoutMethod,
      }),
      {
        form: this.idForm,
        messages: VENDOR_ERROR_MESSAGES,
        success: 'Details sent. The Hub will check them again.',
      },
    );
    if (res) this.ctx.set(res);
  }

  protected when(v: string | null): string {
    return formatDateTime(v);
  }
}
