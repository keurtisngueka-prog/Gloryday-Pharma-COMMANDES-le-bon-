import React, { useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Edit3, Image as ImageIcon, LoaderCircle, Plus, SearchCheck, Trash2, Truck, X } from 'lucide-react';
import type { Product, StockAdjustmentMetadata } from '../types';
import { getProductBrand } from '../utils/productBrandMetadata';
import { formatProductReference } from '../utils/productDisplay';
import { ProductImage, hasKnownProductBrand } from './ProductImage';

interface ProductStockWorkspaceProps {
  products: Product[];
  canManageCatalog: boolean;
  canDeleteProduct: boolean;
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
  onSaveStock: (product: Product, quantity: number, metadata: StockAdjustmentMetadata) => void;
  onReceiveStock: (product: Product) => void;
  onToggleStock: (productId: string, status: Product['status']) => Promise<void> | void;
  onEditProduct: (product: Product) => void;
  onDeleteProduct: (productId: string) => Promise<void>;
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

const stockLabel = (product: Product, quantity: number) => {
  if (quantity <= 0) return 'Stock zéro';
  return product.status === 'disponible' ? 'Disponible' : 'Indisponible';
};

const productDisplayName = (product: Product) => product.name?.trim() || 'Nom du produit à compléter';

export const ProductStockWorkspace: React.FC<ProductStockWorkspaceProps> = ({
  products,
  canManageCatalog,
  canDeleteProduct,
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
  onDeleteProduct,
}) => {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [deletePendingProduct, setDeletePendingProduct] = useState<Product | null>(null);
  const [deletingProduct, setDeletingProduct] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [filter, setFilter] = useState<ProductFilter>('all');
  const [lotDrafts, setLotDrafts] = useState<Record<string, string>>({});
  const [expiryDrafts, setExpiryDrafts] = useState<Record<string, string>>({});
  const [noExpiryDrafts, setNoExpiryDrafts] = useState<Record<string, boolean>>({});
  const [togglingProductId, setTogglingProductId] = useState<string | null>(null);
  const [toggleFeedback, setToggleFeedback] = useState<{ productId: string; message: string; error: boolean } | null>(null);
  const filteredProducts = useMemo(() => products.filter(product => productMatchesFilter(product, filter)), [products, filter]);
  const selected = filteredProducts.find(product => product.id === selectedId) || filteredProducts[0] || null;
  const filters: { id: ProductFilter; label: string }[] = [
    { id: 'all', label: `Tous · ${products.length}` },
    { id: 'available', label: `En stock · ${products.filter(product => productMatchesFilter(product, 'available')).length}` },
    { id: 'out', label: `À réapprovisionner · ${products.filter(product => productMatchesFilter(product, 'out')).length}` },
    { id: 'quote', label: `Sur devis · ${products.filter(product => productMatchesFilter(product, 'quote')).length}` },
    { id: 'promotion', label: `En promotion · ${products.filter(product => productMatchesFilter(product, 'promotion')).length}` },
  ];

  const confirmProductDelete = async () => {
    if (!deletePendingProduct || deletingProduct) return;
    setDeletingProduct(true);
    setDeleteError('');
    try {
      await onDeleteProduct(deletePendingProduct.id);
      setSelectedId(null);
      setMobileDetailOpen(false);
      setDeletePendingProduct(null);
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'Le produit n’a pas pu être supprimé.');
    } finally {
      setDeletingProduct(false);
    }
  };

  const handleToggleAvailability = async (product: Product) => {
    if (togglingProductId) return;
    setTogglingProductId(product.id);
    setToggleFeedback(null);
    try {
      await onToggleStock(product.id, product.status);
      setToggleFeedback({
        productId: product.id,
        message: product.status === 'disponible'
          ? 'Produit passé en rupture et modification enregistrée.'
          : (product.quantityAvailable ?? product.stockQuantity ?? 0) <= 0
            ? 'Stock à zéro : le produit reste en rupture. Ajoutez des unités avant de le rendre disponible.'
            : 'Disponibilité réactivée et modification enregistrée.',
        error: false,
      });
    } catch (error) {
      setToggleFeedback({
        productId: product.id,
        message: error instanceof Error ? error.message : 'La disponibilité n’a pas pu être enregistrée.',
        error: true,
      });
    } finally {
      setTogglingProductId(null);
    }
  };

