import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { debounceTime } from 'rxjs';
import { Check, Copy, LucideAngularModule, Plus, ToggleRight } from 'lucide-angular';
import { errorMessage } from '../../../core/api/api-error';
import { FEATURE_ADMIN_MESSAGES, FeatureDto, FeaturesApi } from '../../../core/api/features.api';
import { FeatureService } from '../../../core/features/feature.service';
import { useAction } from '../../../core/state/action';
import { urlQuery } from '../../../core/state/url-query';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassInput,
  GlassModal,
  GlassSelect,
  GlassSwitch,
  ModalService,
  PageHeader,
  SelectOption,
  Skeleton,
  StatusPill,
  ToastService,
} from '../../../shared/ui';
import { withAll } from '../shared/ops-dialogs';
import {
  AccessNav,
  COPY,
  FeatureToggle,
  ReasonPromptData,
  ReasonPromptDialog,
  upperSnake,
} from './access-shared';

/** Opens the confirmation for the global switch (§4.1). Resolves true when it changed. */
export function confirmSwitch(
  modal: ModalService,
  api: FeaturesApi,
  f: Pick<FeatureDto, 'featureCode' | 'name'>,
  turnOn: boolean,
): Promise<boolean> {
  const data: ReasonPromptData = turnOn
    ? {
        title: `Turn on "${f.name}"?`,
        message: 'Everyone granted it (by role or individually) can use it again straight away.',
        confirmLabel: 'Turn on',
        submit: (reason) => api.setActive(f.featureCode, true, reason),
      }
    : {
        title: `Turn off "${f.name}" for everyone?`,
        message:
          "Nobody will be able to use this until it's turned back on, including administrators. " +
          'Users currently using it will see "This feature is temporarily turned off."',
        confirmLabel: 'Turn off',
        danger: true,
        reasonLabel: 'Reason (recommended)',
        submit: (reason) => api.setActive(f.featureCode, false, reason),
      };
  return new Promise((resolve) =>
    modal
      .open<boolean>(ReasonPromptDialog, data, 'glass-modal-title', 'narrow')
      .closed.subscribe((ok) => resolve(ok === true)),
  );
}

export interface FeatureFormData {
  /** Present when editing; the code is read-only then. */
  feature?: FeatureDto;
  categories: readonly string[];
}

/** POST /features (new admin-created flag) or PUT /features/{code} (metadata). */
@Component({
  selector: 'feature-form-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, GlassModal, GlassInput, GlassSwitch, GlassButton],
  template: `
    <glass-modal
      [heading]="editing ? 'Edit feature' : 'New feature'"
      [description]="
        editing
          ? 'The code never changes; name, category and description can.'
          : 'Nobody is granted a new feature yet, so only administrators hold it.'
      "
      (closed)="ref.close()"
    >
      <form id="feature-form" [formGroup]="form" (ngSubmit)="submit()" class="form-grid">
        @if (editing) {
          <div class="full code-ro">
            <span class="k">Code</span>
            <code class="mono">{{ data.feature!.featureCode }}</code>
          </div>
        } @else {
          <glass-input
            class="full"
            label="Code"
            formControlName="featureCode"
            placeholder="REPORTS_EXPORT"
            [maxlength]="100"
            [required]="true"
            hint="Capitals and underscores. It can't be changed later."
          />
        }
        <glass-input
          class="full"
          label="Name"
          formControlName="name"
          [maxlength]="150"
          [required]="true"
        />
        <glass-input
          class="full"
          label="Category"
          formControlName="category"
          [maxlength]="80"
          [required]="true"
          [suggestions]="data.categories"
        />
        <glass-input
          class="full"
          label="Description"
          formControlName="description"
          [rows]="2"
          [maxlength]="500"
          [optional]="true"
        />
        @if (!editing) {
          <div class="full switches">
            <glass-switch
              label="Active"
              hint="Off = nobody can use it yet, administrators included."
              [formControl]="isActive"
            />
            <glass-switch
              label="Public"
              hint="Anonymous surface; only the on/off switch applies."
              [formControl]="isPublic"
            />
            <glass-switch
              label="Admin only"
              hint="Only administrators can ever hold it."
              [formControl]="requiresAdmin"
            />
          </div>
        }
        <glass-input
          class="full"
          label="Reason (optional)"
          formControlName="reason"
          [maxlength]="300"
          hint="Saved in the audit trail."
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
          form="feature-form"
          [loading]="action.busy()"
        >
          {{ editing ? 'Save' : 'Create feature' }}
        </button>
      </ng-container>
    </glass-modal>
  `,
  styles: `
    .code-ro {
      display: grid;
      gap: 4px;
    }
    .k {
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    .code-ro code {
      padding: 10px 12px;
      border-radius: var(--r-sm);
      background: var(--neutral-bg);
    }
    .switches {
      display: grid;
      gap: var(--s-1);
    }
  `,
})
export class FeatureFormDialog {
  protected readonly data = inject<FeatureFormData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<FeatureDto>>(DialogRef);
  private readonly api = inject(FeaturesApi);
  protected readonly action = useAction();
  protected readonly editing = !!this.data.feature;

