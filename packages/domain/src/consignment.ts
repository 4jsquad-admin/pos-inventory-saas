export interface ConsignmentCount {
  qtyPlacedSinceLastCount: number;
  qtyOnHandAtLastCount: number;
  qtyCountedNow: number;
  qtyPulledOut: number;
}

/**
 * Units the customer sold since the last count, which are what gets invoiced.
 * Pulled-out units (expired or damaged) come back to the business and are not billed.
 */
export function consignmentUnitsSold(c: ConsignmentCount): number {
  const available = c.qtyOnHandAtLastCount + c.qtyPlacedSinceLastCount;
  const sold = available - c.qtyCountedNow - c.qtyPulledOut;
  if (sold < 0) {
    throw new Error(
      `Count does not add up: ${available} available, ${c.qtyCountedNow} counted, ${c.qtyPulledOut} pulled out`,
    );
  }
  return sold;
}
