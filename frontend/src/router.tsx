// Data router; every page is a lazy route (its own chunk). Merchant and admin areas, shell included, are
// separate chunks, so the shopper's first load does not carry them.
import { createBrowserRouter, Outlet, type RouteObject } from 'react-router-dom';
import { ShopShell } from '@/components/layout/ShopShell';
import { NotFound, RouteError } from '@/pages/errors/RouteError';
import { RequireRole } from '@/routes/guards';
import { loadArea } from '@/i18n';

const customer = (el: JSX.Element) => <RequireRole roles={['customer']}>{el}</RequireRole>;

export const routes: RouteObject[] = [
  {
    element: <ShopShell />,
    errorElement: <RouteError />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { index: true, lazy: () => import('@/pages/shop/Home') },
          { path: 's/:slug', lazy: () => import('@/pages/shop/Store') },
          { path: 's/:slug/p/:id', lazy: () => import('@/pages/shop/Product') },
          { path: 'search', lazy: () => import('@/pages/shop/Search') },
          { path: 'cart', lazy: () => import('@/pages/shop/Cart') },
          { path: 'login', lazy: () => import('@/pages/auth/Login') },
          { path: 'register', lazy: () => import('@/pages/auth/Register') },
          {
            element: customer(<Outlet />),
            children: [
              { path: 'checkout', lazy: () => import('@/pages/shop/Checkout') },
              { path: 'orders/success/:orderNumber', lazy: () => import('@/pages/shop/OrderSuccess') },
              { path: 'account', lazy: () => import('@/pages/shop/Account') },
              { path: 'account/orders', lazy: () => import('@/pages/shop/MyOrders') },
              { path: 'account/orders/:orderNumber', lazy: () => import('@/pages/shop/MyOrder') },
            ],
          },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
  {
    path: 'merchant',
    // the merchant pages' strings load with the area (not in the shopper's first load)
    lazy: () => Promise.all([import('@/areas/merchant'), loadArea('merchant')]).then(([m]) => m),
    errorElement: <RouteError />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { index: true, lazy: () => import('@/pages/merchant/Dashboard') },
          { path: 'products', lazy: () => import('@/pages/merchant/Products') },
          { path: 'orders', lazy: () => import('@/pages/merchant/Orders') },
          { path: 'customers', lazy: () => import('@/pages/merchant/Customers') },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
  {
    path: 'admin',
    lazy: () => Promise.all([import('@/areas/admin'), loadArea('admin')]).then(([m]) => m),
    errorElement: <RouteError />,
    children: [
      {
        errorElement: <RouteError />,
        children: [
          { index: true, lazy: () => import('@/pages/admin/Report') },
          { path: 'tenants', lazy: () => import('@/pages/admin/Tenants') },
          { path: 'stores', lazy: () => import('@/pages/admin/Stores') },
          { path: 'health', lazy: () => import('@/pages/admin/Health') },
          { path: 'shards', lazy: () => import('@/pages/admin/Shards') },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
];

export const router = createBrowserRouter(routes);