  protected readonly form = new FormGroup({
    featureCode: new FormControl('', {
      nonNullable: true,
      validators: this.editing ? [] : [Validators.required, upperSnake],
    }),
    name: new FormControl(this.data.feature?.name ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(150)],
    }),
    category: new FormControl(this.data.feature?.category ?? '', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(80)],
    }),
    description: new FormControl(this.data.feature?.description ?? '', { nonNullable: true }),
    reason: new FormControl('', { nonNullable: true, validators: [Validators.maxLength(300)] }),
  });
  protected readonly isActive = new FormControl(true, { nonNullable: true });
  protected readonly isPublic = new FormControl(false, { nonNullable: true });
  protected readonly requiresAdmin = new FormControl(false, { nonNullable: true });

  constructor() {
    // A feature can't be both public and admin-only (DB check constraint).
    this.isPublic.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((v) => v && this.requiresAdmin.setValue(false, { emitEvent: false }));
    this.requiresAdmin.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((v) => v && this.isPublic.setValue(false, { emitEvent: false }));
  }

  async submit(): Promise<void> {
    this.form.controls.featureCode.setValue(
      this.form.controls.featureCode.value.trim().toUpperCase(),
    );
    this.form.markAllAsTouched();
    if (this.form.invalid) return;
    const v = this.form.getRawValue();
    const common = {
      name: v.name.trim(),
      category: v.category.trim(),
      description: v.description.trim() || null,
      reason: v.reason.trim() || null,
    };
    const res = await this.action.run(
      this.editing
        ? this.api.update(this.data.feature!.featureCode, common)
        : this.api.create({
            ...common,
            featureCode: v.featureCode,
            isActive: this.isActive.value,
            isPublic: this.isPublic.value,
            requiresAdmin: this.requiresAdmin.value,
          }),
      {
        form: this.form,
        success: this.editing ? 'Feature updated.' : 'Feature created.',
        messages: FEATURE_ADMIN_MESSAGES,
      },
    );
    if (res) this.ref.close(res);
  }
}

interface CategoryGroup {
  category: string;
  items: FeatureDto[];
}

