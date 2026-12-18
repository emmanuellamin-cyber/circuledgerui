import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { HttpEventType } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  Injectable,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { BadgeCheck, Clock3, ImagePlus, LucideAngularModule } from 'lucide-angular';
import { isApiError } from '../../core/api/api-error';
import { PublicApi } from '../../core/api/public.api';
import type { Listing, ListingPhoto } from '../../core/api/types';
import { VendorsApi } from '../../core/api/vendors.api';
import { VENDOR_ERROR_MESSAGES } from '../../core/enums/vendor-labels';
import { GlassButton, GlassModal } from '../../shared/ui';

const ACCEPT = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_BYTES = 5 * 1024 * 1024;

/**
 * Sellers can't load their own unchecked photos from the API (the URL works only once a photo is
 * approved and the item is live), so we keep a local preview of each upload for this session.
 */
@Injectable({ providedIn: 'root' })
export class LocalPhotoPreviews {
  private readonly urls = signal<Record<string, string>>({});
  get(photoId: string): string | null {
    return this.urls()[photoId] ?? null;
  }
  add(photoId: string, file: File): void {
    const url = URL.createObjectURL(file);
    this.urls.update((m) => ({ ...m, [photoId]: url }));
  }
}

interface Upload {
  key: string;
  name: string;
  preview: string;
  progress: number;
  error: string | null;
}

/** V7: photos for one item. Upload with per-file progress; tiles show whether the Hub checked them. */
@Component({
  selector: 'seller-photos',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LucideAngularModule],
  template: `
    <p class="tips subtle">
      Show the front, the back and any damage. Good light helps your item sell.
    </p>
    <ul class="photos" aria-label="Photos">
      @for (p of photos(); track p.id) {
        <li class="photo glass glass--subtle">
          @if (src(p); as s) {
            <img [src]="s" alt="Photo of {{ listing().title }}" />
          } @else {
            <span class="ph">{{
              p.isVerified ? 'Photo checked' : 'Photo uploaded, waiting for check'
            }}</span>
          }
          <span class="state" [class.ok]="p.isVerified">
            <lucide-icon
              [img]="p.isVerified ? i.BadgeCheck : i.Clock3"
              [size]="14"
              aria-hidden="true"
            />
            {{ p.isVerified ? 'Checked by Hub' : 'Uploaded' }}
          </span>
        </li>
      }
      @for (u of uploads(); track u.key) {
        <li class="photo glass glass--subtle">
          <img [src]="u.preview" [alt]="u.name" />
          @if (u.error) {
            <span class="state bad" role="alert">{{ u.error }}</span>
          } @else {
            <span class="state">
              <progress
                max="100"
                [value]="u.progress"
                [attr.aria-label]="'Uploading ' + u.name"
              ></progress>
              {{ u.progress }}%
            </span>
          }
        </li>
      }
      <li>
        <label class="add glass glass--subtle" [class.locked]="disabled()">
          <input
            type="file"
            [accept]="accept"
            multiple
            [disabled]="disabled()"
            (change)="onFiles($event)"
          />
          <lucide-icon [img]="i.ImagePlus" [size]="26" aria-hidden="true" />
          <span>Add photos</span>
          <span class="subtle tiny">JPEG, PNG or WebP · up to 5 MB</span>
        </label>
      </li>
    </ul>
    @if (rejected(); as r) {
      <p class="form-error" role="alert">{{ r }}</p>
    }
    <p class="subtle tiny">
      Photos can't be deleted yet. If one isn't right, upload a better one and the Hub approves
      that.
    </p>
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s-3);
    }
    .tips {
      font-size: var(--fs-sm);
    }
    .photos {
      list-style: none;
      margin: 0;
      padding: 0;
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
      gap: var(--s-3);
    }
    .photo {
      display: grid;
      gap: 6px;
      padding: 6px;
      border-radius: var(--r-md);
    }
    .photo img,
    .ph {
      width: 100%;
      height: 120px;
      object-fit: cover;
      border-radius: 12px;
    }
    .ph {
      display: grid;
      place-items: center;
      padding: var(--s-2);
      background: var(--neutral-bg);
      color: var(--text-3);
      font-size: var(--fs-xs);
      text-align: center;
    }
    .state {
      display: flex;
      align-items: center;
      gap: 4px;
      min-height: 24px;
      padding: 0 4px;
      font-size: var(--fs-xs);
      font-weight: 600;
      color: var(--text-2);
    }
    .state.ok {
      color: var(--success);
    }
    .state.bad {
      color: var(--danger);
    }
    progress {
      flex: 1;
      height: 6px;
      accent-color: var(--accent);
    }
    .add {
      position: relative;
      display: grid;
      place-items: center;
      align-content: center;
      gap: 4px;
      height: 100%;
      min-height: 160px;
      padding: var(--s-2);
      border: 2px dashed var(--field-border);
      border-radius: var(--r-md);
      color: var(--accent-ink);
      font-size: var(--fs-sm);
      font-weight: 600;
      text-align: center;
      cursor: pointer;
    }
    .add input {
      position: absolute;
      inset: 0;
      opacity: 0;
      cursor: pointer;
    }
    .add:has(input:focus-visible) {
      outline: 2px solid var(--focus);
      outline-offset: 2px;
    }
    .add.locked,
    .add.locked input {
      cursor: not-allowed;
      opacity: 0.55;
    }
    .tiny {
      font-size: var(--fs-xs);
      font-weight: 500;
    }
  `,
})
export class SellerPhotos {
  readonly listing = input.required<Listing>();
  readonly disabled = input(false);
  /** Emits after each successful upload so the parent can refresh the item. */
  readonly uploaded = output<ListingPhoto>();

