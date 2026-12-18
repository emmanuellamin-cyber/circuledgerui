import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { rxResource, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  map,
  of,
  startWith,
  switchMap,
} from 'rxjs';
import { ArrowLeft, LucideAngularModule, Pencil, UserPlus, Users } from 'lucide-angular';
import { UsersApi } from '../../../core/api/admin.api';
import { errorMessage } from '../../../core/api/api-error';
import {
  FEATURE_ADMIN_MESSAGES,
  FeatureDetailDto,
  FeatureDto,
  FeaturesApi,
  GRANTABLE_ROLES,
  RoleGrantDto,
  UserOverrideDto,
} from '../../../core/api/features.api';
import type { UserProfile } from '../../../core/api/types';
import { FeatureService } from '../../../core/features/feature.service';
import { formatDateTime } from '../../../core/format/format';
import { useAction } from '../../../core/state/action';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassInput,
  GlassModal,
  ModalService,
  PageHeader,
  Skeleton,
  StatusPill,
  ToastService,
} from '../../../shared/ui';
import { BreadcrumbService } from '../breadcrumb.service';
import {
  AccessNav,
  AuditEntry,
  COPY,
  FeatureToggle,
  OverrideChoice,
  OverrideChoiceControl,
  ReasonPromptDialog,
  ReasonPromptData,
  UserDirectory,
  roleLabel,
  rolePlural,
} from './access-shared';
import { FeatureFormData, FeatureFormDialog, confirmSwitch } from './feature-catalog';

/** "Add user override": user search → Allow or Deny → optional reason (§4.2). */
@Component({
  selector: 'override-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, GlassModal, GlassInput, GlassButton, OverrideChoiceControl],
  template: `
    <glass-modal
      heading="Add user override"
      [description]="data.name + ' · user settings beat role settings'"
      (closed)="ref.close()"
    >
      <form id="override-form" class="stack" (submit)="$event.preventDefault(); submit()">
        <glass-input
          label="Find a user"
          placeholder="Name or email"
          [formControl]="search"
          autocomplete="off"
        />
        <div class="results" role="radiogroup" aria-label="Matching users">
          @if (results(); as r) {
            @for (u of r; track u.id) {
              <button
                type="button"
                role="radio"
                class="user"
                [attr.aria-checked]="picked()?.id === u.id"
                [disabled]="isAdmin(u)"
                [attr.title]="isAdmin(u) ? adminHint : null"
                (click)="picked.set(u)"
              >
                <strong>{{ u.fullName }}</strong>
                <span class="subtle">{{ u.email }} · {{ roles(u) }}</span>
              </button>
            } @empty {
              <p class="subtle small">No users match.</p>
            }
          } @else {
            <p class="subtle small">Searching…</p>
          }
        </div>
        <div class="choice">
          <span class="lbl" id="ov-choice">Setting</span>
          <override-choice
            [value]="choice()"
            label="Allow or deny"
            (changed)="choice.set($event)"
          />
        </div>
        <glass-input
          label="Reason (optional)"
          [formControl]="reason"
          [maxlength]="300"
          hint="Saved in the audit trail."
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
          form="override-form"
          [disabled]="!picked() || choice() === 'default'"
          [loading]="action.busy()"
        >
          {{ choice() === 'deny' ? 'Deny' : 'Allow' }} for {{ picked()?.fullName ?? 'user' }}
        </button>
      </ng-container>
    </glass-modal>
  `,
  styles: `
    .results {
      display: grid;
      gap: 6px;
      max-height: 260px;
      overflow-y: auto;
    }
    .user {
      display: grid;
      gap: 2px;
      min-height: 52px;
      padding: 8px 12px;
      border: 1px solid var(--field-border);
      border-radius: var(--r-md);
      background: var(--glass-fill-nested);
      color: var(--text-1);
      font: inherit;
      font-size: var(--fs-sm);
      text-align: left;
      cursor: pointer;
    }
    .user .subtle {
      font-size: var(--fs-xs);
    }
    .user[aria-checked='true'] {
      border-color: var(--accent);
      box-shadow: inset 0 0 0 1px var(--accent);
    }
    .user:disabled {
      cursor: not-allowed;
      opacity: 0.55;
    }
    .user:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    .choice {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s-3);
    }
    .lbl {
      font-size: var(--fs-sm);
      font-weight: 600;
    }
    .small {
      font-size: var(--fs-sm);
    }
  `,
})
export class OverrideDialog {
  protected readonly data = inject<FeatureDto>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
  private readonly api = inject(FeaturesApi);
  private readonly users = inject(UsersApi);
  private readonly features = inject(FeatureService);
  protected readonly action = useAction();
  protected readonly adminHint = FEATURE_ADMIN_MESSAGES['admin_implicit'];
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly reason = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(300)],
  });
  protected readonly picked = signal<UserProfile | null>(null);
  protected readonly choice = signal<OverrideChoice>('allow');

  protected readonly results = toSignal(
    this.search.valueChanges.pipe(
      startWith(''),
      debounceTime(250),
      distinctUntilChanged(),
      switchMap((s) =>
        this.users.list({ search: s.trim() || undefined, pageSize: 8 }).pipe(
          map((p) => p.items),
          catchError(() => of(null)),
          startWith(undefined),
        ),
      ),
    ),
    { initialValue: undefined },
  );

  protected isAdmin(u: UserProfile): boolean {
    return u.roles.includes('Admin');
  }
  protected roles(u: UserProfile): string {
    return u.roles.map(roleLabel).join(', ') || 'No role';
  }

  async submit(): Promise<void> {
    const u = this.picked();
    if (!u || this.choice() === 'default') return;
    const res = await this.action.run(
      this.api.setUser(
        this.data.featureCode,
        u.id,
        this.choice() === 'allow',
        this.reason.value.trim() || null,
      ),
      { messages: FEATURE_ADMIN_MESSAGES, success: 'Override saved.' },
    );
    if (res !== undefined) {
      void this.features.refresh();
      this.ref.close(true);
    }
  }
}