/** Admin › Features & access › Catalog (§4.1): every feature, grouped, with its global switch. */
@Component({
  selector: 'feature-catalog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    GlassInput,
    GlassSelect,
    StatusPill,
    Skeleton,
    EmptyState,
    AccessNav,
    FeatureToggle,
  ],
  template: `
    <page-header
      heading="Features & access"
      subheading="Switch features on or off for everyone, and decide who holds each one."
    >
      <button page-actions glass-button variant="primary" type="button" (click)="create()">
        <lucide-icon [img]="i.Plus" [size]="16" aria-hidden="true" /> New feature
      </button>
    </page-header>
    <access-nav />

    <form
      class="filter-bar glass"
      role="search"
      aria-label="Filter features"
      (submit)="$event.preventDefault()"
    >
      <glass-input
        label="Search"
        placeholder="Name or code"
        [formControl]="search"
        autocomplete="off"
      />
      <glass-select label="Category" [options]="categoryOptions()" [formControl]="category" />
      <glass-select label="State" [options]="stateOptions" [formControl]="state" />
    </form>

    <div [attr.aria-busy]="list.isLoading()">
      @if (list.isLoading() && !list.value()) {
        <glass-card padding="sm"><skeleton [lines]="10" height="22px" /></glass-card>
      } @else if (list.error()) {
        <div class="form-error" role="alert">
          {{ errorText() }}
          <button glass-button size="sm" type="button" (click)="list.reload()">Retry</button>
        </div>
      } @else if (groups().length) {
        <p class="sr-only" role="status">{{ countText() }}</p>
        @for (g of groups(); track g.category) {
          <glass-card padding="sm" class="group">
            <h2 class="cat">
              {{ g.category }} <span class="count num">{{ g.items.length }}</span>
            </h2>
            <table class="data">
              <caption class="sr-only">
                {{
                  g.category
                }}
                features
              </caption>
              <thead>
                <tr>
                  <th scope="col">Feature</th>
                  <th scope="col">Code</th>
                  <th scope="col"><span class="sr-only">Type</span></th>
                  <th scope="col" class="r">For everyone</th>
                </tr>
              </thead>
              <tbody>
                @for (f of g.items; track f.id) {
                  <tr [class.off]="!f.isActive">
                    <td data-label="Feature" class="name">
                      <a class="row-link" [routerLink]="['/ops/access/features', f.featureCode]">{{
                        f.name
                      }}</a>
                      @if (f.description) {
                        <div class="desc subtle">{{ f.description }}</div>
                      }
                    </td>
                    <td data-label="Code">
                      <span class="code">
                        <code class="mono">{{ f.featureCode }}</code>
                        <button
                          type="button"
                          class="copy"
                          [attr.aria-label]="'Copy code ' + f.featureCode"
                          [attr.title]="copied() === f.featureCode ? 'Copied' : 'Copy code'"
                          (click)="copy(f.featureCode)"
                        >
                          <lucide-icon
                            [img]="copied() === f.featureCode ? i.Check : i.Copy"
                            [size]="14"
                            aria-hidden="true"
                          />
                        </button>
                      </span>
                    </td>
                    <td data-label="Type">
                      <span class="badges">
                        @if (f.isPublic) {
                          <status-pill
                            status="Public"
                            label="Public"
                            tone="info"
                            [attr.title]="copyText.publicHint"
                          />
                        }
                        @if (f.requiresAdmin) {
                          <status-pill
                            status="AdminOnly"
                            label="Admin only"
                            tone="accent"
                            [attr.title]="copyText.adminOnlyHint"
                          />
                        }
                        @if (!f.isActive) {
                          <status-pill status="Off" label="Off" tone="neutral" />
                        }
                      </span>
                    </td>
                    <td data-label="For everyone" class="r">
                      <feature-toggle
                        [checked]="f.isActive"
                        [label]="'Turn ' + f.name + (f.isActive ? ' off' : ' on') + ' for everyone'"
                        [busy]="switching() === f.featureCode"
                        [showText]="true"
                        (toggled)="toggle(f, $event)"
                      />
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </glass-card>
        }
      } @else {
        <glass-card>
          <empty-state
            heading="No features match"
            message="Try another name, code or category."
            [icon]="i.ToggleRight"
          />
        </glass-card>
      }
    </div>
  `,
  styles: `
    .group + .group {
      margin-top: var(--s-4);
    }
    .cat {
      display: flex;
      align-items: center;
      gap: var(--s-2);
      margin: var(--s-2) var(--s-3) var(--s-2);
      font-size: var(--fs-md, 1rem);
      font-weight: 650;
      letter-spacing: -0.01em;
    }
    .count {
      padding: 0 8px;
      border-radius: var(--r-pill);
      background: var(--neutral-bg);
      color: var(--text-3);
      font-size: var(--fs-xs);
      line-height: 20px;
    }
    .name {
      max-width: 420px;
    }
    .desc {
      margin-top: 2px;
      font-size: var(--fs-xs);
      line-height: 1.45;
    }
    .code {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
    code {
      font-size: var(--fs-xs);
      color: var(--text-2);
      word-break: break-all;
    }
    .copy {
      display: grid;
      place-items: center;
      flex: none;
      width: 32px;
      height: 32px;
      border: 0;
      border-radius: var(--r-pill);
      background: transparent;
      color: var(--text-3);
      cursor: pointer;
    }
    .copy:hover {
      background: var(--neutral-bg);
      color: var(--text-1);
    }
    .copy:focus-visible {
      outline: 2px solid var(--focus);
    }
    .badges {
      display: inline-flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    tr.off .name,
    tr.off code {
      opacity: 0.6;
    }
  `,
})
export class FeatureCatalog {
  private readonly api = inject(FeaturesApi);
  private readonly modal = inject(ModalService);
  private readonly toast = inject(ToastService);
  private readonly features = inject(FeatureService);
  protected readonly i = { Plus, Copy, Check, ToggleRight };
  protected readonly copyText = COPY;
  protected readonly stateOptions: SelectOption[] = [
    { value: '', label: 'On and off' },
    { value: 'true', label: 'On' },
    { value: 'false', label: 'Off' },
  ];