  return (
    <div className="grid min-h-[34rem] grid-cols-1 xl:grid-cols-[minmax(0,1.45fr)_minmax(19rem,0.9fr)]">
      <section className={`${mobileDetailOpen ? 'hidden' : 'block'} min-w-0 border-b border-slate-100 xl:block xl:border-b-0 xl:border-r`} aria-label="Liste des produits">
        <div className="flex gap-2 overflow-x-auto border-b border-slate-100 px-3 py-3 sm:px-4" role="group" aria-label="Filtrer les produits">
          {filters.map(item => (
            <button
              key={item.id}
              type="button"
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
              className={`min-h-10 shrink-0 rounded-full px-3 text-xs font-bold transition ${filter === item.id ? 'bg-emerald-800 text-white' : 'border border-slate-200 bg-white text-slate-700 hover:bg-emerald-50'}`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="hidden grid-cols-[minmax(15rem,1.7fr)_minmax(9rem,1.2fr)_4.5rem_minmax(5.5rem,0.8fr)_minmax(6rem,0.8fr)] gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2.5 text-[10px] font-black uppercase tracking-wide text-slate-500 xl:grid xl:gap-2.5 xl:px-4">
          <span>Produit</span><span>Conditionnement</span><span>Stock</span><span>Prix</span><span>État</span>
        </div>

        {filteredProducts.length ? (
          <div className="divide-y divide-slate-100">
            {filteredProducts.map(product => {
              const quantity = product.quantityAvailable ?? product.stockQuantity ?? 0;
              const isSelected = selected?.id === product.id;
              const firstPrice = product.variants.find(variant => variant.price > 0)?.price || 0;
              const statusText = stockLabel(product, quantity);
              return (
                <button
                  key={product.id}
                  type="button"
                  onClick={() => { setSelectedId(product.id); setMobileDetailOpen(true); }}
                  aria-pressed={isSelected}
                  className={`grid w-full grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto_auto] gap-x-3 gap-y-2.5 px-3 py-3.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-700 sm:px-4 xl:grid-cols-[minmax(15rem,1.7fr)_minmax(9rem,1.2fr)_4.5rem_minmax(5.5rem,0.8fr)_minmax(6rem,0.8fr)] xl:grid-rows-1 xl:items-center xl:gap-2.5 ${isSelected ? 'bg-emerald-50/70' : 'hover:bg-slate-50'}`}
                >
                  <span className="col-start-1 row-start-1 flex min-w-0 items-center gap-2.5">
                    <ProductImage product={product} src={product.thumbnailUrl || product.image} className="h-12 w-12 min-h-12 min-w-12 max-h-12 max-w-12 shrink-0 rounded-lg border border-slate-200 bg-white" />
                    <span className="min-w-0">
                      <strong title={productDisplayName(product)} className={`line-clamp-3 break-words text-sm font-black leading-snug sm:text-base ${product.name?.trim() ? 'text-slate-950' : 'text-amber-800'}`}>{productDisplayName(product)}</strong>
                      <small className="mt-1 block truncate text-[11px] font-medium text-slate-600">{product.brand || getProductBrand(product) || product.category} · {formatProductReference(product.reference) || 'Réf. à créer'}</small>
                    </span>
                  </span>
                  <span aria-label={`Conditionnements de ${productDisplayName(product)}`} className="col-span-2 row-start-2 flex min-w-0 flex-wrap items-center gap-1.5 xl:col-span-1 xl:col-start-2 xl:row-start-1">
                    {product.variants.map((variant, index) => (
                      <span key={`${variant.label}-${index}`} title={variant.label} className="max-w-full whitespace-normal break-words rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-extrabold leading-tight text-emerald-950">
                        {variant.label}
                      </span>
                    ))}
                  </span>
                  <span className="col-start-1 row-start-3 flex items-baseline gap-1.5 text-[11px] font-black tabular-nums text-slate-900 xl:col-start-3 xl:row-start-1"><small className="text-[9px] font-bold uppercase tracking-wide text-slate-500 xl:hidden">Stock</small>{quantity.toLocaleString('fr-FR')} u.</span>
                  <span className="col-start-2 row-start-3 flex items-baseline justify-self-end gap-1.5 text-[11px] font-black tabular-nums text-slate-900 xl:col-start-4 xl:row-start-1 xl:justify-self-start"><small className="text-[9px] font-bold uppercase tracking-wide text-slate-500 xl:hidden">Prix</small>{firstPrice ? money(firstPrice) : 'Sur devis'}</span>
                  <span className={`col-start-2 row-start-1 w-fit justify-self-end rounded-full px-2.5 py-1 text-[10px] font-black xl:col-start-5 xl:row-start-1 xl:justify-self-start ${statusText === 'Disponible' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-950'}`}>
                    {statusText}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid min-h-64 place-items-center p-8 text-center">
            <div><SearchCheck className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-bold text-slate-800">Aucun produit dans cette liste</p><p className="mt-1 text-xs text-slate-500">Changez le filtre ou la recherche.</p></div>
          </div>
        )}
        <p className="border-t border-slate-100 px-4 py-3 text-[11px] text-slate-500">{filteredProducts.length} produit(s) affiché(s) · Les conditionnements partagent le stock de leur produit.</p>
      </section>

      <aside className={`${mobileDetailOpen ? 'block' : 'hidden'} min-w-0 bg-slate-50/60 p-4 sm:p-5 xl:block`} aria-label="Fiche produit sélectionnée">
        {!selected ? (
          <div className="grid min-h-64 place-items-center text-center text-xs text-slate-500">Aucun produit à afficher.</div>
        ) : (() => {
          const quantity = selected.quantityAvailable ?? selected.stockQuantity ?? 0;
          const draft = stockDrafts[selected.id] !== undefined ? stockDrafts[selected.id] : String(quantity);
          const statusText = stockLabel(selected, quantity);
          const brand = selected.brand || getProductBrand(selected) || 'Marque non précisée';
          const firstPrice = selected.variants.find(variant => variant.price > 0)?.price || 0;
          return (
            <div className="space-y-4">
              <header className="flex items-start gap-3">
                <button type="button" onClick={() => setMobileDetailOpen(false)} className="mt-0.5 inline-flex h-9 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 xl:hidden" aria-label="Retour à la liste des produits">
                  <ArrowLeft className="h-4 w-4" /> Liste
                </button>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-black uppercase tracking-wide text-emerald-800">Fiche produit</p>
                  <h3 className={`mt-1 break-words text-lg font-black leading-tight sm:text-xl ${selected.name?.trim() ? 'text-slate-950' : 'text-amber-800'}`}>{productDisplayName(selected)}</h3>
                  <p className="mt-1.5 truncate text-sm font-medium text-slate-600">{brand} · {formatProductReference(selected.reference) || 'Référence à créer'}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-black ${statusText === 'Disponible' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-950'}`}>{statusText}</span>
              </header>

              <div className="flex flex-col gap-2 border-y border-slate-200 py-3 sm:flex-row sm:flex-wrap">
                {canManageCatalog && <button type="button" onClick={() => onEditProduct(selected)} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-800 px-3 text-xs font-bold text-white hover:bg-emerald-900"><Edit3 className="h-4 w-4" />Modifier la fiche</button>}
                {canDeleteProduct && <button type="button" onClick={() => { setDeleteError(''); setDeletePendingProduct(selected); }} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-800 hover:bg-rose-100"><Trash2 className="h-4 w-4" />Supprimer le produit</button>}
                {canReceiveStock && <div className="flex flex-col items-start gap-1.5 sm:items-end"><button type="button" onClick={() => onReceiveStock(selected)} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-900"><Plus className="h-4 w-4" />Réceptionner pour le stock général</button><span className="max-w-xs text-[10px] leading-relaxed text-slate-500">Pour l’affecter à une commande précise, ouvrez sa ligne de produit manquante et utilisez « Saisir la réception pour cette commande ».</span></div>}
                {canAdjustStock && <button type="button" disabled={togglingProductId === selected.id || (selected.status !== 'disponible' && quantity <= 0)} onClick={() => void handleToggleAvailability(selected)} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 disabled:cursor-not-allowed disabled:opacity-60">{togglingProductId === selected.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Truck className="h-4 w-4" />}{togglingProductId === selected.id ? 'Enregistrement…' : selected.status === 'disponible' ? 'Suspendre la disponibilité' : quantity <= 0 ? 'Ajouter du stock pour activer' : 'Rendre disponible'}</button>}
              </div>
              {toggleFeedback?.productId === selected.id && <p role={toggleFeedback.error ? 'alert' : 'status'} className="flex items-start gap-1.5 text-[11px] font-semibold text-slate-700">{toggleFeedback.error ? <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-700" /> : <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-800" />}{toggleFeedback.message}</p>}

              <section className="grid grid-cols-2 gap-2" aria-label="Résumé du produit">
                {canViewStock && <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Stock actuel</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-900">{quantity.toLocaleString('fr-FR')} <span className="text-xs font-bold text-slate-500">unités</span></p>
                </div>}
                <div className="rounded-xl border border-slate-200 bg-white p-3">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Conditionnements</p>
                  <p className="mt-1 text-lg font-black tabular-nums text-slate-900">{selected.variants.length}</p>
                </div>
              </section>

              <section className="space-y-2" aria-label="Détails du produit">
                <h4 className="text-xs font-black uppercase tracking-wide text-slate-600">Informations</h4>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-xl border border-slate-200 bg-white p-3 text-xs">
                  <dt className="text-slate-500">Catégorie</dt><dd className="truncate text-right font-semibold text-slate-800" title={selected.category}>{selected.category}</dd>
                  {selected.supplier && <><dt className="text-slate-500">Fournisseur</dt><dd className="truncate text-right font-semibold text-slate-800" title={selected.supplier}>{selected.supplier}</dd></>}
                  {canViewStockCosts && <><dt className="text-slate-500">Coût d’achat</dt><dd className="text-right font-semibold text-slate-800">{selected.purchasePriceVerified && selected.purchasePrice ? money(selected.purchasePrice) : 'À confirmer'}</dd></>}
                </dl>
              </section>

              <section className="space-y-2" aria-label="Conditionnements du produit">
                <div className="flex items-center justify-between gap-2"><h4 className="text-xs font-black uppercase tracking-wide text-slate-600">Conditionnements & prix</h4><span className="text-[10px] text-slate-500">Prix indicatif : {firstPrice ? money(firstPrice) : 'sur devis'}</span></div>
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  {selected.variants.map((variant, index) => (
                    <div key={`${variant.label}-${index}`} className={`flex min-w-0 items-center justify-between gap-3 px-3 py-2.5 ${index > 0 ? 'border-t border-slate-100' : ''}`}>
                      <p className="min-w-0 break-words text-xs font-semibold text-slate-800">{variant.label}</p>
                      <p className="shrink-0 text-xs font-bold tabular-nums text-slate-900">{variant.price > 0 ? money(variant.price) : 'Sur devis'}</p>
                    </div>
                  ))}
                </div>
              </section>

              <section className="space-y-2" aria-label="Image et documents du produit">
                <h4 className="text-xs font-black uppercase tracking-wide text-slate-600">Image & documents</h4>
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
                  <ProductImage product={selected} src={selected.thumbnailUrl || selected.image} className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 bg-slate-50" />
                  <div className="min-w-0 text-xs font-semibold text-slate-700">
                    <p className="flex items-center gap-1"><ImageIcon className="h-3.5 w-3.5" />Visuel du produit</p>
                    {selected.pdfNoticeUrl ? <a href={selected.pdfNoticeUrl} target="_blank" rel="noreferrer" className="mt-1 block text-emerald-800 underline">Consulter la notice PDF</a> : <p className="mt-1 text-slate-500">Aucune notice PDF jointe</p>}
                  </div>
                </div>
                {(selected.packagingNeedsReview || !selected.modeOfOperation?.trim() || (!(selected.image || selected.thumbnailUrl) && hasKnownProductBrand(selected))) && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-950">Fiche à compléter : vérifiez le conditionnement, le mode d’utilisation ou l’image.</p>}
              </section>

              {canViewStock && <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3.5" aria-label="Ajuster le stock">
                <div className="flex items-center justify-between gap-2"><h4 className="text-xs font-black text-slate-800">Correction d’inventaire</h4><strong className="text-sm tabular-nums text-slate-900">{quantity.toLocaleString('fr-FR')} u.</strong></div>
                {canAdjustStock && <div className="space-y-2.5">
                  <label className="block text-[11px] font-bold text-slate-600">Nouveau solde compté
                    <input type="number" min={0} value={draft} onChange={event => setStockDrafts(previous => ({ ...previous, [selected.id]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-bold text-slate-900" />
                  </label>
                  {Number(draft) > quantity ? <div className="grid gap-2 sm:grid-cols-2">
                    <label className="text-[11px] font-bold text-slate-600">N° de lot <span className="font-medium text-slate-400">(facultatif)</span>
                      <input maxLength={100} value={lotDrafts[selected.id] || ''} onChange={event => setLotDrafts(previous => ({ ...previous, [selected.id]: event.target.value }))} placeholder="Ex. LOT-2026-014" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900" />
                    </label>
                    <label className="text-[11px] font-bold text-slate-600">Date de péremption
                      <input type="date" value={expiryDrafts[selected.id] || ''} disabled={noExpiryDrafts[selected.id] === true} onChange={event => setExpiryDrafts(previous => ({ ...previous, [selected.id]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-semibold text-slate-900 disabled:bg-slate-100" />
                    </label>
                    <label className="flex items-start gap-2 text-[11px] font-medium text-slate-700 sm:col-span-2">
                      <input type="checkbox" checked={noExpiryDrafts[selected.id] === true} onChange={event => { const checked = event.target.checked; setNoExpiryDrafts(previous => ({ ...previous, [selected.id]: checked })); if (checked) setExpiryDrafts(previous => ({ ...previous, [selected.id]: '' })); }} className="mt-0.5 rounded border-slate-300" />
                      <span>Ce produit n’a pas de date de péremption.</span>
                    </label>
                    <p className="text-[10px] leading-relaxed text-slate-500 sm:col-span-2">L’augmentation crée un lot de stock dans Supabase. Renseignez la date ou confirmez qu’il n’y en a pas.</p>
                  </div> : Number(draft) < quantity && <p className="text-[10px] leading-relaxed text-slate-600">La diminution sera prise d’abord sur les lots suivis les plus proches de la péremption. Le solde historique non rattaché à un lot restera non attribué.</p>}
                  <button type="button" disabled={savingStockId === selected.id || draft === '' || !Number.isSafeInteger(Number(draft)) || Number(draft) < 0 || (Number(draft) > quantity && noExpiryDrafts[selected.id] !== true && !expiryDrafts[selected.id]) || (Number(draft) > quantity && noExpiryDrafts[selected.id] === true && Boolean(expiryDrafts[selected.id]))} onClick={() => onSaveStock(selected, Number(draft), Number(draft) > quantity ? { lotNumber: lotDrafts[selected.id] || undefined, expiryDate: expiryDrafts[selected.id] || undefined, expiryNotApplicable: noExpiryDrafts[selected.id] === true } : {})} className="min-h-10 w-full rounded-lg bg-slate-900 px-3 text-xs font-bold text-white disabled:opacity-50">{savingStockId === selected.id ? 'Enregistrement dans Supabase…' : 'Enregistrer l’inventaire'}</button>
                </div>}
                {stockSaveError?.productId === selected.id && <p role="alert" className="text-[11px] font-semibold text-rose-700">Échec : {stockSaveError.message}</p>}
                {lastSavedStockId === selected.id && <p role="status" className="text-[11px] font-bold text-emerald-800">Stock et lot synchronisés avec Supabase.</p>}
              </section>}
            </div>
          );
        })()}
      </aside>
      {deletePendingProduct && <div className="fixed inset-0 z-[150] grid place-items-center bg-slate-950/55 p-4" role="presentation">
        <section role="alertdialog" aria-modal="true" aria-labelledby="delete-product-title" className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
          <div className="flex items-start justify-between gap-3"><div><h2 id="delete-product-title" className="text-base font-extrabold text-slate-950">Supprimer ce produit du catalogue ?</h2><p className="mt-1 text-sm font-semibold text-slate-800">{deletePendingProduct.name}</p></div><button type="button" disabled={deletingProduct} onClick={() => setDeletePendingProduct(null)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 disabled:opacity-50" aria-label="Fermer"><X className="h-4 w-4" /></button></div>
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-xs leading-relaxed text-amber-950">Le produit ne sera plus proposé dans le catalogue ni dans les nouvelles commandes. Les documents historiques déjà créés conservent leur copie du nom et du prix.</p>
          {deleteError && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{deleteError}</p>}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" disabled={deletingProduct} onClick={() => setDeletePendingProduct(null)} className="min-h-10 rounded-xl border border-slate-300 px-4 text-xs font-bold text-slate-700 disabled:opacity-50">Garder le produit</button><button type="button" disabled={deletingProduct} onClick={() => void confirmProductDelete()} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-rose-700 px-4 text-xs font-bold text-white disabled:opacity-60"><Trash2 className="h-4 w-4" />{deletingProduct ? 'Suppression…' : 'Confirmer la suppression'}</button></div>
        </section>
      </div>}
    </div>
  );
};
