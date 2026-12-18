import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injectable,
  computed,
  inject,
  input,
  output,
  signal,
  viewChildren,
} from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { firstValueFrom, Observable } from 'rxjs';
import { ChevronDown, LucideAngularModule } from 'lucide-angular';
import { UsersApi } from '../../../core/api/admin.api';
import {
  FEATURE_ADMIN_MESSAGES,
  FeatureAuditAction,
  FeatureAuditEntryDto,
  UserFeatureAccessDto,
} from '../../../core/api/features.api';
import type { Role, UserProfile } from '../../../core/api/types';
import { ROLE_LABELS } from '../../../core/auth/roles';
import { FeatureService } from '../../../core/features/feature.service';
import { formatDateTime, relativeTime } from '../../../core/format/format';
import { useAction } from '../../../core/state/action';
import { GlassButton, GlassInput, GlassModal, StatusPill, Tone } from '../../../shared/ui';

// ---------------------------------------------------------------------------------------------
// Copy (FRONTEND_FEATURE_FLAGS_README §6)

export const COPY = {
  adminOnlyHint: "Reserved for administrators. This can't be delegated.",
  publicHint: 'Available to everyone. Only the on/off switch applies.',
  reset: 'Reset to role default',
  emptyOverrides: 'No user-specific settings. Everyone follows their role.',
  emptyAudit: 'No changes match these filters.',
} as const;

const ROLE_PLURALS: Record<string, string> = {
  Admin: 'Administrators',
  OperationsLead: 'Operations leads',
  Technician: 'Technicians',
  FieldAgent: 'Field agents',
  Buyer: 'Buyers',
  Citizen: 'Citizens',
};

export function roleLabel(role: string): string {
  return ROLE_LABELS[role as Role] ?? role;
}
export function rolePlural(role: string): string {
  return ROLE_PLURALS[role] ?? role;
}

// ---------------------------------------------------------------------------------------------
// User directory: resolves user ids (grantedBy, audit targets) to names.

/**
 * Caches `GET /users` (Admin only) so ids in grants and audit entries can be shown as names.
 * Falls back to the id when a user isn't found or the list can't be read.
 */
@Injectable({ providedIn: 'root' })
export class UserDirectory {
  private readonly users = inject(UsersApi);
  private readonly byId = signal<ReadonlyMap<string, UserProfile>>(new Map());
  private loading: Promise<void> | null = null;

  /** Loads up to 1,000 users once per session; call again with `force` after an edit. */
  load(force = false): Promise<void> {
    if (this.loading && !force) return this.loading;
    this.loading = (async () => {
      const map = new Map<string, UserProfile>();
      try {
        for (let page = 1; page <= 10; page++) {
          const res = await firstValueFrom(this.users.list({ page, pageSize: 100 }));
          for (const u of res.items) map.set(u.id, u);
          if (page >= res.totalPages) break;
        }
      } catch {
        // Names are a nicety: ids are shown instead.
      }
      this.byId.set(map);
    })();
    return this.loading;
  }

  get(id: string | null | undefined): UserProfile | undefined {
    return id ? this.byId().get(id) : undefined;
  }

  /** "Fatmata Sesay", "System" for seeded rows, or a shortened id. */
  name(id: string | null | undefined): string {
    if (!id) return '—';
    if (id === 'system') return 'System';
    return this.byId().get(id)?.fullName ?? shortId(id);
  }
}

export function shortId(id: string): string {
  return id.length > 12 ? `${id.slice(0, 8)}…` : id;
}

// ---------------------------------------------------------------------------------------------
// Sub-navigation for the area

@Component({
  selector: 'access-nav',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RouterLinkActive],
  template: `
    <nav class="glass glass--subtle" aria-label="Features & access">
      <a
        routerLink="/ops/access"
        routerLinkActive="on"
        [routerLinkActiveOptions]="{ exact: true }"
        ariaCurrentWhenActive="page"
        >Catalog</a
      >
      <a routerLink="/ops/access/users" routerLinkActive="on" ariaCurrentWhenActive="page"
        >User access</a
      >
      <a routerLink="/ops/access/audit" routerLinkActive="on" ariaCurrentWhenActive="page"
        >Audit log</a
      >
    </nav>
  `,
  styles: `
    nav {
      display: inline-flex;
      gap: 4px;
      padding: 4px;
      margin-bottom: var(--s-4);
      border-radius: var(--r-pill);
      max-width: 100%;
      overflow-x: auto;
    }
    a {
      display: inline-flex;
      align-items: center;
      min-height: 40px;
      padding: 0 16px;
      border-radius: var(--r-pill);
      color: var(--text-2);
      font-size: var(--fs-sm);
      font-weight: 600;
      text-decoration: none;
      white-space: nowrap;
    }
    a:hover {
      color: var(--text-1);
      background: var(--neutral-bg);
    }
    a.on {
      background: var(--glass-fill-strong);
      color: var(--text-1);
      box-shadow: inset 0 0 0 1px var(--glass-edge);
    }
    a:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
  `,
})
export class AccessNav {}

