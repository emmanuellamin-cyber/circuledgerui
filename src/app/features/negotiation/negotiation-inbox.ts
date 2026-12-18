import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
} from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { LucideAngularModule, MessagesSquare, Smartphone } from 'lucide-angular';
import { errorMessage } from '../../core/api/api-error';
import { apiUrl } from '../../core/api/api.service';
import type {
  Negotiation,
  NegotiationMessage,
  NegotiationPage,
  NegotiationQuery,
  NegotiationStatus,
} from '../../core/api/negotiation.types';
import { Observable, forkJoin, map } from 'rxjs';
import { NegotiationsApi } from '../../core/api/negotiations.api';
import { relativeTime } from '../../core/format/format';
import { urlQuery } from '../../core/state/url-query';
import {
  EmptyState,
  GlassButton,
  GlassCard,
  GlassSwitch,
  GlassTab,
  GlassTabs,
  PageHeader,
  Paginator,
  Skeleton,
  StatusPill,
} from '../../shared/ui';
import { ReactiveFormsModule, FormControl } from '@angular/forms';
import { STATUS_LABELS, STATUS_TONES, chatMoney } from './negotiation-utils';

type Tab = 'all' | 'Open' | 'Agreed' | 'Ended';
type Scope = 'hub' | 'vendors';

/**
 * §5.2 inbox. `mine` = My chats (seller, buyer or vendor); `hub` = the back-office Hub inbox
 * (`hubOnly=true`), with a second scope for vendor threads that staff only observe.
 */
@Component({
  selector: 'negotiation-inbox',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    ReactiveFormsModule,
    LucideAngularModule,
    PageHeader,
    GlassCard,
    GlassButton,
    GlassTabs,
    GlassSwitch,
    StatusPill,
    Paginator,
    Skeleton,
    EmptyState,
  ],
  template: `
    <page-header
      [heading]="mode() === 'hub' ? 'Negotiations' : 'My chats'"
      [subheading]="
        mode() === 'hub'
          ? 'Price chats with sellers and buyers. Hub replies show as CircuLedger Hub.'
          : 'Price chats about phones and parts you are buying or selling.'
      "
    />
    <div class="filters">
      @if (mode() === 'hub') {
        <glass-tabs
          [tabs]="scopes"
          [selected]="scope()"
          (selectedChange)="q.set({ scope: $event })"
          ariaLabel="Whose threads"
        />
      }
      <glass-tabs
        [tabs]="tabs"
        [selected]="tab()"
        (selectedChange)="q.set({ status: $event })"
        ariaLabel="Status"
      />
      <glass-switch label="Unread only" [formControl]="unread" />
      @if (q.value().listingId || q.value().intakeRequestId) {
        <button
          type="button"
          class="link-btn"
          (click)="q.set({ listingId: '', intakeRequestId: '' })"
        >
          Show all items
        </button>
      }
    </div>

    <div [attr.aria-busy]="list.isLoading()">
      @if (list.isLoading() && !list.value()) {
        <skeleton [lines]="5" height="72px" />
      } @else if (list.error()) {
        <div class="form-error" role="alert">
          {{ errorText() }}
          <button glass-button size="sm" type="button" (click)="list.reload()">Retry</button>
        </div>
      } @else if (list.value()?.items?.length) {
        <ul class="threads">
          @for (n of list.value()!.items; track n.id) {
            <li>
              <a class="row glass" [routerLink]="[base(), n.id]" [class.unread]="n.unreadCount > 0">
                <span class="thumb">
                  @if (n.subject.photoUrl) {
                    <img [src]="photo(n.subject.photoUrl)" alt="" loading="lazy" />
                  } @else {
                    <lucide-icon [img]="i.Smartphone" [size]="22" aria-hidden="true" />
                  }
                </span>
                <span class="main">
                  <span class="top">
                    <strong class="title">{{ n.subject.title }}</strong>
                    <span class="when">{{ ago(n.lastMessageAt ?? n.createdAt) }}</span>
                  </span>
                  <span class="meta"
                    ><span class="mono">{{ n.subject.code }}</span> · {{ otherName(n) }}</span
                  >
                  <span class="preview">{{ preview(n.lastMessage) }}</span>
                </span>
                <span class="end">
                  <status-pill
                    [status]="n.status"
                    [label]="statusLabels[n.status]"
                    [tone]="statusTones[n.status]"
                  />
                  @if (n.unreadCount > 0) {
                    <span class="badge num" [attr.aria-label]="n.unreadCount + ' unread'">{{
                      n.unreadCount
                    }}</span>
                  }
                </span>
              </a>
            </li>
          }
        </ul>
        <glass-paginator
          [page]="list.value()!.page"
          [pageSize]="list.value()!.pageSize"
          [total]="list.value()!.totalCount"
          [pages]="list.value()!.totalPages"
          (pageChange)="q.setPage($event)"
        />
      } @else {
        <glass-card>
          <empty-state
            heading="No conversations yet"
            [message]="
              mode() === 'hub'
                ? 'Chats appear when sellers or buyers start negotiating.'
                : 'Make an offer on any listing to start one.'
            "
            [icon]="i.MessagesSquare"
          >
            @if (mode() === 'mine') {
              <a glass-button size="sm" variant="primary" routerLink="/marketplace"
                >Browse the marketplace</a
              >
            }
          </empty-state>
        </glass-card>
      }
    </div>
  `,
  styles: `
    .filters {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s-3);
      margin-bottom: var(--s-4);
    }
    .threads {
      list-style: none;
      margin: 0 0 var(--s-3);
      padding: 0;
      display: grid;
      gap: var(--s-2);
    }
    .row {
      display: flex;
      align-items: center;
      gap: var(--s-3);
      min-height: 72px;
      padding: var(--s-3);
      border-radius: var(--r-lg);
      color: var(--text-1);
      text-decoration: none;
    }
    .thumb {
      display: grid;
      place-items: center;
      flex: none;
      width: 52px;
      height: 52px;
      border-radius: var(--r-sm);
      overflow: hidden;
      background: var(--neutral-bg);
      color: var(--text-3);
    }
    .thumb img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .main {
      flex: 1;
      min-width: 0;
      display: grid;
      gap: 2px;
    }
    .top {
      display: flex;
      justify-content: space-between;
      gap: var(--s-2);
    }
    .title,
    .preview,
    .meta {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .title {
      font-weight: 600;
    }
    .unread .title,
    .unread .preview {
      font-weight: 700;
      color: var(--text-1);
    }
    .when,
    .meta {
      flex: none;
      font-size: var(--fs-xs);
      color: var(--text-3);
    }
    .preview {
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    .end {
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 6px;
    }
    .badge {
      min-width: 22px;
      padding: 0 7px;
      border-radius: var(--r-pill);
      background: var(--accent);
      color: var(--text-on-accent);
      font-size: 12px;
      line-height: 22px;
      text-align: center;
    }
    @media (max-width: 479.98px) {
      .end status-pill {
        display: none;
      }
    }
  `,
})
export class NegotiationInbox {
  readonly mode = input<'mine' | 'hub'>('mine');
  private readonly api = inject(NegotiationsApi);
  protected readonly i = { MessagesSquare, Smartphone };
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusTones = STATUS_TONES;
  protected readonly tabs: GlassTab<Tab>[] = [
    { id: 'all', label: 'All' },
    { id: 'Open', label: 'Open' },
    { id: 'Agreed', label: 'Agreed' },
    { id: 'Ended', label: 'Ended' },
  ];
  protected readonly scopes: GlassTab<Scope>[] = [
    { id: 'hub', label: 'Hub chats' },
    { id: 'vendors', label: 'Seller chats (observe)' },
  ];

