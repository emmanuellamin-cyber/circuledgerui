import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { rxResource, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { History, LucideAngularModule } from 'lucide-angular';
import { errorMessage } from '../../../core/api/api-error';
import { FeaturesApi, GRANTABLE_ROLES } from '../../../core/api/features.api';
import { urlQuery } from '../../../core/state/url-query';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassInput,
  GlassSelect,
  PageHeader,
  Paginator,
  SelectOption,
  Skeleton,
} from '../../../shared/ui';
import { AccessNav, AuditEntry, COPY, UserDirectory, rolePlural } from './access-shared';

/** Admin › Features & access › Audit log (§4.4): who changed what, when and why. */
@Component({
  selector: 'feature-audit-log',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    GlassInput,
    GlassSelect,
    Paginator,
    Skeleton,
    EmptyState,
    AccessNav,
    AuditEntry,
  ],
  template: `
    <page-header
      heading="Features & access"
      subheading="Every switch, grant and override, newest first. The trail can't be edited."
    />
    <access-nav />

    <form
      class="filter-bar glass"
      role="search"
      aria-label="Filter the audit log"
      (submit)="$event.preventDefault()"
    >
      <glass-select label="Feature" [options]="featureOptions()" [formControl]="feature" />
      <glass-select label="Target" [options]="targetOptions()" [formControl]="target" />
      <glass-select label="Changed by" [options]="actorOptions()" [formControl]="actor" />
      <glass-input label="From" type="date" [formControl]="from" />
      <glass-input label="To" type="date" [formControl]="to" />
      @if (filtered()) {
        <div class="fb-actions">
          <button type="button" class="link-btn" (click)="clear()">Clear</button>
        </div>
      }
    </form>

    <glass-card padding="sm">
      <div [attr.aria-busy]="log.isLoading()" class="log">
        @if (log.isLoading() && !log.value()) {
          <skeleton [lines]="8" height="22px" />
        } @else if (log.error()) {
          <div class="form-error" role="alert">
            {{ errorText() }}
            <button glass-button size="sm" type="button" (click)="log.reload()">Retry</button>
          </div>
        } @else if (log.value()?.items?.length) {
          <div class="entries">
            @for (e of log.value()!.items; track e.id) {
              <audit-entry [entry]="e" [featureName]="nameOf" [userName]="userName" />
            }
          </div>
          <glass-paginator
            [page]="log.value()!.page"
            [pageSize]="log.value()!.pageSize"
            [total]="log.value()!.totalCount"
            [pages]="log.value()!.totalPages"
            (pageChange)="q.setPage($event)"
          />
        } @else {
          <empty-state
            heading="No changes"
            [message]="filtered() ? copy.emptyAudit : 'Feature changes will be listed here.'"
            [icon]="i.History"
          />
        }
      </div>
    </glass-card>
  `,
  styles: `
    .log {
      padding: 0 var(--s-3);
    }
    .entries {
      display: grid;
    }
  `,
})
export class FeatureAuditLog {
  private readonly api = inject(FeaturesApi);
  protected readonly directory = inject(UserDirectory);
  protected readonly i = { History };
  protected readonly copy = COPY;

  protected readonly q = urlQuery({ feature: '', target: '', actor: '', from: '', to: '' });
  protected readonly feature = new FormControl(this.q.value().feature, { nonNullable: true });
  protected readonly target = new FormControl(this.q.value().target, { nonNullable: true });
  protected readonly actor = new FormControl(this.q.value().actor, { nonNullable: true });
  protected readonly from = new FormControl(this.q.value().from, { nonNullable: true });
  protected readonly to = new FormControl(this.q.value().to, { nonNullable: true });

  private readonly catalog = rxResource({ stream: () => this.api.list() });
  protected readonly log = rxResource({
    params: () => ({ ...this.q.value(), page: this.q.page() }),
    stream: ({ params: p }) =>
      this.api.audit({
        featureCode: p.feature || undefined,
        targetId: p.target || undefined,
        changedBy: p.actor || undefined,
        // Inclusive day range in UTC (Sierra Leone is UTC+0).
        from: p.from ? `${p.from}T00:00:00Z` : undefined,
        to: p.to ? `${p.to}T23:59:59Z` : undefined,
        page: p.page,
        pageSize: 25,
      }),
  });
  protected readonly errorText = computed(() => errorMessage(this.log.error()));
  protected readonly filtered = computed(() => Object.values(this.q.value()).some((v) => !!v));

  private readonly names = computed(
    () => new Map((this.catalog.value() ?? []).map((f) => [f.featureCode, f.name])),
  );
  protected readonly nameOf = (code: string): string => this.names().get(code) ?? code;
  protected readonly userName = (id: string): string => this.directory.name(id);

  protected readonly featureOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Any feature' },
    ...[...(this.catalog.value() ?? [])]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((f) => ({ value: f.featureCode, label: f.name })),
  ]);

  /** Roles plus every known user; `targetId` is a role name or a user id. */
  protected readonly targetOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Any target' },
    ...GRANTABLE_ROLES.map((r) => ({ value: r, label: `Role: ${rolePlural(r)}` })),
    ...this.people(),
  ]);
  protected readonly actorOptions = computed<SelectOption[]>(() => [
    { value: '', label: 'Anyone' },
    ...this.people(),
  ]);
  private readonly people = computed<SelectOption[]>(() => {
    // Re-evaluates once the directory has loaded (it reads a signal through `name`).
    const ids = new Set<string>();
    for (const e of this.log.value()?.items ?? []) {
      ids.add(e.changedBy);
      if (e.targetType === 'User') ids.add(e.targetId);
    }
    const chosen = [this.q.value().actor, this.q.value().target].filter(
      (v) => v && !GRANTABLE_ROLES.includes(v as never),
    );
    chosen.forEach((id) => ids.add(id));
    return [...ids]
      .filter((id) => id !== 'system')
      .map((id) => ({ value: id, label: this.directory.name(id) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  });

  constructor() {
    void this.directory.load();
    const bind = (c: FormControl<string>, key: 'feature' | 'target' | 'actor' | 'from' | 'to') =>
      c.valueChanges.pipe(takeUntilDestroyed()).subscribe((v) => this.q.set({ [key]: v }));
    bind(this.feature, 'feature');
    bind(this.target, 'target');
    bind(this.actor, 'actor');
    bind(this.from, 'from');
    bind(this.to, 'to');
  }

  protected clear(): void {
    for (const c of [this.feature, this.target, this.actor, this.from, this.to]) {
      c.setValue('', { emitEvent: false });
    }
    this.q.reset();
  }
}
