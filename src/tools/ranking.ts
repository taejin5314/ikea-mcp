import { storeLabel } from "../data/stores.js";
import type { LeftOut } from "../schemas/outputs.js";

type LeftOutReason = LeftOut["reason"];

interface StockRow {
  availableForCashCarry: boolean;
  inRange: boolean | null;
  quantity: number | null;
  errors: { code: number }[];
}

/** A store is ranked when it has a cash-and-carry quantity of at least minQuantity; otherwise this says why not. */
export function stockVerdict(stock: StockRow, minQuantity?: number): LeftOutReason | "ranked" {
  if (stock.availableForCashCarry && stock.quantity !== null) {
    return minQuantity === undefined || stock.quantity >= minQuantity ? "ranked" : "below_min_quantity";
  }
  const codes = stock.errors.map((e) => e.code);
  if (codes.includes(405)) return "unknown_store";
  if (codes.includes(404)) return "not_stocked";
  if (codes.length > 0) return "store_error";
  if (stock.inRange === false) return "not_sold_here";
  return "no_quantity";
}

/** IKEA's deliveries for a row that has too few, as a key only when there are any. */
export function restocksWhenShort({ restocks }: { restocks: NonNullable<LeftOut["restocks"]> }): Pick<LeftOut, "restocks"> {
  return restocks.length > 0 ? { restocks } : {};
}

export function leftOutStore(storeId: string, reason: LeftOutReason, distances: Map<string, number>): LeftOut {
  return {
    storeId,
    storeLabel: storeLabel(storeId) ?? storeId,
    reason,
    ...(distances.has(storeId) ? { distanceKm: distances.get(storeId) } : {}),
  };
}
