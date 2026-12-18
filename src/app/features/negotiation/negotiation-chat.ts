import { HttpEventType } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { Subscription, firstValueFrom } from 'rxjs';
import {
  ArrowLeft,
  BadgeCheck,
  CircleDollarSign,
  Eye,
  LucideAngularModule,
  Paperclip,
  Send,
  Smartphone,
  X,
} from 'lucide-angular';
import { errorMessage, isApiError } from '../../core/api/api-error';
import { apiUrl } from '../../core/api/api.service';
import { OrdersApi } from '../../core/api/commerce.api';
import type {
  Negotiation,
  NegotiationMessage,
  NegotiationMessagePage,
} from '../../core/api/negotiation.types';
import { NegotiationsApi } from '../../core/api/negotiations.api';
import { formatDateTime } from '../../core/format/format';
import { useAction } from '../../core/state/action';
import {
  EmptyState,
  GlassButton,
  ModalService,
  Skeleton,
  StatusPill,
  ToastService,
} from '../../shared/ui';
import { AttachmentBubble } from './attachment-bubble';
import { ChatUnread } from './chat-unread';
import { EndNegotiationDialog, OfferSheet, OfferSheetData } from './negotiation-dialogs';
import {
  ChatMedia,
  NEGOTIATION_ERRORS,
  OFFER_LABELS,
  OFFER_TONES,
  STATUS_LABELS,
  STATUS_TONES,
  TEXT_MAX,
  chatMoney,
  compressImage,
  fileSize,
  kindOf,
  precheck,
} from './negotiation-utils';

const ACTIVE_MS = 4000;
const IDLE_MS = 15000;
const SLOW_MS = 10000;
const PAGE = 30;

/** A text not yet confirmed by the server (optimistic), or an upload in progress. */
interface Pending {
  key: string;
  kind: 'text' | 'upload';
  text: string;
  state: 'sending' | 'failed';
  error?: string;
  progress?: number;
  fileName?: string;
  sub?: Subscription;
  retry?: () => void;
}

type Row =
  | { type: 'day'; key: string; label: string }
  | { type: 'msg'; key: string; m: NegotiationMessage; first: boolean };

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const y = new Date();
  y.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/**
 * The negotiation chat (NEGOTIATION_CHAT_FRONTEND.md §5.3). Shared by "My chats" and the Hub inbox.
 * New messages arrive by polling `?after=n` with back-off (§6); `canSend` / `canOffer` come from
 * the server and are never re-derived here.
 */
@Component({
  selector: 'negotiation-chat',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LucideAngularModule,
    GlassButton,
    StatusPill,
    Skeleton,
    EmptyState,
    AttachmentBubble,
  ],
  templateUrl: './negotiation-chat.html',
  styleUrl: './negotiation-chat.scss',
})
export class NegotiationChat {
  readonly id = input.required<string>();
  /** Where "back" goes: `/chats` or `/ops/negotiations`. */
  readonly backLink = input('/chats');

