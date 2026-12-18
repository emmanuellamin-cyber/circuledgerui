import { inject } from '@angular/core';
import { Router, Routes } from '@angular/router';
import { AuthService } from './core/auth/auth.service';
import { authGuard, guestGuard } from './core/auth/guards';
import { F } from './core/features/feature-codes';
import { featureGuard, workspaceGuard } from './core/features/feature.guard';

const ussdSimulator = () =>
  import('./features/tools/ussd-simulator/ussd-simulator-page').then((m) => m.UssdSimulatorPage);

export const routes: Routes = [
  // Operations has its own shell (sidebar), so it sits outside the public shell.
  {
    path: 'ops',
    canActivate: [workspaceGuard('ops')],
    loadChildren: () => import('./features/ops/ops.routes').then((m) => m.OPS_ROUTES),
  },
  // Workshop and Field moved to the Flutter app (circuledger_mobile); old links land on its info page.
  { path: 'workshop', redirectTo: '/mobile-app', pathMatch: 'prefix' },
  { path: 'field', redirectTo: '/mobile-app', pathMatch: 'prefix' },
  {
    path: '',
    loadComponent: () => import('./layout/public-shell').then((m) => m.PublicShell),
    children: [
      {
        path: '',
        title: 'CircuLedger · Smart Youth Mobile Circularity Hub',
        loadComponent: () => import('./features/landing/landing').then((m) => m.Landing),
      },
      {
        path: 'verify',
        title: 'Verify a certificate · CircuLedger',
        loadComponent: () =>
          import('./features/public/verify-certificate/verify-page').then((m) => m.VerifyPage),
      },
      {
        path: 'verify/:certificateNumber',
        title: 'Verify a certificate · CircuLedger',
        loadComponent: () =>
          import('./features/public/verify-certificate/verify-page').then((m) => m.VerifyPage),
      },
      {
        path: 'login',
        title: 'Log in · CircuLedger',
        canActivate: [guestGuard],
        loadComponent: () => import('./features/auth/login').then((m) => m.Login),
      },
      {
        path: 'register',
        title: 'Create an account · CircuLedger',
        canActivate: [guestGuard],
        loadComponent: () => import('./features/auth/register').then((m) => m.Register),
      },
      {
        path: 'terms',
        title: 'Terms and conditions · CircuLedger',
        loadComponent: () => import('./features/legal/terms').then((m) => m.TermsPage),
      },
      {
        path: 'design-system',
        title: 'Design system · CircuLedger',
        loadComponent: () =>
          import('./features/design-system/design-system').then((m) => m.DesignSystem),
      },

      {
        // Web twin of the USSD sell menu. Open to everyone; sending needs a seller account
        // (POST /intake-requests is Staff or Citizen), so guests are asked to log in at the end.
        path: 'sell',
        title: 'Sell your phone · CircuLedger',
        loadComponent: () => import('./features/sell/sell-phone').then((m) => m.SellPhone),
      },
      {
        path: 'demo/ussd',
        title: 'USSD simulator · CircuLedger',
        data: { mode: 'demo' },
        loadComponent: ussdSimulator,
      },

      // Workspaces inside the public shell. Ops has its own shell above.
      {
        path: 'mobile-app',
        title: 'Mobile app · CircuLedger',
        loadComponent: () =>
          import('./features/mobile-app/mobile-app-page').then((m) => m.MobileAppPage),
      },
      {
        // Public browsing; cart is client-side; checkout needs ORDERS_PLACE, "My orders" ORDERS_VIEW_OWN.
        path: 'marketplace',
        loadComponent: () =>
          import('./features/marketplace/marketplace-shell').then((m) => m.MarketplaceShell),
        children: [
          {
            path: '',
            title: 'Marketplace · CircuLedger',
            loadComponent: () =>
              import('./features/marketplace/browse').then((m) => m.MarketplaceBrowse),
          },
          {
            path: 'listing/:id',
            title: 'Item · Marketplace · CircuLedger',
            loadComponent: () =>
              import('./features/marketplace/product').then((m) => m.MarketplaceProduct),
          },
          {
            path: 'cart',
            title: 'Cart · CircuLedger',
            loadComponent: () =>
              import('./features/marketplace/cart').then((m) => m.MarketplaceCart),
          },
          {
            path: 'orders',
            title: 'My orders · CircuLedger',
            canActivate: [featureGuard(F.ORDERS_VIEW_OWN)],
            loadComponent: () => import('./features/marketplace/my-orders').then((m) => m.MyOrders),
          },
          {
            path: 'orders/:id',
            title: 'Order · CircuLedger',
            canActivate: [featureGuard(F.ORDERS_VIEW_OWN, F.ORDERS_VIEW_ALL)],
            loadComponent: () => import('./features/marketplace/my-orders').then((m) => m.MyOrder),
          },
        ],
      },
      {
        path: 'citizen',
        title: 'My phones · CircuLedger',
        canActivate: [featureGuard(F.INTAKE_VIEW_OWN)],
        loadComponent: () => import('./features/citizen/citizen').then((m) => m.CitizenHome),
      },

      // Price negotiation chat (NEGOTIATION_CHAT_FRONTEND.md): sellers, buyers and vendors.
      {
        path: 'chats',
        title: 'My chats · CircuLedger',
        canActivate: [featureGuard(F.NEGOTIATIONS_PARTICIPATE)],
        loadComponent: () => import('./features/negotiation/chat-pages').then((m) => m.MyChatsPage),
      },
      {
        path: 'chats/:id',
        title: 'Chat · CircuLedger',
        canActivate: [featureGuard(F.NEGOTIATIONS_PARTICIPATE)],
        loadComponent: () => import('./features/negotiation/chat-pages').then((m) => m.MyChatPage),
      },

      // Vendor marketplace (VENDOR_MARKETPLACE_FRONTEND_README.md): independent sellers.
      {
        path: 'sell-on-circuledger',
        title: 'Sell on CircuLedger',
        loadComponent: () => import('./features/seller/seller-join').then((m) => m.SellerJoin),
      },
      {
        path: 'sell-on-circuledger/register',
        title: 'Create a seller account · CircuLedger',
        // Signed-in users apply instead (or go to their hub): send them back to the entry page.
        canActivate: [
          () =>
            inject(AuthService).isAuthenticated()
              ? inject(Router).parseUrl('/sell-on-circuledger')
              : true,
        ],
        data: { mode: 'register' },
        loadComponent: () => import('./features/seller/seller-signup').then((m) => m.SellerSignup),
      },
      {
        path: 'sell-on-circuledger/apply',
        title: 'Become a seller · CircuLedger',
        canActivate: [featureGuard(F.VENDOR_APPLY)],
        data: { mode: 'apply' },
        loadComponent: () => import('./features/seller/seller-signup').then((m) => m.SellerSignup),
      },
      {
        path: 'seller',
        // Sellers only: VENDOR_PROFILE_OWN, and staff without the Vendor role stay out (roles.ts).
        canActivate: [workspaceGuard('seller')],
        loadComponent: () => import('./features/seller/seller-shell').then((m) => m.SellerShell),
        children: [
          {
            path: '',
            title: 'Seller hub · CircuLedger',
            loadComponent: () => import('./features/seller/seller-home').then((m) => m.SellerHome),
          },
          {
            path: 'items',
            title: 'My items · CircuLedger',
            canActivate: [featureGuard(F.VENDOR_LISTINGS_MANAGE)],
            loadComponent: () =>
              import('./features/seller/seller-items').then((m) => m.SellerItems),
          },
          {
            path: 'items/new',
            title: 'Add an item · CircuLedger',
            canActivate: [featureGuard(F.VENDOR_LISTINGS_MANAGE)],
            loadComponent: () =>
              import('./features/seller/seller-item-form').then((m) => m.SellerItemNew),
          },
          {
            path: 'sales',
            title: 'My sales · CircuLedger',
            canActivate: [featureGuard(F.VENDOR_SALES_VIEW_OWN)],
            loadComponent: () =>
              import('./features/seller/seller-sales').then((m) => m.SellerSales),
          },
          {
            path: 'profile',
            title: 'Seller profile · CircuLedger',
            loadComponent: () =>
              import('./features/seller/seller-profile').then((m) => m.SellerProfile),
          },
        ],
      },

      {
        // Every role manages its own profile here (PROFILE_MANAGEMENT.md).
        path: 'profile',
        title: 'My profile · CircuLedger',
        canActivate: [authGuard],
        loadComponent: () => import('./features/account/profile').then((m) => m.ProfilePage),
      },

      {
        path: '403',
        title: 'Not allowed · CircuLedger',
        loadComponent: () => import('./features/errors/forbidden').then((m) => m.Forbidden),
      },
      {
        path: '**',
        title: 'Page not found · CircuLedger',
        loadComponent: () => import('./features/errors/not-found').then((m) => m.NotFound),
      },
    ],
  },
];