/** Admin › Features & access › one feature (§4.2): switch, role grants, user overrides, history. */
@Component({
  selector: 'feature-detail',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    StatusPill,
    Skeleton,
    EmptyState,
    AccessNav,
    FeatureToggle,
    AuditEntry,
  ],
  template: `
    @if (detail.value(); as d) {
      <page-header [heading]="d.feature.name" [subheading]="d.feature.description ?? undefined">
        <ng-container page-actions>
          <a glass-button size="sm" routerLink="/ops/access"
            ><lucide-icon [img]="i.ArrowLeft" [size]="15" aria-hidden="true" /> Catalog</a
          >
          <button glass-button size="sm" type="button" (click)="edit(d.feature)">
            <lucide-icon [img]="i.Pencil" [size]="14" aria-hidden="true" /> Edit
          </button>
        </ng-container>
      </page-header>
      <access-nav />

      <glass-card class="head">
        <div class="head-grid">
          <dl class="dl">
            <div>
              <dt>Code</dt>
              <dd class="mono">{{ d.feature.featureCode }}</dd>
            </div>
            <div>
              <dt>Category</dt>
              <dd>{{ d.feature.category }}</dd>
            </div>
            <div>
              <dt>Created</dt>
              <dd>{{ when(d.feature.createdAt) }} · {{ who(d.feature.createdBy) }}</dd>
            </div>
            <div>
              <dt>Updated</dt>
              <dd>
                @if (d.feature.updatedAt) {
                  {{ when(d.feature.updatedAt) }} · {{ who(d.feature.updatedBy) }}
                } @else {
                  —
                }
              </dd>
            </div>
          </dl>
          <div class="switch">
            <span class="sw-label">For everyone</span>
            <feature-toggle
              [checked]="d.feature.isActive"
              [label]="
                'Turn ' + d.feature.name + (d.feature.isActive ? ' off' : ' on') + ' for everyone'
              "
              [showText]="true"
              [busy]="switching()"
              (toggled)="toggleActive(d.feature, $event)"
            />
            <span class="badges">
              @if (d.feature.isPublic) {
                <status-pill status="Public" label="Public" tone="info" />
              }
              @if (d.feature.requiresAdmin) {
                <status-pill status="AdminOnly" label="Admin only" tone="accent" />
              }
            </span>
          </div>
        </div>
        @if (!d.feature.isActive) {
          <p class="banner warn off">
            Off for everyone, administrators included. Grants below take effect again when it's
            turned back on.
          </p>
        }
      </glass-card>

      <div class="split block">
        <div class="stack">
          <glass-card
            heading="Role grants"
            subheading="Roles are the default. Administrators always hold every active feature."
          >
            @if (locked(d.feature); as why) {
              <p class="banner info" id="roles-locked">{{ why }}</p>
            }
            <ul class="roles">
              @for (r of roles; track r) {
                <li>
                  <div class="role-text">
                    <strong>{{ plural(r) }}</strong>
                    <span class="subtle tiny">{{ grantMeta(d, r) }}</span>
                  </div>
                  <feature-toggle
                    [checked]="granted(d, r)"
                    [label]="(granted(d, r) ? 'Withhold from ' : 'Grant to ') + plural(r)"
                    [disabled]="!!locked(d.feature)"
                    [describedBy]="locked(d.feature) ? 'roles-locked' : null"
                    [busy]="busyRole() === r"
                    [showText]="true"
                    onText="Granted"
                    offText="Not granted"
                    (toggled)="toggleRole(d.feature, r, $event)"
                  />
                </li>
              }
            </ul>
          </glass-card>

          <glass-card heading="User overrides" subheading="User settings beat role settings.">
            <button
              card-actions
              glass-button
              size="sm"
              type="button"
              [disabled]="!!locked(d.feature)"
              [attr.title]="locked(d.feature)"
              (click)="addOverride(d.feature)"
            >
              <lucide-icon [img]="i.UserPlus" [size]="14" aria-hidden="true" /> Add user override
            </button>
            @if (d.userOverrides.length) {
              <ul class="overrides">
                @for (o of d.userOverrides; track o.userId) {
                  <li>
                    <div class="ov-text">
                      <a class="row-link" [routerLink]="['/ops/access/users', o.userId]">{{
                        o.fullName ?? who(o.userId)
                      }}</a>
                      <span class="subtle tiny"
                        >by {{ who(o.grantedBy) }} · {{ when(o.grantedAt) }}</span
                      >
                    </div>
                    <status-pill
                      [status]="o.isEnabled ? 'Allowed' : 'Denied'"
                      [tone]="o.isEnabled ? 'success' : 'danger'"
                    />
                    <button
                      glass-button
                      size="sm"
                      variant="ghost"
                      type="button"
                      [loading]="busyUser() === o.userId"
                      (click)="resetOverride(d.feature, o)"
                    >
                      {{ copy.reset }}
                    </button>
                  </li>
                }
              </ul>
            } @else {
              <p class="muted small">{{ copy.emptyOverrides }}</p>
            }
          </glass-card>
        </div>

        <glass-card heading="Recent changes">
          <a
            card-actions
            class="small"
            routerLink="/ops/access/audit"
            [queryParams]="{ feature: d.feature.featureCode }"
            >Full history</a
          >
          @if (recent.value()?.items?.length) {
            <div class="audit">
              @for (e of recent.value()!.items; track e.id) {
                <audit-entry [entry]="e" [featureName]="nameOf" [userName]="userName" />
              }
            </div>
          } @else if (recent.isLoading()) {
            <skeleton [lines]="4" />
          } @else {
            <p class="muted small">No changes recorded yet.</p>
          }
        </glass-card>
      </div>
    } @else if (detail.error()) {
      <access-nav />
      <empty-state heading="Feature not found" [message]="errorText()" [icon]="i.Users">
        <a glass-button size="sm" routerLink="/ops/access">Back to the catalog</a>
      </empty-state>
    } @else {
      <skeleton height="34px" width="40%" />
      <div class="split block"><skeleton [lines]="8" /><skeleton [lines]="8" /></div>
    }
  `,
  styles: `
    .block {
      margin-top: var(--s-4);
    }
    .stack {
      --stack-gap: var(--s-4);
    }
    .head-grid {
      display: grid;
      gap: var(--s-4);
      align-items: start;
    }
    @media (min-width: 900px) {
      .head-grid {
        grid-template-columns: 1fr auto;
      }
    }
    .switch {
      display: grid;
      justify-items: start;
      gap: 4px;
    }
    .sw-label {
      font-size: var(--fs-xs);
      font-weight: 600;
      color: var(--text-3);
      text-transform: uppercase;
      letter-spacing: 0.05em;
    }
    .badges {
      display: flex;
      gap: 6px;
    }
    .off {
      margin-top: var(--s-3);
    }
    .roles,
    .overrides {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
    }
    .roles li,
    .overrides li {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--s-2) var(--s-3);
      padding: var(--s-2) 0;
      border-bottom: 1px solid var(--field-border);
    }
    .roles li:last-child,
    .overrides li:last-child {
      border-bottom: 0;
    }
    .role-text,
    .ov-text {
      display: grid;
      gap: 2px;
      min-width: 0;
      flex: 1 1 180px;
    }
    .roles .banner {
      margin-bottom: var(--s-2);
    }
    .tiny {
      font-size: var(--fs-xs);
    }
    .small {
      font-size: var(--fs-sm);
    }
    a.small {
      color: var(--accent-ink);
      font-weight: 600;
    }
  `,
})
export class FeatureDetail {
  readonly code = input.required<string>();
  private readonly api = inject(FeaturesApi);
  private readonly modal = inject(ModalService);
  private readonly toast = inject(ToastService);
  private readonly features = inject(FeatureService);
  private readonly crumbs = inject(BreadcrumbService);
  protected readonly directory = inject(UserDirectory);
  protected readonly i = { ArrowLeft, Pencil, UserPlus, Users };
  protected readonly copy = COPY;
  protected readonly roles = GRANTABLE_ROLES;

