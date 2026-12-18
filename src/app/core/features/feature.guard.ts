import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { WorkspaceId, canOpen, workspaceById } from '../auth/roles';
import { FeatureService } from './feature.service';

/**
 * Opens a route for signed-in users holding ANY of the given features. Waits for
 * `/users/me/features` first, so gated screens never flash. Signed-out users go to /login;
 * users without the feature go to the friendly 403 page. UX only: the API enforces every call.
 */
export function featureGuard(...anyOf: string[]): CanActivateFn {
  return async (_route, state) => {
    const auth = inject(AuthService);
    const features = inject(FeatureService);
    const router = inject(Router);
    if (!auth.isAuthenticated()) {
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    }
    await features.ensureLoaded();
    return features.has(...anyOf)
      ? true
      : router.createUrlTree(['/403'], { queryParams: { from: state.url } });
  };
}

/**
 * For a workspace's index route: stays when the user holds `anyOf`, otherwise goes to the first
 * of `fallbacks` (path + features) they can open, so a user without the dashboard still lands
 * somewhere useful.
 */
export function featureHomeGuard(
  anyOf: readonly string[],
  fallbacks: readonly { path: string; features: readonly string[] }[],
): CanActivateFn {
  return async (_route, state) => {
    const features = inject(FeatureService);
    const router = inject(Router);
    await features.ensureLoaded();
    if (features.has(...anyOf)) return true;
    const next = fallbacks.find((f) => features.has(...f.features));
    return next
      ? router.parseUrl(next.path)
      : router.createUrlTree(['/403'], { queryParams: { from: state.url } });
  };
}

/**
 * Opens a whole workspace by the same rule as the workspace switcher (`canOpen`): its features,
 * plus any roles it keeps out (Technicians and field agents never get web Operations).
 */
export function workspaceGuard(id: WorkspaceId): CanActivateFn {
  return async (_route, state) => {
    const auth = inject(AuthService);
    const features = inject(FeatureService);
    const router = inject(Router);
    if (!auth.isAuthenticated()) {
      return router.createUrlTree(['/login'], { queryParams: { returnUrl: state.url } });
    }
    await features.ensureLoaded();
    return canOpen(workspaceById(id), auth.roles(), (...c) => features.has(...c))
      ? true
      : router.createUrlTree(['/403'], { queryParams: { from: state.url } });
  };
}
