import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { rxResource, takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { CircleAlert, CircleCheck, Coins, LucideAngularModule } from 'lucide-angular';
import { catchError, of } from 'rxjs';
import { errorMessage } from '../../../core/api/api-error';
import { FundsApi, PaymentsApi } from '../../../core/api/commerce.api';
import type { MonimeTransferPurpose, MonimeTransferStatus } from '../../../core/api/types.extra';
import type {
  FundTransactionReason,
  JournalAccount,
  JournalEntry,
  JournalEntryKind,
} from '../../../core/api/types';
import { F, NO_ACCESS } from '../../../core/features/feature-codes';
import { FeatureService } from '../../../core/features/feature.service';
import {
  FUND_REASON_LABELS,
  FUND_REASONS,
  JOURNAL_ACCOUNT_LABELS,
  JOURNAL_ACCOUNTS,
  JOURNAL_ENTRY_KINDS,
  JOURNAL_KIND_LABELS,
  MONIME_PURPOSE_LABELS,
  MONIME_PURPOSES,
  MONIME_STATUSES,
  options,
} from '../../../core/enums/labels';
import { formatDateTime, formatSle } from '../../../core/format/format';
import { useAction } from '../../../core/state/action';
import { opt, urlQuery } from '../../../core/state/url-query';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassSelect,
  GlassTab,
  GlassTabs,
  PageHeader,
  Paginator,
  Skeleton,
  StatTile,
  StatusPill,
  Tone,
} from '../../../shared/ui';
import { withAll } from '../shared/ops-dialogs';

type View = 'transactions' | 'journal' | 'monime';

/** Rounds to cents the same way the API does (half away from zero). */
function cents(v: number): number {
  return Math.round(v * 100) / 100;
}

/**
 * The account (§8.15): the Monime financial account. Buyers pay into it by checkout session and
 * sellers are paid out of it by payout. The balance is Monime's live one; there are no grants or
 * manual adjustments (money is added by depositing into the Monime account).
 */
