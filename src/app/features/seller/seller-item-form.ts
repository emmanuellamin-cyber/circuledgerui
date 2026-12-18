import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ArrowLeft, LucideAngularModule } from 'lucide-angular';
import type { ComponentType, Grade, Listing } from '../../core/api/types';
import type { VendorItemType } from '../../core/api/vendor.types';
import { VendorsApi } from '../../core/api/vendors.api';
import { COMPONENT_TYPES, GRADES, PHONE_BRANDS, options } from '../../core/enums/labels';
import {
  GRADE_LABELS,
  PART_LABELS,
  PREVIEW_FEE_PERCENT,
  VENDOR_ERROR_MESSAGES,
  previewNet,
} from '../../core/enums/vendor-labels';
import { formatSle } from '../../core/format/format';
import { useAction } from '../../core/state/action';
import {
  GlassButton,
  GlassCard,
  GlassInput,
  GlassModal,
  GlassSelect,
  PageHeader,
} from '../../shared/ui';
import { KycBanner } from './kyc-banner';
import { SellerContext } from './seller-context';
import { SellerPhotos } from './seller-photos';

const priceValidators = [Validators.required, Validators.min(0.01), Validators.max(999999.99)];

/** "You'll receive SLE 990.00 after the 1% fee." under the price field. */
function earnings(price: string): string | null {
  const n = Number(price);
  if (!price || !(n > 0)) return null;
  return `You'll receive ${formatSle(previewNet(n))} after the ${PREVIEW_FEE_PERCENT}% fee.`;
}