// ---------------------------------------------------------------------------------------------
// Switch (global on/off, role grant)

/** A compact switch for table rows: `role="switch"` + `aria-checked`, 44px hit area. */
@Component({
  selector: 'feature-toggle',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <button
      type="button"
      role="switch"
      [attr.aria-checked]="checked()"
      [attr.aria-label]="label()"
      [attr.aria-describedby]="describedBy() || null"
      [attr.aria-busy]="busy() || null"
      [disabled]="disabled() || busy()"
      [attr.title]="title() || null"
      (click)="toggled.emit(!checked())"
    >
      <span class="track" aria-hidden="true"><span class="thumb"></span></span>
      @if (showText()) {
        <span class="txt">{{ checked() ? onText() : offText() }}</span>
      }
    </button>
  `,
  styles: `
    button {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      min-height: 44px;
      padding: 0 4px;
      border: 0;
      background: none;
      color: var(--text-2);
      font: inherit;
      font-size: var(--fs-sm);
      font-weight: 600;
      cursor: pointer;
    }
    button:disabled {
      cursor: not-allowed;
    }
    button:disabled .track {
      opacity: 0.5;
    }
    button[aria-busy='true'] .thumb {
      opacity: 0.6;
    }
    .track {
      position: relative;
      flex: none;
      width: 44px;
      height: 26px;
      border-radius: 999px;
      background: var(--neutral-bg);
      box-shadow: inset 0 0 0 1px var(--field-border);
      transition: background var(--dur-2);
    }
    .thumb {
      position: absolute;
      top: 3px;
      left: 3px;
      width: 20px;
      height: 20px;
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 1px 4px rgb(4 32 27 / 0.3);
      transition: transform var(--dur-3) var(--ease-spring);
    }
    button[aria-checked='true'] .track {
      background: var(--accent);
      box-shadow: none;
    }
    button[aria-checked='true'] .thumb {
      transform: translateX(18px);
    }
    button[aria-checked='true'] .txt {
      color: var(--text-1);
    }
    button:focus-visible {
      outline: none;
    }
    button:focus-visible .track {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    @media (prefers-reduced-motion: reduce) {
      .thumb {
        transition: none;
      }
    }
  `,
})
export class FeatureToggle {
  readonly checked = input.required<boolean>();
  readonly label = input.required<string>();
  readonly disabled = input(false);
  readonly busy = input(false);
  readonly title = input<string | null>(null);
  readonly describedBy = input<string | null>(null);
  readonly showText = input(false);
  readonly onText = input('On');
  readonly offText = input('Off');
  readonly toggled = output<boolean>();
}

// ---------------------------------------------------------------------------------------------
// Source badge (§4.3)

const SOURCE: Record<string, { tone: Tone; text: (a: UserFeatureAccessDto) => string }> = {
  RoleGrant: {
    tone: 'info',
    text: (a) =>
      a.grantingRoles.length
        ? `From role: ${a.grantingRoles.map(roleLabel).join(', ')}`
        : 'From role',
  },
  UserGrant: { tone: 'success', text: () => 'Allowed for this user' },
  UserDeny: { tone: 'danger', text: () => 'Denied for this user' },
  Admin: { tone: 'accent', text: () => 'Administrator' },
  Public: { tone: 'neutral', text: () => 'Public' },
  Disabled: { tone: 'neutral', text: () => 'Turned off for everyone' },
  None: { tone: 'neutral', text: () => 'Not granted' },
};

/** Explains WHY a user has (or lacks) a feature. Text always accompanies the colour. */
@Component({
  selector: 'source-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [StatusPill],
  template: `<status-pill [status]="access().source" [label]="text()" [tone]="tone()" />`,
})
export class SourceBadge {
  readonly access = input.required<UserFeatureAccessDto>();
  protected readonly tone = computed(() => SOURCE[this.access().source]?.tone ?? 'neutral');
  protected readonly text = computed(
    () => SOURCE[this.access().source]?.text(this.access()) ?? this.access().source,
  );
}

// ---------------------------------------------------------------------------------------------
// Three-way control: Role default / Allow / Deny

export type OverrideChoice = 'default' | 'allow' | 'deny';

const CHOICES: { id: OverrideChoice; label: string }[] = [
  { id: 'default', label: 'Role default' },
  { id: 'allow', label: 'Allow' },
  { id: 'deny', label: 'Deny' },
];

/** Radio-group pattern (roving tabindex, ←/→). Each segment is ≥44px tall for touch. */
@Component({
  selector: 'override-choice',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="seg"
      role="radiogroup"
      [attr.aria-label]="label()"
      [attr.aria-busy]="busy() || null"
    >
      @for (c of choices; track c.id; let i = $index) {
        <button
          #opt
          type="button"
          role="radio"
          [class]="'o-' + c.id"
          [attr.aria-checked]="value() === c.id"
          [tabIndex]="value() === c.id ? 0 : -1"
          [disabled]="disabled() || busy()"
          (click)="pick(c.id)"
          (keydown)="onKey($event, i)"
        >
          {{ c.label }}
        </button>
      }
    </div>
  `,
  styles: `
    .seg {
      display: inline-grid;
      grid-auto-flow: column;
      grid-auto-columns: 1fr;
      padding: 3px;
      gap: 2px;
      border-radius: var(--r-pill);
      background: var(--neutral-bg);
      box-shadow: inset 0 0 0 1px var(--field-border);
    }
    button {
      min-height: 38px;
      padding: 0 12px;
      border: 0;
      border-radius: var(--r-pill);
      background: transparent;
      color: var(--text-2);
      font: inherit;
      font-size: var(--fs-xs);
      font-weight: 650;
      white-space: nowrap;
      cursor: pointer;
    }
    button:disabled {
      cursor: not-allowed;
      opacity: 0.55;
    }
    button[aria-checked='true'] {
      background: var(--glass-fill-strong);
      color: var(--text-1);
      box-shadow: 0 1px 3px rgb(4 32 27 / 0.14);
    }
    button.o-allow[aria-checked='true'] {
      color: var(--success);
      box-shadow: inset 0 0 0 1px var(--success);
    }
    button.o-deny[aria-checked='true'] {
      color: var(--danger);
      box-shadow: inset 0 0 0 1px var(--danger);
    }
    button:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 1px;
    }
    @media (pointer: coarse) {
      button {
        min-height: 44px;
      }
    }
  `,
})
export class OverrideChoiceControl {
  readonly value = input.required<OverrideChoice>();
  readonly label = input.required<string>();
  readonly disabled = input(false);
  readonly busy = input(false);
  readonly changed = output<OverrideChoice>();
  protected readonly choices = CHOICES;
  private readonly buttons = viewChildren<ElementRef<HTMLButtonElement>>('opt');

  protected pick(id: OverrideChoice): void {
    if (id !== this.value()) this.changed.emit(id);
  }

  protected onKey(e: KeyboardEvent, i: number): void {
    const n = CHOICES.length;
    let next = i;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = (i + 1) % n;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = (i - 1 + n) % n;
    else return;
    e.preventDefault();
    this.buttons()[next]?.nativeElement.focus();
    this.pick(CHOICES[next].id);
  }
}

// ---------------------------------------------------------------------------------------------
// Audit entry with plain-language action and before → after diff (§4.4)

interface Segment {
  text: string;
  strong?: boolean;
}

export interface DiffRow {
  key: string;
  before: string;
  after: string;
}

function parse(json: string | null): Record<string, unknown> | null {
  if (!json) return null;
  try {
    const v: unknown = JSON.parse(json);
    return v && typeof v === 'object' && !Array.isArray(v)
      ? (v as Record<string, unknown>)
      : { value: v };
  } catch {
    return { value: json };
  }
}

function show(v: unknown): string {
  if (v === undefined) return '—';
  if (v === null) return 'null';
  return typeof v === 'string' ? v : JSON.stringify(v);
}

/** Changed fields only; on creation or removal, every field of the side that exists. */
export function auditDiff(oldValue: string | null, newValue: string | null): DiffRow[] {
  const a = parse(oldValue);
  const b = parse(newValue);
  const keys = [...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])];
  return keys
    .filter((k) => !a || !b || JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    .map((k) => ({ key: k, before: a ? show(a[k]) : '—', after: b ? show(b[k]) : '—' }));
}