  protected readonly q = urlQuery({
    status: 'all',
    scope: 'hub',
    unread: '',
    listingId: '',
    intakeRequestId: '',
  });
  protected readonly tab = computed(() => this.q.value().status as Tab);
  protected readonly scope = computed(() => this.q.value().scope as Scope);
  protected readonly base = computed(() =>
    this.mode() === 'hub' ? '/ops/negotiations' : '/chats',
  );
  protected readonly unread = new FormControl(this.q.value().unread === 'true', {
    nonNullable: true,
  });

  protected readonly list = rxResource({
    params: () => ({ ...this.q.value(), page: this.q.page(), mode: this.mode() }),
    stream: ({ params: p }) => {
      const status: NegotiationStatus | undefined =
        p.status === 'Open' || p.status === 'Agreed' ? p.status : undefined;
      const query = {
        status,
        unreadOnly: p.unread === 'true' || undefined,
        listingId: p.listingId || undefined,
        intakeRequestId: p.intakeRequestId || undefined,
        page: p.page,
        pageSize: 20,
      };
      const fetch = (q: NegotiationQuery): Observable<NegotiationPage> =>
        p.mode === 'hub'
          ? this.api.hub({ ...q, hubOnly: p.scope !== 'vendors' })
          : this.api.mine(q);
      if (p.status !== 'Ended') return fetch(query);
      // "Ended" covers Declined and Closed; the API filters one status at a time.
      return forkJoin([
        fetch({ ...query, status: 'Declined' }),
        fetch({ ...query, status: 'Closed' }),
      ]).pipe(
        map(([a, b]) => ({
          items: [...a.items, ...b.items].sort((x, y) =>
            (y.lastMessageAt ?? y.createdAt).localeCompare(x.lastMessageAt ?? x.createdAt),
          ),
          page: p.page,
          pageSize: a.pageSize,
          totalCount: a.totalCount + b.totalCount,
          totalPages: Math.max(a.totalPages, b.totalPages),
        })),
      );
    },
  });
  protected readonly errorText = computed(() => errorMessage(this.list.error()));

  constructor() {
    const sub = this.unread.valueChanges.subscribe((v) => this.q.set({ unread: v ? 'true' : '' }));
    // Keep the list fresh while it's open (§6: inbox badges every 30–60 s).
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') this.list.reload();
    }, 45_000);
    inject(DestroyRef).onDestroy(() => {
      sub.unsubscribe();
      clearInterval(timer);
    });
  }

  protected photo(url: string): string {
    return apiUrl(url);
  }
  protected ago(v: string): string {
    return relativeTime(v);
  }
  protected otherName(n: Negotiation): string {
    if (n.mySide === null) return `${n.customer.displayName} ↔ ${n.counterparty.displayName}`;
    const o = n.mySide === 'Counterparty' ? n.customer : n.counterparty;
    return o.isHub ? 'CircuLedger Hub' : o.displayName;
  }
  protected preview(m: NegotiationMessage | null): string {
    if (!m) return 'No messages yet';
    const me = m.isMine ? 'You: ' : '';
    switch (m.kind) {
      case 'Offer':
        return `${me}Offer ${chatMoney(m.offer?.priceSle)}`;
      case 'Attachment':
        return `${me}${m.attachment?.kind === 'Image' ? 'Photo' : m.attachment?.kind === 'Video' ? 'Video' : 'File'}${m.text ? ': ' + m.text : ''}`;
      default:
        return `${me}${m.text ?? ''}`;
    }
  }
}
