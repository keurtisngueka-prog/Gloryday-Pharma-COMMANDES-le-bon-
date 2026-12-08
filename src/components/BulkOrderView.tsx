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
  // Selected variant per product: productId -> variantLabel
  const [selectedVariants, setSelectedVariants] = useState<Record<string, string>>({});

  const getVariantKey = (variant: ProductVariant) => variant.inventoryProductId || variant.label;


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
  const getProductVariant = (product: Product): ProductVariant => {
    const chosenKey = selectedVariants[product.id];
    if (chosenKey) {
      const found = product.variants.find(v => getVariantKey(v) === chosenKey);
      if (found) return found;
    }
    return product.variants.find(variant => !variant.availabilityToConfirm) || product.variants[0];
  };

  const getItemKey = (productId: string, variant: ProductVariant) => `${productId}___${getVariantKey(variant)}`;

  const setItemQuantity = (product: Product, variant: ProductVariant, qty: number) => {
    const key = getItemKey(product.id, variant);
    const validQty = Math.max(0, Math.min(9999, isNaN(qty) ? 0 : qty));
    setQuantities(prev => ({
      ...prev,
      [key]: validQty
    }));
  };

  const handleVariantChange = (product: Product, newVariantLabel: string) => {
    setSelectedVariants(prev => ({
      ...prev,
      [product.id]: newVariantLabel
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
        const matchesVariants = product.variants.some(v =>
          `${v.label} ${v.inventoryProductName || ''} ${v.inventoryProductReference || ''}`.toLowerCase().includes(q)
        );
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
      p.variants.forEach(v => {
        const key = getItemKey(p.id, v);
        const qty = quantities[key] || 0;
        if (qty > 0) {
          entries.push({
            product: p,
            variant: v,
            quantity: qty,
            subtotal: v.price * qty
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
        if (name.includes('gant') && name.includes('chirurgicaux')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 20;
        } else if (name.includes('compresse') && name.includes('stérile')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 30;
        } else if (name.includes('bétadine') || name.includes('antiseptique') || name.includes('povidone')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 5;
        } else if (name.includes('blouse') || name.includes('charlotte') || name.includes('masque')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 15;
        }
      });
    } else if (presetType === 'perfusion') {
      products.forEach(p => {
        const name = p.name.toLowerCase();
        if (name.includes('perfuseur')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 40;
        } else if (name.includes('cathéter') || name.includes('cathlon')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 30;
        } else if (name.includes('robinet') || name.includes('3 voies')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 20;
        } else if (name.includes('sparadrap') || name.includes('pansement')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 10;
        }
      });
    } else if (presetType === 'urgence') {
      products.forEach(p => {
        const name = p.name.toLowerCase();
        if (name.includes('seringue')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 50;
        } else if (name.includes('gant') && name.includes('latex')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 25;
        } else if (name.includes('tdr') || name.includes('paludisme')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 10;
        } else if (name.includes('aiguille')) {
          if (p.variants[0]) newQty[getItemKey(p.id, p.variants[0])] = 30;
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

  return (
    <div className="min-w-0 w-full max-w-full space-y-5 overflow-x-hidden pb-48 md:pb-32">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-emerald-950 text-white rounded-3xl p-4 sm:p-6 shadow-lg relative overflow-hidden">
        <div className="absolute top-0 right-0 -mt-10 -mr-10 w-56 h-56 bg-emerald-400/10 rounded-full blur-3xl pointer-events-none"></div>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-[11px] font-bold uppercase tracking-wider mb-2">
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Saisie Tabulaire Express pour Établissements de Santé
            </div>
            <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight">
              Tableau de Commande Rapide (Bulk Order)
            </h1>
            <p className="text-slate-300 text-xs sm:text-sm mt-1 max-w-2xl leading-relaxed">
              Majors de bloc opératoire, surveillants généraux et pharmaciens : saisissez directement les quantités nécessaires sans ouvrir chaque fiche produit.
            </p>
          </div>

          {/* Quick Stats Pill */}
          <div className="bg-white/10 backdrop-blur-md rounded-2xl p-3.5 border border-white/15 flex items-center gap-4 shrink-0">
            <div>
              <span className="text-[10px] text-slate-300 uppercase font-semibold block">Articles Saisis</span>
              <span className="text-xl font-black text-white">{totalSelectedLines} <span className="text-xs font-normal text-slate-300">({totalSelectedUnits} u)</span></span>
            </div>
            <div className="w-px h-8 bg-white/20"></div>
            <div>
              <span className="text-[10px] text-slate-300 uppercase font-semibold block">Estimation</span>
              <span className="text-xl font-black text-emerald-400">{totalEstimatedAmount.toLocaleString('fr-FR')} <span className="text-xs font-bold text-slate-300">FCFA</span></span>
            </div>
          </div>
        </div>

        {/* Quick Presets Buttons */}
        <div className="mt-5 pt-4 border-t border-white/10 flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400 font-semibold text-[11px] uppercase tracking-wider flex items-center gap-1">
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Pré-remplissage rapide :
          </span>
          <button
            type="button"
            onClick={() => applyPreset('bloc')}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold transition-colors cursor-pointer border border-white/10"
          >
            🩺 Kit Bloc Opératoire (Gants + Compresses)
          </button>
          <button
            type="button"
            onClick={() => applyPreset('perfusion')}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold transition-colors cursor-pointer border border-white/10"
          >
            💧 Kit Perfusion & Cathéters
          </button>
          <button
            type="button"
            onClick={() => applyPreset('urgence')}
            className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold transition-colors cursor-pointer border border-white/10"
          >
            ⚡ Pack Réassort Urgences
          </button>
          {totalSelectedLines > 0 && (
            <button
              type="button"
              onClick={handleClearAll}
              className="px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 font-bold transition-colors cursor-pointer border border-rose-500/30 ml-auto flex items-center gap-1"
            >
              <RotateCcw className="w-3 h-3" />
              Réinitialiser les quantités
            </button>
          )}
        </div>
      </div>

      {/* Search and Filters Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
          {/* Search Box */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <input
              type="text"
              placeholder="Recherche instantanée : compresse, perfuseur, latex, 5ml, 18G..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 transition-all"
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
                  ? 'bg-emerald-800 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {qf.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main Tabular View */}
      <div className="space-y-2.5 px-1 py-1 lg:hidden">
        {filteredProducts.map((product) => {
          const currentVariant = getProductVariant(product);
          const key = getItemKey(product.id, currentVariant);
          const qty = quantities[key] || 0;
          const subtotal = currentVariant.price * qty;
          const otherSelections = product.variants.filter(variant => getVariantKey(variant) !== getVariantKey(currentVariant) && (quantities[getItemKey(product.id, variant)] || 0) > 0);
          return (
            <article key={product.id} className={`min-w-0 overflow-hidden rounded-2xl border bg-white p-3 shadow-xs ${qty > 0 ? 'border-emerald-300 ring-1 ring-emerald-100' : 'border-slate-200'}`}>
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="relative h-11 w-11 min-h-11 min-w-11 max-h-11 max-w-11 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <ProductImage product={product} src={product.thumbnailUrl || product.image} className="absolute inset-0 !h-full !w-full" />
                </div>
                <div className="min-w-0 flex-1 overflow-hidden">
                  <h3 className="line-clamp-2 break-words text-[12px] font-extrabold leading-snug text-slate-900">{product.name}</h3>
                  <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[10px] leading-tight text-slate-500">
                    <span className="font-mono">{product.reference || `Réf. ${product.id.slice(0, 8)}`}</span>
                    {getProductBrand(product) && <><span aria-hidden="true">·</span><span className="font-semibold text-slate-700">{getProductBrand(product)}</span></>}
                    {product.isPromotion && <span className="rounded-full bg-rose-50 px-1.5 py-0.5 font-bold text-rose-700">Promotion{product.discountPercentage ? ` −${product.discountPercentage}%` : ''}</span>}
                  </div>
                </div>
                {qty > 0 && <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-1 text-[10px] font-extrabold text-emerald-900">{qty}</span>}
              </div>

              <div className="mt-3 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-end gap-2 border-t border-slate-100 pt-2.5">
                <label className="min-w-0 text-[10px] font-bold text-slate-600">Conditionnement
                  {product.variants.length > 1 ? <select value={getVariantKey(currentVariant)} onChange={event => handleVariantChange(product, event.target.value)} className="mt-1 block min-h-10 w-full min-w-0 rounded-xl border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-800 focus:border-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-100">
                    {product.variants.map(variant => {
                      const selectedQty = quantities[getItemKey(product.id, variant)] || 0;
                      return <option key={getVariantKey(variant)} value={getVariantKey(variant)}>{variant.label}{variant.otherPackagingAvailable ? ' · autre format en stock' : variant.availabilityToConfirm ? ' · à confirmer' : ''}{selectedQty ? ` · ${selectedQty} au panier` : ''}</option>;
                    })}
                  </select> : <span className="mt-1 block min-h-10 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2.5 text-[11px] font-semibold text-slate-800">{currentVariant.label || 'Standard'}</span>}
                </label>
                <div className="pb-1 text-right">
                  <span className="block text-[9px] font-bold uppercase tracking-wide text-slate-500">Prix unitaire</span>
                  <strong className="mt-0.5 block whitespace-nowrap text-[11px] tabular-nums text-slate-900">{currentVariant.price > 0 ? `${currentVariant.price.toLocaleString('fr-FR')} FCFA` : 'Sur devis'}</strong>
                </div>
              </div>

              <div className="mt-2.5 flex min-w-0 items-center justify-between gap-2 border-t border-slate-100 pt-2.5">
                <span className="shrink-0 text-[10px] font-semibold text-slate-600">Quantité</span>
                <div className="flex min-w-0 items-center gap-1.5">
                  <button type="button" onClick={() => setItemQuantity(product, currentVariant, qty - 1)} disabled={qty <= 0} aria-label={`Réduire ${product.name}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700 disabled:opacity-40"><Minus className="h-4 w-4" /></button>
                  <input type="number" min="0" max="9999" inputMode="numeric" value={qty === 0 ? '' : qty} placeholder="0" aria-label={`Quantité pour ${product.name}, ${currentVariant.label}`} onChange={event => { const value = Number.parseInt(event.target.value, 10); setItemQuantity(product, currentVariant, Number.isNaN(value) ? 0 : value); }} className={`h-9 w-14 rounded-xl border text-center text-sm font-black tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-100 ${qty > 0 ? 'border-emerald-700 bg-emerald-50 text-emerald-900' : 'border-slate-200 bg-white text-slate-800'}`} />
                  <button type="button" onClick={() => setItemQuantity(product, currentVariant, qty + 1)} aria-label={`Ajouter ${product.name}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-slate-700"><Plus className="h-4 w-4" /></button>
                  <strong className="ml-1 min-w-0 truncate text-right text-[10px] tabular-nums text-emerald-800">{currentVariant.price > 0 ? `${subtotal.toLocaleString('fr-FR')} F` : qty > 0 ? 'Sur devis' : '—'}</strong>
                </div>
              </div>
              {otherSelections.length > 0 && <div className="mt-2 border-t border-slate-100 pt-2 text-[9px] leading-relaxed text-slate-500">Autres conditionnements déjà sélectionnés : {otherSelections.map(variant => `${variant.label} ×${quantities[getItemKey(product.id, variant)]}`).join(' · ')}. Choisissez-les dans le menu pour ajuster leurs quantités.</div>}
            </article>
          );
        })}
        {filteredProducts.length === 0 && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-xs text-slate-500"><AlertCircle className="mx-auto mb-2 h-7 w-7 text-slate-300" /><p>Aucun article ne correspond aux filtres sélectionnés.</p><button type="button" onClick={() => { setSearchQuery(''); setSelectedQuickFilter('all'); }} className="mt-2 font-bold text-emerald-800">Réinitialiser la recherche</button></div>}
      </div>

      <div className="hidden bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden lg:block">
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
                      className="mt-2 text-xs font-bold text-emerald-800 hover:underline"
                    >
                      Réinitialiser la recherche
                    </button>
                  </td>
                </tr>
              ) : (
                filteredProducts.map((product) => {
                  const currentVariant = getProductVariant(product);
                  const key = getItemKey(product.id, currentVariant);
                  const qty = quantities[key] || 0;
                  const rowSubtotal = currentVariant.price * qty;
                  const isSelected = qty > 0;

                  return (
                    <tr
                      key={product.id}
                      className={`transition-colors ${isSelected ? 'bg-emerald-50/60 font-medium' : 'hover:bg-slate-50/80'}`}
                    >
                      {/* Check / Status Icon */}
                      <td className="py-3 px-4 text-center">
                        {isSelected ? (
                          <div className="w-6 h-6 rounded-lg bg-emerald-800 text-white flex items-center justify-center mx-auto shadow-xs">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        ) : (
                          <span className="w-2 h-2 rounded-full bg-slate-300 block mx-auto"></span>
                        )}
                      </td>

                      {/* Product Name & Subcategory */}
                      <td className="py-3 px-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <ProductImage
                            product={product}
                            src={product.image || product.thumbnailUrl}
                            className="!h-9 !w-9 rounded-lg border border-slate-200 shrink-0"
                          />
                          <div className="min-w-0">
                            <div className="break-words font-bold text-slate-900 text-xs sm:text-sm">
                              {product.name}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5">
                              <span className="font-mono text-slate-400">Réf. {product.reference || product.id.slice(0, 10)}</span>
                              <span>·</span>
                              {getProductBrand(product) && <span className="font-semibold text-violet-700">Marque : {getProductBrand(product)}</span>}
                              {getProductBrand(product) && <span>·</span>}
                              <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-medium">
                                {product.subcategory || product.category}
                              </span>
                              {product.isPromotion && (
                                <span className="px-1.5 py-0.2 rounded bg-rose-100 text-rose-700 font-bold">
                                  Promo {product.discountPercentage ? `-${product.discountPercentage}%` : ''}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Variant Selector */}
                      <td className="py-3 px-3">
                        {product.variants.length > 1 ? (
                          <select
                            value={currentVariant.label}
                            onChange={(e) => handleVariantChange(product, e.target.value)}
                            className="w-full text-xs py-1.5 px-2 rounded-lg border border-slate-200 bg-white font-semibold text-slate-800 focus:ring-2 focus:ring-emerald-700 focus:outline-none"
                          >
                            {product.variants.map((v) => (
                              <option key={v.label} value={v.label}>
                                {v.label} {v.price > 0 ? `(${v.price.toLocaleString('fr-FR')} F)` : '(Sur devis)'}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="text-slate-700 font-medium text-xs">
                            {currentVariant.label || 'Standard'}
                          </span>
                        )}
                      </td>

                      {/* Unit Price */}
                      <td className="py-3 px-3 text-right whitespace-nowrap">
                        {currentVariant.price > 0 ? (
                          <div>
                            <span className="font-bold text-slate-900">
                              {currentVariant.price.toLocaleString('fr-FR')} F
                            </span>
                            {currentVariant.originalPrice && currentVariant.originalPrice > currentVariant.price && (
                              <span className="text-[10px] text-slate-400 line-through block">
                                {currentVariant.originalPrice.toLocaleString('fr-FR')} F
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-purple-700 font-bold bg-purple-50 px-2 py-0.5 rounded text-[11px]">
                            Sur Devis
                          </span>
                        )}
                      </td>

                      {/* Direct Numeric Quantity Input with Stepper */}
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setItemQuantity(product, currentVariant, qty - 1)}
                              disabled={qty <= 0}
                              className="w-8 h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center text-slate-700 transition-colors cursor-pointer shrink-0"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>

                            <input
                              type="number"
                              min="0"
                              max="9999"
                              value={qty === 0 ? '' : qty}
                              placeholder="0"
                              onChange={(e) => {
                                const val = parseInt(e.target.value, 10);
                                setItemQuantity(product, currentVariant, isNaN(val) ? 0 : val);
                              }}
                              className={`w-18 text-center py-1.5 px-2 rounded-lg border font-black text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 transition-all ${
                                qty > 0
                                  ? 'border-emerald-700 bg-white text-emerald-900 ring-1 ring-emerald-700'
                                  : 'border-slate-300 bg-slate-50 text-slate-800'
                              }`}
                            />

                            <button
                              type="button"
                              onClick={() => setItemQuantity(product, currentVariant, qty + 1)}
                              className="w-8 h-8 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 flex items-center justify-center text-slate-700 transition-colors cursor-pointer shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>

                            {/* Quick +10 / +50 for major clinics */}
                            <div className="hidden sm:flex items-center gap-1 ml-1">
                              <button
                                type="button"
                                onClick={() => setItemQuantity(product, currentVariant, qty + 10)}
                                className="px-1.5 py-1 text-[10px] font-bold rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                                title="+10 unités"
                              >
                                +10
                              </button>
                              <button
                                type="button"
                                onClick={() => setItemQuantity(product, currentVariant, qty + 50)}
                                className="px-1.5 py-1 text-[10px] font-bold rounded bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                                title="+50 unités"
                              >
                                +50
                              </button>
                            </div>
                        </div>
                      </td>

                      {/* Row Subtotal */}
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {currentVariant.price > 0 ? (
                          <span className={`font-mono font-bold text-xs sm:text-sm ${
                            rowSubtotal > 0 ? 'text-emerald-800' : 'text-slate-400'
                          }`}>
                            {rowSubtotal.toLocaleString('fr-FR')} F
                          </span>
                        ) : (
                          <span className="text-slate-400 text-xs">
                            {qty > 0 ? `${qty} u. sur devis` : '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Floating Action Bar at Bottom when Items are Selected */}
      <div className={`fixed bottom-[calc(4rem+env(safe-area-inset-bottom,0px))] md:bottom-0 inset-x-0 z-30 transition-all duration-300 p-3 sm:p-4 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-2xl ${
        totalSelectedLines > 0 ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0 pointer-events-none'
      }`}>
        <div className="max-w-6xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="flex items-center gap-4 text-xs sm:text-sm">
            <div className="w-10 h-10 rounded-xl bg-emerald-800 text-white flex items-center justify-center font-black shrink-0">
              {totalSelectedLines}
            </div>
            <div>
              <div className="font-extrabold text-slate-900">
                {totalSelectedLines} ligne(s) sélectionnée(s) · {totalSelectedUnits} unité(s)
              </div>
              <div className="text-slate-500 text-xs">
                Montant total estimé : <strong className="text-emerald-700 text-sm">{totalEstimatedAmount.toLocaleString('fr-FR')} FCFA</strong>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleClearAll}
              className="py-2.5 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 font-bold text-xs transition-colors cursor-pointer"
            >
              Vider
            </button>

            <button
              type="button"
              onClick={handleTransferToCart}
              disabled={selectedEntries.length === 0}
              className="flex-1 sm:flex-none py-2.5 px-6 rounded-xl bg-emerald-800 hover:bg-emerald-900 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-black text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md"
            >
              <span>Ajouter {totalSelectedUnits > 0 ? `${totalSelectedUnits} unité${totalSelectedUnits > 1 ? 's' : ''} au panier` : 'au panier'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

    </div>
  );
};
