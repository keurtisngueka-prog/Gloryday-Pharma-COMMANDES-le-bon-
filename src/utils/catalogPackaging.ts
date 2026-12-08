import type { Product } from '../types';

type FamilyMatch = { key: string; displayName: string; hasPackagingSuffix: boolean };

function getPackagingFamily(product: Product): FamilyMatch | null {
  if (!product.stockCountStatus || product.variants.length !== 1) return null;
  const suffix = /(?:\s*\/\s*[bscp]\s*\/\s*\d+|\s+[bscp]\s*\/\s*\d+|\s+(?:bo[iî]te|carton|sachet|paquet)\s*(?:de\s*)?\d+|\s+\d+(?:[.,]\d+)?\s*(?:ml|cl|l|g|kg|pcs?|pi[eè]ces?|tests?|unit[eé]s?))\s*$/i;
  const match = product.name.match(suffix);
  const displayName = match?.index
    ? product.name.slice(0, match.index).trim().replace(/[\s/·-]+$/, '')
    : product.name.trim();
  const normalizedName = displayName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').replace(/[^a-z0-9]+/g, ' ').trim();
  const normalizedCategory = product.category.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').replace(/[^a-z0-9]+/g, ' ').trim();
  if (!normalizedName) return null;
  return { key: `${normalizedCategory}::${normalizedName}`, displayName, hasPackagingSuffix: Boolean(match) };
}

function productHasStock(product: Product): boolean {
  const quantity = typeof product.quantityAvailable === 'number'
    ? product.quantityAvailable
    : product.stockQuantity;
  if (typeof quantity === 'number' && Number.isFinite(quantity)) return quantity > 0;
  if (typeof product.availabilityToConfirm === 'boolean') return !product.availabilityToConfirm;
  return product.hasPhysicalStock === true;
}

/**
 * Groups imported rows that differ only by a recognized package suffix.
 * Each variant keeps the original inventory row ID so orders and stock remain
 * tied to the exact package selected by the user.
 */
export function groupInventoryPackagingProducts(products: Product[]): Product[] {
  const buckets = new Map<string, Array<{ product: Product; family: FamilyMatch }>>();
  for (const product of products) {
    const family = getPackagingFamily(product);
    if (!family) continue;
    const bucket = buckets.get(family.key) || [];
    bucket.push({ product, family });
    buckets.set(family.key, bucket);
  }

  const groups = new Map<string, Product>();
  const consumedIds = new Set<string>();
  for (const [key, members] of buckets) {
    if (members.length < 2 || !members.some(({ family }) => family.hasPackagingSuffix)) continue;
    const brands = new Set(members.map(({ product }) => product.brand?.trim().toLocaleLowerCase('fr')).filter(Boolean));
    const manufacturers = new Set(members.map(({ product }) => product.manufacturer?.trim().toLocaleLowerCase('fr')).filter(Boolean));
    const suppliers = new Set(members.map(({ product }) => product.supplier?.trim().toLocaleLowerCase('fr')).filter(Boolean));
    if (brands.size > 1 || manufacturers.size > 1 || suppliers.size > 1) continue;

    const hasAnyStock = members.some(({ product }) => productHasStock(product));
    const sortedMembers = [...members].sort((left, right) => left.product.id.localeCompare(right.product.id));
    const representative = sortedMembers.find(({ product }) => productHasStock(product))?.product || sortedMembers[0].product;
    const displayName = members.find(({ family }) => !family.hasPackagingSuffix)?.family.displayName || members[0].family.displayName;
    const references = new Set(members.map(({ product }) => product.reference).filter(Boolean));
    const descriptions = new Set(members.map(({ product }) => product.description).filter(Boolean));
    const variants = members.flatMap(({ product }) => product.variants.map((variant) => {
      const hasStock = productHasStock(product);
      return {
        ...variant,
        inventoryProductId: product.id,
        inventoryProductName: product.name,
        inventoryProductReference: product.reference,
        availabilityToConfirm: !hasStock,
        otherPackagingAvailable: !hasStock && hasAnyStock,
      };
    }));
    groups.set(`family-${key}`, {
      ...representative,
      id: `family-${key}`,
      name: displayName,
      reference: references.size === 1 ? representative.reference : undefined,
      variants,
      status: hasAnyStock ? 'disponible' : 'rupture',
      availabilityToConfirm: !hasAnyStock,
      isQuote: variants.every((variant) => variant.price <= 0),
      description: descriptions.size === 1 ? representative.description : undefined,
      quantityAvailable: undefined,
      stockQuantity: undefined,
      hasPhysicalStock: undefined,
      stockCountStatus: undefined,
      inventoryStockEntries: undefined,
    });
    members.forEach(({ product }) => consumedIds.add(product.id));
  }

  const result: Product[] = [];
  const emittedGroups = new Set<string>();
  for (const product of products) {
    const family = getPackagingFamily(product);
    const groupedId = family ? `family-${family.key}` : '';
    const group = groupedId ? groups.get(groupedId) : undefined;
    if (group) {
      if (!emittedGroups.has(groupedId)) {
        result.push(group);
        emittedGroups.add(groupedId);
      }
      continue;
    }
    if (!consumedIds.has(product.id)) result.push(product);
  }
  return result;
}