/** "turned off **Export reports** for everyone", "allowed **X** for **Fatmata Sesay**", … */
export function auditPhrase(
  e: Pick<FeatureAuditEntryDto, 'action' | 'featureCode' | 'targetId' | 'targetType'>,
  featureName: (code: string) => string,
  userName: (id: string) => string,
): Segment[] {
  const f: Segment = { text: featureName(e.featureCode), strong: true };
  const target: Segment = {
    text:
      e.targetType === 'Role'
        ? rolePlural(e.targetId)
        : e.targetType === 'User'
          ? userName(e.targetId)
          : e.targetId,
    strong: true,
  };
  const t = (text: string): Segment => ({ text });
  const phrases: Record<FeatureAuditAction, Segment[]> = {
    Created: [t('created '), f],
    Updated: [t('edited '), f],
    Activated: [t('turned on '), f, t(' for everyone')],
    Deactivated: [t('turned off '), f, t(' for everyone')],
    RoleGranted: [t('granted '), f, t(' to '), target],
    RoleDenied: [t('withheld '), f, t(' from '), target],
    RoleGrantRemoved: [t('removed the '), target, t(' grant for '), f],
    UserGranted: [t('allowed '), f, t(' for '), target],
    UserDenied: [t('denied '), f, t(' for '), target],
    UserOverrideRemoved: [t('reset '), target, t(' to role defaults for '), f],
  };
  return phrases[e.action] ?? [t(`${e.action} `), f];
}

