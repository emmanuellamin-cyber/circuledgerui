import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Smart Youth Mobile Circularity Hub logo (source: src/assets/logo.jpeg, cropped into public/brand/).
 * With `wordmark` it shows the full logo (icon + name + "Buy · Refurbish · Reuse · Recycle");
 * without it, the square icon only. The artwork has a light background, so it sits on a light
 * tile that also reads well in dark mode.
 */
@Component({
  selector: 'brand-mark',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.compact-on-phone]': 'compactOnPhone()' },
  template: `
    @if (wordmark()) {
      <img
        class="logo"
        src="brand/logo.png"
        alt="Smart Youth Mobile Circularity Hub"
        [style.height.px]="logoHeight()"
        width="913"
        height="245"
      />
    }
    <img
      class="mark"
      [class.only]="!wordmark()"
      src="brand/mark.png"
      alt=""
      [style.width.px]="size()"
      [style.height.px]="size()"
      width="214"
      height="214"
    />
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
    }
    img {
      display: block;
      background: #f7ffff;
      object-fit: contain;
    }
    .logo {
      width: auto;
      max-width: 100%;
      padding: 3px 6px;
      border-radius: 10px;
    }
    .mark {
      border-radius: 12px;
      box-shadow: 0 0 0 1px rgb(10 95 143 / 0.12);
    }
    /* With the wordmark the icon is only a fallback for narrow phones. */
    .mark:not(.only) {
      display: none;
    }
    @media (max-width: 389.98px) {
      :host(.compact-on-phone) .logo {
        display: none;
      }
      :host(.compact-on-phone) .mark {
        display: block;
      }
    }
  `,
})
export class BrandMark {
  /** Icon size in px; the full logo is drawn a little taller so its name stays readable. */
  readonly size = input(34);
  readonly wordmark = input(true);
  /** Below 390px shows the icon only. Only use where the mark has an accessible label. */
  readonly compactOnPhone = input(false);
  protected readonly logoHeight = computed(() => Math.round(this.size() * 1.35));
}