@Component({
  selector: 'ops-funds',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    GlassSelect,
    GlassTabs,
    StatTile,
    StatusPill,
    Paginator,
    Skeleton,
    EmptyState,
  ],
  template: `
    <page-header
      heading="Account"
      subheading="Buyers pay into the Monime account by checkout, and sellers are paid out of it by mobile money."
    />

    @if (can.funds() && data.value(); as d) {
      <glass-card class="balance-card">
        <p class="balance-label">
          {{ d.account.name || 'Monime account' }}
          @if (d.account.financialAccountId) {
            <span class="mono tiny subtle">· {{ d.account.financialAccountId }}</span>
          }
        </p>
        @if (d.account.balanceSle !== null) {
          <p class="balance num">{{ money(d.account.balanceSle) }}</p>
        } @else {
          <p class="balance num muted-balance" aria-describedby="balance-error">—</p>
          <p id="balance-error" class="chip warn" role="status">
            <lucide-icon [img]="i.CircleAlert" [size]="14" aria-hidden="true" />
            Balance unavailable{{ d.account.error ? ': ' + d.account.error : '' }}
          </p>
        }
        <div class="balance-notes">
          <span>Live from Monime, read {{ when(d.account.fetchedAt) }}</span>
          @if (d.heldForPayoutsSle > 0) {
            <span>{{ money(d.heldForPayoutsSle) }} held for seller payouts</span>
          }
        </div>
        <p class="subtle tiny gap-note">
          To add money, deposit it into the Monime account. It shows here on the next read.
        </p>
      </glass-card>

      <div class="kpi-grid totals">
        <stat-tile label="Sales" [value]="money(d.totalSalesSle)" [subtle]="true" />
        <stat-tile
          label="Purchases"
          [value]="money(d.totalPurchasesSle)"
          caption="net of failed payouts"
          [subtle]="true"
        />
      </div>
    } @else if (data.isLoading()) {
      <skeleton height="148px" radius="22px" />
      <div class="kpi-grid totals">
        @for (n of [1, 2]; track n) {
          <skeleton height="92px" radius="22px" />
        }
      </div>
    }

    @if (can.funds() && trial.value(); as tb) {
      @if (tb.isBalanced) {
        <p class="banner ok block-sm" role="status">
          <lucide-icon [img]="i.CircleCheck" [size]="16" aria-hidden="true" />
          <span
            >Books balance. The account matches its journal and payouts pending ({{
              money(tb.pendingPayoutsSle)
            }}) match open purchases.
            <button class="link" type="button" (click)="view.set('journal')">Open journal</button>
            <span class="tiny">Checked {{ when(tb.generatedAt) }}.</span></span
          >
        </p>
      } @else {
        <div class="banner bad block-sm" role="alert">
          <lucide-icon [img]="i.CircleAlert" [size]="16" aria-hidden="true" />
          <div>
            <strong>Books don't balance.</strong>
            <ul class="issues">
              @if (tb.totalSle !== 0) {
                <li>Accounts sum to {{ money(tb.totalSle) }} instead of 0.</li>
              }
              @if (tb.unbalancedEntries) {
                <li>{{ tb.unbalancedEntries }} journal entries don't add up to 0.</li>
              }
              @if (tb.accountBalanceSle !== tb.accountJournalBalanceSle) {
                <li>
                  Account balance {{ money(tb.accountBalanceSle) }}, journal
                  {{ money(tb.accountJournalBalanceSle) }}.
                </li>
              }
              <li>Payouts pending: {{ money(tb.pendingPayoutsSle) }}.</li>
            </ul>
            <button class="link" type="button" (click)="view.set('journal')">Open journal</button>
          </div>
        </div>
      }
    }

    @if (can.funds()) {
      <glass-card padding="sm" class="block">
        <glass-tabs
          #tabs="glassTabs"
          class="view-tabs"
          ariaLabel="Account history view"
          [tabs]="views"
          [(selected)]="view"
        />
        <div [id]="tabs.panelId" role="tabpanel" [attr.aria-labelledby]="tabs.tabId(view())">
          @if (view() === 'transactions') {
            <form
              class="filters row"
              (submit)="$event.preventDefault()"
              aria-label="Filter history"
            >
              <glass-select label="Reason" [options]="reasonOptions" [formControl]="reason" />
            </form>
            <div [attr.aria-busy]="data.isLoading()">
              @if (data.error()) {
                <div class="form-error" role="alert">
                  {{ errorText() }}
                  <button glass-button size="sm" type="button" (click)="data.reload()">
                    Retry
                  </button>
                </div>
              } @else if (data.value()?.transactions?.items?.length) {
                <table class="data">
                  <caption class="sr-only">
                    Account history
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">When</th>
                      <th scope="col">Reason</th>
                      <th scope="col">Description</th>
                      <th scope="col" class="r">Amount</th>
                      <th scope="col" class="r">Balance after</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (t of data.value()!.transactions.items; track t.id) {
                      <tr>
                        <td data-label="When">{{ when(t.occurredAt) }}</td>
                        <td data-label="Reason">{{ reasonLabels[t.reason] }}</td>
                        <td data-label="Description" class="subtle">{{ t.description || '—' }}</td>
                        <td
                          data-label="Amount"
                          class="r num"
                          [class.pos]="t.direction === 'Credit'"
                          [class.neg]="t.direction === 'Debit'"
                        >
                          <span class="sr-only">{{ t.direction }}</span
                          >{{ t.direction === 'Debit' ? '−' : '+' }}{{ money(t.amountSle) }}
                        </td>
                        <td data-label="Balance after" class="r num">
                          {{ money(t.balanceAfterSle) }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
                <glass-paginator
                  [page]="data.value()!.transactions.page"
                  [pageSize]="data.value()!.transactions.pageSize"
                  [total]="data.value()!.transactions.totalCount"
                  [pages]="data.value()!.transactions.totalPages"
                  (pageChange)="q.setPage($event)"
                />
              } @else if (!data.isLoading()) {
                <empty-state
                  heading="No history yet"
                  message="Sales and phone purchases are listed here."
                />
              }
            </div>
          } @else if (view() === 'monime') {
            <p class="subtle tiny intro">
              Real money through Monime. Buyer payments are collected into the one Monime account
              and seller payouts are paid from it. Older "Legacy transfer" rows are from before the
              single account.
            </p>
            <form
              class="filters row"
              (submit)="$event.preventDefault()"
              aria-label="Filter Monime transfers"
            >
              <glass-select label="Type" [options]="purposeOptions" [formControl]="purpose" />
              <glass-select label="Status" [options]="statusOptions" [formControl]="mStatus" />
            </form>
            <div [attr.aria-busy]="transfers.isLoading()">
              @if (transfers.error()) {
                <div class="form-error" role="alert">
                  {{ transfersError() }}
                  <button glass-button size="sm" type="button" (click)="transfers.reload()">
                    Retry
                  </button>
                </div>
              } @else if (transfers.value()?.items?.length) {
                <table class="data">
                  <caption class="sr-only">
                    Monime transfers
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">When</th>
                      <th scope="col">Type</th>
                      <th scope="col" class="r">Amount</th>
                      <th scope="col">Status</th>
                      <th scope="col"><span class="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (m of transfers.value()!.items; track m.id) {
                      <tr>
                        <td data-label="When">
                          {{ when(m.createdAt) }}
                          @if (m.monimeId) {
                            <div class="subtle tiny mono">{{ m.monimeId }}</div>
                          }
                        </td>
                        <td data-label="Type">{{ purposeLabels[m.purpose] }}</td>
                        <td data-label="Amount" class="r num">{{ money(m.amountSle) }}</td>
                        <td data-label="Status">
                          <status-pill [status]="m.status" [tone]="transferTone(m.status)" />
                          @if (m.failureCode) {
                            <div class="subtle tiny">{{ failureText(m.failureCode) }}</div>
                          }
                          @if (m.status === 'Queued' && m.nextAttemptAt) {
                            <div class="subtle tiny">next try {{ when(m.nextAttemptAt) }}</div>
                          }
                        </td>
                        <td data-label="Actions" class="r actions-cell">
                          @if (m.monimeId && m.status !== 'Completed') {
                            <button
                              glass-button
                              size="sm"
                              type="button"
                              [disabled]="!can.move() || busyId() === m.id"
                              [attr.title]="
                                can.move() ? 'Ask Monime for the latest status' : noAccess
                              "
                              (click)="syncTransfer(m.id)"
                            >
                              Check
                            </button>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
                <glass-paginator
                  [page]="transfers.value()!.page"
                  [pageSize]="transfers.value()!.pageSize"
                  [total]="transfers.value()!.totalCount"
                  [pages]="transfers.value()!.totalPages"
                  (pageChange)="transfersPage.set($event)"
                />
              } @else if (!transfers.isLoading()) {
                <empty-state
                  heading="No Monime transfers"
                  [message]="
                    paymentsOn()
                      ? 'Online buyer payments and seller payouts appear here.'
                      : 'Monime is switched off on the API: no sales or purchases can be paid.'
                  "
                />
              }
              @if (transferAction.error(); as e) {
                <p class="form-error" role="alert">{{ e }}</p>
              }
            </div>
          } @else {
            <form
              class="filters row"
              (submit)="$event.preventDefault()"
              aria-label="Filter journal"
            >
              <glass-select label="Kind" [options]="kindOptions" [formControl]="kind" />
              <glass-select label="Account" [options]="accountOptions" [formControl]="account" />
            </form>
            <div [attr.aria-busy]="journal.isLoading()">
              @if (journal.error()) {
                <div class="form-error" role="alert">
                  {{ journalError() }}
                  <button glass-button size="sm" type="button" (click)="journal.reload()">
                    Retry
                  </button>
                </div>
              } @else if (journal.value()?.items?.length) {
                <ul class="journal">
                  @for (e of journal.value()!.items; track e.id) {
                    <li class="entry">
                      <div class="entry-head">
                        <status-pill [status]="e.kind" [label]="kindLabels[e.kind]" tone="info" />
                        <span class="subtle tiny">{{ when(e.occurredAt) }}</span>
                      </div>
                      <p class="flow">{{ flow(e) }}</p>
                      @if (e.description) {
                        <p class="subtle tiny">{{ e.description }}</p>
                      }
                      <table class="lines">
                        <caption class="sr-only">
                          Journal lines
                        </caption>
                        <thead class="sr-only">
                          <tr>
                            <th scope="col">Account</th>
                            <th scope="col">Amount</th>
                          </tr>
                        </thead>
                        <tbody>
                          @for (l of e.lines; track $index) {
                            <tr>
                              <td>
                                {{ accountLabels[l.account] }}
                                @if (l.reason) {
                                  <span class="subtle tiny">· {{ reasonLabels[l.reason] }}</span>
                                }
                              </td>
                              <td
                                class="r num"
                                [class.pos]="l.amountSle > 0"
                                [class.neg]="l.amountSle < 0"
                              >
                                {{ l.amountSle > 0 ? '+' : l.amountSle < 0 ? '−' : ''
                                }}{{ money(abs(l.amountSle)) }}
                              </td>
                            </tr>
                          }
                        </tbody>
                      </table>
                    </li>
                  }
                </ul>
                <glass-paginator
                  [page]="journal.value()!.page"
                  [pageSize]="journal.value()!.pageSize"
                  [total]="journal.value()!.totalCount"
                  [pages]="journal.value()!.totalPages"
                  (pageChange)="journalPage.set($event)"
                />
              } @else if (!journal.isLoading()) {
                <empty-state
                  heading="No journal entries"
                  message="Every money movement is a double-entry journal entry."
                />
              }
            </div>
          }
        </div>
      </glass-card>
    }
  `,
  styles: `
    .block {
      display: block;
      margin-top: var(--s-4);
    }
    .block-sm {
      margin-top: var(--s-3);
    }
    .balance-card {
      display: block;
    }
    .balance-label {
      margin: 0;
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    .balance {
      margin: 4px 0 var(--s-2);
      font-size: clamp(2rem, 5vw, 2.75rem);
      font-weight: 500;
      letter-spacing: -0.02em;
      line-height: 1.1;
    }
    .balance-notes {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s-2) var(--s-4);
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    .chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 2px 10px;
      border-radius: 999px;
    }
    .chip.warn {
      background: var(--warning-bg);
      color: var(--warning);
      margin: 0 0 var(--s-2);
    }
    .muted-balance {
      color: var(--text-3);
    }
    .gap-note {
      margin: var(--s-2) 0 0;
    }
    .totals {
      margin-top: var(--s-3);
    }
    .view-tabs {
      margin-bottom: var(--s-3);
    }
    .filters {
      --row-gap: var(--s-2);
      margin-bottom: var(--s-3);
    }
    .filters > * {
      min-width: 160px;
      flex: 1;
    }
    .tiny {
      font-size: var(--fs-xs);
    }
    .issues {
      margin: 4px 0 0;
      padding-left: 18px;
    }
    .link {
      background: none;
      border: 0;
      padding: 0;
      margin-left: 4px;
      color: var(--accent);
      font: inherit;
      text-decoration: underline;
      cursor: pointer;
    }
    .intro {
      margin-bottom: var(--s-3);
    }
    .actions-cell {
      white-space: nowrap;
    }
    .journal {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      gap: var(--s-2);
    }
    .entry {
      padding: var(--s-3);
      border-radius: var(--r-sm);
      background: var(--neutral-bg);
    }
    .entry-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--s-2);
    }
    .flow {
      margin: var(--s-2) 0 2px;
      font-weight: 600;
      font-size: var(--fs-sm);
    }
    .lines {
      width: 100%;
      margin-top: var(--s-2);
      border-collapse: collapse;
      font-size: var(--fs-sm);
    }
    .lines td {
      padding: 3px 0;
    }
    .lines .r {
      text-align: right;
      white-space: nowrap;
    }
  `,
})
export class OpsFunds {
  private readonly api = inject(FundsApi);
  private readonly payments = inject(PaymentsApi);
  private readonly features = inject(FeatureService);
  protected readonly i = { Coins, CircleCheck, CircleAlert };
  protected readonly reasonLabels = FUND_REASON_LABELS;
  protected readonly accountLabels = JOURNAL_ACCOUNT_LABELS;
  protected readonly kindLabels = JOURNAL_KIND_LABELS;
  protected readonly reasonOptions = withAll(
    options(FUND_REASONS, FUND_REASON_LABELS),
    'Any reason',
  );
  protected readonly kindOptions = withAll(
    options(JOURNAL_ENTRY_KINDS, JOURNAL_KIND_LABELS),
    'Any kind',
  );
  protected readonly accountOptions = withAll(
    options(JOURNAL_ACCOUNTS, JOURNAL_ACCOUNT_LABELS),
    'Any account',
  );
  protected readonly noAccess = NO_ACCESS;
  protected readonly can = {
    funds: computed(() => this.features.has(F.FUNDS_VIEW)),
    move: computed(() => this.features.has(F.FUNDS_RECORD_MOVEMENT)),
  };
  protected readonly views: GlassTab<View>[] = [
    { id: 'transactions', label: 'History' },
    { id: 'journal', label: 'Journal' },
    { id: 'monime', label: 'Monime' },
  ];
  protected readonly view = signal<View>('transactions');

