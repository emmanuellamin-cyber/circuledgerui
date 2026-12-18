import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
  provideRouter,
} from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiError } from '../api/api-error';
import { ApiService, v1Url } from '../api/api.service';
import type { AuthResponse, Role } from '../api/types';
import { AuthService } from '../auth/auth.service';
import { problemInterceptor } from '../http/problem.interceptor';
import { FEATURE_OFF, PUBLIC_FEATURE_OFF } from './feature-codes';
import { featureGuard, featureHomeGuard, workspaceGuard } from './feature.guard';
import { FeatureService } from './feature.service';

const FEATURES = v1Url('/users/me/features');

function session(token: string, roles: Role[] = ['OperationsLead']): AuthResponse {
  return {
    accessToken: token,
    accessTokenExpiresAt: '',
    refreshToken: `r-${token}`,
    refreshTokenExpiresAt: '',
    user: {
      id: 'u1',
      email: 'ops@circuledger.local',
      fullName: 'Aminata Kamara',
      gender: 'Female',
      roles,
      isActive: true,
      createdAt: '',
    },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe('FeatureService', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let features: FeatureService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([problemInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
    features = TestBed.inject(FeatureService);
  });

  afterEach(() => http.verify());

  /** Flushes every pending features request (the effect and a guard may share one). */
  const answer = (codes: string[]) => {
    const reqs = http.match(FEATURES);
    reqs.forEach((r) => r.flush(codes));
    return reqs.length;
  };

  it('loads the list once per access token and answers any-of checks', async () => {
    auth.setSession(session('a1'));
    const p = features.ensureLoaded();
    const p2 = features.ensureLoaded();
    expect(answer(['REPORTS_EXPORT', 'DEVICES_VIEW'])).toBe(1);
    await Promise.all([p, p2]);

    expect(features.has('REPORTS_EXPORT')).toBe(true);
    expect(features.has('LISTINGS_PUBLISH', 'DEVICES_VIEW')).toBe(true);
    expect(features.has('LISTINGS_PUBLISH')).toBe(false);
    expect(features.hasAll('REPORTS_EXPORT', 'LISTINGS_PUBLISH')).toBe(false);
    expect(features.ready()).toBe(true);

    await features.ensureLoaded();
    http.expectNone(FEATURES);
  });

  it('reloads after a token refresh and forgets everything on sign-out', async () => {
    auth.setSession(session('a1'));
    const first = features.ensureLoaded();
    answer(['REPORTS_EXPORT']);
    await first;

    auth.setSession(session('a2'));
    const second = features.ensureLoaded();
    answer(['DEVICES_VIEW']);
    await second;
    expect(features.has('REPORTS_EXPORT')).toBe(false);
    expect(features.has('DEVICES_VIEW')).toBe(true);

    auth.clearSession();
    await features.ensureLoaded();
    expect(features.has('DEVICES_VIEW')).toBe(false);
    expect(features.ready()).toBe(false);
  });

  it('drops an answer that arrives after sign-out', async () => {
    auth.setSession(session('a1'));
    const p = features.ensureLoaded();
    auth.clearSession();
    answer(['REPORTS_EXPORT']);
    await p;
    expect(features.has('REPORTS_EXPORT')).toBe(false);
  });

  it('keeps the last list when a refetch fails', async () => {
    auth.setSession(session('a1'));
    const p = features.ensureLoaded();
    answer(['REPORTS_EXPORT']);
    await p;
    const r = features.refresh();
    http.expectOne(FEATURES).flush(null, { status: 0, statusText: 'Network error' });
    await r;
    expect(features.has('REPORTS_EXPORT')).toBe(true);
  });

  it('refetches after a feature_* 403 and shows neutral copy for feature_disabled', async () => {
    auth.setSession(session('a1'));
    const p = features.ensureLoaded();
    answer(['REPORTS_EXPORT']);
    await p;

    const api = TestBed.inject(ApiService);
    const call = firstValueFrom(api.get('/dashboard/kpis')).catch((e: unknown) => e);
    http.expectOne(v1Url('/dashboard/kpis')).flush(
      {
        title: 'Forbidden',
        status: 403,
        detail: "'REPORTS_DASHBOARD_VIEW' is switched off.",
        code: 'feature_disabled',
        feature: 'REPORTS_DASHBOARD_VIEW',
      },
      { status: 403, statusText: 'Forbidden' },
    );
    const error = (await call) as ApiError;
    expect(error).toBeInstanceOf(ApiError);
    expect(error.message).toBe(FEATURE_OFF);
    expect(error.problem.feature).toBe('REPORTS_DASHBOARD_VIEW');

    // The denial triggered a refetch so the gated UI disappears.
    answer([]);
    await settle();
    expect(features.has('REPORTS_EXPORT')).toBe(false);
  });

  it('keeps the server detail for feature_not_granted and tells visitors a public service is off', async () => {
    const api = TestBed.inject(ApiService);
    const pub = firstValueFrom(api.get('/public/listings', { auth: false })).catch(
      (e: unknown) => e,
    );
    http
      .expectOne(v1Url('/public/listings'))
      .flush(
        { title: 'Forbidden', status: 403, code: 'feature_disabled' },
        { status: 403, statusText: 'Forbidden' },
      );
    expect(((await pub) as ApiError).message).toBe(PUBLIC_FEATURE_OFF);
    // Signed-out visitors have no feature list to refetch.
    http.expectNone(FEATURES);

    auth.setSession(session('a1'));
    const p = features.ensureLoaded();
    answer(['REPORTS_EXPORT']);
    await p;
    const detail = "You do not have access to 'REPORTS_EXPORT'. Ask an administrator to grant it.";
    const call = firstValueFrom(api.get('/dashboard/export/kpis.csv')).catch((e: unknown) => e);
    http
      .expectOne(v1Url('/dashboard/export/kpis.csv'))
      .flush(
        { title: 'Forbidden', status: 403, detail, code: 'feature_not_granted' },
        { status: 403, statusText: 'Forbidden' },
      );
    expect(((await call) as ApiError).message).toBe(detail);
    answer([]);
  });
});

describe('featureGuard / featureHomeGuard', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  const run = (guard: ReturnType<typeof featureGuard>, url: string) =>
    TestBed.runInInjectionContext(
      () =>
        guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot) as Promise<
          boolean | UrlTree
        >,
    );
  const serialize = (r: boolean | UrlTree) =>
    r instanceof UrlTree ? TestBed.inject(Router).serializeUrl(r) : r;
  const answer = (codes: string[]) => http.match(FEATURES).forEach((r) => r.flush(codes));

  it('sends signed-out users to /login with a return URL', async () => {
    expect(serialize(await run(featureGuard('REPORTS_EXPORT'), '/ops/reports'))).toBe(
      '/login?returnUrl=%2Fops%2Freports',
    );
  });

  it('waits for the feature list, then opens for ANY of the codes', async () => {
    TestBed.inject(AuthService).setSession(session('t'));
    const p = run(featureGuard('ORDERS_VIEW_OWN', 'ORDERS_VIEW_ALL'), '/marketplace/orders/1');
    answer(['ORDERS_VIEW_ALL']);
    expect(await p).toBe(true);
  });

  it('sends users without the feature to the 403 page', async () => {
    TestBed.inject(AuthService).setSession(session('t', ['Technician']));
    const p = run(featureGuard('REPORTS_EXPORT'), '/ops/reports');
    answer(['DEVICES_VIEW']);
    expect(serialize(await p)).toBe('/403?from=%2Fops%2Freports');
  });

  it('keeps Technicians and field agents out of web Operations even with ops features', async () => {
    TestBed.inject(AuthService).setSession(session('t', ['Technician']));
    const p = run(workspaceGuard('ops'), '/ops');
    answer(['DEVICES_VIEW', 'REPORTS_DASHBOARD_VIEW']);
    expect(serialize(await p)).toBe('/403?from=%2Fops');
  });

  it('opens web Operations to an Operations Lead with an ops feature', async () => {
    TestBed.inject(AuthService).setSession(session('t', ['OperationsLead']));
    const p = run(workspaceGuard('ops'), '/ops');
    answer(['INTAKE_VIEW']);
    expect(await p).toBe(true);
  });

  it('moves a user without the dashboard to the first screen they can open', async () => {
    TestBed.inject(AuthService).setSession(session('t', ['Technician']));
    const guard = featureHomeGuard(
      ['REPORTS_DASHBOARD_VIEW'],
      [
        { path: '/ops/intake', features: ['INTAKE_VIEW'] },
        { path: '/ops/devices', features: ['DEVICES_VIEW'] },
      ],
    );
    const p = run(guard, '/ops');
    answer(['DEVICES_VIEW']);
    expect(serialize(await p)).toBe('/ops/devices');
  });
});