  private readonly api = inject(VendorsApi);
  private readonly publicApi = inject(PublicApi);
  private readonly local = inject(LocalPhotoPreviews);
  protected readonly i = { BadgeCheck, Clock3, ImagePlus };
  protected readonly accept = ACCEPT.join(',');
  protected readonly uploads = signal<Upload[]>([]);
  protected readonly rejected = signal<string | null>(null);
  private readonly added = signal<ListingPhoto[]>([]);

  /** Photos from the item plus those uploaded here and not yet reloaded. */
  protected readonly photos = computed(() => {
    const known = this.listing().photos;
    const ids = new Set(known.map((p) => p.id));
    return [...known, ...this.added().filter((p) => !ids.has(p.id))];
  });

  protected src(p: ListingPhoto): string | null {
    const local = this.local.get(p.id);
    if (local) return local;
    // The public URL works only for a checked photo of a live item.
    return p.isVerified && this.listing().status === 'Published'
      ? this.publicApi.photoSrc(p.url)
      : null;
  }

  protected onFiles(e: Event): void {
    const el = e.target as HTMLInputElement;
    const files = Array.from(el.files ?? []);
    el.value = '';
    this.rejected.set(null);
    const bad: string[] = [];
    for (const file of files) {
      if (!ACCEPT.includes(file.type)) bad.push(`${file.name}: only JPEG, PNG or WebP.`);
      else if (file.size > MAX_BYTES) bad.push(`${file.name} is larger than 5 MB.`);
      else this.upload(file);
    }
    if (bad.length) this.rejected.set(bad.join(' '));
  }

  private upload(file: File): void {
    const key = `${file.name}-${file.size}-${Date.now()}-${Math.random()}`;
    const preview = URL.createObjectURL(file);
    this.uploads.update((u) => [...u, { key, name: file.name, preview, progress: 0, error: null }]);
    const patch = (p: Partial<Upload>) =>
      this.uploads.update((u) => u.map((x) => (x.key === key ? { ...x, ...p } : x)));

    this.api.uploadPhoto(this.listing().id, file).subscribe({
      next: (ev) => {
        if (ev.type === HttpEventType.UploadProgress && ev.total) {
          patch({ progress: Math.round((ev.loaded / ev.total) * 100) });
        } else if (ev.type === HttpEventType.Response && ev.body) {
          const photo = ev.body;
          this.local.add(photo.id, file);
          URL.revokeObjectURL(preview);
          this.uploads.update((u) => u.filter((x) => x.key !== key));
          this.added.update((a) => [...a, photo]);
          this.uploaded.emit(photo);
        }
      },
      error: (err: unknown) => {
        const msg = isApiError(err)
          ? (err.code && VENDOR_ERROR_MESSAGES[err.code]) || err.message
          : 'Upload failed.';
        patch({ error: msg });
      },
    });
  }
}

/** V7 in a dialog, opened from "My items". Closes with `true` when anything was uploaded. */
@Component({
  selector: 'seller-photos-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [GlassModal, GlassButton, SellerPhotos],
  template: `
    <glass-modal
      [heading]="'Photos · ' + data.title"
      [description]="data.listingCode"
      (closed)="close()"
    >
      <seller-photos [listing]="data" (uploaded)="changed.set(true)" />
      <ng-container modal-footer>
        <button glass-button variant="primary" type="button" (click)="close()">Done</button>
      </ng-container>
    </glass-modal>
  `,
})
export class SellerPhotosDialog {
  protected readonly data = inject<Listing>(DIALOG_DATA);
  private readonly ref = inject<DialogRef<boolean>>(DialogRef);
  protected readonly changed = signal(false);
  protected close(): void {
    this.ref.close(this.changed());
  }
}
