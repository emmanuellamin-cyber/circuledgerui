import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom, map, of, shareReplay, catchError } from 'rxjs';
import type {
  AttachmentKind,
  AttachmentLimitsDto,
  NegotiationStatus,
  OfferStatus,
} from '../../core/api/negotiation.types';
import { NegotiationsApi } from '../../core/api/negotiations.api';
import type { Tone } from '../../shared/ui/status-pill';

// Copy, limits and helpers from docs/NEGOTIATION_CHAT_FRONTEND.md.

export const TEXT_MAX = 1000;
export const REASON_MAX = 300;
/** Sellers to the Hub can't offer more than this (§5 offer sheet). */
export const INTAKE_PRICE_MAX = 100_000;

export const STATUS_LABELS: Record<NegotiationStatus, string> = {
  Open: 'Open',
  Agreed: 'Agreed',
  Declined: 'Ended',
  Closed: 'Ended',
};
export const STATUS_TONES: Record<NegotiationStatus, Tone> = {
  Open: 'info',
  Agreed: 'success',
  Declined: 'neutral',
  Closed: 'neutral',
};
export const OFFER_LABELS: Record<OfferStatus, string> = {
  Pending: 'Pending',
  Accepted: 'Accepted',
  Rejected: 'Declined',
  Superseded: 'Replaced',
  Withdrawn: 'Withdrawn',
};
export const OFFER_TONES: Record<OfferStatus, Tone> = {
  Pending: 'warning',
  Accepted: 'success',
  Rejected: 'neutral',
  Superseded: 'neutral',
  Withdrawn: 'neutral',
};

