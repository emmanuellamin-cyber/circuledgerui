import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { NegotiationsApi } from '../../core/api/negotiations.api';
import { AuthService } from '../../core/auth/auth.service';
import { F } from '../../core/features/feature-codes';
import { FeatureService } from '../../core/features/feature.service';

const EVERY_MS = 45_000;

/** Unread chats for nav badges: `/negotiations/mine?unreadOnly=true&pageSize=1` → `totalCount` (§6). */
@Injectable({ providedIn: 'root' })
export class ChatUnread {
  private readonly api = inject(NegotiationsApi);
  private readonly auth = inject(AuthService);
  private readonly features = inject(FeatureService);
  private timer: ReturnType<typeof setInterval> | null = null;

  /** Whether the user can chat at all (shows the "Chats" links). */
  readonly enabled = computed(
    () => this.auth.isAuthenticated() && this.features.has(F.NEGOTIATIONS_PARTICIPATE),
  );
  readonly count = signal(0);

  constructor() {
    effect(() => {
      const on = this.enabled();
      untracked(() => (on ? this.startPolling() : this.stopPolling()));
    });
    inject(DestroyRef).onDestroy(() => this.stopPolling());
  }

  refresh(): void {
    if (!this.enabled()) return;
    this.api.unreadCount().subscribe({ next: (n) => this.count.set(n), error: () => undefined });
  }

  private startPolling(): void {
    if (this.timer) return;
    this.refresh();
    this.timer = setInterval(() => {
      if (document.visibilityState === 'visible') this.refresh();
    }, EVERY_MS);
  }
  private stopPolling(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.count.set(0);
  }
}
