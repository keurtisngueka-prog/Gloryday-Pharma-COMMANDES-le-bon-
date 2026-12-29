import type { Product } from '../types';
import { INVENTORY_PRODUCTS, INVENTORY_STOCK_BATCHES, INVENTORY_STOCK_MOVEMENTS } from './inventoryProducts.js';
import { INITIAL_PACKS } from './initialPacks.js';
export { LEGACY_BASE_CATALOG_PRODUCT_IDS } from './inventoryProducts.js';

export const LEGACY_DEMO_PRODUCT_IDS = new Set([
  'c-ser-01',
  'c-ser-02',
  'c-ser-03',
  'c-ser-04',
  'c-ser-05',
  'c-ser-06',
  'c-ser-07',
  'c-ser-08',
  'c-ser-09',
  'c-ser-10',
  'c-ser-11',
  'c-ser-12',
  'c-ser-13',
  'c-gan-01',
  'c-gan-02',
  'c-gan-03',
  'c-gan-04',
  'eq-01',
  'eq-02',
  'eq-03',
  'eq-04',
  'eq-05',
  'eq-07',
  'eq-dev-01',
  'eq-dev-02',
  'eq-dev-03',
  'eq-dev-04',
  'eq-dev-05',
  'r-02',
  'r-03',
  'r-06',
  'r-09',
  'h-01',
  'h-02',
  'h-06',
  'p-01',
  'p-03',
  'u-01',
  'u-03',
  'prod-1',
  'prod-2',
  'prod-3',
  'prod-4',
  'prod-5',
  'prod-6'
]);

export const LEGACY_DEMO_PACK_IDS = new Set([
  'pack-perfusion-express',
  'pack-protection-bloc',
  'pack-depistage-labo',
  'pack-1',
  'pack-2',
  'pack-3',
  'pack-4'
]);

export const CATEGORIES = [
  'Tous les articles',
  'Consommables médicaux',
  'Tests Rapides (TdR) & Autres',
  'Biochimie & Marqueurs',
  'Réactifs, Colorants, Contrôles & Calibrateurs',
  'Petits Matériels & Appareils',
  'Équipements sur Devis'
] as const;

export const CONSUMABLE_SUBCATEGORIES = [
  'Toutes les sous-catégories',
  'Seringues et perfusion',
  'Gants',
  'Sondes et oxygène',
  'Pansements',
  'Tenues et champs',
  'Tubes et laboratoire',
  'Chirurgie et examen'
] as const;

export const MEDICAL_SPECIALTIES = [
  { id: 'all', label: 'Toutes spécialités' },
  { id: 'chirurgie', label: 'Bloc & Chirurgie' },
  { id: 'perfusion', label: 'Perfusion & Injection' },
  { id: 'pansements', label: 'Plaies & Pansements' },
  { id: 'maternite', label: 'Maternité & Pédiatrie' },
  { id: 'urgence', label: 'Urgence & Réanimation' },
  { id: 'hygiene', label: 'Hygiène & Protection' },
  { id: 'laboratoire', label: 'Diagnostic & Labo' }
] as const;

export type MedicalSpecialtyId = typeof MEDICAL_SPECIALTIES[number]['id'];

export const SEARCH_SYNONYMS: Record<string, string[]> = {
  'seringe': ['seringue', 'aiguille', 'injection'],
  'seringues': ['seringue', 'aiguille'],
  'cathlon': ['catheter', 'cathéter', 'perfusion', 'veineux'],
  'catheter': ['cathlon', 'cathéter'],
  'gants': ['gant', 'examen', 'chirurgicaux', 'latex', 'nitrile'],
  'gant': ['gants', 'latex', 'nitrile'],
  'paludisme': ['malaria', 'tdr', 'plasmodium', 'goutte epaisse'],
  'malaria': ['paludisme', 'tdr'],
  'sida': ['hiv', 'vih', 'depistage'],
  'vih': ['hiv', 'sida'],
  'hiv': ['vih', 'sida'],
  'tension': ['tensiometre', 'tensiomètre', 'brassard', 'pression'],
  'bebe': ['neonatal', 'pédiatrique', 'foetal', 'doppler', 'couveuse'],
  'pansement': ['compresse', 'bande', 'gaze', 'sparadrap', 'tulle']
};

export const INITIAL_PRODUCTS: Product[] = INVENTORY_PRODUCTS;
export const INITIAL_STOCK_BATCHES = INVENTORY_STOCK_BATCHES;
export const INITIAL_STOCK_MOVEMENTS = INVENTORY_STOCK_MOVEMENTS;

export { INITIAL_PACKS };