  protected readonly q = urlQuery({ reason: '' });
  protected readonly reason = new FormControl(this.q.value().reason, { nonNullable: true });
  protected readonly data = rxResource({
    params: () => (this.can.funds() ? { ...this.q.value(), page: this.q.page() } : undefined),
    stream: ({ params: p }) =>
      this.api.overview({
        reason: opt<FundTransactionReason>(p.reason),
        page: p.page,
        pageSize: 20,
      }),
  });

  protected readonly kind = new FormControl('', { nonNullable: true });
  protected readonly account = new FormControl('', { nonNullable: true });
  private readonly kindValue = toSignal(this.kind.valueChanges, { initialValue: '' });
  private readonly accountValue = toSignal(this.account.valueChanges, { initialValue: '' });
  protected readonly journalPage = signal(1);
  protected readonly journal = rxResource({
    params: () =>
      this.can.funds() && this.view() === 'journal'
        ? { kind: this.kindValue(), account: this.accountValue(), page: this.journalPage() }
        : undefined,
    stream: ({ params: p }) =>
      this.api.journal({
        kind: opt<JournalEntryKind>(p.kind),
        account: opt<JournalAccount>(p.account),
        page: p.page,
        pageSize: 20,
      }),
  });

  // ---- Monime transfers (§8.21) ----
  protected readonly purposeLabels = MONIME_PURPOSE_LABELS;
  protected readonly purposeOptions = withAll(
    options(MONIME_PURPOSES, MONIME_PURPOSE_LABELS),
    'All types',
  );
  protected readonly statusOptions = withAll(options(MONIME_STATUSES), 'Any status');
  protected readonly purpose = new FormControl('', { nonNullable: true });
  protected readonly mStatus = new FormControl('', { nonNullable: true });
  private readonly purposeValue = toSignal(this.purpose.valueChanges, { initialValue: '' });
  private readonly mStatusValue = toSignal(this.mStatus.valueChanges, { initialValue: '' });
  protected readonly transfersPage = signal(1);
  protected readonly busyId = signal<string | null>(null);
  protected readonly transferAction = useAction();
  protected readonly transfers = rxResource({
    params: () =>
      this.can.funds() && this.view() === 'monime'
        ? { purpose: this.purposeValue(), status: this.mStatusValue(), page: this.transfersPage() }
        : undefined,
    stream: ({ params: p }) =>
      this.payments.transfers({
        purpose: opt<MonimeTransferPurpose>(p.purpose),
        status: opt<MonimeTransferStatus>(p.status),
        page: p.page,
        pageSize: 20,
      }),
  });
  protected readonly transfersError = computed(() => errorMessage(this.transfers.error()));
  private readonly paymentsConfig = rxResource({
    params: () => this.can.funds() || undefined,
    stream: () => this.payments.config().pipe(catchError(() => of(null))),
  });
  protected readonly paymentsOn = computed(() => !!this.paymentsConfig.value()?.enabled);

