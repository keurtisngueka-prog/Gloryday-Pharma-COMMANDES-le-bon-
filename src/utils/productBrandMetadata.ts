import type { Product } from '../types';

export const NEUTRAL_PRODUCT_IMAGE_URL = '/images/products/illustration-neutre.svg';

export interface CuratedProductImage {
  imageUrl: string;
  sourceUrl: string;
  fallbackImageUrls?: string[];
}

export interface CuratedProductNotice {
  pdfUrl: string;
  pdfName: string;
}

const BRAND_MARKERS: Array<[RegExp, string]> = [
  [/\bPROMED\b/i, 'Promed'],
  [/\bMONLABTEST\b/i, 'MonlabTest'],
  [/\bMONLAB\b/i, 'Monlab'],
  [/\bALL\s*TEST\b/i, 'AllTest'],
  [/\bBIOLINE\b/i, 'Bioline'],
  [/\bABBOTT\b/i, 'Abbott'],
  [/\bBIOLAB\b/i, 'Biolab'],
  [/\bBIOMEDICS\b/i, 'Biomedics'],
  [/\bHIGHTOP\b/i, 'Hightop'],
  [/\bMERISCREEN\b/i, 'MeriScreen'],
  [/\bSD\s*BIOSENSOR\b/i, 'SD Biosensor'],
  [/\bJUSCHEK\b/i, 'JusChek'],
  [/\bMML\b/i, 'MML'],
  [/\bVICRYL\b/i, 'Vicryl'],
  [/\bSONY\b/i, 'Sony'],
  [/\bMOUNTAINMED\b/i, 'MountainMed'],
  [/\bSWE[- ]?CHECK\b/i, 'SWE-CHECK'],
  [/\bPRIMED\b/i, 'Primed'],
];

function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleUpperCase('fr');
}

/** Reads a brand written in the product name without guessing the product's photo. */
export function inferProductBrand(name: string): string | undefined {
  const foldedName = fold(name);
  if (/SICKLE\s*SCAN/.test(foldedName)) return 'Sickle SCAN';
  if (/\bDETERMINE\b/.test(foldedName)) return 'Determine';
  if (/\bBIOLINE\b/.test(foldedName) || (/\bABBOTT\b/.test(foldedName) && /MALARIA/.test(foldedName))) return 'Bioline';
  return BRAND_MARKERS.find(([marker]) => marker.test(name))?.[1];
}

/** Manufacturer names support internal matching; client cards show only the brand. */
export function inferProductManufacturer(name: string, brand?: string): string | undefined {
  const foldedName = fold(name);
  const foldedBrand = fold(brand || inferProductBrand(name) || '');

  if (foldedBrand === 'PROMED') {
    const confirmedEgensProduct =
      /BANDELETTE\s+GLYCEMIE/.test(foldedName) ||
      /BANDELETTE\s+HEMOGLOBINE/.test(foldedName) ||
      /CHLAMYDIAE?/.test(foldedName) ||
      /HEPATITE\s+[BC]|HBS\s*AG|HBSAG|\bHCV\b/.test(foldedName) ||
      /MALARIA.*P\.?\s*F.*PAN/.test(foldedName) ||
      /TOXO/.test(foldedName);
    return confirmedEgensProduct ? 'Nantong Egens Biotechnology Co., Ltd.' : undefined;
  }

  if (foldedBrand === 'DETERMINE' || foldedBrand === 'ABBOTT') return 'Abbott Diagnostics Medical Co., Ltd.';
  if (foldedBrand === 'SICKLE SCAN') return 'BioMedomics, Inc.';
  if (foldedBrand === 'BIOLINE') return 'Abbott Diagnostics Korea Inc.';
  if (foldedBrand === 'ALLTEST' || foldedBrand === 'JUSCHEK') return 'Hangzhou AllTest Biotech Co., Ltd.';
  if (foldedBrand === 'MONLAB' || foldedBrand === 'MONLABTEST') return 'Monlab S.L.';
  if (foldedBrand === 'BIOLAB') return 'Biolab Diagnostics (I) Pvt. Ltd.';
  if (foldedBrand === 'HIGHTOP') return 'Qingdao Hightop Biotech Co., Ltd.';
  if (foldedBrand === 'MERISCREEN') return 'Meril Diagnostics Private Limited';
  if (foldedBrand === 'SD BIOSENSOR') return 'SD Biosensor, Inc.';
  if (foldedBrand === 'VICRYL') return 'Ethicon';
  if (foldedBrand === 'SONY') return 'Sony';
  return undefined;
}

export function getProductBrand(product: Pick<Product, 'name' | 'brand'>): string | undefined {
  return product.brand?.trim() || inferProductBrand(product.name);
}

/** Product image research is deliberately not auto-applied until its assets are published. */
export function getCuratedProductImage(_name: string, _brand?: string, _manufacturer?: string): CuratedProductImage | undefined {
  return undefined;
}

/** Product notices are used only when explicitly attached to the product record. */
export function getCuratedProductNotice(_name: string, _brand?: string, _manufacturer?: string): CuratedProductNotice | undefined {
  return undefined;
}
