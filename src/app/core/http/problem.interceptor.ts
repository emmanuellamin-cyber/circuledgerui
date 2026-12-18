import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { Injector, inject } from '@angular/core';
import { catchError, from, map, throwError } from 'rxjs';
import { SKIP_AUTH } from '../api/api-context';
import { ApiError, toApiError } from '../api/api-error';
import { FEATURE_OFF, PUBLIC_FEATURE_OFF } from '../features/feature-codes';
import { FeatureService } from '../features/feature.service';

/**
 * Feature 403s (FRONTEND_FEATURE_FLAGS_README §3.2):
 * - `feature_disabled` gets the neutral copy (signed-out visitors see "service unavailable"),
 *   so every screen shows it without suggesting the user ask for access;
 * - any `feature_*` code refetches `/users/me/features` so the button disappears.
 */
function onFeatureDenied(error: ApiError, isPublic: boolean, injector: Injector): ApiError {
  if (error.status !== 403 || !error.code?.startsWith('feature_')) return error;
  if (error.code === 'feature_disabled') {
    error.problem.detail = isPublic ? PUBLIC_FEATURE_OFF : FEATURE_OFF;
    error.message = error.problem.detail;
  }
  // Looked up only now: FeatureService itself calls the API through this interceptor.
  if (!isPublic) injector.get(FeatureService).onDenied(error);
  return error;
}

/**
 * Converts every failed HTTP call into an `ApiError` with ProblemDetails (§3).
 * Registered OUTSIDE the auth interceptor so the auth layer still sees raw 401s.
 * Blob responses (PDF/CSV downloads) carry their JSON error as a Blob, so it is read first.
 */
export const problemInterceptor: HttpInterceptorFn = (req, next) => {
  const injector = inject(Injector);
  const isPublic = req.context.get(SKIP_AUTH);
  const finish = (e: ApiError) => onFeatureDenied(e, isPublic, injector);

  return next(req).pipe(
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse)) return throwError(() => error);
      if (error.error instanceof Blob) {
        return from(error.error.text()).pipe(
          map((text) => {
            throw finish(
              toApiError(
                new HttpErrorResponse({
                  error: text,
                  headers: error.headers,
                  status: error.status,
                  statusText: error.statusText,
                  url: error.url ?? undefined,
                }),
              ),
            );
          }),
        );
      }
      return throwError(() => finish(toApiError(error)));
    }),
  );
};
