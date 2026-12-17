import type { RowDataPacket } from 'mysql2/promise';
import { getPool } from '../../db/pool.js';
import type { TenantCtx } from '../../lib/tenant.js';
import * as SQL from '../../sql/orders.js';

export interface OrderSummaryRow extends RowDataPacket {
  id: number;
  store_id: number;
  status: string;
  subtotal: string;
  shipping_fee: string;
  discount: string;
  total: string;
  created_at: string;
}

export async function orderByNumber(
  t: TenantCtx,
  customerId: number,
  orderNumber: string,
): Promise<OrderSummaryRow | undefined> {
  const [rows] = await getPool().query<OrderSummaryRow[]>(SQL.ORDER_BY_NUMBER, [
    t.storeId,
    customerId,
    orderNumber,
  ]);
  return rows[0];
}