  protected readonly detail = rxResource({
    params: () => this.code(),
    stream: ({ params: code }) => this.api.get(code),
  });
  protected readonly recent = rxResource({
    params: () => this.code(),
    stream: ({ params: featureCode }) => this.api.audit({ featureCode, pageSize: 6 }),
  });
  protected readonly switching = signal(false);
  protected readonly busyRole = signal<string | null>(null);
  protected readonly busyUser = signal<string | null>(null);
  protected readonly errorText = computed(() => errorMessage(this.detail.error()));

  protected readonly nameOf = (c: string): string =>
    c === this.detail.value()?.feature.featureCode ? this.detail.value()!.feature.name : c;
  protected readonly userName = (id: string): string => this.directory.name(id);

  constructor() {
    void this.directory.load();
    effect(() => this.crumbs.detail.set(this.detail.value()?.feature.featureCode ?? null));
    inject(DestroyRef).onDestroy(() => this.crumbs.detail.set(null));
  }

  /** Public and admin-only features can't be granted (§3.4); returns why, or null. */
  protected locked(f: FeatureDto): string | null {
    if (f.isPublic) return COPY.publicHint;
    if (f.requiresAdmin) return COPY.adminOnlyHint;
    return null;
  }
  protected grant(d: FeatureDetailDto, role: string): RoleGrantDto | undefined {
    return d.roleGrants.find((g) => g.role === role);
  }
  protected granted(d: FeatureDetailDto, role: string): boolean {
    return this.grant(d, role)?.isEnabled ?? false;
  }
  protected grantMeta(d: FeatureDetailDto, role: string): string {
    const g = this.grant(d, role);
    if (!g) return 'No grant';
    return `${g.isEnabled ? 'Granted' : 'Withheld'} by ${this.who(g.grantedBy)} · ${this.when(g.grantedAt)}`;
  }
  protected plural(role: string): string {
    return rolePlural(role);
  }
  protected who(id: string | null | undefined): string {
    return this.directory.name(id);
  }
  protected when(v: string | null | undefined): string {
    return formatDateTime(v);
  }

