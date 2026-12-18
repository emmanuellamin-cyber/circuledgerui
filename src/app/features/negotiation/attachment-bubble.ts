import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  signal,
} from '@angular/core';
import { FileText, LucideAngularModule, Play, X } from 'lucide-angular';
import type { NegotiationMessage } from '../../core/api/negotiation.types';
import { ModalService } from '../../shared/ui';
import { ChatMedia, fileSize } from './negotiation-utils';

/** Full-screen photo viewer. */
@Component({
  selector: 'chat-image-viewer',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <div class="viewer">
      <button type="button" class="close" aria-label="Close photo" (click)="ref.close()">
        <lucide-icon [img]="X" [size]="22" />
      </button>
      <img [src]="data.src" [alt]="data.alt" />
    </div>
  `,
  styles: `
    .viewer {
      position: relative;
      display: grid;
      place-items: center;
    }
    img {
      max-width: min(92vw, 1200px);
      max-height: 86dvh;
      border-radius: var(--r-md);
      object-fit: contain;
    }
    .close {
      position: absolute;
      top: 8px;
      right: 8px;
      display: grid;
      place-items: center;
      width: 44px;
      height: 44px;
      border: 0;
      border-radius: 50%;
      background: rgb(0 0 0 / 0.55);
      color: #fff;
      cursor: pointer;
    }
  `,
})
export class ChatImageViewer {
  protected readonly data = inject<{ src: string; alt: string }>(DIALOG_DATA);
  protected readonly ref = inject(DialogRef);
  protected readonly X = X;
}

/**
 * §7 displaying: attachment URLs need the token, so they're fetched as blobs.
 * Images load lazily when scrolled into view; videos and PDFs only when tapped.
 */
@Component({
  selector: 'attachment-bubble',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    @if (message().attachment; as a) {
      @switch (a.kind) {
        @case ('Image') {
          @if (src(); as s) {
            <button
              type="button"
              class="img-btn"
              [attr.aria-label]="'Open photo ' + a.fileName"
              (click)="view(s, a.fileName)"
            >
              <img [src]="s" [alt]="message().text || a.fileName" />
            </button>
          } @else {
            <div class="placeholder" [class.err]="failed()">
              {{ failed() ? "Photo couldn't load" : 'Photo · ' + size(a.sizeBytes) }}
              @if (failed()) {
                <button type="button" class="link-btn" (click)="load()">Retry</button>
              }
            </div>
          }
        }
        @case ('Video') {
          @if (src(); as s) {
            <video
              [src]="s"
              controls
              playsinline
              preload="metadata"
              [attr.aria-label]="a.fileName"
            ></video>
          } @else {
            <button
              type="button"
              class="poster"
              [disabled]="busy()"
              (click)="load()"
              [attr.aria-label]="'Play video ' + a.fileName + ', ' + size(a.sizeBytes)"
            >
              <span class="play" aria-hidden="true"
                ><lucide-icon [img]="i.Play" [size]="22"
              /></span>
              <span>{{
                busy() ? 'Loading…' : failed() ? 'Retry video' : 'Video · ' + size(a.sizeBytes)
              }}</span>
            </button>
          }
        }
        @default {
          <button type="button" class="chip" [disabled]="busy()" (click)="openFile(a.fileName)">
            <lucide-icon [img]="i.FileText" [size]="20" aria-hidden="true" />
            <span class="name">{{ a.fileName }}</span>
            <span class="size">{{ busy() ? 'Opening…' : size(a.sizeBytes) }}</span>
          </button>
        }
      }
    }
  `,
  styles: `
    :host {
      display: block;
    }
    .img-btn {
      display: block;
      padding: 0;
      border: 0;
      background: none;
      cursor: zoom-in;
    }
    img,
    video {
      display: block;
      width: 100%;
      max-width: 280px;
      max-height: 320px;
      border-radius: 10px;
      object-fit: cover;
      background: var(--neutral-bg);
    }
    .placeholder,
    .poster {
      display: grid;
      place-items: center;
      gap: 6px;
      width: 240px;
      max-width: 100%;
      aspect-ratio: 4 / 3;
      border: 0;
      border-radius: 10px;
      background: var(--neutral-bg);
      color: var(--text-2);
      font: inherit;
      font-size: var(--fs-xs);
      font-weight: 600;
    }
    .placeholder.err {
      color: var(--danger);
    }
    .poster {
      cursor: pointer;
      align-content: center;
    }
    .play {
      display: grid;
      place-items: center;
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: rgb(0 0 0 / 0.55);
      color: #fff;
    }
    .chip {
      display: flex;
      align-items: center;
      gap: 8px;
      min-height: 44px;
      max-width: 280px;
      padding: 6px 12px;
      border: 1px solid var(--field-border);
      border-radius: 10px;
      background: var(--glass-fill-nested);
      color: inherit;
      font: inherit;
      font-size: var(--fs-sm);
      cursor: pointer;
      text-align: left;
    }
    .name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 600;
    }
    .size {
      flex: none;
      font-size: var(--fs-xs);
      opacity: 0.75;
    }
  `,
})
export class AttachmentBubble {
  readonly message = input.required<NegotiationMessage>();
  private readonly media = inject(ChatMedia);
  private readonly modal = inject(ModalService);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  protected readonly i = { FileText, Play };
  protected readonly src = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly failed = signal(false);
  private readonly destroy = inject(DestroyRef);

  constructor() {
    afterNextRender(() => {
      if (this.message().attachment?.kind !== 'Image') return;
      if (typeof IntersectionObserver === 'undefined') {
        void this.load();
        return;
      }
      const io = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            io.disconnect();
            void this.load();
          }
        },
        { rootMargin: '200px' },
      );
      io.observe(this.host.nativeElement);
      this.destroy.onDestroy(() => io.disconnect());
    });
  }
  async load(): Promise<string | null> {
    const m = this.message();
    if (!m.attachment) return null;
    this.busy.set(true);
    this.failed.set(false);
    try {
      const url = await this.media.url(m.id, m.attachment.url);
      this.src.set(url);
      return url;
    } catch {
      this.failed.set(true);
      return null;
    } finally {
      this.busy.set(false);
    }
  }

  protected async openFile(name: string): Promise<void> {
    const url = this.src() ?? (await this.load());
    if (!url) return;
    const a = Object.assign(document.createElement('a'), {
      href: url,
      target: '_blank',
      rel: 'noopener',
    });
    if (!/\.pdf$/i.test(name)) a.download = name;
    a.click();
  }

  protected view(src: string, alt: string): void {
    this.modal.open(ChatImageViewer, { src, alt });
  }

  protected size(b: number): string {
    return fileSize(b);
  }
}
