import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { getPool } from '../../db/pool.js';
import type { TenantCtx } from '../../lib/tenant.js';
import * as SQL from '../../sql/merchant.js';

export interface ProductRow extends RowDataPacket {
  id: number;
  sku: string;
  title: string;
  category: string;
  price: string;
  stock_qty: number;
  is_active: number;
  created_at: string;
}
export interface MerchantOrderRow extends RowDataPacket {
  id: number;
  order_number: string;
  customer_id: number;
  status: string;
  channel: string;
  currency: string;
  subtotal: string;
  shipping_fee: string;
  discount: string;
  total: string;
  item_count: number;
  created_at: string;
  updated_at: string;
}

export async function productById(t: TenantCtx, id: number): Promise<ProductRow | undefined> {
  const [rows] = await getPool().query<ProductRow[]>(SQL.MERCHANT_PRODUCT_BY_ID, [id, t.storeId]);
  return rows[0];
}

/** true when the product belongs to the store (and was updated). */
export async function setProductPrice(t: TenantCtx, id: number, price: string): Promise<boolean> {
  const [r] = await getPool().query<ResultSetHeader>(SQL.MERCHANT_PRODUCT_SET_PRICE, [price, id, t.storeId]);
  return r.affectedRows === 1;
}

export async function orderById(t: TenantCtx, id: number): Promise<MerchantOrderRow | undefined> {
  const [rows] = await getPool().query<MerchantOrderRow[]>(SQL.MERCHANT_ORDER_BY_ID, [id, t.storeId]);
  return rows[0];
}