  protected async toggleActive(f: FeatureDto, on: boolean): Promise<void> {
    this.switching.set(true);
    const changed = await confirmSwitch(this.modal, this.api, f, on);
    this.switching.set(false);
    if (changed) this.reload(on ? `${f.name} is on.` : `${f.name} is off for everyone.`);
  }

  /** Granting is one click; withholding from a whole role asks first (broad change). */
  protected toggleRole(f: FeatureDto, role: string, grant: boolean): void {
    if (grant) {
      this.busyRole.set(role);
      this.api.setRole(f.featureCode, role, true).subscribe({
        next: () => {
          this.busyRole.set(null);
          this.reload(`${f.name} granted to ${rolePlural(role)}.`);
        },
        error: (e: unknown) => {
          this.busyRole.set(null);
          this.toastError(e);
        },
      });
      return;
    }
    const data: ReasonPromptData = {
      title: `Withhold "${f.name}" from ${rolePlural(role)}?`,
      message: `Every ${roleLabel(role).toLowerCase()} loses it on their next request, unless a user override allows it.`,
      confirmLabel: 'Withhold',
      danger: true,
      reasonLabel: 'Reason (recommended)',
      submit: (reason) => this.api.setRole(f.featureCode, role, false, reason),
    };
    this.modal
      .open<boolean>(ReasonPromptDialog, data, 'glass-modal-title', 'narrow')
      .closed.subscribe((ok) => ok && this.reload(`${f.name} withheld from ${rolePlural(role)}.`));
  }

  protected addOverride(f: FeatureDto): void {
    this.modal.open<boolean>(OverrideDialog, f).closed.subscribe((ok) => ok && this.reload());
  }

  protected resetOverride(f: FeatureDto, o: UserOverrideDto): void {
    this.busyUser.set(o.userId);
    this.api.removeUser(f.featureCode, o.userId).subscribe({
      next: () => {
        this.busyUser.set(null);
        this.reload(`${o.fullName ?? 'User'} follows their role again.`);
      },
      error: (e: unknown) => {
        this.busyUser.set(null);
        this.toastError(e);
      },
    });
  }

  protected edit(f: FeatureDto): void {
    this.modal
      .open<FeatureDto>(FeatureFormDialog, { feature: f, categories: [] } satisfies FeatureFormData)
      .closed.subscribe((res) => res && this.reload());
  }

  private toastError(e: unknown): void {
    const code = (e as { code?: string }).code;
    if (code && FEATURE_ADMIN_MESSAGES[code])
      this.toast.show(FEATURE_ADMIN_MESSAGES[code], 'error');
    else this.toast.error(e);
  }

  private reload(message?: string): void {
    if (message) this.toast.success(message);
    this.detail.reload();
    this.recent.reload();
    void this.features.refresh();
  }
}
