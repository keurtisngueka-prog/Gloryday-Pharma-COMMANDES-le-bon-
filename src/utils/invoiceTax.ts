export const INVOICE_TVA_RATE = 0;
export const INVOICE_CSS_RATE = 0.01;

export interface InvoiceTaxAmounts {
  totalHT: number;
  tvaRate: number;
  tvaAmount: number;
  cssRate: number;
  cssAmount: number;
  totalTTC: number;
}

/** TVA remains at 0%; the 1% CSS can be included or omitted per document. */
export function calculateInvoiceTaxAmounts(baseAmount: number, applyCss = true): InvoiceTaxAmounts {
  const totalHT = Math.max(0, Math.round(Number(baseAmount) || 0));
  const tvaAmount = 0;
  const cssAmount = applyCss ? Math.round(totalHT * INVOICE_CSS_RATE) : 0;
  return {
    totalHT,
    tvaRate: INVOICE_TVA_RATE,
    tvaAmount,
    cssRate: applyCss ? INVOICE_CSS_RATE : 0,
    cssAmount,
    totalTTC: totalHT + tvaAmount + cssAmount,
  };
}