/** V6 add an item (POST /vendors/me/listings), then straight on to its photos (V7). */
@Component({
  selector: 'seller-item-new',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassInput,
    GlassSelect,
    GlassButton,
    KycBanner,
    SellerPhotos,
  ],
  template: `
    <a class="back" routerLink="/seller/items"
      ><lucide-icon [img]="i.ArrowLeft" [size]="16" aria-hidden="true" /> My items</a
    >
    @if (created(); as l) {
      <page-header
        [heading]="'Add photos · ' + l.title"
        [subheading]="l.listingCode + ' is saved as a draft.'"
      />
      <glass-card>
        <seller-photos [listing]="l" (uploaded)="photoCount.set(photoCount() + 1)" />
      </glass-card>
      <p class="banner info">
        @if (photoCount()) {
          The Hub checks one of your photos next. Once it's checked, publish the item from My items.
        } @else {
          Add at least one photo. The Hub checks a photo before the item can go live.
        }
      </p>
      <div class="row">
        <a glass-button variant="primary" routerLink="/seller/items">Done</a>
      </div>
    } @else if (ctx.profile.value(); as p) {
      <page-header heading="Add an item" subheading="It's saved as a draft. You add photos next." />
      @if (!p.canSell) {
        <kyc-banner [profile]="p" />
      }
      <glass-card>
        <form [formGroup]="form" (ngSubmit)="submit()" class="form-grid" novalidate>
          <div class="full radios" role="radiogroup" aria-label="What are you selling?">
            <p class="label">What are you selling?</p>
            <div class="row-radios">
              <label class="radio" [class.on]="itemType() === 'VendorPhone'">
                <input type="radio" formControlName="itemType" value="VendorPhone" />
                <strong>Phone</strong>
              </label>
              <label class="radio" [class.on]="itemType() === 'VendorPart'">
                <input type="radio" formControlName="itemType" value="VendorPart" />
                <strong>Part</strong>
              </label>
            </div>
          </div>
          @if (itemType() === 'VendorPart') {
            <glass-select
              class="full"
              label="Which part?"
              formControlName="partType"
              [options]="parts"
              placeholder="Choose a part"
            />
          }
          <glass-input
            class="full"
            label="Title"
            formControlName="title"
            [maxlength]="150"
            [required]="true"
            placeholder="Tecno Spark 7, 64 GB, blue"
          />
          <glass-input
            label="Brand"
            formControlName="brand"
            [maxlength]="50"
            [required]="true"
            [suggestions]="brands"
          />
          <glass-input
            label="Model"
            formControlName="model"
            [maxlength]="80"
            [optional]="true"
            placeholder="Spark 7"
          />
          <glass-input
            class="full"
            label="Description"
            formControlName="description"
            [rows]="4"
            [maxlength]="2000"
            [optional]="true"
            hint="Storage, colour, battery health, any faults."
          />
          <glass-input
            label="Price (SLE)"
            type="number"
            inputmode="decimal"
            formControlName="priceSle"
            [min]="0.01"
            step="0.01"
            [required]="true"
            [hint]="earningsHint() ?? undefined"
          />
          <glass-select label="Condition" formControlName="condition" [options]="grades" />
          <glass-input
            label="Warranty (days)"
            type="number"
            inputmode="numeric"
            formControlName="warrantyDays"
            [min]="0"
            [max]="365"
            hint="0 means no warranty."
          />
          <p class="subtle small full">
            Type, brand, model and part can't be changed later. To change them, hide the item and
            add a new one.
          </p>
          @if (action.error(); as e) {
            <p class="form-error full" role="alert">{{ e }}</p>
          }
          <div class="full row">
            <button
              glass-button
              variant="primary"
              type="submit"
              [loading]="action.busy()"
              [disabled]="!p.canSell"
            >
              Save and add photos
            </button>
            <a glass-button variant="ghost" routerLink="/seller/items">Cancel</a>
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
    .back {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: var(--fs-sm);
      font-weight: 600;
      text-decoration: none;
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
      align-items: center;
      gap: var(--s-2);
      min-height: 48px;
      padding: 0 var(--s-3);
      border: 1px solid var(--field-border);
      border-radius: var(--r-md);
      background: var(--glass-fill-nested);
      cursor: pointer;
    }
    .radio.on {
      border-color: var(--accent);
      background: var(--glass-fill-strong);
    }
    .radio input {
      width: 18px;
      height: 18px;
      accent-color: var(--accent);
    }
    .radio:has(input:focus-visible) {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    .small {
      font-size: var(--fs-xs);
    }
    .row {
      flex-wrap: wrap;
      --row-gap: var(--s-2);
    }
  `,
})
export class SellerItemNew {
  protected readonly ctx = inject(SellerContext);
  private readonly api = inject(VendorsApi);
  protected readonly action = useAction();
  protected readonly i = { ArrowLeft };
  protected readonly parts = options(COMPONENT_TYPES, PART_LABELS);
  protected readonly grades = options(GRADES, GRADE_LABELS);
  protected readonly brands = PHONE_BRANDS;
  protected readonly created = signal<Listing | null>(null);
  protected readonly photoCount = signal(0);

  protected readonly form = new FormGroup({
    itemType: new FormControl<VendorItemType>('VendorPhone', { nonNullable: true }),
    partType: new FormControl<ComponentType | ''>('', { nonNullable: true }),
    title: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(150)],
    }),
    brand: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(50)],
    }),
    model: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(80)] }),
    description: new FormControl('', {
      nonNullable: true,
      validators: [Validators.maxLength(2000)],
    }),
    priceSle: new FormControl('', { nonNullable: true, validators: priceValidators }),
    condition: new FormControl<Grade>('B', { nonNullable: true }),
    warrantyDays: new FormControl('0', {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0), Validators.max(365)],
    }),
  });
  protected readonly itemType = toSignal(this.form.controls.itemType.valueChanges, {
    initialValue: this.form.controls.itemType.value,
  });
  private readonly price = toSignal(this.form.controls.priceSle.valueChanges, { initialValue: '' });
  protected readonly earningsHint = computed(() => earnings(String(this.price() ?? '')));

  constructor() {
    // A part needs its part type; a phone must send none.
    this.form.controls.itemType.valueChanges.subscribe((t) => {
      const part = this.form.controls.partType;
      part.setValidators(t === 'VendorPart' ? [Validators.required] : []);
      if (t !== 'VendorPart') part.setValue('');
      part.updateValueAndValidity();
    });
  }

  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const listing = await this.action.run(
      this.api.createListing({
        itemType: v.itemType,
        partType: v.itemType === 'VendorPart' ? (v.partType as ComponentType) : null,
        title: v.title.trim(),
        brand: v.brand.trim(),
        model: v.model.trim() || undefined,
        description: v.description.trim() || undefined,
        priceSle: Number(v.priceSle),
        condition: v.condition,
        warrantyDays: Number(v.warrantyDays) || 0,
      }),
      {
        form: this.form,
        messages: VENDOR_ERROR_MESSAGES,
        success: 'Saved as a draft. Now add photos.',
      },
    );
    if (listing) this.created.set(listing);
    else if (this.action.status() === 409) this.ctx.reload();
  }
}

