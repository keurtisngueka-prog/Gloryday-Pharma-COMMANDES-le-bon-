import type { Pack, PackItem, Product } from '../types';
import { INVENTORY_PRODUCTS as productsForPricing } from './inventoryProducts.js';

type PackDefinition = Pick<Pack, 'id' | 'title' | 'description' | 'items'>;

const packDefinitions: PackDefinition[] = [
  {
    id: 'gloryday-pack-sage-femme-consultation',
    title: 'Sage-femme · Consultation',
    description: 'Une sélection de consommables pour organiser les consultations de sage-femme.',
    items: [
      { productName: 'Gant d’examen Nitrile non Poudré non Stériles Taille M B/100', quantity: 1 },
      { productName: "Drap d'examen Blanc", quantity: 1 },
      { productName: 'Compresses stériles 30X30 Sachet de 5', quantity: 1 },
      { productName: 'Gel Hydro-alcoolique 500 mL', quantity: 1 },
    ],
  },
  {
    id: 'gloryday-pack-sage-femme-examen',
    title: 'Sage-femme · Examen gynécologique',
    description: 'Une sélection de protection et de consommables pour préparer un examen gynécologique.',
    items: [
      { productName: 'Gant gynécologique ou de Révision Taille L ( Stérile )', quantity: 1 },
      { productName: "Drap d'examen Bleu ( imperméable)", quantity: 1 },
      { productName: 'Compresses stériles 30X30 Sachet de 5', quantity: 1 },
      { productName: 'Coton hydrophile 100 boules', quantity: 1 },
    ],
  },
  {
    id: 'gloryday-pack-sage-femme-protection',
    title: 'Sage-femme · Protection du poste',
    description: 'Des articles de protection et d’hygiène réunis dans une même sélection.',
    items: [
      { productName: 'Tablier plastic (d’accouchement) UU B/100', quantity: 1 },
      { productName: 'Masque chirurgical 3 plis nontissé B/50', quantity: 1 },
      { productName: 'Gant d’examen Nitrile non Poudré non Stériles Taille M B/100', quantity: 1 },
      { productName: 'Gel Hydro-alcoolique 500 mL', quantity: 1 },
    ],
  },
  {
    id: 'gloryday-pack-accouchement-protection-surface',
    title: 'Accouchement · Protection de surface',
    description: 'Une sélection de protection de surface et de consommables à réunir selon les besoins de la structure.',
    items: [
      { productName: 'Champ opératoire kit universel', quantity: 1 },
      { productName: "Drap d'examen Bleu ( imperméable)", quantity: 1 },
      { productName: 'Compresses stériles 30X30 Sachet de 5', quantity: 1 },
      { productName: 'Tablier plastic (d’accouchement) UU B/100', quantity: 1 },
    ],
  },
  {
    id: 'gloryday-pack-accouchement-consommables',
    title: 'Accouchement · Consommables',
    description: 'Des consommables de protection et de soin regroupés pour faciliter la commande.',
    items: [
      { productName: 'Gant chirurgical Stérile Taille 8 B/50', quantity: 1 },
      { productName: 'Masque chirurgical 3 plis nontissé B/50', quantity: 1 },
      { productName: 'Compresses stériles 40x 40 Boîte de 10 sachets', quantity: 1 },
      { productName: 'Coton hydrophile 100 boules', quantity: 1 },
    ],
  },
  {
    id: 'gloryday-pack-soins-pansement',
    title: 'Soins · Pansement',
    description: 'Une sélection de consommables courants pour les soins et pansements.',
    items: [
      { productName: 'Compresses stériles 30X30 Sachet de 5', quantity: 1 },
      { productName: 'Coton hydrophile 100 boules', quantity: 1 },
      { productName: 'Bande Crêpe (Velpeau) N°10', quantity: 1 },
      { productName: 'Sparadrap perforé 18 cm Rouleau de 5m', quantity: 1 },
    ],
  },
  {
    id: 'gloryday-pack-soins-seringues',
    title: 'Soins · Assortiment de seringues',
    description: 'Quatre volumes de seringues réunis pour une commande plus lisible.',
    items: [
      { productName: 'Seringue 2ml avec aiguille B/100', quantity: 1 },
      { productName: 'Seringue 5ml avec aiguille B/100', quantity: 1 },
      { productName: 'Seringue 10ml avec aiguille B/100', quantity: 1 },
      { productName: 'Seringue 20ml avec aiguille B/100', quantity: 1 },
    ],
  },
  {
    id: 'gloryday-pack-laboratoire-prelevement',
    title: 'Laboratoire · Prélèvement sanguin',
    description: 'Une sélection de tubes et de consommables pour les besoins de prélèvement sanguin.',
    items: [
      { productName: 'Aiguille à prélèvement sous vide G21 B/100', quantity: 1 },
      { productName: 'Tube sec Vacuum PP 4-5mL ( Bouchon Rouge) B/100', quantity: 1 },
      { productName: 'Tube K3 EDTA Vacuum PP 4mL ( Bouchon Violet) B/100', quantity: 1 },
      { productName: 'Gant d’examen Nitrile non Poudré non Stériles Taille M B/100', quantity: 1 },
    ],
  },
  {
    id: 'gloryday-pack-laboratoire-tdr-palu',
    title: 'Laboratoire · TDR paludisme',
    description: 'Un test rapide et des consommables regroupés pour faciliter la préparation de la commande.',
    items: [
      { productName: 'Malaria P. f/Pan Ag Cassette B/25 PROMED', quantity: 1 },
      { productName: 'Lancettes stériles B/100', quantity: 1 },
      { productName: 'Gant d’examen Nitrile non Poudré non Stériles Taille M B/100', quantity: 1 },
      { productName: 'Coton hydrophile 100 boules', quantity: 1 },
    ],
  },
];

function packPrice(items: PackItem[], products: Product[]): number {
  return items.reduce((total, item) => {
    const product = products.find(candidate => candidate.name === item.productName);
    const unitPrice = Number(product?.variants[0]?.originalPrice ?? product?.variants[0]?.price ?? product?.price ?? 0);
    return total + Math.max(0, Math.round(unitPrice)) * item.quantity;
  }, 0);
}

export const INITIAL_PACKS: Pack[] = packDefinitions.map(definition => ({
  ...definition,
  items: definition.items.map(item => ({
    ...item,
    productId: productsForPricing.find(product => product.name === item.productName)?.id,
  })),
  price: packPrice(definition.items, productsForPricing),
  image: productsForPricing.find(product => product.name === definition.items[0]?.productName)?.image || '',
  active: true,
}));
