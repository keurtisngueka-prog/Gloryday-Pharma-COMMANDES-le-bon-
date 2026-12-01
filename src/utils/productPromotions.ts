import type { Product, ProductVariant } from '../types';

export function isPromotionDateCurrent(endDate?: string): boolean {
  if (!endDate) return true;
  const date = endDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return true;
  const todayParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const today = `${todayParts.find(part => part.type === 'year')?.value}-${todayParts.find(part => part.type === 'month')?.value}-${todayParts.find(part => part.type === 'day')?.value}`;
  return date >= today;
}

export function getEffectiveProductPrice(product: Product, variant?: ProductVariant): number {
  const price = Math.max(0, Number(variant?.price ?? product.variants?.[0]?.price ?? 0) || 0);
  const endDate = product.promotionEndDate?.slice(0, 10);
  const hasValidEndDate = Boolean(endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate));
  if (!hasValidEndDate || isPromotionDateCurrent(endDate)) return price;

  const originalPrice = Number(variant?.originalPrice || product.originalPrice || 0);
  if (originalPrice > price) return originalPrice;
  const discountPercent = Number(variant?.discountPercentage || product.discountPercentage || 0);
  if (discountPercent > 0 && discountPercent < 100) return Math.round(price / (1 - discountPercent / 100));
  return price;
}

export function formatPromotionEndDate(endDate?: string): string | undefined {
  if (!endDate || !/^\d{4}-\d{2}-\d{2}$/.test(endDate.slice(0, 10))) return undefined;
  const parsed = new Date(`${endDate.slice(0, 10)}T12:00:00+01:00`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== endDate.slice(0, 10)) return undefined;
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Libreville', day: 'numeric', month: 'long', year: 'numeric',
  }).format(parsed);
}

export function isProductPromoted(product: Product): boolean {
  if (!isPromotionDateCurrent(product.promotionEndDate)) return false;
  return Boolean(
    product.isPromotion ||
    Number(product.discountPercentage) > 0 ||
    (Number(product.originalPrice) > 0 && Number(product.originalPrice) > Number(product.variants?.[0]?.price || 0)) ||
    product.variants?.some((variant) =>
      Number(variant.discountPercentage) > 0 ||
      (Number(variant.originalPrice) > 0 && Number(variant.originalPrice) > Number(variant.price))
    )
  );
}

export function getVariantPromotion(product: Product, variant?: ProductVariant): {
  active: boolean;
  discountPercent: number;
  originalPrice?: number;
} {
  const price = Number(variant?.price || 0);
  const originalPrice = Number(variant?.originalPrice || product.originalPrice || 0);
  const explicitDiscount = Number(variant?.discountPercentage || product.discountPercentage || 0);
  const discountPercent = explicitDiscount > 0
    ? explicitDiscount
    : originalPrice > price && originalPrice > 0
      ? Math.round((1 - price / originalPrice) * 100)
      : 0;
  const active = isPromotionDateCurrent(product.promotionEndDate) && price > 0 && (
      Boolean(product.isPromotion) ||
      Number(product.discountPercentage) > 0 ||
      Number(variant?.discountPercentage) > 0 ||
      originalPrice > price
    );
  return {
    active,
    discountPercent: active ? discountPercent : 0,
    originalPrice: active && originalPrice > price ? originalPrice : undefined,
  };
}
