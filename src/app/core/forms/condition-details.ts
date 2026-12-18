import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';
import { CONDITION_DETAILS_MAX } from '../enums/labels';

/**
 * `conditionDetails` (§8.5): required (2+ characters, trimmed) when the sibling `condition`
 * control is `Other`; at most 160 characters either way. Re-run it (`updateValueAndValidity`)
 * when the condition changes. The API answers 400 `errors.ConditionDetails` on the same rule.
 */
export const conditionDetailsValidator: ValidatorFn = (
  c: AbstractControl,
): ValidationErrors | null => {
  const value = String(c.value ?? '').trim();
  if (c.parent?.get('condition')?.value === 'Other' && value.length < 2) {
    return { required: true };
  }
  if (value.length > CONDITION_DETAILS_MAX) {
    return { maxlength: { requiredLength: CONDITION_DETAILS_MAX, actualLength: value.length } };
  }
  return null;
};

/** What to send: the trimmed text (required for `Other`, an optional note otherwise), or null. */
export function toConditionDetails(details: string): string | null {
  return details.trim() || null;
}
