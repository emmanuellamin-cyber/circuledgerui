import { HttpClient, HttpEvent } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, shareReplay } from 'rxjs';
import { ApiService, apiUrl, v1Url } from './api.service';
import type { Guid } from './types';
import type {
  AttachmentLimitsDto,
  Negotiation,
  NegotiationMessage,
  NegotiationMessagePage,
  NegotiationPage,
  NegotiationQuery,
  StartNegotiationRequest,
} from './negotiation.types';

/** Price negotiation chat (docs/NEGOTIATION_CHAT_FRONTEND.md §4). */
@Injectable({ providedIn: 'root' })
export class NegotiationsApi {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);
  private limits$?: Observable<AttachmentLimitsDto>;

  /** Start or reopen the chat on an item. Calling it again returns the same thread. */
  start(body: StartNegotiationRequest): Observable<Negotiation> {
    return this.api.post<Negotiation>('/negotiations', body);
  }
  /** "My chats" as seller, buyer or vendor. */
  mine(query: Omit<NegotiationQuery, 'hubOnly'> = {}): Observable<NegotiationPage> {
    return this.api.get<NegotiationPage>('/negotiations/mine', { query: { ...query } });
  }
  /** Hub inbox (NEGOTIATIONS_MANAGE). */
  hub(query: NegotiationQuery = {}): Observable<NegotiationPage> {
    return this.api.get<NegotiationPage>('/negotiations', { query: { ...query } });
  }
  /** Fetched once per session and cached. */
  attachmentLimits(): Observable<AttachmentLimitsDto> {
    this.limits$ ??= this.api
      .get<AttachmentLimitsDto>('/negotiations/attachment-limits')
      .pipe(shareReplay({ bufferSize: 1, refCount: false }));
    return this.limits$;
  }
  get(id: Guid): Observable<Negotiation> {
    return this.api.get<Negotiation>(`/negotiations/${id}`);
  }
  /** Newest page (no cursor), newer than `after` (polling) or older than `before` (history). */
  messages(
    id: Guid,
    q: { after?: number; before?: number; limit?: number } = {},
  ): Observable<NegotiationMessagePage> {
    return this.api.get<NegotiationMessagePage>(`/negotiations/${id}/messages`, {
      query: { ...q },
    });
  }
  sendText(id: Guid, text: string): Observable<NegotiationMessage> {
    return this.api.post<NegotiationMessage>(`/negotiations/${id}/messages`, { text });
  }
  /** Multipart `file` + optional `caption`, with upload progress. Unsubscribe to cancel. */
  uploadAttachment(
    id: Guid,
    file: Blob,
    name: string,
    caption?: string,
  ): Observable<HttpEvent<NegotiationMessage>> {
    const form = new FormData();
    form.append('file', file, name);
    if (caption) form.append('caption', caption);
    return this.http.post<NegotiationMessage>(v1Url(`/negotiations/${id}/attachments`), form, {
      reportProgress: true,
      observe: 'events',
    });
  }
  /** Attachment bytes as a blob URL (the URL needs the bearer token). The caller revokes it. */
  attachmentBlob(url: string): Observable<Blob> {
    return this.http.get(apiUrl(url), { responseType: 'blob' });
  }
  offer(id: Guid, priceSle: number, note?: string): Observable<NegotiationMessage> {
    return this.api.post<NegotiationMessage>(`/negotiations/${id}/offers`, {
      priceSle,
      note: note || undefined,
    });
  }
  accept(id: Guid, messageId: Guid): Observable<NegotiationMessage> {
    return this.api.post<NegotiationMessage>(`/negotiations/${id}/offers/${messageId}/accept`);
  }
  reject(id: Guid, messageId: Guid): Observable<NegotiationMessage> {
    return this.api.post<NegotiationMessage>(`/negotiations/${id}/offers/${messageId}/reject`);
  }
  withdraw(id: Guid, messageId: Guid): Observable<NegotiationMessage> {
    return this.api.post<NegotiationMessage>(`/negotiations/${id}/offers/${messageId}/withdraw`);
  }
  read(id: Guid, upToNumber: number): Observable<void> {
    return this.api
      .post<unknown>(`/negotiations/${id}/read`, { upToNumber })
      .pipe(map(() => undefined));
  }
  close(id: Guid, reason?: string): Observable<Negotiation> {
    return this.api.post<Negotiation>(`/negotiations/${id}/close`, { reason: reason || undefined });
  }
  /** Unread threads for a badge: reads `totalCount`. */
  unreadCount(): Observable<number> {
    return this.mine({ unreadOnly: true, pageSize: 1 }).pipe(map((p) => p.totalCount));
  }
}