const money = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
/** §9: "SLE 1,250": thousands separators, no decimals unless non-zero. */
export function chatMoney(v: number | null | undefined): string {
  if (v === null || v === undefined) return '—';
  const whole = Number.isInteger(v);
  return `SLE ${whole ? money.format(v) : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function fileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** §8: friendly copy per error code. Anything else shows the server's `detail`. */
export const NEGOTIATION_ERRORS: Record<string, string> = {
  forbidden: "You can't post in this conversation.",
  not_found: "This conversation isn't available.",
  own_listing: "You can't negotiate on your own item.",
  negotiation_not_open: 'This negotiation is no longer open for offers.',
  negotiation_closed: 'This negotiation has ended. Start again to keep talking.',
  own_offer: 'That offer changed. The chat has been refreshed.',
  not_own_offer: 'That offer changed. The chat has been refreshed.',
  offer_not_pending: 'That offer was already answered or replaced.',
  listing_unavailable: 'This item is no longer available.',
  intake_closed: 'This sell request was cancelled.',
  already_purchased: 'The Hub has already bought this phone.',
  seller_has_no_account: 'This seller has no app account. Call or SMS them.',
  staff_on_hub_stock: "Staff can't negotiate on the Hub's own stock.",
};

// ---------- attachments (§7) ----------

export interface AttachmentLimits {
  image: { max: number; types: string[] };
  video: { max: number; types: string[] };
  file: { max: number; types: string[] };
}

const MB = 1024 * 1024;
export const DEFAULT_LIMITS: AttachmentLimits = {
  image: { max: 2 * MB, types: ['image/jpeg', 'image/png', 'image/webp'] },
  video: { max: 8 * MB, types: ['video/mp4', 'video/webm', 'video/3gpp'] },
  file: { max: 2 * MB, types: ['application/pdf'] },
};

/** Reads the server's limits defensively, falling back to the documented defaults. */
export function toLimits(dto: AttachmentLimitsDto | null | undefined): AttachmentLimits {
  const d = DEFAULT_LIMITS;
  return {
    image: {
      max: dto?.maxImageBytes ?? d.image.max,
      types: dto?.imageContentTypes?.length ? dto.imageContentTypes : d.image.types,
    },
    video: {
      max: dto?.maxVideoBytes ?? d.video.max,
      types: dto?.videoContentTypes?.length ? dto.videoContentTypes : d.video.types,
    },
    file: {
      max: dto?.maxFileBytes ?? d.file.max,
      types: dto?.fileContentTypes?.length ? dto.fileContentTypes : d.file.types,
    },
  };
}

/** Which kind a picked file is, or null when the server would refuse it (HEIC, MOV…). */
export function kindOf(file: File, limits: AttachmentLimits): AttachmentKind | null {
  const t = file.type.toLowerCase();
  if (t.startsWith('image/')) return 'Image';
  if (limits.video.types.includes(t)) return 'Video';
  if (limits.file.types.includes(t)) return 'File';
  return null;
}

/** Message for a file we refuse before uploading, or null when it's fine. */
export function precheck(
  file: File,
  kind: AttachmentKind | null,
  limits: AttachmentLimits,
): string | null {
  const t = file.type.toLowerCase();
  if (kind === null) {
    if (t.includes('quicktime') || /\.mov$/i.test(file.name)) {
      return 'iPhone MOV videos are not accepted. Record in the browser or choose "Most compatible" in your camera settings.';
    }
    return 'Send a photo (JPEG, PNG, WebP), a video (MP4, WebM, 3GP) or a PDF.';
  }
  if (kind === 'Video' && file.size > limits.video.max) {
    return `Videos can be up to ${fileSize(limits.video.max)}. Record a shorter clip (about 20 seconds).`;
  }
  if (kind === 'File' && file.size > limits.file.max) {
    return `PDFs can be up to ${fileSize(limits.file.max)}.`;
  }
  return null;
}

function loadImage(file: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('decode'));
    };
    img.src = url;
  });
}

function toJpeg(img: HTMLImageElement, longest: number, quality: number): Promise<Blob | null> {
  const scale = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/**
 * §7: always compress images in the browser: longest side about 1600 px at JPEG 0.8, then 0.6,
 * then 1280 px. This also turns HEIC into JPEG where the browser can decode it.
 */
export async function compressImage(
  file: File,
  maxBytes: number,
): Promise<{ blob: Blob; name: string }> {
  let img: HTMLImageElement;
  try {
    img = await loadImage(file);
  } catch {
    throw new Error("This photo couldn't be read. Send it as a JPEG or PNG.");
  }
  const base = file.name.replace(/\.[^.]+$/, '') || 'photo';
  for (const [side, q] of [
    [1600, 0.8],
    [1600, 0.6],
    [1280, 0.6],
  ] as const) {
    const blob = await toJpeg(img, side, q);
    if (blob && blob.size <= maxBytes) return { blob, name: `${base}.jpg` };
  }
  throw new Error(
    `This photo is too large even after shrinking it. Photos can be up to ${fileSize(maxBytes)}.`,
  );
}

/** Attachment limits (fetched once) and blob URLs cached per message for the session. */
@Injectable({ providedIn: 'root' })
export class ChatMedia {
  private readonly api = inject(NegotiationsApi);
  private readonly blobs = new Map<string, Promise<string>>();
  readonly limits$: Observable<AttachmentLimits> = this.api.attachmentLimits().pipe(
    map(toLimits),
    catchError(() => of(DEFAULT_LIMITS)),
    shareReplay({ bufferSize: 1, refCount: false }),
  );

  /** Object URL for an attachment (fetched with the token). Attachments never change. */
  url(messageId: string, url: string): Promise<string> {
    let p = this.blobs.get(messageId);
    if (!p) {
      p = firstValueFrom(this.api.attachmentBlob(url)).then((b) => URL.createObjectURL(b));
      p.catch(() => this.blobs.delete(messageId));
      this.blobs.set(messageId, p);
    }
    return p;
  }
  /** Seeds the cache with a just-uploaded local file so it shows without a download. */
  seed(messageId: string, blob: Blob): void {
    this.blobs.set(messageId, Promise.resolve(URL.createObjectURL(blob)));
  }
}
