import { FormControl } from '@angular/forms';
import {
  itemTypeText,
  ninValidator,
  normalizeNin,
  payoutState,
  previewNet,
  slPhoneValidator,
} from './vendor-labels';

describe('payoutState (§5.3)', () => {
  it('waits for the handover while the buyer has not confirmed', () => {
    const s = payoutState({ payoutStatus: 'Pending', payoutHoldReason: 'awaiting_handover' });
    expect(s.label).toBe('Waiting for handover');
    expect(s.awaitingHandover).toBe(true);
    expect(s.retryable).toBe(false);
  });

  it('is sending when pending with no hold reason (not retryable)', () => {
    const s = payoutState({ payoutStatus: 'Pending', payoutHoldReason: null });
    expect(s.label).toBe('Sending…');
    expect(s.retryable).toBe(false);
  });

  it('is on hold and retryable for vendor and Monime holds', () => {
    expect(payoutState({ payoutStatus: 'Pending', payoutHoldReason: 'vendor_pending' }).label).toBe(
      'On hold: ID details under review',
    );
    expect(
      payoutState({ payoutStatus: 'Pending', payoutHoldReason: 'vendor_suspended' }).label,
    ).toBe('On hold: account paused');
    const unavailable = payoutState({
      payoutStatus: 'Pending',
      payoutHoldReason: 'payouts_unavailable',
    });
    expect(unavailable.label).toBe('On hold');
    expect(unavailable.retryable).toBe(true);
  });

  it('marks failed payouts as danger and retryable', () => {
    const s = payoutState({ payoutStatus: 'Failed', payoutHoldReason: 'payout_failed' });
    expect(s.tone).toBe('danger');
    expect(s.retryable).toBe(true);
  });

  it('is final once paid', () => {
    const s = payoutState({ payoutStatus: 'Paid', payoutHoldReason: null });
    expect(s.label).toBe('Paid out');
    expect(s.retryable).toBe(false);
  });
});

describe('previewNet', () => {
  it('takes the 1% fee rounded to the cent', () => {
    expect(previewNet(1000)).toBe(990);
    expect(previewNet(450.55)).toBe(446.04);
  });
});

describe('validators (§8)', () => {
  const nin = (v: string) => ninValidator(new FormControl(v));
  const phone = (v: string) => slPhoneValidator(new FormControl(v));

  it('normalises and checks a NIN', () => {
    expect(normalizeNin('ab-12 34 56')).toBe('AB123456');
    expect(nin('ab-12 34 56')).toBeNull();
    expect(nin('12345')).not.toBeNull();
    expect(nin('')).toBeNull();
  });

  it('accepts Sierra Leone mobile numbers in every documented form', () => {
    expect(phone('076 123 456')).toBeNull();
    expect(phone('+23276123456')).toBeNull();
    expect(phone('76123456')).toBeNull();
    expect(phone('12345')).not.toBeNull();
  });
});

describe('itemTypeText', () => {
  it('names vendor phones and parts', () => {
    expect(itemTypeText({ itemType: 'VendorPhone', componentType: null })).toBe('Phone');
    expect(itemTypeText({ itemType: 'VendorPart', componentType: 'ChargingPort' })).toBe(
      'Charging port (part)',
    );
    expect(itemTypeText({ itemType: 'RefurbishedDevice', componentType: null })).toBe(
      'Refurbished phone',
    );
  });
});
