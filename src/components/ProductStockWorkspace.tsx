import React, { useMemo, useState } from 'react';
import { ArrowLeft, Edit3, Image as ImageIcon, Plus, SearchCheck, Truck } from 'lucide-react';
import type { Product } from '../types';
import { getProductBrand } from '../utils/productBrandMetadata';
import { formatProductReference } from '../utils/productDisplay';
import { ProductImage, hasKnownProductBrand } from './ProductImage';

interface ProductStockWorkspaceProps {
  products: Product[];
  canManageCatalog: boolean;
  canAdjustStock: boolean;
  canReceiveStock: boolean;
  canViewStock: boolean;
  canViewStockCosts: boolean;
  canManagePurchasePrice: boolean;
  stockDrafts: Record<string, string>;
  setStockDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  savingStockId?: string | null;
  lastSavedStockId?: string | null;
  stockSaveError?: { productId: string; message: string } | null;
  onSaveStock: (product: Product, quantity: number) => void;
  onReceiveStock: (product: Product) => void;
  onToggleStock: (productId: string, status: Product['status']) => void;
  onEditProduct: (product: Product) => void;
}

const money = (amount: number) => `${Math.max(0, Number(amount) || 0).toLocaleString('fr-FR')} FCFA`;

type ProductFilter = 'all' | 'available' | 'out' | 'quote' | 'promotion';

const productMatchesFilter = (product: Product, filter: ProductFilter): boolean => {
  const quantity = product.quantityAvailable ?? product.stockQuantity ?? 0;
  if (filter === 'available') return product.status === 'disponible' && quantity > 0;
  if (filter === 'out') return product.status === 'rupture' || quantity <= 0;
  if (filter === 'quote') return product.variants.some(variant => variant.price <= 0);
  if (filter === 'promotion') return product.isPromotion === true || product.variants.some(variant =>
    (variant.discountPercentage || 0) > 0 || (variant.originalPrice || 0) > variant.price
  );
  return true;
};

