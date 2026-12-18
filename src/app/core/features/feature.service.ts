import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../api/api.service';
import type { ApiError } from '../api/api-error';
import { AuthService } from '../auth/auth.service';
import { homePathFor, primaryWorkspace, workspacesFor } from '../auth/roles';

/** Focus refetches closer together than this are skipped. */
const FOCUS_THROTTLE_MS = 15_000;

/**
 * What the signed-in user may do right now (FRONTEND_FEATURE_FLAGS_README §2–3).
 *
 * `GET /users/me/features` already folds in the global switch, role grants, per-user grants and
 * denials and the Admin role, so the list is used as is and never recombined with roles.
 * It is refetched after login and every token refresh (the access token changes), when the window
 * regains focus, and after any 403 whose `code` starts with `feature_`.
 *
 * Hiding UI is convenience only; the API checks every request.
 */
@Injectable({ providedIn: 'root' })
export class FeatureService {
  private readonly auth = inject(AuthService);
  private readonly api = inject(ApiService);

  private readonly codes = signal<ReadonlySet<string>>(new Set());
  /** Token the current list was loaded for; null = nothing loaded yet. */
  private loadedFor: string | null = null;
  private inflight: { token: string; promise: Promise<void> } | null = null;
  private lastFocusFetch = 0;

  /** True once the list for the current session has arrived (render skeletons until then). */
  readonly ready = signal(false);
  /** Sorted codes, for debugging and the profile page. */
  readonly list = computed(() => [...this.codes()].sort());

  /** Workspaces follow features; the Flutter info page follows roles. */
  readonly workspaces = computed(() => workspacesFor(this.auth.roles(), this.hasFn()));
  readonly primaryWorkspace = computed(() => primaryWorkspace(this.auth.roles(), this.hasFn()));

  constructor() {
    // New access token (login, refresh, restore) → reload; signed out → forget.
    effect(() => {
      const token = this.auth.accessToken();
      untracked(() => {
        if (token) void this.ensureLoaded();
        else this.clear();
      });
    });

    const doc = inject(DOCUMENT);
    const win = doc.defaultView;
    if (win) {
      const onFocus = () => {
        if (!this.auth.accessToken()) return;
        const now = Date.now();
        if (now - this.lastFocusFetch < FOCUS_THROTTLE_MS) return;
        this.lastFocusFetch = now;
        void this.refresh();
      };
      win.addEventListener('focus', onFocus);
      inject(DestroyRef).onDestroy(() => win.removeEventListener('focus', onFocus));
    }
  }

  /** True when the user holds ANY of the given codes. Reactive inside computed()/templates. */
  has(...anyOf: string[]): boolean {
    const codes = this.codes();
    return anyOf.some((c) => codes.has(c));
  }

  /** True when the user holds EVERY given code. */
  hasAll(...codes: string[]): boolean {
    const set = this.codes();
    return codes.every((c) => set.has(c));
  }

  /** Post-login landing path for the current user. */
  homePath(): string {
    return homePathFor(this.auth.roles(), this.hasFn());
  }

  /** Resolves once the list for the current access token is loaded (no-op when signed out). */
  ensureLoaded(): Promise<void> {
    const token = this.auth.accessToken();
    if (!token) {
      this.clear();
      return Promise.resolve();
    }
    if (this.loadedFor === token) return Promise.resolve();
    return this.load(token);
  }

  /** Refetches even if the list is current (focus, a `feature_*` 403, an admin change). */
  refresh(): Promise<void> {
    const token = this.auth.accessToken();
    if (!token) return Promise.resolve();
    if (this.inflight?.token === token) return this.inflight.promise;
    return this.load(token, true);
  }

  /** Called by the problem interceptor for a 403 with a `feature_*` code. */
  onDenied(_error: ApiError): void {
    void this.refresh();
  }

  private load(token: string, force = false): Promise<void> {
    if (!force && this.inflight?.token === token) return this.inflight.promise;
    const entry: { token: string; promise: Promise<void> } = { token, promise: Promise.resolve() };
    entry.promise = (async () => {
      try {
        const codes = await firstValueFrom(this.api.get<string[]>('/users/me/features'));
        // Signed out meanwhile: drop the answer. A token rotated by a refresh is the same user.
        const current = this.auth.accessToken();
        if (!current) return;
        this.codes.set(new Set(codes));
        if (current === token) this.loadedFor = token;
      } catch {
        // Keep the last known list; `loadedFor` stays stale so the next guard retries.
      } finally {
        this.ready.set(true);
        if (this.inflight === entry) this.inflight = null;
      }
    })();
    this.inflight = entry;
    return entry.promise;
  }

  private clear(): void {
    this.codes.set(new Set());
    this.loadedFor = null;
    this.inflight = null;
    this.ready.set(false);
  }

  /** A stable `has` that reads the signal, so computed() callers re-run on change. */
  private hasFn(): (...anyOf: string[]) => boolean {
    const codes = this.codes();
    return (...anyOf: string[]) => anyOf.some((c) => codes.has(c));
  }
}