  protected readonly q = urlQuery({ category: '', state: '', search: '' });
  protected readonly search = new FormControl(this.q.value().search, { nonNullable: true });
  protected readonly category = new FormControl(this.q.value().category, { nonNullable: true });
  protected readonly state = new FormControl(this.q.value().state, { nonNullable: true });

  /** The whole catalog (77 rows) is small, so filters apply client-side and stay instant. */
  protected readonly list = rxResource({ stream: () => this.api.list() });
  protected readonly switching = signal<string | null>(null);
  protected readonly copied = signal<string | null>(null);
  protected readonly errorText = computed(() => errorMessage(this.list.error()));

  private readonly searchText = toSignal(this.search.valueChanges.pipe(debounceTime(200)), {
    initialValue: this.search.value,
  });

  protected readonly categories = computed(() =>
    [...new Set((this.list.value() ?? []).map((f) => f.category))].sort(),
  );
  protected readonly categoryOptions = computed(() =>
    withAll(
      this.categories().map((c) => ({ value: c, label: c })),
      'All categories',
    ),
  );

  protected readonly groups = computed<CategoryGroup[]>(() => {
    const { category, state } = this.q.value();
    const needle = this.searchText().trim().toLowerCase();
    const rows = (this.list.value() ?? []).filter(
      (f) =>
        (!category || f.category === category) &&
        (!state || String(f.isActive) === state) &&
        (!needle ||
          f.name.toLowerCase().includes(needle) ||
          f.featureCode.toLowerCase().includes(needle)),
    );
    const order = this.categories();
    return order
      .map((c) => ({
        category: c,
        items: rows.filter((f) => f.category === c).sort((a, b) => a.name.localeCompare(b.name)),
      }))
      .filter((g) => g.items.length);
  });
  protected readonly countText = computed(() => {
    const n = this.groups().reduce((s, g) => s + g.items.length, 0);
    return `${n} feature${n === 1 ? '' : 's'} shown`;
  });

  constructor() {
    this.search.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe((search) => this.q.set({ search }));
    this.category.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((category) => this.q.set({ category }));
    this.state.valueChanges.pipe(takeUntilDestroyed()).subscribe((state) => this.q.set({ state }));
  }

  protected async toggle(f: FeatureDto, on: boolean): Promise<void> {
    this.switching.set(f.featureCode);
    const changed = await confirmSwitch(this.modal, this.api, f, on);
    this.switching.set(null);
    if (!changed) return;
    this.toast.success(on ? `${f.name} is on.` : `${f.name} is off for everyone.`);
    this.list.reload();
  }

  protected create(): void {
    this.modal
      .open<FeatureDto>(FeatureFormDialog, {
        categories: this.categories(),
      } satisfies FeatureFormData)
      .closed.subscribe((f) => {
        if (!f) return;
        this.list.reload();
        void this.features.refresh();
      });
  }

  protected async copy(code: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(code);
      this.copied.set(code);
      setTimeout(() => this.copied() === code && this.copied.set(null), 1500);
    } catch {
      this.toast.show(`Couldn't copy. The code is ${code}.`, 'warning');
    }
  }
}
