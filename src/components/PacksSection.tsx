import React, { useState, useEffect, useMemo } from 'react';
import { Sparkles, MessageCircle, ShoppingBag, Check, Layers, ChevronRight, X } from 'lucide-react';
import { Pack, Product } from '../types';
import { formatProductNameWithVariant } from '../utils/productDisplay';
import { getPackPricingSummary } from '../utils/packPricing';
import { formatPromotionEndDate, isPromotionDateCurrent } from '../utils/productPromotions';
import { generateWhatsAppPackUrl } from '../utils/whatsapp';
import { PackPosterArtwork } from './PackPosterArtwork';
import './PacksSection.css';

interface PacksSectionProps {
  packs: Pack[];
  products: Product[];
  onAddPackToCart: (pack: Pack) => void;
  openPackId?: string | null;
  onResetOpenPackId?: () => void;
}

export const PacksSection: React.FC<PacksSectionProps> = ({
  packs,
  products,
  onAddPackToCart,
  openPackId,
  onResetOpenPackId
}) => {
  const [selectedPack, setSelectedPack] = useState<Pack | null>(null);
  const [addedPacks, setAddedPacks] = useState<Record<string, boolean>>({});
  const visiblePacks = useMemo(() => packs.filter(pack => pack.active && isPromotionDateCurrent(pack.endDate)), [packs]);

  useEffect(() => {
    if (openPackId) {
      const found = visiblePacks.find(pack => pack.id === openPackId);
      if (found) setSelectedPack(found);
      onResetOpenPackId?.();
    }
  }, [openPackId, visiblePacks, onResetOpenPackId]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSelectedPack(null);
    };
    if (selectedPack) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedPack]);

  if (visiblePacks.length === 0) {
    return (
      <section className="mb-8 rounded-2xl border border-dashed border-slate-300 bg-white p-6 sm:p-8 text-center">
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-[#0d44e8]">
          <Layers className="h-6 w-6" />
        </div>
        <h2 className="text-sm sm:text-base font-extrabold text-slate-900">Aucun pack médical publié pour le moment</h2>
        <p className="mx-auto mt-1.5 max-w-md text-xs sm:text-sm leading-relaxed text-slate-600">
          Les packs et campagnes s’afficheront ici dès que l’équipe Gloryday Pharma en aura publié. Vous pouvez déjà commander les articles séparément dans le catalogue.
        </p>
      </section>
    );
  }

  const handleAdd = (pack: Pack) => {
    onAddPackToCart(pack);
    setAddedPacks(prev => ({ ...prev, [pack.id]: true }));
    setTimeout(() => {
      setAddedPacks(prev => ({ ...prev, [pack.id]: false }));
    }, 1500);
  };

  const selectedPackPricing = selectedPack
    ? getPackPricingSummary(selectedPack, products)
    : { savings: 0, discountPercent: 0 };

  return (
    <section className="mb-8">
      {/* Section Header */}
      <div className="flex items-center justify-between mb-3 px-1">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-[#161618] tracking-tight flex items-center gap-1.5">
            <Sparkles className="h-4 w-4 text-amber-600" aria-hidden="true" />
            <span className="text-[#176544]">Packs médicaux Gloryday</span>
          </h2>
          <p className="text-[11px] sm:text-xs text-[#6a6a6b]">
            Des sélections d’articles détaillées, prêtes à ajouter au panier
          </p>
        </div>
      </div>

      {/* The same horizontal carousel works on phone, tablet, and desktop. */}
      <div className="flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-2 scrollbar-none">
        {visiblePacks.map((pack, index) => {
          const isAdded = addedPacks[pack.id];
          const pricing = getPackPricingSummary(pack, products);
          return (
            <div
              key={pack.id}
              className="promo-pack-card w-[84vw] max-w-[340px] shrink-0 snap-start overflow-hidden rounded-2xl border border-[#dce8df] bg-white shadow-sm transition-all hover:border-[#8cb69d] hover:shadow-md"
              style={{
                boxShadow: 'rgba(22, 22, 24, 0.04) 0px 4px 16px -4px, rgba(22, 22, 24, 0.04) 0px 0px 0px 1px',
                animationDelay: `${Math.min(index, 5) * 90}ms`,
              }}
            >
              {/* Media Container */}
              <button
                type="button"
                onClick={() => setSelectedPack(pack)}
                aria-label={`Voir le détail du pack ${pack.title}`}
                className="group block w-full cursor-pointer p-2 text-left sm:p-2.5"
              >
                <PackPosterArtwork pack={pack} products={products} className="transition-transform duration-300 group-hover:scale-[1.012]" />
              </button>

              {/* Body */}
              <div className="flex flex-1 flex-col justify-between p-3 sm:p-3.5">
                <div>
                  <h3 className="mb-1 line-clamp-2 text-sm font-extrabold leading-tight text-[#161618] sm:text-base">
                    {pack.title}
                  </h3>
                  <p className="mb-2 line-clamp-2 text-[11px] leading-relaxed text-[#6a6a6b] sm:mb-2.5 sm:text-xs">
                    {pack.description}
                  </p>
                  {pack.endDate && <p className="-mt-1 mb-2 text-[10px] font-semibold text-amber-800">Valable jusqu’au {formatPromotionEndDate(pack.endDate) || pack.endDate}</p>}

                  {/* Included items summary */}
                  <div className="mb-2.5 rounded-xl border border-slate-100 bg-slate-50 p-2 text-[10px] text-slate-700 sm:mb-3 sm:p-2.5 sm:text-[11px]">
                    <span className="font-bold text-[#161618] block mb-1">
                      Contenu ({pack.items.length} articles) :
                    </span>
                    <ul className="space-y-1">
                      {pack.items.slice(0, 3).map((item, idx) => (
                        <li key={idx} className="flex items-start justify-between gap-2 border-b border-slate-200/70 pb-1 last:border-0 last:pb-0">
                          <span className="min-w-0 whitespace-normal leading-snug">{formatProductNameWithVariant(item.productName, item.variant)}</span>
                          <span className="font-semibold text-slate-900 shrink-0">x{item.quantity}</span>
                        </li>
                      ))}
                    </ul>
                    {pack.items.length > 3 && <p className="mt-1 font-bold text-[#176544]">+ {pack.items.length - 3} autres articles dans le détail</p>}
                  </div>
                </div>

                {/* Promotion price and CTA */}
                <div>
                  <div className="mb-2.5 rounded-xl border border-[#d9e9df] bg-[#f1f7f3] p-2.5 sm:mb-3 sm:p-3">
                    {pricing.listPrice && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-semibold text-slate-500">Valeur des articles séparés</span>
                        <span className="text-[10px] font-semibold text-slate-500 line-through tabular-nums">{pricing.listPrice.toLocaleString('fr-FR')} FCFA</span>
                      </div>
                    )}
                    <div className="mt-1 flex items-end justify-between gap-2">
                      <div>
                        <span className="block text-[10px] font-bold uppercase tracking-wide text-[#176544]">{pricing.savings > 0 ? 'Prix promotionnel du pack' : 'Prix du pack'}</span>
                        <span className="text-xl font-black text-[#161618] tabular-nums">{pack.price.toLocaleString('fr-FR')}</span>
                        <span className="ml-1 text-[10px] font-bold text-slate-600">FCFA</span>
                      </div>
                      {pricing.savings > 0 && (
                        <span className="max-w-[105px] rounded-lg bg-rose-600 px-2 py-1.5 text-center text-[9px] font-extrabold leading-tight text-white">
                          Économie<br />{pricing.savings.toLocaleString('fr-FR')} FCFA
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-[minmax(0,1fr)_40px] gap-2">
                    <button
                      type="button"
                      onClick={() => handleAdd(pack)}
                      className={`h-9 rounded-xl font-bold text-[11px] flex items-center justify-center gap-1 transition-all cursor-pointer sm:h-10 sm:text-xs ${
                        isAdded
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[#176544] hover:bg-[#105238] text-white active:scale-[0.98]'
                      }`}
                      style={{
                        boxShadow: isAdded
                          ? 'none'
                          : 'rgba(23, 101, 68, 0.22) 0px 2px 6px -1px, rgba(255, 255, 255, 0.18) 0px 6px 14px 0px inset'
                      }}
                    >
                      {isAdded ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Ajouté !
                        </>
                      ) : (
                        <>
                          <ShoppingBag className="w-3.5 h-3.5" />
                          Ajouter le pack
                        </>
                      )}
                    </button>

                    <a
                      href={generateWhatsAppPackUrl(pack)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-[#161618] font-bold text-xs flex items-center justify-center gap-1.5 transition-colors"
                      title="Discuter du pack sur WhatsApp"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="sr-only">WhatsApp</span>
                    </a>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSelectedPack(pack)}
                    className="w-full text-center text-[10px] text-[#6a6a6b] hover:text-[#161618] font-medium mt-2 flex items-center justify-center gap-0.5 cursor-pointer"
                  >
                    Voir le détail complet
                    <ChevronRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Detail Bottom Sheet / Modal */}
      {selectedPack && (
        <div 
          onClick={() => setSelectedPack(null)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 relative max-h-[90vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom duration-200"
          >
            {/* Mobile Sheet Drag Handle */}
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-12 h-1.5 rounded-full bg-slate-300"></div>
            </div>

            {/* Header */}
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div>
                <span className="text-[10px] font-black text-[#176544] uppercase tracking-wider block">
                  Sélection Gloryday Pharma
                </span>
                <h3 className="text-base font-bold text-[#161618] leading-tight">
                  {selectedPack.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPack(null)}
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Content */}
            <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1">
              <PackPosterArtwork pack={selectedPack} products={products} />
              {selectedPackPricing.discountPercent > 0 && <span className="self-end rounded-full bg-rose-600 px-3 py-1.5 text-xs font-black text-white shadow-lg">−{selectedPackPricing.discountPercent}%</span>}

              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <p className="text-[10px] font-bold uppercase tracking-wide text-[#176544]">À propos de cette sélection</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-700">{selectedPack.description}</p>
                <p className="mt-1 text-[11px] font-semibold text-amber-900">
                  {selectedPack.endDate ? `Valable jusqu’au ${formatPromotionEndDate(selectedPack.endDate) || selectedPack.endDate}` : 'Sélection de produits proposée par Gloryday Pharma.'}
                </p>
              </div>

              <div>
                <h4 className="text-xs font-bold text-[#161618] uppercase tracking-wider mb-2">
                  Composition complète du pack ({selectedPack.items.length} articles) :
                </h4>
                <div className="bg-slate-50 rounded-xl p-3 border border-slate-200 space-y-2">
                  {selectedPack.items.map((it, i) => (
                    <div key={i} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0">
                      <div>
                        <span className="font-semibold text-slate-900 block">{formatProductNameWithVariant(it.productName, it.variant)}</span>
                      </div>
                      <span className="px-2 py-0.5 bg-white border border-slate-200 rounded font-bold text-slate-900 shrink-0 ml-2">
                        x {it.quantity}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-[#f1f7f3] border border-[#cfe3d6] flex items-end justify-between gap-3">
                <div>
                  {selectedPackPricing.listPrice && <span className="block text-[11px] text-slate-500 line-through">Valeur séparée : {selectedPackPricing.listPrice.toLocaleString('fr-FR')} FCFA</span>}
                  <span className="block text-[10px] font-bold uppercase tracking-wide text-[#176544]">{selectedPackPricing.savings > 0 ? 'Prix promotionnel du pack' : 'Prix du pack'}</span>
                  <span className="text-xl font-black text-[#000000] tabular-nums">{selectedPack.price.toLocaleString('fr-FR')}</span>
                  <span className="text-xs font-bold text-slate-500 ml-1">FCFA</span>
                </div>
                {selectedPackPricing.savings > 0 && <span className="rounded-lg bg-rose-600 px-2.5 py-2 text-center text-[10px] font-extrabold text-white">Économisez<br />{selectedPackPricing.savings.toLocaleString('fr-FR')} F</span>}
              </div>
              {selectedPackPricing.savings > 0 && (
                <p className="text-[10px] text-rose-700 font-semibold">Cette réduction compare le prix du pack à la valeur normale de ses articles séparés.</p>
              )}
            </div>

            {/* Actions */}
            <div className="p-4 bg-white border-t border-slate-100 flex items-center gap-2.5 shrink-0">
              <a
                href={generateWhatsAppPackUrl(selectedPack)}
                target="_blank"
                rel="noopener noreferrer"
                className="w-12 h-12 rounded-xl border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-emerald-700 shrink-0 transition-colors"
                title="Discuter sur WhatsApp"
              >
                <MessageCircle className="w-5 h-5" />
              </a>

              <button
                type="button"
                onClick={() => {
                  handleAdd(selectedPack);
                  setSelectedPack(null);
                }}
                className="flex-1 h-12 rounded-xl bg-[#176544] hover:bg-[#105238] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md active:scale-[0.98] transition-all cursor-pointer"
                style={{
                  boxShadow: 'rgba(23, 101, 68, 0.22) 0px 2px 6px -1px, rgba(255, 255, 255, 0.18) 0px 6px 14px 0px inset'
                }}
              >
                <ShoppingBag className="w-4 h-4" />
                <span>Ajouter le Pack ({selectedPack.price.toLocaleString('fr-FR')} FCFA)</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
