import type { FeatureAuditEntryDto } from '../../../core/api/features.api';
import { auditDiff, auditPhrase } from './access-shared';

const names: Record<string, string> = { REPORTS_EXPORT: 'Export reports' };
const featureName = (c: string) => names[c] ?? c;
const userName = (id: string) => (id === 'u-7' ? 'Fatmata Sesay' : id);

const text = (e: Partial<FeatureAuditEntryDto>) =>
  auditPhrase(
    {
      featureCode: 'REPORTS_EXPORT',
      targetType: 'Feature',
      targetId: 'REPORTS_EXPORT',
      action: 'Created',
      ...e,
    } as FeatureAuditEntryDto,
    featureName,
    userName,
  )
    .map((s) => (s.strong ? `**${s.text}**` : s.text))
    .join('');

describe('audit log phrasing (§4.4)', () => {
  it('describes each action in plain language', () => {
    expect(text({ action: 'Deactivated' })).toBe('turned off **Export reports** for everyone');
    expect(text({ action: 'Activated' })).toBe('turned on **Export reports** for everyone');
    expect(text({ action: 'UserGranted', targetType: 'User', targetId: 'u-7' })).toBe(
      'allowed **Export reports** for **Fatmata Sesay**',
    );
    expect(text({ action: 'UserDenied', targetType: 'User', targetId: 'u-9' })).toBe(
      'denied **Export reports** for **u-9**',
    );
    expect(text({ action: 'RoleDenied', targetType: 'Role', targetId: 'FieldAgent' })).toBe(
      'withheld **Export reports** from **Field agents**',
    );
    expect(text({ action: 'RoleGranted', targetType: 'Role', targetId: 'Technician' })).toBe(
      'granted **Export reports** to **Technicians**',
    );
    expect(text({ action: 'UserOverrideRemoved', targetType: 'User', targetId: 'u-7' })).toBe(
      'reset **Fatmata Sesay** to role defaults for **Export reports**',
    );
  });

  it('falls back to the code for unknown features', () => {
    expect(text({ action: 'Created', featureCode: 'NEW_THING' })).toBe('created **NEW_THING**');
  });
});

describe('audit diff', () => {
  it('shows changed fields only', () => {
    expect(auditDiff('{"isActive":true,"name":"A"}', '{"isActive":false,"name":"A"}')).toEqual([
      { key: 'isActive', before: 'true', after: 'false' },
    ]);
  });

  it('shows every field on creation and removal', () => {
    expect(auditDiff(null, '{"isEnabled":true}')).toEqual([
      { key: 'isEnabled', before: '—', after: 'true' },
    ]);
    expect(auditDiff('{"isEnabled":false}', null)).toEqual([
      { key: 'isEnabled', before: 'false', after: '—' },
    ]);
  });

  it('copes with values that are not JSON objects', () => {
    expect(auditDiff('"x"', 'not json')).toEqual([
      { key: 'value', before: 'x', after: 'not json' },
    ]);
  });
});