export const ProductStockWorkspace: React.FC<ProductStockWorkspaceProps> = ({
  products,
  canManageCatalog,
  canAdjustStock,
  canReceiveStock,
  canViewStock,
  canViewStockCosts,
  canManagePurchasePrice,
  stockDrafts,
  setStockDrafts,
  savingStockId,
  lastSavedStockId,
  stockSaveError,
  onSaveStock,
  onReceiveStock,
  onToggleStock,
  onEditProduct,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [filter, setFilter] = useState<ProductFilter>('all');
  const filteredProducts = useMemo(() => products.filter(product => productMatchesFilter(product, filter)), [products, filter]);
  const selected = filteredProducts.find(product => product.id === selectedId) || filteredProducts[0] || null;
  const filters: { id: ProductFilter; label: string }[] = [
    { id: 'all', label: `Tous · ${products.length}` },
    { id: 'available', label: `En stock · ${products.filter(product => productMatchesFilter(product, 'available')).length}` },
    { id: 'out', label: `Rupture · ${products.filter(product => productMatchesFilter(product, 'out')).length}` },
    { id: 'quote', label: `Sur devis · ${products.filter(product => productMatchesFilter(product, 'quote')).length}` },
    { id: 'promotion', label: `En promotion · ${products.filter(product => productMatchesFilter(product, 'promotion')).length}` },
  ];

  return (
    <div className="grid min-h-[34rem] grid-cols-1 xl:grid-cols-[minmax(0,1.3fr)_minmax(22rem,0.8fr)]">
      <div className={`${mobileDetailOpen ? 'hidden' : 'block'} min-w-0 border-b border-slate-100 xl:block xl:border-b-0 xl:border-r`}>
        <div className="flex gap-2 overflow-x-auto border-b border-slate-100 px-3 py-3 sm:px-4" role="group" aria-label="Filtrer les produits">
          {filters.map(item => <button key={item.id} type="button" aria-pressed={filter === item.id} onClick={() => setFilter(item.id)} className={`min-h-10 shrink-0 rounded-full px-3 text-[11px] font-bold transition ${filter === item.id ? 'bg-emerald-800 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-emerald-50'}`}>{item.label}</button>)}
        </div>
        <div className="hidden grid-cols-[minmax(12rem,1.2fr)_minmax(10rem,1fr)_5rem_7rem_6.25rem] gap-3 bg-slate-50 px-4 py-2.5 text-[9px] font-black uppercase tracking-wide text-slate-500 xl:grid">
          <span>Produit · référence</span><span>Conditionnements</span><span>Stock</span><span>Prix</span><span>Disponibilité</span>
        </div>
        {filteredProducts.length ? (
          <div className="divide-y divide-slate-100">
            {filteredProducts.map(product => {
              const quantity = product.quantityAvailable ?? product.stockQuantity ?? 0;
              const isSelected = selected?.id === product.id;
              const firstPrice = product.variants.find(variant => variant.price > 0)?.price || 0;
              const visibleVariants = product.variants.slice(0, 2);
              const hiddenVariantCount = product.variants.length - visibleVariants.length;
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => { setSelectedId(product.id); setMobileDetailOpen(true); }}
                  aria-pressed={isSelected}
                  className={`grid w-full grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto_auto] gap-x-3 gap-y-2 px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 sm:px-4 xl:grid-cols-[minmax(12rem,1.2fr)_minmax(10rem,1fr)_5rem_7rem_6.25rem] xl:grid-rows-1 xl:items-center xl:gap-3 ${isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'}`}
                >
                  <span className="col-start-1 row-start-1 flex min-w-0 items-center gap-2.5">
                    <ProductImage product={product} src={product.thumbnailUrl || product.image} className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 bg-white" />
                    <span className="min-w-0">
                      <strong title={product.name} className="block whitespace-normal break-words text-[11px] font-black leading-snug text-slate-900">{product.name}</strong>
                      <small className="block truncate text-[9px] text-slate-500">{product.brand || getProductBrand(product) || product.category} · {formatProductReference(product.reference) || 'Réf. à créer'}</small>
                    </span>
                  </span>
                  <span className="col-span-2 row-start-2 flex min-w-0 flex-wrap items-center gap-1.5 xl:col-span-1 xl:col-start-2 xl:row-start-1">
                    {visibleVariants.map((variant, index) => (
                      <span key={`${variant.label}-${index}`} className={`max-w-full rounded-md border px-2 py-1 text-[9px] font-semibold leading-tight ${index === 0 ? 'border-emerald-100 bg-emerald-50 text-emerald-950' : 'border-slate-200 bg-slate-50 text-slate-700'}`}>
                        {variant.label}
                      </span>
                    ))}
                    {hiddenVariantCount > 0 && <span className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[9px] font-bold text-slate-600">+{hiddenVariantCount}</span>}
                  </span>
                  <span className="col-start-1 row-start-3 text-[10px] font-black tabular-nums text-slate-900 xl:col-start-3 xl:row-start-1">{quantity} u.</span>
                  <span className="col-start-2 row-start-3 justify-self-end text-[10px] font-black tabular-nums text-slate-900 xl:col-start-4 xl:row-start-1 xl:justify-self-start">{firstPrice ? money(firstPrice) : 'Sur devis'}</span>
                  <span className={`col-start-2 row-start-1 w-fit justify-self-end rounded-full px-2.5 py-1 text-[9px] font-black xl:col-start-5 xl:row-start-1 xl:justify-self-start ${quantity > 0 && product.status === 'disponible' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-950'}`}>
                    {product.status === 'rupture' ? 'À vérifier' : quantity > 0 ? 'Disponible' : 'Stock zéro'}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid min-h-64 place-items-center p-8 text-center">
            <div><SearchCheck className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-bold text-slate-800">Aucun produit trouvé</p><p className="mt-1 text-xs text-slate-500">Essayez un autre nom, une référence ou une marque.</p></div>
          </div>
        )}
        <p className="px-4 py-3 text-[10px] text-slate-500">{filteredProducts.length} produit(s) affiché(s) · Le stock reste global au produit tant que le suivi par conditionnement n’est pas activé.</p>
      </div>

      <aside className={`${mobileDetailOpen ? 'block' : 'hidden'} min-w-0 bg-slate-50/60 p-4 sm:p-5 xl:block`} aria-label="Fiche produit sélectionnée">
        {!selected ? (
          <div className="grid min-h-64 place-items-center text-center text-xs text-slate-500">Choisissez un produit pour ouvrir sa fiche.</div>
        ) : (() => {
          const quantity = selected.quantityAvailable ?? selected.stockQuantity ?? 0;
          const draft = stockDrafts[selected.id] !== undefined ? stockDrafts[selected.id] : String(quantity);
          return (
            <div className="space-y-4">
              <header className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1 text-[9px] font-black uppercase tracking-wide text-emerald-800"><button type="button" onClick={() => setMobileDetailOpen(false)} className="mr-1 inline-flex items-center gap-1 rounded-md py-1 pr-2 text-slate-600 xl:hidden"><ArrowLeft className="h-3.5 w-3.5" />Liste</button>Fiche produit</p>
                  <h3 className="mt-1 text-sm font-black leading-snug text-slate-900">{selected.name}</h3>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[9px] font-black ${selected.status === 'disponible' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-950'}`}>{selected.status === 'disponible' ? 'En ligne' : 'À vérifier'}</span>
              </header>

              <section className="space-y-2" aria-label="Identité du produit">
                <p className="text-[9px] font-black uppercase tracking-wide text-slate-500">Identité</p>
                <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] font-semibold text-slate-800">Nom : {selected.name}</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] text-slate-700">Référence : <strong>{selected.reference || 'Non attribuée'}</strong></div>
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] text-slate-700">Marque : <strong>{selected.brand || getProductBrand(selected) || 'Non précisée'}</strong></div>
                </div>
                {selected.supplier && <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[10px] text-slate-700">Fournisseur : <strong>{selected.supplier}</strong></div>}
              </section>

              <section className="space-y-2" aria-label="Conditionnements du produit">
                <div className="flex items-center justify-between gap-2"><p className="text-[9px] font-black uppercase tracking-wide text-slate-500">Conditionnements</p><span className="text-[9px] font-bold text-slate-500">{selected.variants.length} variante(s)</span></div>
                {selected.variants.map((variant, index) => (
                  <div key={`${variant.label}-${index}`} className="rounded-lg border border-slate-200 bg-white px-3 py-2">
                    <p className="text-[10px] font-bold text-slate-900">{variant.label}</p>
                    <p className="mt-1 text-[9px] text-slate-600">Prix {variant.price > 0 ? money(variant.price) : 'sur devis'}</p>
                  </div>
                ))}
              </section>

              <section className="space-y-2" aria-label="Image et documents">
                <p className="text-[9px] font-black uppercase tracking-wide text-slate-500">Image & documents</p>
                <div className="flex items-center gap-3 rounded-lg border border-slate-200 bg-white p-2.5">
                  <ProductImage product={selected} src={selected.thumbnailUrl || selected.image} className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 bg-slate-50" />
                  <div className="min-w-0 text-[9px] font-semibold text-slate-700">
                    <p className="flex items-center gap-1"><ImageIcon className="h-3 w-3" />Image du produit</p>
                    {selected.pdfNoticeUrl ? <a href={selected.pdfNoticeUrl} target="_blank" rel="noreferrer" className="mt-1 block text-emerald-800 underline">Consulter la notice PDF</a> : <p className="mt-1 text-slate-500">Notice PDF à ajouter</p>}
                  </div>
                </div>
                {(selected.packagingNeedsReview || !selected.modeOfOperation?.trim() || (!(selected.image || selected.thumbnailUrl) && hasKnownProductBrand(selected))) && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[9px] font-semibold text-amber-950">La fiche demande encore une vérification du conditionnement, du mode d’utilisation ou de l’image.</p>}
              </section>

              {canViewStock && <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3" aria-label="Stock du produit">
                <div className="flex items-center justify-between gap-2"><p className="text-[9px] font-black uppercase tracking-wide text-slate-500">Stock total du produit</p><strong className="text-sm tabular-nums text-slate-900">{quantity} u.</strong></div>
                {canAdjustStock && <div className="flex flex-wrap items-end gap-2">
                  <label className="min-w-0 flex-1 text-[9px] font-bold text-slate-600">Solde compté
                    <input type="number" min={0} value={draft} onChange={event => setStockDrafts(previous => ({ ...previous, [selected.id]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-900" />
                  </label>
                  <button type="button" disabled={savingStockId === selected.id || draft === '' || !Number.isSafeInteger(Number(draft)) || Number(draft) < 0} onClick={() => onSaveStock(selected, Number(draft))} className="min-h-9 rounded-lg bg-emerald-800 px-3 text-[10px] font-bold text-white disabled:opacity-50">{savingStockId === selected.id ? '…' : 'Corriger'}</button>
                </div>}
                {stockSaveError?.productId === selected.id && <p role="alert" className="text-[9px] font-semibold text-rose-700">Échec : {stockSaveError.message}</p>}
                {lastSavedStockId === selected.id && <p role="status" className="text-[9px] font-bold text-emerald-800">Stock synchronisé avec le catalogue client.</p>}
              </section>}

              {canViewStockCosts && <p className="text-[9px] text-slate-600">{canManagePurchasePrice ? 'Coût d’achat et marge visibles selon les droits du compte.' : 'Coût d’achat :'} {selected.purchasePriceVerified && selected.purchasePrice ? money(selected.purchasePrice) : 'à confirmer'}</p>}

              <div className="flex flex-wrap gap-2 border-t border-slate-200 pt-3">
                {canReceiveStock && <button type="button" onClick={() => onReceiveStock(selected)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-[10px] font-bold text-emerald-900"><Plus className="h-3.5 w-3.5" />Réception +</button>}
                {canAdjustStock && <button type="button" onClick={() => onToggleStock(selected.id, selected.status)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-[10px] font-bold text-slate-700"><Truck className="h-3.5 w-3.5" />{selected.status === 'disponible' ? 'Marquer en rupture' : 'Rendre disponible'}</button>}
                {canManageCatalog && <button type="button" onClick={() => onEditProduct(selected)} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-800 px-3 text-[10px] font-bold text-white"><Edit3 className="h-3.5 w-3.5" />Modifier la fiche</button>}
              </div>
            </div>
          );
        })()}
      </aside>
    </div>
  );
};
