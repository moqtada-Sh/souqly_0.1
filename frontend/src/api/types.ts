// Response shapes, typed by hand from docs/api.md (the contract). Money = string with 2 decimals; dates = UTC
// "YYYY-MM-DD HH:MM:SS".
import type { Role } from '@/stores/auth';

export type Money = string;
export type UtcDate = string;
export interface Paged {
  nextCursor: string | null;
}

// --- auth ---
export interface AuthUser {
  id: number;
  role: Role;
  email: string;
  storeId: number | null;
  customerId: number | null;
}
export interface LoginResponse {
  token: string;
  expiresAt: string;
  user: AuthUser;
}
export interface MeResponse {
  user: AuthUser;
  store: StoreSummary | null;
}

// --- catalog ---
export interface StoreSummary {
  id: number;
  name: string;
  slug: string;
  currency: string;
}
export interface StoreCard extends StoreSummary {
  /** active products */
  products: number;
  /** up to 4 newest active products */
  preview: { id: number; category: string; title: string }[];
}
export interface StoresPage extends Paged {
  stores: StoreCard[];
}
export interface CategoryCount {
  category: string;
  products: number;
}
export interface ProductCard {
  id: number;
  sku: string;
  title: string;
  category: string;
  price: Money;
  stock_qty: number;
}
export type ProductSort = 'newest' | 'price_asc';
export interface ProductsPage extends Paged {
  products: ProductCard[];
  sort: ProductSort;
  category: string | null;
}
export interface ProductDetail extends ProductCard {
  store_name: string;
  slug: string;
}
export interface StoreSearch {
  query: string;
  products: { id: number; title: string; price: Money }[];
}
export interface GlobalSearch {
  query: string;
  products: { id: number; title: string; category: string; price: Money; store: { id: number; name: string; slug: string; currency: string } }[];
}

// --- cart / checkout ---
export type LineProblem = null | 'inactive' | 'out_of_stock' | 'insufficient_stock' | 'unavailable';
export interface CartLine {
  productId: number;
  qty: number;
  sku: string;
  title: string;
  price: Money;
  stockQty: number;
  lineTotal: Money;
  problem: LineProblem;
}
export interface Cart {
  lines: CartLine[];
  itemCount: number;
  subtotal: Money;
  canCheckout: boolean;
}
export type Provider = 'card' | 'paypal' | 'wallet' | 'cod' | 'bank_transfer';
export type OrderStatus = 'pending' | 'paid' | 'fulfilled' | 'shipped' | 'delivered' | 'cancelled' | 'refunded';
export interface OrderItem {
  product_id: number;
  title: string;
  quantity: number;
  unit_price: Money;
  line_total: Money;
}
export interface Payment {
  provider: Provider;
  status: string;
  amount: Money;
  currency: string;
  created_at: UtcDate;
}
export interface CheckoutResponse {
  order: {
    id: number;
    order_number: string;
    store_id: number;
    status: OrderStatus;
    currency: string;
    subtotal: Money;
    shipping_fee: Money;
    discount: Money;
    total: Money;
    item_count: number;
    created_at: UtcDate;
  };
  items: OrderItem[];
  payments: Payment[];
}

// --- shopper ---
export interface MyOrderRow {
  id: number;
  order_number: string;
  status: OrderStatus;
  total: Money;
  created_at: UtcDate;
}
export interface MyOrdersPage extends Paged {
  orders: MyOrderRow[];
}
export interface MyOrderDetail {
  order: { id: number; order_number: string; store_id: number; status: OrderStatus; subtotal: Money; shipping_fee: Money; discount: Money; total: Money; created_at: UtcDate };
  items: OrderItem[];
  payments: Payment[];
}
export interface RecentlyViewed {
  products: { product_id: number; title: string; price: Money; last_seen: UtcDate }[];
}

// --- merchant ---
export interface MerchantProduct extends ProductCard {
  is_active: boolean | 0 | 1;
  created_at: UtcDate;
}
export interface MerchantProductsPage extends Paged {
  products: MerchantProduct[];
}
export interface MerchantOrderRow {
  id: number;
  order_number: string;
  customer_id: number;
  status: OrderStatus;
  total: Money;
  created_at: UtcDate;
}
export interface MerchantOrdersPage extends Paged {
  orders: MerchantOrderRow[];
}
export interface MerchantOrderDetail {
  order: MerchantOrderRow & {
    channel?: string;
    currency: string;
    subtotal: Money;
    shipping_fee: Money;
    discount: Money;
    item_count: number;
    shipping_city: string | null;
    shipping_country: string | null;
    updated_at: UtcDate;
  };
  items: OrderItem[];
  payments: Payment[];
  allowed: OrderStatus[];
}
export interface Timed<T> {
  data: T;
  ms: number;
}
export interface Dashboard {
  asOf: UtcDate | null;
  since: UtcDate | null;
  totalMs: number;
  /** null for a store without orders */
  blocks: {
    kpis: Timed<{ orders: number | string; revenue: Money | null; aov: Money | null }>;
    activeCustomers: Timed<{ customers: number | string }>;
    dailySales: Timed<{ d: string; orders: number | string; revenue: Money }[]>;
    topProducts: Timed<{ product_id: number; title: string; units: number | string; revenue: Money }[]>;
    paymentMix: Timed<{ provider: Provider; status: string; n: number | string; amount: Money }[]>;
    lowStock: Timed<{ id: number; sku: string; title: string; stock_qty: number }[]>;
  } | null;
}
export interface Funnel {
  asOf: UtcDate | null;
  since: UtcDate | null;
  funnel: { event_type: string; n: number | string }[];
  ms: number;
}
export interface MerchantCustomersPage extends Paged {
  customers: { id: number; email: string; first_name: string; last_name: string; city: string | null; created_at: UtcDate }[];
}

// --- admin ---
export interface Tenants {
  tenants: { id: number; name: string; plan: string; stores: number }[];
}
export interface AdminStoresPage extends Paged {
  stores: (StoreSummary & { tenant_id: number; tenant_name: string; plan: string; created_at: UtcDate })[];
}
export interface DailyReport {
  since: string;
  until: string;
  /** GMV is per currency, never summed across currencies */
  currency: string;
  currencies: { currency: string; stores: number | string }[];
  days: { d: string; orders: number | string; gmv: Money }[];
  ms: number;
}
export interface Health {
  status: string;
  uptimeS: number;
  db: { ok: boolean; ms: number; pool: Record<string, number> };
  redis: { ok: boolean; ms: number };
  counters: { queryTimeouts: number; txRetries: number; tenantViolationAttempts: number; loginFailures: number };
  memoryMb: number;
}

/** X1 GET /api/admin/shards: the directory (which store is on which shard) and each shard's state. */
export interface ShardInfo {
  shardId: number;
  name: string;
  status: string;
  idBase: number;
  configured: boolean;
  reachable: boolean;
  ms: number;
  error?: string;
  stores: Record<string, number>;
  fence: Record<string, number>;
}
export interface StorePlacement {
  storeId: number;
  name: string;
  slug: string;
  currency: string;
  plan: string;
  shardId: number;
  state: string;
  version: number;
  updatedAt: string;
}
export interface ShardOverview {
  shardingEnabled: boolean;
  shards: ShardInfo[];
  stores: StorePlacement[];
  ms: number;
}
