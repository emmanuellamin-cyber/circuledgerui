import { FormControl } from '@angular/forms';
import { askingPriceValidator, toAskingPrice } from './asking-price';

const check = (v: string) => askingPriceValidator(new FormControl(v));

describe('asking price (seller names the price, guide §8.5)', () => {
  it('accepts an empty value: the price is optional', () => {
    expect(check('')).toBeNull();
    expect(toAskingPrice('')).toBeNull();
    expect(toAskingPrice('  ')).toBeNull();
  });

  it('accepts amounts > 0, < 100,000 with at most 2 decimals', () => {
    for (const v of ['250', '99.5', '99.50', '0.01', '99999.99']) expect(check(v)).toBeNull();
    expect(toAskingPrice('250')).toBe(250);
    expect(toAskingPrice('99.50')).toBe(99.5);
  });

  it('rejects what the API would answer 400 errors.AskingPriceSle for', () => {
    for (const v of ['0', '0.00', '100000', '12.345', '-5', 'abc', '1e3']) {
      expect(check(v)).toEqual({ askingPrice: expect.any(String) });
    }
  });
});
