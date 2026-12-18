import { Routes } from '@angular/router';
import { roleGuard } from '../../core/auth/guards';
import { POLICY } from '../../core/auth/roles';
import { F } from '../../core/features/feature-codes';
import { featureGuard, featureHomeGuard } from '../../core/features/feature.guard';
import { OPS_NAV } from './ops-nav';

/** Where a user without the dashboard lands: the first screen in the sidebar they can open. */
const HOME_FALLBACKS = OPS_NAV.flatMap((g) => g.items)
  .filter((it) => it.path !== '/ops' && it.features && !it.roles)
  .map((it) => ({ path: it.path, features: it.features ?? [] }));

/**
 * Operations workspace. Every screen follows the §9 A map and is guarded by its "view" feature
 * (FRONTEND_FEATURE_FLAGS_README §5); the Admin switchboard is guarded by role.
 */
export const OPS_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./ops-shell').then((m) => m.OpsShell),
    children: [
      {
        path: '',
        canActivate: [featureHomeGuard([F.REPORTS_DASHBOARD_VIEW], HOME_FALLBACKS)],
        title: 'Operations · CircuLedger',
        loadComponent: () => import('./home/ops-home').then((m) => m.OpsHome),
      },
      {
        path: 'reports',
        canActivate: [featureGuard(F.REPORTS_EXPORT)],
        title: 'Reports · CircuLedger',
        loadComponent: () => import('./reports/ops-reports').then((m) => m.OpsReports),
      },
      {
        path: 'intake',
        canActivate: [featureGuard(F.INTAKE_VIEW)],
        title: 'Intake inbox · CircuLedger',
        loadComponent: () => import('./intake/intake-inbox').then((m) => m.IntakeInbox),
      },
      {
        path: 'intake/unlocated',
        canActivate: [featureGuard(F.INTAKE_VIEW)],
        title: 'Unlocated pickups · CircuLedger',
        loadComponent: () => import('./intake/unlocated-pickups').then((m) => m.UnlocatedPickups),
      },
      {
        path: 'dispatch',
        canActivate: [featureGuard(F.DISPATCH_VIEW_ALL)],
        title: 'Dispatch planner · CircuLedger',
        loadComponent: () => import('./dispatch/dispatch-planner').then((m) => m.DispatchPlanner),
      },
      {
        path: 'devices',
        canActivate: [featureGuard(F.DEVICES_VIEW)],
        title: 'Devices · CircuLedger',
        loadComponent: () => import('./devices/devices-list').then((m) => m.DevicesList),
      },
      {
        path: 'devices/:id',
        canActivate: [featureGuard(F.DEVICES_VIEW)],
        title: 'Device · CircuLedger',
        loadComponent: () => import('./devices/device-detail').then((m) => m.DeviceDetail),
      },
      {
        path: 'purchase',
        canActivate: [featureGuard(F.PURCHASES_CREATE, F.PURCHASES_UPDATE_PAYOUT)],
        title: 'Purchase desk · CircuLedger',
        loadComponent: () => import('./purchase/purchase-desk').then((m) => m.PurchaseDesk),
      },
      {
        path: 'certificates',
        canActivate: [featureGuard(F.CERTIFICATES_VIEW)],
        title: 'Certificates · CircuLedger',
        loadComponent: () => import('./certificates/certificates').then((m) => m.CertificatesList),
      },
      {
        path: 'certificates/:certificateNumber',
        canActivate: [featureGuard(F.CERTIFICATES_VIEW)],
        title: 'Certificate · CircuLedger',
        loadComponent: () => import('./certificates/certificates').then((m) => m.CertificateDetail),
      },
      {
        path: 'ledger',
        canActivate: [featureGuard(F.LEDGER_VIEW)],
        title: 'Ledger explorer · CircuLedger',
        loadComponent: () => import('./ledger/ledger-explorer').then((m) => m.LedgerExplorer),
      },
      {
        path: 'listings',
        canActivate: [featureGuard(F.LISTINGS_VIEW)],
        title: 'Listings · CircuLedger',
        loadComponent: () => import('./listings/listings-list').then((m) => m.ListingsList),
      },
      {
        path: 'listings/:id',
        canActivate: [featureGuard(F.LISTINGS_VIEW)],
        title: 'Listing · CircuLedger',
        loadComponent: () => import('./listings/listing-detail').then((m) => m.ListingDetail),
      },
      {
        path: 'orders',
        canActivate: [featureGuard(F.ORDERS_VIEW_ALL)],
        title: 'Orders · CircuLedger',
        loadComponent: () => import('./orders/orders').then((m) => m.OpsOrders),
      },
      {
        path: 'negotiations',
        canActivate: [featureGuard(F.NEGOTIATIONS_MANAGE)],
        title: 'Negotiations · CircuLedger',
        data: { mode: 'hub' },
        loadComponent: () =>
          import('../negotiation/negotiation-inbox').then((m) => m.NegotiationInbox),
      },
      {
        path: 'negotiations/:id',
        canActivate: [featureGuard(F.NEGOTIATIONS_MANAGE)],
        title: 'Negotiation · CircuLedger',
        data: { backLink: '/ops/negotiations' },
        loadComponent: () =>
          import('../negotiation/negotiation-chat').then((m) => m.NegotiationChat),
      },
      {
        path: 'sellers',
        canActivate: [featureGuard(F.VENDORS_VIEW)],
        title: 'Sellers · CircuLedger',
        loadComponent: () => import('./sellers/sellers-list').then((m) => m.OpsSellersList),
      },
      {
        path: 'sellers/:id',
        canActivate: [featureGuard(F.VENDORS_VIEW)],
        title: 'Seller · CircuLedger',
        loadComponent: () => import('./sellers/seller-detail').then((m) => m.OpsSellerDetail),
      },
      {
        path: 'seller-sales',
        canActivate: [featureGuard(F.VENDOR_SALES_VIEW_ALL)],
        title: 'Seller sales · CircuLedger',
        loadComponent: () => import('./sellers/seller-sales').then((m) => m.OpsSellerSales),
      },
      {
        path: 'funds',
        canActivate: [featureGuard(F.FUNDS_VIEW)],
        title: 'Account · CircuLedger',
        loadComponent: () => import('./funds/funds').then((m) => m.OpsFunds),
      },
      {
        path: 'pricing',
        canActivate: [featureGuard(F.PRICING_VIEW)],
        title: 'Pricing · CircuLedger',
        loadComponent: () => import('./pricing/pricing').then((m) => m.OpsPricing),
      },
      {
        path: 'training',
        canActivate: [featureGuard(F.TRAINING_CYCLES_VIEW, F.EMPLOYMENT_VIEW)],
        title: 'Training & jobs · CircuLedger',
        loadComponent: () => import('./people/training').then((m) => m.OpsTraining),
      },
      {
        path: 'awareness',
        canActivate: [featureGuard(F.AWARENESS_VIEW)],
        title: 'Awareness · CircuLedger',
        loadComponent: () => import('./people/awareness').then((m) => m.OpsAwareness),
      },
      {
        path: 'hazardous',
        canActivate: [featureGuard(F.HAZARDOUS_LOG_VIEW)],
        title: 'Hazardous materials · CircuLedger',
        loadComponent: () => import('./people/hazardous').then((m) => m.OpsHazardous),
      },
      {
        path: 'users',
        title: 'Users · CircuLedger',
        canActivate: [roleGuard(POLICY.Admin), featureGuard(F.USERS_VIEW)],
        loadComponent: () => import('./admin/users').then((m) => m.OpsUsers),
      },
      {
        path: 'access',
        canActivate: [roleGuard(POLICY.Admin)],
        loadChildren: () => import('./access/access.routes').then((m) => m.ACCESS_ROUTES),
      },
      {
        path: 'drop-off-points',
        canActivate: [featureGuard(F.DROPOFF_POINTS_VIEW)],
        title: 'Drop-off points · CircuLedger',
        loadComponent: () => import('./admin/drop-off-points').then((m) => m.OpsDropOffPoints),
      },
      {
        path: 'tools/ussd',
        canActivate: [featureGuard(F.CHANNEL_USSD)],
        title: 'USSD simulator · CircuLedger',
        data: { mode: 'ops' },
        loadComponent: () =>
          import('../tools/ussd-simulator/ussd-simulator-page').then((m) => m.UssdSimulatorPage),
      },
      { path: '**', redirectTo: '/404' },
    ],
  },
];