  private readonly api = inject(NegotiationsApi);
  private readonly orders = inject(OrdersApi);
  private readonly media = inject(ChatMedia);
  private readonly modal = inject(ModalService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly unread = inject(ChatUnread);
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  private readonly fileInput = viewChild<ElementRef<HTMLInputElement>>('file');

  protected readonly i = {
    ArrowLeft,
    BadgeCheck,
    CircleDollarSign,
    Eye,
    Paperclip,
    Send,
    Smartphone,
    X,
  };
  protected readonly statusLabels = STATUS_LABELS;
  protected readonly statusTones = STATUS_TONES;
  protected readonly offerLabels = OFFER_LABELS;
  protected readonly offerTones = OFFER_TONES;
  protected readonly textMax = TEXT_MAX;

  protected readonly thread = signal<Negotiation | null>(null);
  protected readonly messages = signal<NegotiationMessage[]>([]);
  protected readonly pending = signal<Pending[]>([]);
  protected readonly hasOlder = signal(false);
  protected readonly loadingOlder = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly attachError = signal<string | null>(null);
  protected readonly action = useAction();
  protected readonly ordering = useAction();
  protected readonly text = new FormControl('', { nonNullable: true });
  private readonly textValue = toSignal(this.text.valueChanges, { initialValue: '' });
  protected readonly textLength = computed(() => this.textValue().length);

  private last = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private delay = ACTIVE_MS;
  private polling = false;
  private stickToBottom = true;
  private readonly limits = toSignal(this.media.limits$);

  // ---------- derived ----------
  protected readonly watching = computed(() => {
    const t = this.thread();
    return !!t && t.mySide === null;
  });
  /** The other party as this viewer sees them. */
  protected readonly other = computed(() => {
    const t = this.thread();
    if (!t) return null;
    return t.mySide === 'Counterparty' ? t.customer : t.counterparty;
  });
  protected readonly photo = computed(() => {
    const url = this.thread()?.subject.photoUrl;
    return url ? apiUrl(url) : null;
  });
  /** "Listed at" for a listing, "Asking" for a phone being sold to the Hub. */
  protected readonly priceContext = computed(() => {
    const t = this.thread();
    if (!t || t.startingPriceSle === null) return null;
    return `${t.subject.type === 'Intake' ? 'Asking' : 'Listed at'} ${chatMoney(t.startingPriceSle)}`;
  });
  /** Is this viewer the one paying? Decides "Agree to buy" vs "Agree to sell". */
  protected readonly iAmBuying = computed(() => {
    const t = this.thread();
    if (!t) return false;
    return t.subject.type === 'Listing' ? t.mySide === 'Customer' : t.mySide === 'Counterparty';
  });
  protected readonly rows = computed<Row[]>(() => {
    const out: Row[] = [];
    let day = '';
    let prev: NegotiationMessage | null = null;
    for (const m of this.messages()) {
      const d = new Date(m.sentAt).toDateString();
      if (d !== day) {
        day = d;
        out.push({ type: 'day', key: `d-${d}`, label: dayLabel(m.sentAt) });
        prev = null;
      }
      const first =
        !prev ||
        prev.senderSide !== m.senderSide ||
        prev.kind === 'System' ||
        m.kind === 'System' ||
        new Date(m.sentAt).getTime() - new Date(prev.sentAt).getTime() > 5 * 60_000;
      out.push({ type: 'msg', key: m.id, m, first });
      prev = m;
    }
    return out;
  });
  protected readonly accept = computed(() => {
    const l = this.limits();
    return l
      ? [...l.image.types, 'image/*', ...l.video.types, ...l.file.types].join(',')
      : 'image/*,video/mp4,video/webm,video/3gpp,application/pdf';
  });

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => void this.open(id));
    });
    // The composer follows the server's canSend flag.
    effect(() => {
      const can = this.thread()?.canSend ?? false;
      untracked(() =>
        can ? this.text.enable({ emitEvent: false }) : this.text.disable({ emitEvent: false }),
      );
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') this.schedule(0);
    };
    document.addEventListener('visibilitychange', onVisible);
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', onVisible);
      this.stop();
      this.pending().forEach((p) => p.sub?.unsubscribe());
    });
  }

  // ---------- loading & polling (§6) ----------
  private async open(id: string): Promise<void> {
    this.stop();
    this.thread.set(null);
    this.messages.set([]);
    this.pending.set([]);
    this.loadError.set(null);
    this.last = 0;
    this.delay = ACTIVE_MS;
    try {
      const page = await firstValueFrom(this.api.messages(id, { limit: PAGE }));
      if (id !== this.id()) return;
      this.applyPage(page, 'replace');
      this.stickToBottom = true;
      this.scrollToBottom();
      this.markRead();
      this.delay = ACTIVE_MS;
      this.schedule(this.delay);
    } catch (e) {
      this.loadError.set(
        isApiError(e) && (e.status === 404 || e.status === 403)
          ? "This conversation isn't available."
          : errorMessage(e, 'Could not load this conversation.'),
      );
    }
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.tick(), ms);
  }
  private stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
  private slowNetwork(): boolean {
    const c = (
      navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }
    ).connection;
    return (
      !!c && (c.saveData === true || c.effectiveType === '2g' || c.effectiveType === 'slow-2g')
    );
  }

  private async tick(): Promise<void> {
    if (!this.thread() || this.polling) return;
    if (document.visibilityState !== 'visible') {
      this.schedule(IDLE_MS);
      return;
    }
    this.polling = true;
    const id = this.id();
    try {
      const page = await firstValueFrom(this.api.messages(id, { after: this.last }));
      if (id !== this.id()) return;
      const fresh = this.applyPage(page, 'append');
      if (fresh) {
        this.markRead();
        this.delay = ACTIVE_MS;
      } else {
        this.delay = Math.min(this.delay * 1.5, IDLE_MS);
      }
    } catch {
      this.delay = IDLE_MS;
    } finally {
      this.polling = false;
      const floor = this.slowNetwork() ? SLOW_MS : 0;
      this.schedule(Math.max(this.delay, floor));
    }
  }

  /** Merges a page, de-duped by id. Returns true when anything new arrived. */
  private applyPage(page: NegotiationMessagePage, mode: 'replace' | 'append' | 'prepend'): boolean {
    this.thread.set(page.negotiation);
    if (mode !== 'append') this.hasOlder.set(page.hasOlder);
    const before = this.messages();
    const merged = mode === 'replace' ? page.items : this.upsert(before, page.items);
    this.messages.set(merged);
    // The cursor only advances from what the server returned, never from my own sends: a message
    // the other side sent a moment before mine must not be skipped.
    const newest =
      mode === 'replace' ? page.negotiation.lastMessageNumber : (page.items.at(-1)?.number ?? 0);
    const fresh = newest > this.last;
    if (mode !== 'prepend') this.last = Math.max(this.last, newest);
    // A system note about an offer: fetch that offer again so its card shows the new status.
    for (const m of page.items) {
      if (m.relatedMessageId) void this.refreshOffer(m.relatedMessageId);
    }
    if (mode === 'append' && fresh) this.scrollToBottom();
    return mode === 'append' ? fresh : true;
  }

  private upsert(list: NegotiationMessage[], items: NegotiationMessage[]): NegotiationMessage[] {
    const byId = new Map(list.map((m) => [m.id, m]));
    for (const m of items) byId.set(m.id, m);
    return [...byId.values()].sort((a, b) => a.number - b.number);
  }

  private async refreshOffer(offerId: string): Promise<void> {
    const offer = this.messages().find((m) => m.id === offerId);
    if (!offer) return;
    try {
      const page = await firstValueFrom(
        this.api.messages(this.id(), { before: offer.number + 1, limit: 1 }),
      );
      const fresh = page.items.find((m) => m.id === offerId);
      if (fresh) this.messages.update((list) => this.upsert(list, [fresh]));
    } catch {
      // The next state refresh will fix it.
    }
  }

  private markRead(): void {
    const t = this.thread();
    if (!t || t.mySide === null || !this.last) return;
    this.api
      .read(t.id, this.last)
      .subscribe({ next: () => this.unread.refresh(), error: () => undefined });
  }

  protected async loadOlder(): Promise<void> {
    const first = this.messages()[0];
    const el = this.list()?.nativeElement;
    if (!first || this.loadingOlder()) return;
    this.loadingOlder.set(true);
    const height = el?.scrollHeight ?? 0;
    try {
      const page = await firstValueFrom(
        this.api.messages(this.id(), { before: first.number, limit: PAGE }),
      );
      this.applyPage(page, 'prepend');
      // Keep the reader where they were.
      requestAnimationFrame(() => {
        if (el) el.scrollTop += el.scrollHeight - height;
      });
    } catch (e) {
      this.toast.show(errorMessage(e, 'Could not load earlier messages.'), 'warning');
    } finally {
      this.loadingOlder.set(false);
    }
  }

  protected onScroll(): void {
    const el = this.list()?.nativeElement;
    if (!el) return;
    this.stickToBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }
  private scrollToBottom(force = false): void {
    if (!force && !this.stickToBottom) return;
    requestAnimationFrame(() => {
      const el = this.list()?.nativeElement;
      if (el) el.scrollTop = el.scrollHeight;
    });
  }

  /** After my own action: show the result now and poll straight away for the system note. */
  private afterAction(m?: NegotiationMessage | null): void {
    if (m && typeof m === 'object' && 'id' in m && 'number' in m) {
      this.messages.update((list) => this.upsert(list, [m]));
    }
    this.delay = ACTIVE_MS;
    this.schedule(0);
  }

  private async handle(e: unknown): Promise<void> {
    if (!isApiError(e)) return;
    if (
      [
        'negotiation_closed',
        'negotiation_not_open',
        'own_offer',
        'not_own_offer',
        'offer_not_pending',
        'listing_unavailable',
        'intake_closed',
        'already_purchased',
      ].includes(e.code ?? '')
    ) {
      await this.refreshThread();
    }
  }
  private async refreshThread(): Promise<void> {
    try {
      const t = await firstValueFrom(this.api.get(this.id()));
      this.thread.set(t);
    } catch {
      /* ignore */
    }
    this.schedule(0);
  }

  // ---------- sending ----------
  protected sendText(): void {
    const text = this.text.value.trim();
    if (!text || text.length > TEXT_MAX || !this.thread()?.canSend) return;
    this.text.setValue('');
    this.stickToBottom = true;
    this.queueText(text);
  }

  protected onKey(e: KeyboardEvent): void {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      this.sendText();
    }
  }

  private queueText(text: string, key = `t-${Date.now()}-${Math.random()}`): void {
    const send = () => {
      this.patchPending(key, { state: 'sending', error: undefined });
      this.api.sendText(this.id(), text).subscribe({
        next: (m) => {
          this.pending.update((p) => p.filter((x) => x.key !== key));
          this.messages.update((list) => this.upsert(list, [m]));
          this.scrollToBottom(true);
          this.delay = ACTIVE_MS;
        },
        error: (e: unknown) => {
          this.patchPending(key, { state: 'failed', error: this.errorText(e) });
          void this.handle(e);
        },
      });
    };
    this.pending.update((p) => [
      ...p.filter((x) => x.key !== key),
      { key, kind: 'text', text, state: 'sending', retry: send },
    ]);
    this.scrollToBottom(true);
    send();
  }

  protected retry(p: Pending): void {
    p.retry?.();
  }
  protected dismiss(p: Pending): void {
    p.sub?.unsubscribe();
    this.pending.update((list) => list.filter((x) => x.key !== p.key));
  }
  private patchPending(key: string, patch: Partial<Pending>): void {
    this.pending.update((list) => list.map((x) => (x.key === key ? { ...x, ...patch } : x)));
  }

  protected pickFile(): void {
    this.attachError.set(null);
    this.fileInput()?.nativeElement.click();
  }

  /** §7: refuse oversized or unsupported files before uploading; compress photos in the browser. */
  protected async onFile(e: Event): Promise<void> {
    const el = e.target as HTMLInputElement;
    const file = el.files?.[0];
    el.value = '';
    if (!file) return;
    const limits = this.limits() ?? (await firstValueFrom(this.media.limits$));
    const kind = kindOf(file, limits);
    const refused = precheck(file, kind, limits);
    if (refused) {
      this.attachError.set(refused);
      return;
    }
    let blob: Blob = file;
    let name = file.name;
    if (kind === 'Image') {
      try {
        ({ blob, name } = await compressImage(file, limits.image.max));
      } catch (err) {
        this.attachError.set(err instanceof Error ? err.message : 'This photo could not be sent.');
        return;
      }
    }
    const caption = this.text.value.trim().slice(0, TEXT_MAX) || undefined;
    if (caption) this.text.setValue('');
    this.upload(blob, name, caption);
  }

  private upload(
    blob: Blob,
    name: string,
    caption?: string,
    key = `u-${Date.now()}-${Math.random()}`,
  ): void {
    const start = () => {
      this.patchPending(key, { state: 'sending', progress: 0, error: undefined });
      const sub = this.api.uploadAttachment(this.id(), blob, name, caption).subscribe({
        next: (ev) => {
          if (ev.type === HttpEventType.UploadProgress && ev.total) {
            this.patchPending(key, { progress: Math.round((ev.loaded / ev.total) * 100) });
          } else if (ev.type === HttpEventType.Response && ev.body) {
            const m = ev.body;
            this.media.seed(m.id, blob);
            this.pending.update((p) => p.filter((x) => x.key !== key));
            this.messages.update((list) => this.upsert(list, [m]));
            this.scrollToBottom(true);
          }
        },
        error: (err: unknown) => {
          const msg =
            isApiError(err) && err.status === 413
              ? 'This file is too large to send.'
              : this.errorText(err);
          this.patchPending(key, { state: 'failed', error: msg });
          void this.handle(err);
        },
      });
      this.patchPending(key, { sub });
    };
    this.pending.update((p) => [
      ...p,
      {
        key,
        kind: 'upload',
        text: caption ?? '',
        fileName: name,
        state: 'sending',
        progress: 0,
        retry: start,
      },
    ]);
    this.scrollToBottom(true);
    start();
  }

  // ---------- offers ----------
  protected makeOffer(counter = false): void {
    const t = this.thread();
    if (!t?.canOffer) return;
    const data: OfferSheetData = {
      title: counter ? 'Make a counter-offer' : 'Make an offer',
      startingPriceSle: t.startingPriceSle,
      intake: t.subject.type === 'Intake' && t.mySide === 'Customer',
      submit: (price, note) => this.api.offer(t.id, price, note),
    };
    this.modal
      .open<NegotiationMessage>(OfferSheet, data, 'glass-modal-title', 'narrow')
      .closed.subscribe((m) => {
        if (!m) return;
        this.stickToBottom = true;
        this.afterAction(m);
        this.scrollToBottom(true);
      });
  }

  protected async acceptOffer(m: NegotiationMessage): Promise<void> {
    const t = this.thread();
    if (!t || !m.offer) return;
    const price = chatMoney(m.offer.priceSle);
    const ok = await this.modal.confirm({
      title: this.iAmBuying() ? `Agree to buy for ${price}?` : `Agree to sell for ${price}?`,
      message: 'This locks the price for this deal.',
      confirmLabel: 'Accept offer',
    });
    if (!ok) return;
    const res = await this.action.run(this.api.accept(t.id, m.id), {
      messages: NEGOTIATION_ERRORS,
    });
    if (res) this.toast.success(`Deal agreed at ${price}.`);
    else await this.refreshThread();
    this.afterAction(res);
  }
  protected async rejectOffer(m: NegotiationMessage): Promise<void> {
    const t = this.thread();
    if (!t) return;
    const res = await this.action.run(this.api.reject(t.id, m.id), {
      messages: NEGOTIATION_ERRORS,
    });
    if (!res) await this.refreshThread();
    this.afterAction(res);
  }
  protected async withdrawOffer(m: NegotiationMessage): Promise<void> {
    const t = this.thread();
    if (!t) return;
    const res = await this.action.run(this.api.withdraw(t.id, m.id), {
      messages: NEGOTIATION_ERRORS,
    });
    if (!res) await this.refreshThread();
    this.afterAction(res);
  }
  /** Only the pending offer can be answered; any other card shows its status chip. */
  protected isPending(m: NegotiationMessage): boolean {
    return m.offer?.status === 'Pending' && this.thread()?.pendingOffer?.id === m.id;
  }

  // ---------- thread actions ----------
  protected endNegotiation(): void {
    const t = this.thread();
    if (!t) return;
    this.modal
      .open<Negotiation>(EndNegotiationDialog, { id: t.id }, 'glass-modal-title', 'narrow')
      .closed.subscribe((res) => {
        if (!res) return;
        this.thread.set(res);
        this.afterAction();
      });
  }

  protected async startAgain(): Promise<void> {
    const t = this.thread();
    if (!t) return;
    const body =
      t.subject.type === 'Listing'
        ? { subjectType: 'Listing' as const, listingId: t.subject.id }
        : { subjectType: 'Intake' as const, intakeRequestId: t.subject.id };
    const res = await this.action.run(this.api.start(body), { messages: NEGOTIATION_ERRORS });
    if (!res) return;
    if (res.id !== t.id) {
      void this.router.navigate([this.backLink(), res.id]);
      return;
    }
    this.thread.set(res);
    this.afterAction();
  }

  /** Deal banner for buyers: the order charges the agreed price instead of the listed one. */
  protected async placeOrder(): Promise<void> {
    const t = this.thread();
    if (!t || t.subject.type !== 'Listing') return;
    const order = await this.ordering.run(this.orders.create({ listingIds: [t.subject.id] }), {
      messages: {
        listing_unavailable: 'This item was just sold or reserved by someone else.',
        own_listing: "You can't buy your own item.",
      },
    });
    if (order)
      void this.router.navigate(['/marketplace/orders', order.id], { queryParams: { placed: 1 } });
  }

  // ---------- display helpers ----------
  protected money(v: number | null | undefined): string {
    return chatMoney(v);
  }
  protected clock(iso: string): string {
    return new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  }
  protected full(iso: string): string {
    return formatDateTime(iso);
  }
  protected size(b: number): string {
    return fileSize(b);
  }
  protected offerAria(m: NegotiationMessage): string {
    const who = m.isMine ? 'Your offer' : `Offer from ${m.senderName ?? 'the other side'}`;
    const status = m.offer ? OFFER_LABELS[m.offer.status].toLowerCase() : '';
    const actions =
      this.isPending(m) && !m.isMine && !this.watching() ? '. Accept, decline or counter.' : '';
    return `${who}, ${this.money(m.offer?.priceSle)}, ${status}${actions}`;
  }
  private errorText(e: unknown): string {
    if (isApiError(e)) return (e.code && NEGOTIATION_ERRORS[e.code]) || e.message;
    return errorMessage(e, 'Not sent.');
  }
}
