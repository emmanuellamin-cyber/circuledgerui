import { Routes } from '@angular/router';

/**
 * Admin › Features & access (FRONTEND_FEATURE_FLAGS_README §4). The parent route is guarded by
 * the Admin role: the switchboard itself is not a feature, so it can't be switched off.
 */
export const ACCESS_ROUTES: Routes = [
  {
    path: '',
    title: 'Features & access · CircuLedger',
    loadComponent: () => import('./feature-catalog').then((m) => m.FeatureCatalog),
  },
  {
    path: 'features/:code',
    title: 'Feature · CircuLedger',
    loadComponent: () => import('./feature-detail').then((m) => m.FeatureDetail),
  },
  {
    path: 'users',
    title: 'User access · CircuLedger',
    loadComponent: () => import('./user-access').then((m) => m.UserAccessPicker),
  },
  {
    path: 'users/:userId',
    title: 'User access · CircuLedger',
    loadComponent: () => import('./user-access').then((m) => m.UserAccess),
  },
  {
    path: 'audit',
    title: 'Feature audit log · CircuLedger',
    loadComponent: () => import('./audit-log').then((m) => m.FeatureAuditLog),
  },
];
