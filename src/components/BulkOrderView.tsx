import React, { useState, useMemo, useRef } from 'react';
import { 
  Table, 
  Search, 
  Check, 
  Plus, 
  Minus, 
  RotateCcw, 
  Sparkles, 
  ShieldCheck, 
  Package, 
  ArrowRight,
  Filter,
  AlertCircle,
  FileSpreadsheet
} from 'lucide-react';
import { Product, ProductVariant } from '../types';
import { getProductBrand } from '../utils/productBrandMetadata';
import { getEffectiveProductPrice, isProductPromoted } from '../utils/productPromotions';
import { ProductImage } from './ProductImage';

interface BulkOrderViewProps {
  products: Product[];
  onAddMultipleToCart: (items: { product: Product; variant: ProductVariant; quantity: number }[]) => void;
  onGoToCart: () => void;
}

export const BulkOrderView: React.FC<BulkOrderViewProps> = ({
  products,
  onAddMultipleToCart,
  onGoToCart
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedQuickFilter, setSelectedQuickFilter] = useState<string>('all');
  const transferInProgress = useRef(false);
  
  // Map of `${productId}___${variantLabel}` -> quantity
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  // Quick category filters targeted to hospital departments
  const quickFilters = [
    { id: 'all', label: 'Tous les consommables' },
    { id: 'gants', label: '🧤 Gants & Protection', match: ['gant', 'masque', 'blouse', 'protection'] },
    { id: 'seringues', label: '💉 Seringues & Aiguilles', match: ['seringue', 'aiguille', 'épicrânienne', 'prélèvement'] },
    { id: 'perfusion', label: '💧 Perfusion & Cathéters', match: ['perfuseur', 'cathéter', 'perfusion', 'robinet', 'prolongateur'] },
    { id: 'compresses', label: '🩹 Compresses & Pansements', match: ['compresse', 'pansement', 'bande', 'coton', 'gaze'] },
    { id: 'tests', label: '🔬 Réactifs & Tests TDR', match: ['test', 'tdr', 'paludisme', 'vih', 'réactif', 'glycémie'] }
  ];

  // Helper to get chosen variant for a product
  const getProductVariants = (product: Product): ProductVariant[] => {
    const variants = product.variants?.length ? product.variants : [{ label: 'Standard', price: product.price || 0 }];
    return variants.map(variant => ({ ...variant, price: getEffectiveProductPrice(product, variant) }));
  };

  const getItemKey = (productId: string, variantLabel: string) => `${productId}___${variantLabel}`;

  const setItemQuantity = (product: Product, variant: ProductVariant, qty: number) => {
    const key = getItemKey(product.id, variant.label);
    const validQty = Math.max(0, Math.min(9999, isNaN(qty) ? 0 : qty));
    setQuantities(prev => ({
      ...prev,
      [key]: validQty
    }));
  };

  // Filter products based on search & quick filters
  const filteredProducts = useMemo(() => {
    return products.filter(product => {
      // 1. Text search
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const matchesName = product.name.toLowerCase().includes(q);
        const matchesBrand = (getProductBrand(product) || '').toLowerCase().includes(q);
        const matchesReference = (product.reference || '').toLowerCase().includes(q);
        const matchesCat = product.category.toLowerCase().includes(q);
        const matchesSubcat = (product.subcategory || '').toLowerCase().includes(q);
        const matchesRef = (product.id || '').toLowerCase().includes(q);
        const matchesVariants = product.variants.some(v => v.label.toLowerCase().includes(q));
        if (!matchesName && !matchesBrand && !matchesReference && !matchesCat && !matchesSubcat && !matchesRef && !matchesVariants) {
          return false;
        }
      }

      // 2. Quick filter
      if (selectedQuickFilter !== 'all') {
        const activeFilter = quickFilters.find(f => f.id === selectedQuickFilter);
        if (activeFilter && activeFilter.match) {
          const haystack = `${product.name} ${product.category} ${product.subcategory || ''}`.toLowerCase();
          const matchFound = activeFilter.match.some(keyword => haystack.includes(keyword));
          if (!matchFound) return false;
        }
      }

      return true;
    });
  }, [products, searchQuery, selectedQuickFilter]);

  // Compute selected items statistics
  const selectedEntries = useMemo(() => {
    const entries: { product: Product; variant: ProductVariant; quantity: number; subtotal: number }[] = [];
    
    products.forEach(p => {
      getProductVariants(p).forEach(v => {
        const key = getItemKey(p.id, v.label);
        const qty = quantities[key] || 0;
        if (qty > 0) {
          entries.push({
            product: p,
            variant: { ...v, price: getEffectiveProductPrice(p, v) },
            quantity: qty,
            subtotal: getEffectiveProductPrice(p, v) * qty
          });
        }
      });
    });

    return entries;
  }, [products, quantities]);

  const totalSelectedLines = selectedEntries.length;
  const totalSelectedUnits = selectedEntries.reduce((sum, item) => sum + item.quantity, 0);
  const totalEstimatedAmount = selectedEntries.reduce((sum, item) => sum + item.subtotal, 0);

  // Quick Preset Packs for Block Majors and Pharmacists
  const applyPreset = (presetType: 'bloc' | 'perfusion' | 'urgence') => {
    const newQty = { ...quantities };

    if (presetType === 'bloc') {
      products.forEach(p => {
        const name = p.name.toLowerCase();
        const firstVariant = getProductVariants(p)[0];
        if (name.includes('gant') && name.includes('chirurgicaux')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 20;
        } else if (name.includes('compresse') && name.includes('stérile')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 30;
        } else if (name.includes('bétadine') || name.includes('antiseptique') || name.includes('povidone')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 5;
        } else if (name.includes('blouse') || name.includes('charlotte') || name.includes('masque')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 15;
        }
      });
    } else if (presetType === 'perfusion') {
      products.forEach(p => {
        const name = p.name.toLowerCase();
        const firstVariant = getProductVariants(p)[0];
        if (name.includes('perfuseur')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 40;
        } else if (name.includes('cathéter') || name.includes('cathlon')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 30;
        } else if (name.includes('robinet') || name.includes('3 voies')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 20;
        } else if (name.includes('sparadrap') || name.includes('pansement')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 10;
        }
      });
    } else if (presetType === 'urgence') {
      products.forEach(p => {
        const name = p.name.toLowerCase();
        const firstVariant = getProductVariants(p)[0];
        if (name.includes('seringue')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 50;
        } else if (name.includes('gant') && name.includes('latex')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 25;
        } else if (name.includes('tdr') || name.includes('paludisme')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 10;
        } else if (name.includes('aiguille')) {
          newQty[getItemKey(p.id, firstVariant.label)] = 30;
        }
      });
    }

    setQuantities(newQty);
  };

  const handleClearAll = () => {
    setQuantities({});
  };

  // Submit all bulk lines to main cart
  const handleTransferToCart = () => {
    if (selectedEntries.length === 0 || transferInProgress.current) return;
    transferInProgress.current = true;
    
    onAddMultipleToCart(
      selectedEntries.map(e => ({
        product: e.product,
        variant: e.variant,
        quantity: e.quantity
      }))
    );

    onGoToCart();
  };

  const renderQuantityControls = (product: Product, variant: ProductVariant, qty: number, compact = false) => (
    <div className={`flex items-center gap-1.5 ${compact ? 'justify-end' : 'justify-center'}`}>
      <button
        type="button"
        onClick={() => setItemQuantity(product, variant, qty - 1)}
        disabled={qty <= 0}
        aria-label={`Retirer une unité de ${product.name}`}
        className="h-9 w-9 shrink-0 rounded-lg border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-40"
      >
        <Minus className="mx-auto h-3.5 w-3.5" />
      </button>
      <input
        type="number"
        min="0"
        max="9999"
        inputMode="numeric"
        aria-label={`Quantité pour ${product.name}`}
        value={qty === 0 ? '' : qty}
        placeholder="0"
        onChange={(event) => {
          const value = parseInt(event.target.value, 10);
          setItemQuantity(product, variant, Number.isNaN(value) ? 0 : value);
        }}
        className={`w-14 rounded-lg border px-1.5 py-2 text-center text-sm font-black focus:outline-none focus:ring-2 focus:ring-emerald-700 ${
          qty > 0 ? 'border-emerald-700 bg-white text-emerald-800' : 'border-slate-300 bg-slate-50 text-slate-800'
        }`}
      />
      <button
        type="button"
        onClick={() => setItemQuantity(product, variant, qty + 1)}
        aria-label={`Ajouter une unité de ${product.name}`}
        className="h-9 w-9 shrink-0 rounded-lg border border-slate-300 bg-white text-slate-700 transition-colors hover:bg-slate-100"
      >
        <Plus className="mx-auto h-3.5 w-3.5" />
      </button>
      <div className={`items-center gap-1 ${compact ? 'flex' : 'hidden sm:flex ml-1'}`}>
        {[10, 50].map(step => (
          <button key={step} type="button" onClick={() => setItemQuantity(product, variant, qty + step)} className="rounded-md bg-slate-100 px-1.5 py-1.5 text-[10px] font-bold text-slate-700 hover:bg-slate-200" title={`Ajouter ${step} unités`}>
            +{step}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-4 pb-40 sm:space-y-5 md:pb-28">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-900 via-emerald-950 to-slate-900 p-4 text-white shadow-sm sm:p-5 lg:p-6">
        <div className="pointer-events-none absolute right-0 top-0 -mr-12 -mt-12 h-48 w-48 rounded-full bg-emerald-400/10 blur-3xl"></div>

        <div className="relative z-10 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
          <div className="min-w-0">
            <div className="mb-1.5 inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-200 sm:text-[11px]">
              <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
              Commande groupée
            </div>
            <h1 className="text-xl font-extrabold tracking-tight text-white sm:text-2xl lg:text-3xl">Saisie rapide</h1>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-200 sm:text-sm">
              Choisissez les articles et quantités, puis ajoutez-les au panier.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-white/10 p-2.5 sm:flex sm:items-center sm:gap-4 sm:p-3">
            <div className="min-w-0">
              <span className="block text-[9px] font-semibold uppercase text-slate-300 sm:text-[10px]">Articles</span>
              <span className="text-lg font-extrabold text-white sm:text-xl">{totalSelectedLines} <span className="text-[10px] font-normal text-slate-300">· {totalSelectedUnits} unité(s)</span></span>
            </div>
            <div className="min-w-0 border-l border-white/15 pl-2 sm:border-l-0 sm:pl-0">
              <span className="block text-[9px] font-semibold uppercase text-slate-300 sm:text-[10px]">Estimation</span>
              <span className="break-words text-base font-extrabold text-emerald-200 sm:text-xl">{totalEstimatedAmount.toLocaleString('fr-FR')} <span className="text-[10px] font-bold text-slate-300">FCFA</span></span>
            </div>
          </div>
        </div>

        <div className="relative z-10 mt-3 flex min-w-0 items-center gap-2 overflow-x-auto border-t border-white/10 pt-3 text-xs scrollbar-none">
          <span className="inline-flex shrink-0 items-center gap-1 text-[10px] font-semibold text-slate-300">
            <Sparkles className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
            Suggestions
          </span>
          <button type="button" onClick={() => applyPreset('bloc')} className="shrink-0 rounded-lg border border-white/10 bg-white/10 px-2.5 py-1.5 text-[10px] font-semibold text-white transition-colors hover:bg-white/20">
            Bloc opératoire
          </button>
          <button type="button" onClick={() => applyPreset('perfusion')} className="shrink-0 rounded-lg border border-white/10 bg-white/10 px-2.5 py-1.5 text-[10px] font-semibold text-white transition-colors hover:bg-white/20">
            Perfusion
          </button>
          <button type="button" onClick={() => applyPreset('urgence')} className="shrink-0 rounded-lg border border-white/10 bg-white/10 px-2.5 py-1.5 text-[10px] font-semibold text-white transition-colors hover:bg-white/20">
            Réassort urgences
          </button>
          {totalSelectedLines > 0 && (
            <button type="button" onClick={handleClearAll} className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-400/30 bg-rose-500/20 px-2.5 py-1.5 text-[10px] font-semibold text-rose-200 transition-colors hover:bg-rose-500/30">
              <RotateCcw className="h-3 w-3" aria-hidden="true" /> Effacer
            </button>
          )}
        </div>
      </div>

      {/* Search and Filters Bar */}
      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          {/* Search Box */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              placeholder="Recherche instantanée : compresse, perfuseur, latex, 5ml, 18G..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-[#0d44e8] transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-2.5 text-xs text-slate-400 hover:text-slate-600 font-bold"
              >
                Effacer
              </button>
            )}
          </div>

          <div className="text-xs text-slate-500 font-semibold shrink-0 self-center">
            {filteredProducts.length} référence(s) affichée(s)
          </div>
        </div>

        {/* Quick Department Filter Chips */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none text-xs">
          {quickFilters.map((qf) => (
            <button
              key={qf.id}
              type="button"
              onClick={() => setSelectedQuickFilter(qf.id)}
              className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap transition-all cursor-pointer ${
                selectedQuickFilter === qf.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {qf.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Tabular View */}
      <div className="hidden overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:block">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-bold uppercase tracking-wider text-[11px]">
                <th className="py-3.5 px-4 w-12 text-center">État</th>
                <th className="py-3.5 px-4">Désignation du Consommable</th>
                <th className="py-3.5 px-3">Variante / Conditionnement</th>
                <th className="py-3.5 px-3 text-right">Prix Unitaire</th>
                <th className="py-3.5 px-4 text-center w-48">Quantité à Commander</th>
                <th className="py-3.5 px-4 text-right w-36">Sous-Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-slate-400">
                    <AlertCircle className="w-8 h-8 mx-auto mb-2 text-slate-300" />
                    <p className="font-semibold">Aucun article ne correspond aux filtres sélectionnés.</p>
                    <button
                      type="button"
                      onClick={() => { setSearchQuery(''); setSelectedQuickFilter('all'); }}
                      className="mt-2 text-xs font-bold text-[#0d44e8] hover:underline"
                    >
                      Réinitialiser la recherche
                    </button>
                  </td>
                </tr>
              ) : (
                filteredProducts.flatMap((product) => {
                  const variants = getProductVariants(product);
                  return variants.map((variant, variantIndex) => {
                    const key = getItemKey(product.id, variant.label);
                    const qty = quantities[key] || 0;
                    const rowSubtotal = variant.price * qty;
                    const isSelected = qty > 0;
                    return (
                      <tr key={`${product.id}-${variant.label}`} className={`transition-colors ${isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'}`}>
                        <td className="py-3 px-4 text-center">
                          {isSelected ? <div className="mx-auto flex h-6 w-6 items-center justify-center rounded-lg bg-blue-700 text-white shadow-xs"><Check className="h-3.5 w-3.5 stroke-[3]" /></div> : <span className="mx-auto block h-2 w-2 rounded-full bg-slate-300" />}
                        </td>
                        {variantIndex === 0 && (
                          <td rowSpan={variants.length} className="border-b border-slate-100 py-3 px-4 align-top">
                            <div className="flex items-start gap-3">
                              <ProductImage product={product} src={product.image || product.thumbnailUrl} className="h-9 w-9 shrink-0 rounded-lg border border-slate-200" />
                              <div className="min-w-0">
                                <div className="text-xs font-bold leading-snug text-slate-900">{product.name}</div>
                                <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10px] text-slate-500">
                                  <span className="font-mono">Réf. {product.reference || product.id.slice(0, 10)}</span>
                                  {getProductBrand(product) && <span>· {getProductBrand(product)}</span>}
                                  <span className="rounded bg-slate-100 px-1.5 py-0.5">{product.subcategory || product.category}</span>
                                  {isProductPromoted(product) && <span className="rounded bg-rose-100 px-1.5 py-0.5 font-bold text-rose-700">Promo{product.discountPercentage ? ` −${product.discountPercentage}%` : ''}</span>}
                                </div>
                              </div>
                            </div>
                          </td>
                        )}
                        <td className="border-b border-slate-100 py-2.5 px-3">
                          <span className="inline-flex max-w-full rounded-lg border border-blue-100 bg-blue-50 px-2.5 py-1.5 text-xs font-bold leading-snug text-blue-900">{variant.label || 'Standard'}</span>
                        </td>
                        <td className="border-b border-slate-100 py-2.5 px-3 text-right whitespace-nowrap">
                          {variant.price > 0 ? <div><span className="font-bold text-slate-900">{variant.price.toLocaleString('fr-FR')} FCFA</span>{isProductPromoted(product) && variant.originalPrice && variant.originalPrice > variant.price && <span className="block text-[10px] text-slate-400 line-through">{variant.originalPrice.toLocaleString('fr-FR')} FCFA</span>}</div> : <span className="rounded bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-700">Sur devis</span>}
                        </td>
                        <td className="border-b border-slate-100 py-2.5 px-4">{renderQuantityControls(product, variant, qty)}</td>
                        <td className="border-b border-slate-100 py-2.5 px-4 text-right whitespace-nowrap">
                          {variant.price > 0 ? <span className={`font-mono text-xs font-bold sm:text-sm ${rowSubtotal > 0 ? 'text-blue-800' : 'text-slate-400'}`}>{rowSubtotal.toLocaleString('fr-FR')} FCFA</span> : <span className="text-xs text-slate-400">{qty > 0 ? `${qty} u. sur devis` : '—'}</span>}
                        </td>
                      </tr>
                    );
                  });
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Compact product cards replace the wide table on phones and tablets. */}
      <div className="grid gap-2.5 xl:hidden">
        {filteredProducts.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-8 text-center text-slate-500">
            <AlertCircle className="mx-auto mb-2 h-7 w-7 text-slate-300" aria-hidden="true" />
            <p className="text-sm font-semibold">Aucun article trouvé.</p>
            <button type="button" onClick={() => { setSearchQuery(''); setSelectedQuickFilter('all'); }} className="mt-2 text-xs font-bold text-emerald-800 hover:underline">
              Effacer les filtres
            </button>
          </div>
        ) : filteredProducts.map(product => {
          const variants = getProductVariants(product);
          const selectedQuantity = variants.reduce((sum, variant) => sum + (quantities[getItemKey(product.id, variant.label)] || 0), 0);
          const brand = getProductBrand(product);

          return (
            <article key={product.id} className={`min-w-0 rounded-2xl border p-3 shadow-xs ${selectedQuantity > 0 ? 'border-blue-200 bg-blue-50/30' : 'border-slate-200 bg-white'}`}>
              <div className="flex min-w-0 items-start gap-2.5">
                <ProductImage product={product} src={product.image || product.thumbnailUrl} className="h-10 w-10 shrink-0 rounded-lg border border-slate-200" />
                <div className="min-w-0 flex-1">
                  <h2 className="line-clamp-2 text-[13px] font-bold leading-snug text-slate-900">{product.name}</h2>
                  <p className="mt-0.5 truncate text-[10px] text-slate-500">
                    Réf. {product.reference || product.id.slice(0, 10)}{brand ? ` · ${brand}` : ''}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px]">
                    <span className="text-slate-500">{product.subcategory || product.category}</span>
                    {isProductPromoted(product) && <span className="font-bold text-rose-700">Promo{product.discountPercentage ? ` −${product.discountPercentage}%` : ''}</span>}
                    <span className="text-slate-500">{variants.length} conditionnement{variants.length > 1 ? 's' : ''}</span>
                  </div>
                </div>
                {selectedQuantity > 0 && <span className="shrink-0 rounded-full bg-blue-700 px-2 py-1 text-[10px] font-bold text-white">{selectedQuantity} unité{selectedQuantity > 1 ? 's' : ''}</span>}
              </div>

              <div className="mt-3 space-y-2 border-t border-slate-200 pt-2.5">
                {variants.map(variant => {
                  const key = getItemKey(product.id, variant.label);
                  const qty = quantities[key] || 0;
                  const subtotal = variant.price * qty;
                  return (
                    <section key={variant.label} className={`rounded-xl border p-2.5 ${qty > 0 ? 'border-blue-200 bg-white' : 'border-slate-200 bg-slate-50/70'}`}>
                      <div className="flex min-w-0 items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="inline-flex max-w-full rounded-md border border-blue-100 bg-blue-50 px-2 py-1 text-[11px] font-bold leading-snug text-blue-900">{variant.label || 'Standard'}</span>
                          <div className="mt-1 text-[11px] font-semibold text-slate-700">{variant.price > 0 ? `${variant.price.toLocaleString('fr-FR')} FCFA / unité` : 'Prix sur devis'}</div>
                          {isProductPromoted(product) && variant.originalPrice && variant.originalPrice > variant.price && <div className="text-[10px] text-slate-400 line-through">{variant.originalPrice.toLocaleString('fr-FR')} FCFA</div>}
                        </div>
                        <div className="shrink-0 text-right text-[10px] text-slate-500">Sous-total<strong className="mt-0.5 block tabular-nums text-xs text-slate-900">{subtotal > 0 ? `${subtotal.toLocaleString('fr-FR')} FCFA` : qty > 0 ? 'Sur devis' : '—'}</strong></div>
                      </div>
                      <div className="mt-2 flex min-w-0 items-center justify-between gap-2">
                        <span className="shrink-0 text-[10px] font-semibold text-slate-600">Quantité</span>
                        {renderQuantityControls(product, variant, qty, true)}
                      </div>
                    </section>
                  );
                })}
              </div>
            </article>
          );
        })}
      </div>

      {/* Floating Action Bar at Bottom when Items are Selected */}
      <div className={`fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] z-30 border-t border-slate-200 bg-white/95 p-2.5 shadow-xl backdrop-blur-md transition-all duration-300 sm:p-3.5 md:bottom-0 ${
        totalSelectedLines > 0 ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
      }`}>
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-2 sm:flex sm:justify-between sm:gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-800 text-sm font-black text-white sm:h-9 sm:w-9">
              {totalSelectedLines}
            </div>
            <div className="min-w-0 text-[11px] sm:text-xs">
              <div className="truncate font-bold text-slate-900">
                {totalSelectedLines} article(s) · {totalSelectedUnits} unité(s)
              </div>
              <div className="truncate text-[10px] text-slate-500 sm:text-xs">
                Total estimé : <strong className="text-emerald-800">{totalEstimatedAmount.toLocaleString('fr-FR')} FCFA</strong>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2 sm:flex sm:w-auto">
            <button
              type="button"
              onClick={handleClearAll}
              className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-[11px] font-bold text-slate-600 transition-colors hover:bg-slate-100 sm:min-h-11 sm:text-xs"
            >
              Effacer
            </button>

            <button
              type="button"
              onClick={handleTransferToCart}
              disabled={selectedEntries.length === 0}
              className="flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-800 px-3 text-[11px] font-extrabold text-white shadow-sm transition-colors hover:bg-emerald-900 disabled:cursor-not-allowed disabled:bg-slate-300 sm:min-h-11 sm:px-5 sm:text-sm"
            >
              <span className="truncate">Ajouter au panier · {totalSelectedUnits}</span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </div>
      </div>

    </div>
  );
};
