import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import type { Role } from '../api/types';
import { FeatureService } from '../features/feature.service';
import { AuthService } from './auth.service';
import { hasAnyRole } from './roles';

/**
 * Role check, kept only for the Admin switchboard (Users, Features & access), which is not itself
 * a feature. Everything else uses `featureGuard`. Signed-out users go to /login (with a return
 * URL); signed-in users without the role go to the friendly 403 page.
 */
export function roleGuard(allowed: readonly Role[]): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    if (!auth.isAuthenticated()) {
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    }
    return hasAnyRole(auth.roles(), allowed)
      ? true
      : router.createUrlTree(['/403'], { queryParams: { from: state.url } });
  };
}

/** Any signed-in user, whatever their role (e.g. "My profile"). */
export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  return auth.isAuthenticated()
    ? true
    : inject(Router).createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
};

/** For /login and /register: a signed-in user is sent to their workspace instead. */
export const guestGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  if (!auth.isAuthenticated()) return true;
  const features = inject(FeatureService);
  const router = inject(Router);
  await features.ensureLoaded();
  return router.parseUrl(features.homePath());
};
