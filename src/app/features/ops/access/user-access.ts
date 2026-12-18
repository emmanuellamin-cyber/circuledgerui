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
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { debounceTime } from 'rxjs';
import {
  ArrowLeft,
  CircleCheck,
  CircleSlash,
  KeyRound,
  LucideAngularModule,
  Users,
} from 'lucide-angular';
import { UsersApi } from '../../../core/api/admin.api';
import { errorMessage } from '../../../core/api/api-error';
import {
  FEATURE_ADMIN_MESSAGES,
  FeatureDto,
  FeaturesApi,
  UserFeatureAccessDto,
} from '../../../core/api/features.api';
import type { Role, UserProfile } from '../../../core/api/types';
import { ROLES, options } from '../../../core/enums/labels';
import { ROLE_LABELS } from '../../../core/auth/roles';
import { opt, urlQuery } from '../../../core/state/url-query';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassInput,
  GlassSelect,
  PageHeader,
  Paginator,
  Skeleton,
  StatusPill,
  ToastService,
} from '../../../shared/ui';
import { BreadcrumbService } from '../breadcrumb.service';
import { withAll } from '../shared/ops-dialogs';
import {
  AccessNav,
  COPY,
  OverrideChoice,
  OverrideChoiceControl,
  SourceBadge,
  UserDirectory,
  roleLabel,
  shortId,
} from './access-shared';

/** Admin › Features & access › User access: pick whose permissions to inspect. */
@Component({
  selector: 'user-access-picker',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassInput,
    GlassSelect,
    StatusPill,
    Paginator,
    Skeleton,
    EmptyState,
    AccessNav,
  ],
  template: `
    <page-header
      heading="Features & access"
      subheading="Pick a user to see everything they can do, and why."
    />
    <access-nav />
    <form
      class="filter-bar glass"
      role="search"
      aria-label="Find a user"
      (submit)="$event.preventDefault()"
    >
      <glass-input
        label="Search"
        placeholder="Name or email"
        [formControl]="search"
        autocomplete="off"
      />
      <glass-select label="Role" [options]="roleFilter" [formControl]="role" />
    </form>
    <glass-card padding="sm">
      <div [attr.aria-busy]="list.isLoading()">
        @if (list.isLoading() && !list.value()) {
          <skeleton [lines]="8" height="22px" />
        } @else if (list.error()) {
          <p class="form-error" role="alert">{{ errorText() }}</p>
        } @else if (list.value()?.items?.length) {
          <table class="data">
            <caption class="sr-only">
              Users
            </caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Roles</th>
                <th scope="col">Status</th>
                <th scope="col"><span class="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody>
              @for (u of list.value()!.items; track u.id) {
                <tr>
                  <td data-label="Name">
                    <a class="row-link" [routerLink]="['/ops/access/users', u.id]">{{
                      u.fullName
                    }}</a>
                    <div class="subtle tiny">{{ u.email }}</div>
                  </td>
                  <td data-label="Roles">{{ roleNames(u) }}</td>
                  <td data-label="Status">
                    <status-pill
                      [status]="u.isActive ? 'Active' : 'Inactive'"
                      [tone]="u.isActive ? 'success' : 'neutral'"
                    />
                  </td>
                  <td class="r">
                    <a class="perm" [routerLink]="['/ops/access/users', u.id]">
                      <lucide-icon [img]="i.KeyRound" [size]="14" aria-hidden="true" /> Permissions
                    </a>
                  </td>
                </tr>
              }
            </tbody>
          </table>
          <glass-paginator
            [page]="list.value()!.page"
            [pageSize]="list.value()!.pageSize"
            [total]="list.value()!.totalCount"
            [pages]="list.value()!.totalPages"
            (pageChange)="q.setPage($event)"
          />
        } @else {
          <empty-state
            heading="No users match"
            message="Try another name or role."
            [icon]="i.Users"
          />
        }
      </div>
    </glass-card>
  `,
  styles: `
    .tiny {
      font-size: var(--fs-xs);
    }
    .perm {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      min-height: 40px;
      color: var(--accent-ink);
      font-weight: 650;
      text-decoration: none;
    }
    .perm:hover {
      text-decoration: underline;
    }
  `,
})
export class UserAccessPicker {
  private readonly users = inject(UsersApi);
  protected readonly i = { KeyRound, Users };
  protected readonly roleFilter = withAll(options(ROLES, ROLE_LABELS), 'Any role');
  protected readonly q = urlQuery({ role: '', search: '' });
  protected readonly search = new FormControl(this.q.value().search, { nonNullable: true });
  protected readonly role = new FormControl(this.q.value().role, { nonNullable: true });
  protected readonly list = rxResource({
    params: () => ({ ...this.q.value(), page: this.q.page() }),
    stream: ({ params: p }) =>
      this.users.list({
        role: opt<Role>(p.role),
        search: p.search.trim() || undefined,
        page: p.page,
        pageSize: 20,
      }),
  });
  protected readonly errorText = computed(() => errorMessage(this.list.error()));