  protected readonly trial = rxResource({
    params: () => this.can.funds() || undefined,
    stream: () => this.api.trialBalance(),
  });

  protected readonly errorText = computed(() => errorMessage(this.data.error()));
  protected readonly journalError = computed(() => errorMessage(this.journal.error()));

  constructor() {
    this.reason.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((reason) => this.q.set({ reason }));
    this.kind.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.journalPage.set(1));
    this.account.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.journalPage.set(1));
    this.purpose.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.transfersPage.set(1));
    this.mStatus.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.transfersPage.set(1));
  }

  protected transferTone(s: MonimeTransferStatus): Tone {
    switch (s) {
      case 'Completed':
        return 'success';
      case 'Failed':
        return 'danger';
      case 'Queued':
      case 'Pending':
      case 'Processing':
        return 'warning';
      default:
        return 'neutral';
    }
  }
  protected failureText(code: string): string {
    switch (code) {
      case 'single_account':
        return 'Cancelled: no longer needed with one account';
      case 'needs_review':
        return 'Needs review: check Monime';
      case 'paid_after_cancel':
        return 'Paid after the order was cancelled: refund or reinstate it';
      default:
        return code;
    }
  }
  protected async syncTransfer(id: string): Promise<void> {
    this.busyId.set(id);
    const res = await this.transferAction.run(this.payments.sync(id), {
      success: 'Status updated from Monime.',
      messages: { payments_disabled: 'Monime is switched off on the API.' },
    });
    this.busyId.set(null);
    if (res) {
      this.transfers.reload();
      this.data.reload();
      this.trial.reload();
    }
  }

  /** "from → to" summary: negative lines are sources, positive lines destinations. */
  protected flow(e: JournalEntry): string {
    const names = (pos: boolean) => [
      ...new Set(
        e.lines
          .filter((l) => (pos ? l.amountSle > 0 : l.amountSle < 0))
          .map((l) => this.accountLabels[l.account]),
      ),
    ];
    const total = e.lines.reduce((s, l) => s + (l.amountSle > 0 ? l.amountSle : 0), 0);
    return `${names(false).join(', ') || '—'} → ${names(true).join(', ') || '—'} · ${formatSle(cents(total))}`;
  }
  protected abs(v: number): number {
    return Math.abs(v);
  }
  protected money(v: number): string {
    return formatSle(v);
  }
  protected when(v: string): string {
    return formatDateTime(v);
  }
}