/** Edit an item: title, description, price, condition, warranty (PUT /vendors/me/listings/{id}). */
@Component({
  selector: 'seller-item-edit-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, GlassModal, GlassInput, GlassSelect, GlassButton],
  template: `
    <glass-modal
      [heading]="'Edit ' + data.listingCode"
      [description]="data.brand + (data.model ? ' ' + data.model : '')"
      (closed)="ref.close()"
    >
      <form id="edit-item" [formGroup]="form" (ngSubmit)="submit()" class="form-grid" novalidate>
        <glass-input
          class="full"
          label="Title"
          formControlName="title"
          [maxlength]="150"
          [required]="true"
        />
        <glass-input
          class="full"
          label="Description"
          formControlName="description"
          [rows]="4"
          [maxlength]="2000"
          [optional]="true"
        />
        <glass-input
          label="Price (SLE)"
          type="number"
          inputmode="decimal"
          formControlName="priceSle"
          [min]="0.01"
          step="0.01"
          [required]="true"
          [hint]="earningsHint() ?? undefined"
        />
        <glass-select label="Condition" formControlName="condition" [options]="grades" />
        <glass-input
          label="Warranty (days)"
          type="number"
          inputmode="numeric"
          formControlName="warrantyDays"
          [min]="0"
          [max]="365"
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
          form="edit-item"
          [loading]="action.busy()"
        >
          Save
        </button>
      </ng-container>
    </glass-modal>
  `,
})
export class SellerItemEditDialog {
  protected readonly data = inject<Listing>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<Listing>>(DialogRef);
  private readonly api = inject(VendorsApi);
  protected readonly action = useAction();
  protected readonly grades = options(GRADES, GRADE_LABELS);
  protected readonly form = new FormGroup({
    title: new FormControl(this.data.title, {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(150)],
    }),
    description: new FormControl(this.data.description ?? '', {
      nonNullable: true,
      validators: [Validators.maxLength(2000)],
    }),
    priceSle: new FormControl(String(this.data.priceSle), {
      nonNullable: true,
      validators: priceValidators,
    }),
    condition: new FormControl<Grade>(this.data.condition, { nonNullable: true }),
    warrantyDays: new FormControl(String(this.data.warrantyDays), {
      nonNullable: true,
      validators: [Validators.required, Validators.min(0), Validators.max(365)],
    }),
  });
  private readonly price = toSignal(this.form.controls.priceSle.valueChanges, {
    initialValue: this.form.controls.priceSle.value,
  });
  protected readonly earningsHint = computed(() => earnings(String(this.price() ?? '')));

  async submit(): Promise<void> {
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const res = await this.action.run(
      this.api.updateListing(this.data.id, {
        title: v.title.trim(),
        description: v.description.trim() || null,
        priceSle: Number(v.priceSle),
        condition: v.condition,
        warrantyDays: Number(v.warrantyDays) || 0,
      }),
      { form: this.form, messages: VENDOR_ERROR_MESSAGES, success: 'Item saved.' },
    );
    if (res) this.ref.close(res);
  }
}