  constructor() {
    this.search.valueChanges
      .pipe(debounceTime(300), takeUntilDestroyed())
      .subscribe((search) => this.q.set({ search }));
    this.role.valueChanges.pipe(takeUntilDestroyed()).subscribe((role) => this.q.set({ role }));
  }

  protected roleNames(u: UserProfile): string {
    return u.roles.map(roleLabel).join(', ') || '—';
  }
}

interface AccessRow extends UserFeatureAccessDto {
  choice: OverrideChoice;
  /** Why the three-way control is hidden, or null when it's shown. */
  locked: string | null;
}

/** Admin › Features & access › one user (§4.3): every feature, has/hasn't, and why. */
@Component({
  selector: 'user-access',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    GlassInput,
    Skeleton,
    EmptyState,
    AccessNav,
    SourceBadge,
    OverrideChoiceControl,
  ],
  template: `
    <page-header [heading]="displayName()" [subheading]="subheading()">
      <a page-actions glass-button size="sm" routerLink="/ops/access/users"
        ><lucide-icon [img]="i.ArrowLeft" [size]="15" aria-hidden="true" /> All users</a
      >
    </page-header>
    <access-nav />

    @if (isAdminUser()) {
      <p class="banner info">
        Administrators automatically have every active feature, so there's nothing to override.
      </p>
    }

    <form
      class="filter-bar glass"
      role="search"
      aria-label="Filter this user's features"
      (submit)="$event.preventDefault()"
    >
      <glass-input
        label="Search"
        placeholder="Feature or code"
        [formControl]="search"
        autocomplete="off"
      />
      <div class="fb-actions" role="group" aria-label="Show">
        <button
          type="button"
          class="chip"
          [attr.aria-pressed]="onlyOverrides()"
          (click)="onlyOverrides.set(!onlyOverrides())"
        >
          Only overrides
        </button>
        <button
          type="button"
          class="chip"
          [attr.aria-pressed]="onlyMissing()"
          (click)="onlyMissing.set(!onlyMissing())"
        >
          Only what they can't do
        </button>
      </div>
      @if (!isAdminUser()) {
        <glass-input
          label="Reason for changes (optional)"
          [formControl]="reason"
          [maxlength]="300"
          hint="Added to each Allow, Deny or Reset below."
        />
      }
    </form>

    <div [attr.aria-busy]="access.isLoading()">
      @if (access.isLoading() && !access.value()) {
        <glass-card padding="sm"><skeleton [lines]="10" height="22px" /></glass-card>
      } @else if (access.error()) {
        <div class="form-error" role="alert">
          {{ errorText() }}
          <button glass-button size="sm" type="button" (click)="access.reload()">Retry</button>
        </div>
      } @else if (groups().length) {
        <p class="sr-only" role="status">{{ summary() }}</p>
        <p class="summary subtle">{{ summary() }}</p>
        @for (g of groups(); track g.category) {
          <glass-card padding="sm" class="group">
            <h2 class="cat">{{ g.category }}</h2>
            <table class="data">
              <caption class="sr-only">
                {{
                  g.category
                }}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Feature</th>
                  <th scope="col">Access</th>
                  <th scope="col">Why</th>
                  <th scope="col" class="r">Setting</th>
                </tr>
              </thead>
              <tbody>
                @for (a of g.items; track a.featureCode) {
                  <tr>
                    <td data-label="Feature">
                      <a class="row-link" [routerLink]="['/ops/access/features', a.featureCode]">{{
                        a.name
                      }}</a>
                      <div class="mono tiny subtle">{{ a.featureCode }}</div>
                    </td>
                    <td data-label="Access">
                      @if (a.hasAccess) {
                        <span class="has yes"
                          ><lucide-icon [img]="i.CircleCheck" [size]="16" aria-hidden="true" /> Can
                          use</span
                        >
                      } @else {
                        <span class="has no"
                          ><lucide-icon [img]="i.CircleSlash" [size]="16" aria-hidden="true" />
                          Can't use</span
                        >
                      }
                    </td>
                    <td data-label="Why"><source-badge [access]="a" /></td>
                    <td data-label="Setting" class="r">
                      @if (a.locked) {
                        <span class="subtle tiny">{{ a.locked }}</span>
                      } @else {
                        <override-choice
                          [value]="a.choice"
                          [label]="a.name + ' for ' + displayName()"
                          [busy]="busy() === a.featureCode"
                          (changed)="set(a, $event)"
                        />
                      }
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
            heading="Nothing to show"
            [message]="onlyOverrides() ? copy.emptyOverrides : 'No features match these filters.'"
            [icon]="i.KeyRound"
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
      margin: var(--s-2) var(--s-3);
      font-size: var(--fs-md, 1rem);
      font-weight: 650;
    }
    .summary {
      margin: 0 0 var(--s-3);
      font-size: var(--fs-sm);
    }
    .tiny {
      font-size: var(--fs-xs);
    }
    .has {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-weight: 600;
      white-space: nowrap;
    }
    .has.yes {
      color: var(--success);
    }
    .has.no {
      color: var(--text-3);
    }
    .chip {
      min-height: 44px;
      padding: 0 14px;
      border: 1px solid var(--field-border);
      border-radius: var(--r-pill);
      background: var(--glass-fill-nested);
      color: var(--text-2);
      font: inherit;
      font-size: var(--fs-sm);
      font-weight: 600;
      white-space: nowrap;
      cursor: pointer;
    }
    .chip[aria-pressed='true'] {
      border-color: var(--accent);
      background: var(--accent-soft);
      color: var(--text-1);
    }
    .chip:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    .banner {
      margin-bottom: var(--s-3);
    }
  `,
})
export class UserAccess {
  readonly userId = input.required<string>();
  private readonly api = inject(FeaturesApi);
  private readonly toast = inject(ToastService);
  private readonly crumbs = inject(BreadcrumbService);
  protected readonly directory = inject(UserDirectory);
  protected readonly i = { ArrowLeft, CircleCheck, CircleSlash, KeyRound };
  protected readonly copy = COPY;

