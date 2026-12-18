import type { AbstractControl, ValidationErrors } from '@angular/forms';

/**
 * The seller's own price for their phone (`askingPriceSle`, guide §8.5). Optional, but always ask for it.
 * When given: more than 0, less than 100,000 and at most 2 decimals; the API answers 400
 * `errors.AskingPriceSle` otherwise. There is no estimated offer any more.
 */
export const ASKING_PRICE_MAX = 99_999.99;

/** Form validator for an optional asking-price text/number input. Empty is allowed. */
export function askingPriceValidator(control: AbstractControl): ValidationErrors | null {
  const raw = String(control.value ?? '').trim();
  if (!raw) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) {
    return { askingPrice: 'Enter an amount in SLE with at most 2 decimals, e.g. 250.' };
  }
  const n = Number(raw);
  if (n <= 0) return { askingPrice: 'The price must be more than SLE 0.' };
  if (n > ASKING_PRICE_MAX) return { askingPrice: 'The price must be less than SLE 100,000.' };
  return null;
}

/** Empty input → `null` (no price given); otherwise the number to send as `askingPriceSle`. */
export function toAskingPrice(raw: string | number | null | undefined): number | null {
  const s = String(raw ?? '').trim();
  return s ? Number(s) : null;
}
