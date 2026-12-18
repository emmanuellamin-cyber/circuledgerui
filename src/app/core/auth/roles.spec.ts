import { F } from '../features/feature-codes';
import {
  HasFeature,
  homePathFor,
  primaryRole,
  primaryWorkspace,
  safeReturnUrl,
  workspacesFor,
} from './roles';

/** `has` for a fixed list, like `FeatureService.has`. */
const grants =
  (...codes: string[]): HasFeature =>
  (...anyOf) =>
    anyOf.some((c) => codes.includes(c));

const everything: HasFeature = () => true;

/** A small slice of the seeded default grants (FEATURE_FLAGS.md §2). */
const DEFAULTS = {
  Admin: everything,
  OperationsLead: grants(
    F.REPORTS_DASHBOARD_VIEW,
    F.INTAKE_VIEW,
    F.ORDERS_PLACE,
    F.ORDERS_VIEW_OWN,
  ),
  Technician: grants(F.DEVICES_VIEW, F.CERTIFICATES_VIEW),
  FieldAgent: grants(F.INTAKE_VIEW, F.DISPATCH_MY_BATCHES),
  Buyer: grants(F.ORDERS_PLACE, F.ORDERS_VIEW_OWN),
  Citizen: grants(F.INTAKE_CREATE, F.INTAKE_VIEW_OWN),
};

describe('role + features → workspace resolver', () => {
  it.each([
    ['Admin', '/ops'],
    ['OperationsLead', '/ops'],
    // Workshop and Field are in the Flutter app; on the web these roles get its info page.
    ['Technician', '/mobile-app'],
    ['FieldAgent', '/mobile-app'],
    ['Buyer', '/marketplace'],
    ['Citizen', '/citizen'],
  ] as const)('%s with default grants lands on %s', (role, path) => {
    expect(homePathFor([role], DEFAULTS[role])).toBe(path);
  });

  it('uses the priority Admin > OperationsLead > Technician > FieldAgent > Buyer > Citizen', () => {
    expect(primaryRole(['Citizen', 'Buyer', 'FieldAgent'])).toBe('FieldAgent');
    expect(primaryRole(['Buyer', 'Technician'])).toBe('Technician');
    expect(primaryRole(['Citizen', 'Admin'])).toBe('Admin');
    expect(homePathFor(['Citizen', 'Buyer'], grants(F.ORDERS_PLACE, F.INTAKE_VIEW_OWN))).toBe(
      '/marketplace',
    );
  });

  it('falls back to the landing page for users who can open nothing', () => {
    expect(homePathFor([], grants())).toBe('/');
    expect(primaryWorkspace([], grants())).toBeNull();
  });

  it('lists every workspace the user can open, their role home first', () => {
    expect(workspacesFor(['Buyer', 'Technician'], grants(F.ORDERS_PLACE)).map((w) => w.id)).toEqual(
      ['mobile', 'marketplace'],
    );
    expect(workspacesFor(['Admin'], everything).map((w) => w.id)).toEqual([
      'ops',
      'marketplace',
      'citizen',
    ]);
    expect(workspacesFor(['Citizen'], DEFAULTS.Citizen).map((w) => w.id)).toEqual(['citizen']);
  });

  it('opens the seller hub to sellers only, never to staff without the Vendor role', () => {
    const seller = grants(F.VENDOR_PROFILE_OWN, F.ORDERS_PLACE);
    expect(workspacesFor(['Vendor', 'Buyer'], seller).map((w) => w.id)).toEqual([
      'seller',
      'marketplace',
    ]);
    expect(homePathFor(['Vendor', 'Buyer'], seller)).toBe('/seller');
    expect(workspacesFor(['OperationsLead'], everything).map((w) => w.id)).not.toContain('seller');
    expect(workspacesFor(['Admin', 'Vendor'], everything).map((w) => w.id)).toContain('seller');
  });

  it('never opens web Operations to Technicians or field agents, whatever their features', () => {
    const granted = grants(F.REPORTS_DASHBOARD_VIEW, F.DEVICES_VIEW, F.ORDERS_PLACE);
    expect(workspacesFor(['Technician'], granted).map((w) => w.id)).toEqual([
      'mobile',
      'marketplace',
    ]);
    expect(workspacesFor(['FieldAgent'], everything).map((w) => w.id)).not.toContain('ops');
    expect(workspacesFor(['Technician', 'Buyer'], everything).map((w) => w.id)).not.toContain(
      'ops',
    );
  });

  it('still opens Operations when a Technician is also an Operations Lead or Admin', () => {
    expect(workspacesFor(['Technician', 'OperationsLead'], everything)[0].id).toBe('ops');
    expect(workspacesFor(['FieldAgent', 'Admin'], everything)[0].id).toBe('ops');
  });

  it('follows features for other roles: a Buyer granted the dashboard gets Operations', () => {
    const ws = workspacesFor(['Buyer'], grants(F.ORDERS_PLACE, F.REPORTS_DASHBOARD_VIEW));
    expect(ws.map((w) => w.id)).toEqual(['marketplace', 'ops']);
  });

  it("skips a role's home when its features were taken away", () => {
    // An Operations Lead denied every ops feature still has the marketplace.
    expect(homePathFor(['OperationsLead'], grants(F.ORDERS_PLACE))).toBe('/marketplace');
    // A Buyer whose ordering features are switched off can open nothing.
    expect(homePathFor(['Buyer'], grants(F.PUBLIC_MARKETPLACE))).toBe('/');
  });

  it('only accepts same-app return URLs', () => {
    expect(safeReturnUrl('/ops/devices')).toBe('/ops/devices');
    expect(safeReturnUrl('//evil.example')).toBeNull();
    expect(safeReturnUrl('https://evil.example')).toBeNull();
    expect(safeReturnUrl('/login?x=1')).toBeNull();
    expect(safeReturnUrl(undefined)).toBeNull();
  });
});