  protected readonly access = rxResource({
    params: () => this.userId(),
    stream: ({ params: id }) => this.api.userAccess(id),
  });
  /** For `requiresAdmin` / `isPublic`, which the access rows don't carry. */
  private readonly catalog = rxResource({ stream: () => this.api.list() });
  protected readonly busy = signal<string | null>(null);
  protected readonly onlyOverrides = signal(false);
  protected readonly onlyMissing = signal(false);
  protected readonly search = new FormControl('', { nonNullable: true });
  protected readonly reason = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(300)],
  });
  private readonly needle = toSignal(this.search.valueChanges.pipe(debounceTime(200)), {
    initialValue: '',
  });
  protected readonly errorText = computed(() => errorMessage(this.access.error()));

  protected readonly user = computed(() => this.directory.get(this.userId()));
  protected readonly isAdminUser = computed(
    () =>
      this.user()?.roles.includes('Admin') ??
      (this.access.value() ?? []).some((a) => a.source === 'Admin'),
  );
  protected readonly displayName = computed(
    () => this.user()?.fullName ?? `User ${shortId(this.userId())}`,
  );
  protected readonly subheading = computed(() => {
    const u = this.user();
    if (!u) return 'Effective access to every feature.';
    const roles = u.roles.map(roleLabel).join(', ') || 'No role';
    return `${u.email} · ${roles}${u.isActive ? '' : ' · deactivated'}`;
  });

  private readonly byCode = computed(
    () =>
      new Map((this.catalog.value() ?? []).map((f) => [f.featureCode, f] as [string, FeatureDto])),
  );

  private readonly rows = computed<AccessRow[]>(() =>
    (this.access.value() ?? []).map((a) => {
      const f = this.byCode().get(a.featureCode);
      const locked = this.isAdminUser()
        ? 'Administrator'
        : a.source === 'Public' || f?.isPublic
          ? 'Public: switch only'
          : f?.requiresAdmin
            ? 'Admins only'
            : a.source === 'Disabled'
              ? 'Turned off for everyone'
              : null;
      const choice: OverrideChoice =
        a.source === 'UserGrant' ? 'allow' : a.source === 'UserDeny' ? 'deny' : 'default';
      return { ...a, choice, locked };
    }),
  );

  protected readonly groups = computed(() => {
    const n = this.needle().trim().toLowerCase();
    const rows = this.rows().filter(
      (a) =>
        (!this.onlyOverrides() || a.source === 'UserGrant' || a.source === 'UserDeny') &&
        (!this.onlyMissing() || !a.hasAccess) &&
        (!n || a.name.toLowerCase().includes(n) || a.featureCode.toLowerCase().includes(n)),
    );
    const cats = [...new Set(rows.map((a) => a.category))].sort();
    return cats.map((category) => ({
      category,
      items: rows
        .filter((a) => a.category === category)
        .sort((x, y) => x.name.localeCompare(y.name)),
    }));
  });

  protected readonly summary = computed(() => {
    const all = this.rows();
    const can = all.filter((a) => a.hasAccess).length;
    const overrides = all.filter((a) => a.source === 'UserGrant' || a.source === 'UserDeny').length;
    return `Can use ${can} of ${all.length} features · ${overrides} user-specific setting${overrides === 1 ? '' : 's'}`;
  });

  constructor() {
    void this.directory.load();
    effect(() => this.crumbs.detail.set(this.displayName()));
    inject(DestroyRef).onDestroy(() => this.crumbs.detail.set(null));
  }

  /** Role default → DELETE; Allow → PUT true; Deny → PUT false. One click each (§4.3). */
  protected set(a: AccessRow, choice: OverrideChoice): void {
    const reason = this.reason.value.trim() || null;
    const id = this.userId();
    const call =
      choice === 'default'
        ? this.api.removeUser(a.featureCode, id, reason)
        : this.api.setUser(a.featureCode, id, choice === 'allow', reason);
    this.busy.set(a.featureCode);
    call.subscribe({
      next: () => {
        this.busy.set(null);
        this.toast.success(
          choice === 'default'
            ? `${a.name}: back to role default.`
            : `${a.name}: ${choice === 'allow' ? 'allowed' : 'denied'} for ${this.displayName()}.`,
        );
        this.access.reload();
      },
      error: (e: unknown) => {
        this.busy.set(null);
        const code = (e as { code?: string }).code;
        if (code && FEATURE_ADMIN_MESSAGES[code]) {
          this.toast.show(FEATURE_ADMIN_MESSAGES[code], 'error');
        } else {
          this.toast.error(e);
        }
      },
    });
  }
}
