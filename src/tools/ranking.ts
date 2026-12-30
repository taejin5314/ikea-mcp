import { storeLabel } from "../data/stores.js";

/** Why a ranking tool asked a store and did not rank it. */
export type LeftOutReason =
  | "unknown_store" // IKEA does not know the store id (error 405)
  | "not_stocked" // the store does not stock the item (error 404)
  | "store_error" // IKEA answered another error for this store, or gave no usable answer
  | "not_sold_here" // the item is not in this store's range
  | "no_quantity" // no cash-and-carry quantity
  | "below_min_quantity";

export interface LeftOut {
  storeId: string;
  storeLabel: string;
  reason: LeftOutReason;
  distanceKm?: number;
}

/** What both ranking tools answer: the ranked rows, how many stores were asked, and every asked store that was not ranked. */
export interface Ranking<Row> {
  stores: Row[];
  searched: number;
  leftOut: LeftOut[];
}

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

export function leftOutStore(storeId: string, reason: LeftOutReason, distances: Map<string, number>): LeftOut {
  return {
    storeId,
    storeLabel: storeLabel(storeId) ?? storeId,
    reason,
    ...(distances.has(storeId) ? { distanceKm: distances.get(storeId) } : {}),
  };
}