let auditSeq = 0;

@Component({
  selector: 'audit-entry',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <div class="line">
      <p class="what">
        <strong>{{ actor() }}</strong>
        @for (s of phrase(); track $index) {
          @if (s.strong) {
            <strong>{{ s.text }}</strong>
          } @else {
            {{ s.text }}
          }
        }
      </p>
      <time class="when subtle" [attr.datetime]="entry().changedAt" [attr.title]="exact()">{{
        ago()
      }}</time>
    </div>
    @if (entry().reason) {
      <p class="reason">“{{ entry().reason }}”</p>
    }
    @if (diff().length) {
      <button
        type="button"
        class="toggle"
        [attr.aria-expanded]="open()"
        [attr.aria-controls]="diffId"
        (click)="open.set(!open())"
      >
        <lucide-icon [img]="ChevronDown" [size]="14" aria-hidden="true" [class.up]="open()" />
        {{ open() ? 'Hide' : 'Show' }} changes
      </button>
      @if (open()) {
        <table class="diff" [id]="diffId">
          <caption class="sr-only">
            Before and after
          </caption>
          <thead>
            <tr>
              <th scope="col">Field</th>
              <th scope="col">Before</th>
              <th scope="col">After</th>
            </tr>
          </thead>
          <tbody>
            @for (d of diff(); track d.key) {
              <tr>
                <th scope="row" class="mono">{{ d.key }}</th>
                <td class="mono before">{{ d.before }}</td>
                <td class="mono after">{{ d.after }}</td>
              </tr>
            }
          </tbody>
        </table>
      }
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: 6px;
      padding: var(--s-3) 0;
      border-bottom: 1px solid var(--field-border);
      font-size: var(--fs-sm);
    }
    :host(:last-child) {
      border-bottom: 0;
    }
    .line {
      display: flex;
      flex-wrap: wrap;
      justify-content: space-between;
      gap: 4px var(--s-3);
    }
    .what {
      margin: 0;
      color: var(--text-2);
      min-width: 0;
    }
    .what strong {
      color: var(--text-1);
      font-weight: 650;
    }
    .when {
      font-size: var(--fs-xs);
      white-space: nowrap;
    }
    .reason {
      margin: 0;
      color: var(--text-2);
      font-style: italic;
    }
    .toggle {
      justify-self: start;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-height: 32px;
      padding: 0;
      border: 0;
      background: none;
      color: var(--accent-ink);
      font: inherit;
      font-size: var(--fs-xs);
      font-weight: 650;
      cursor: pointer;
    }
    .toggle lucide-icon {
      transition: transform var(--dur-2);
    }
    .toggle lucide-icon.up {
      transform: rotate(180deg);
    }
    .toggle:focus-visible {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
      border-radius: 4px;
    }
    .diff {
      width: 100%;
      border-collapse: collapse;
      font-size: var(--fs-xs);
      border-radius: var(--r-sm);
      overflow: hidden;
      background: var(--glass-fill-nested);
    }
    .diff th,
    .diff td {
      padding: 6px 10px;
      text-align: left;
      vertical-align: top;
      word-break: break-word;
      border-bottom: 1px solid var(--field-border);
    }
    .diff thead th {
      color: var(--text-3);
      font-weight: 650;
      text-transform: uppercase;
      letter-spacing: 0.04em;
    }
    .diff tbody th {
      color: var(--text-2);
      font-weight: 600;
    }
    .before {
      color: var(--danger);
      text-decoration: line-through;
      text-decoration-thickness: 1px;
    }
    .after {
      color: var(--success);
    }
  `,
})
export class AuditEntry {
  readonly entry = input.required<FeatureAuditEntryDto>();
  readonly featureName = input<(code: string) => string>((c) => c);
  readonly userName = input<(id: string) => string>((id) => id);
  protected readonly ChevronDown = ChevronDown;
  protected readonly open = signal(false);
  protected readonly diffId = `audit-diff-${++auditSeq}`;
  protected readonly actor = computed(
    () => this.entry().changedByName ?? this.userName()(this.entry().changedBy),
  );
  protected readonly phrase = computed(() =>
    auditPhrase(this.entry(), this.featureName(), this.userName()),
  );
  protected readonly diff = computed(() => auditDiff(this.entry().oldValue, this.entry().newValue));
  protected readonly ago = computed(() => relativeTime(this.entry().changedAt));
  protected readonly exact = computed(() => formatDateTime(this.entry().changedAt));
}

// ---------------------------------------------------------------------------------------------
// Confirm with an optional (or recommended) reason

export interface ReasonPromptData {
  title: string;
  message?: string;
  confirmLabel: string;
  danger?: boolean;
  /** "Reason (recommended)" for broad changes, "Reason (optional)" otherwise. */
  reasonLabel?: string;
  submit: (reason: string | null) => Observable<unknown>;
}

/** Global switch, role withhold: confirmation plus a reason that lands in the audit trail. */
@Component({
  selector: 'reason-prompt-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, GlassModal, GlassInput, GlassButton],
  template: `
    <glass-modal [heading]="data.title" [description]="data.message" (closed)="ref.close()">
      <form id="reason-prompt" (submit)="$event.preventDefault(); submit()">
        <glass-input
          [label]="data.reasonLabel ?? 'Reason (optional)'"
          [rows]="2"
          [maxlength]="300"
          [formControl]="reason"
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
          type="submit"
          form="reason-prompt"
          [variant]="data.danger ? 'danger' : 'primary'"
          [loading]="action.busy()"
        >
          {{ data.confirmLabel }}
        </button>
      </ng-container>
    </glass-modal>
  `,
  styles: `
    .form-error {
      margin-top: var(--s-3);
    }
  `,
})
export class ReasonPromptDialog {
  protected readonly data = inject<ReasonPromptData>(DIALOG_DATA);
  protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
  private readonly features = inject(FeatureService);
  protected readonly action = useAction();
  protected readonly reason = new FormControl('', {
    nonNullable: true,
    validators: [Validators.maxLength(300)],
  });

  async submit(): Promise<void> {
    if (this.reason.invalid) return;
    const res = await this.action.run(() => this.data.submit(this.reason.value.trim() || null), {
      messages: FEATURE_ADMIN_MESSAGES,
    });
    if (res !== undefined) {
      // The admin's own list changes too (a switched-off feature is off for Admins as well).
      void this.features.refresh();
      this.ref.close(true);
    }
  }
}

// ---------------------------------------------------------------------------------------------

/** For forms: UPPER_SNAKE_CASE (§3.4 "Use capitals and underscores, e.g. REPORTS_EXPORT."). */
export function upperSnake(c: { value: string }): { server: string } | null {
  const v = (c.value ?? '').trim();
  return !v || /^[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/.test(v)
    ? null
    : { server: 'Use capitals and underscores, e.g. REPORTS_EXPORT.' };
}
