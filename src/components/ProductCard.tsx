import React, { useState, useEffect } from 'react';
import { 
  Plus, 
  Minus, 
  Check, 
  HelpCircle, 
  FileText, 
  Eye, 
  X, 
  Maximize2,
  MessageCircle,
  Sparkles,
  TrendingDown
} from 'lucide-react';
import { Product, ProductVariant } from '../types';
import { calculateItemVolumePrice, getActiveVolumeDiscountSettings } from '../utils/volumeDiscount';
import { getVariantPromotion } from '../utils/productPromotions';
import { getProductBrand } from '../utils/productBrandMetadata';
import { formatProductNameWithVariant } from '../utils/productDisplay';
import { ProductImage } from './ProductImage';

interface ProductCardProps {
  product: Product;
  onAddToCart: (product: Product, variant: ProductVariant, quantity: number) => void;
  isInCart?: boolean;
  cartQuantity?: number;
}

export const ProductCard: React.FC<ProductCardProps> = ({
  product,
  onAddToCart,
  isInCart,
  cartQuantity = 0
}) => {
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [justAdded, setJustAdded] = useState(false);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [isImageExpanded, setIsImageExpanded] = useState(false);
  const [selectedImageIndex, setSelectedImageIndex] = useState(0);

  const selectedVariant = product.variants[selectedVariantIndex] || product.variants[0];
  const displayProductName = formatProductNameWithVariant(product.name, selectedVariant?.label);
  const productBrand = getProductBrand(product);
  const isQuote = selectedVariant?.price === 0 || Boolean(product.isQuote);
  const volumeConfig = getActiveVolumeDiscountSettings();

  const promotion = getVariantPromotion(product, selectedVariant);
  const discountPercent = promotion.discountPercent;
  const originalPrice = promotion.originalPrice;
  const hasDiscount = Boolean(!isQuote && originalPrice && originalPrice > selectedVariant.price);
  const showPromotionBadge = !isQuote && promotion.active;

  // Handle escape key to close bottom sheet
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isImageExpanded) setIsImageExpanded(false);
        else setIsDetailOpen(false);
      }
    };
    if (isDetailOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isDetailOpen, isImageExpanded]);

  const handleQuickAdd = (e: React.MouseEvent) => {
    e.stopPropagation();
    onAddToCart(product, selectedVariant, 1);
    setJustAdded(true);
    setTimeout(() => setJustAdded(false), 1200);
  };

  const handleModalAdd = () => {
    onAddToCart(product, selectedVariant, quantity);
    setJustAdded(true);
    setTimeout(() => {
      setJustAdded(false);
      setIsDetailOpen(false);
    }, 600);
  };

  const incrementQty = () => setQuantity(q => Math.min(9999, q + 1));
  const decrementQty = () => setQuantity(q => Math.max(1, q - 1));

  const allImages = React.useMemo(() => {
    const list: string[] = [];
    if (product.image) list.push(product.image);
    if (product.galleryImages && product.galleryImages.length > 0) {
      product.galleryImages.forEach(img => {
        if (!list.includes(img)) list.push(img);
      });
    }
    return list;
  }, [product.image, product.galleryImages]);

  const activePhoto = allImages[selectedImageIndex] || product.image || product.thumbnailUrl;

  const generateWhatsAppInquiryUrl = () => {
    const message = `Bonjour Gloryday Pharma Gabon, je souhaite des informations sur l'article "${product.name}" (${selectedVariant?.label || 'Standard'})${product.reference ? ` - Réf. ${product.reference}` : ''}.`;
    return `https://wa.me/24177003004?text=${encodeURIComponent(message)}`;
  };

  return (
    <>
      {/* 2-Column Responsive Card (CleanShot X: 20px radius, soft shadow, clean typography) */}
      <article
        className="group relative flex flex-col justify-between rounded-2xl bg-white border border-slate-200/80 transition-all duration-200 overflow-hidden hover:border-slate-300 hover:shadow-[0_8px_24px_rgba(22,22,24,0.08)]"
        style={{
          boxShadow: 'rgba(22, 22, 24, 0.04) 0px 4px 16px -4px, rgba(22, 22, 24, 0.04) 0px 0px 0px 1px'
        }}
      >
        {/* Top Visual Area */}
        <div className="relative aspect-square m-2 sm:m-2.5 rounded-xl bg-slate-50 border border-slate-100/80 flex items-center justify-center overflow-hidden">
          <button type="button" onClick={() => setIsDetailOpen(true)} aria-label={`Voir la fiche de ${product.name}`} className="absolute inset-0 z-0 cursor-pointer">
            <ProductImage
              product={product}
              src={product.thumbnailUrl || product.image}
              fallbackSrcs={[product.image, ...(product.galleryImages || [])].filter((candidate): candidate is string => Boolean(candidate))}
              className="absolute inset-0 h-full w-full"
              imageClassName="transition-transform duration-300 group-hover:scale-105"
            />
          </button>

          {/* Cart and promotion badges; inventory availability stays private. */}
          <div className="absolute top-2 left-2 right-2 flex items-start justify-between pointer-events-none gap-1">
            <div className="flex flex-wrap items-center gap-1">
              {isInCart && (
                <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50/95 backdrop-blur-xs px-2 py-0.5 rounded-md border border-emerald-200 shadow-2xs">
                  {cartQuantity} au panier
                </span>
              )}
              {showPromotionBadge && (
                <span className="text-[10px] font-black text-white bg-gradient-to-r from-rose-600 to-red-500 px-2 py-0.5 rounded-md shadow-2xs flex items-center gap-1 tracking-tight">
                  <Sparkles className="w-2.5 h-2.5 text-amber-200" />
                  {discountPercent > 0 ? `PROMO −${discountPercent}%` : 'PROMOTION'}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              {product.pdfNoticeUrl && (
                <span className="text-[9px] font-bold text-emerald-800 bg-white/95 backdrop-blur-xs px-1.5 py-0.5 rounded border border-emerald-200 shadow-2xs flex items-center gap-0.5">
                  <FileText className="w-2.5 h-2.5" />
                  PDF
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Product Info Body */}
        <div className="p-3 pt-1 flex-1 flex flex-col justify-between">
          <div>
            {/* Category text (NO PILL - quiet metadata) */}
            <div className="flex items-center justify-between gap-1 mb-1">
              <span className="text-[11px] text-[#6a6a6b] font-medium truncate leading-none">
                {product.subcategory || product.category}
              </span>
              {!isQuote && volumeConfig.enabled && volumeConfig.tier1Percent > 0 && (
                <span className="text-[9px] font-bold text-emerald-800 bg-emerald-50/90 px-1.5 py-0.5 rounded border border-emerald-200/80 whitespace-nowrap">
                  -{volumeConfig.tier1Percent}% dès {volumeConfig.tier1Qty}
                </span>
              )}
            </div>

            {/* Product Title */}
            <h3 className="text-xs sm:text-sm font-bold text-[#161618] line-clamp-2 leading-snug group-hover:text-[#176645] transition-colors">
              <button type="button" onClick={() => setIsDetailOpen(true)} className="text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
              {displayProductName}
              </button>
            </h3>
            {productBrand && <p className="mt-1 text-[10px] font-semibold text-slate-600">Marque : <span className="text-slate-800">{productBrand}</span></p>}
            {product.reference && <p className="mt-1 text-[10px] font-semibold text-emerald-800">Réf. {product.reference}</p>}

            {product.variants.length > 1 ? (
              <label className="mt-2 block text-[10px] font-bold text-slate-600" onClick={event => event.stopPropagation()}>
                Conditionnement · {product.variants.length} choix
                <select
                  value={selectedVariantIndex}
                  onChange={event => setSelectedVariantIndex(Number(event.target.value))}
                  aria-label={`Choisir le conditionnement de ${product.name}`}
                  className="mt-1 min-h-9 w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-[11px] font-semibold text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100"
                >
                  {product.variants.map((variant, index) => (
                    <option key={`${variant.label}-${index}`} value={index}>
                      {variant.label} · {variant.price > 0 ? `${variant.price.toLocaleString('fr-FR')} FCFA` : 'Sur devis'}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          {/* Bottom Price & Quick Add Button */}
          <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-1.5">
            <div>
              {isQuote ? (
                <span className="inline-block text-[11px] font-bold text-amber-700 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                  Sur devis
                </span>
              ) : (
                <div>
                  {hasDiscount && originalPrice && (
                    <div className="flex items-center gap-1 leading-none mb-0.5">
                      <span className="text-[10px] text-slate-400 line-through tabular-nums font-medium">
                        {originalPrice.toLocaleString('fr-FR')} F
                      </span>
                      <span className="text-[9px] font-extrabold text-rose-600 bg-rose-50 border border-rose-200 px-1 py-0.2 rounded">
                        -{discountPercent}%
                      </span>
                    </div>
                  )}
                  <div className="flex items-baseline gap-0.5">
                    <span className="text-xs sm:text-sm font-extrabold text-[#000000] tabular-nums tracking-tight">
                      {selectedVariant.price.toLocaleString('fr-FR')}
                    </span>
                    <span className="text-[10px] font-bold text-slate-500">FCFA</span>
                  </div>
                </div>
              )}
            </div>

            {/* Quick Action Button with >= 44px touch hitbox */}
            <button
                type="button"
                onClick={handleQuickAdd}
                title={isQuote ? "Ajouter à la demande de devis" : "Ajouter 1 au panier"}
                className={`min-h-[40px] px-2.5 sm:min-h-[36px] rounded-full flex items-center justify-center gap-1 transition-all cursor-pointer shadow-xs ${
                  justAdded
                    ? 'bg-emerald-600 text-white scale-95'
                    : isQuote
                      ? 'bg-amber-600 hover:bg-amber-700 text-white active:scale-95 text-[11px] font-bold'
                      : 'bg-emerald-800 hover:bg-emerald-900 text-white active:scale-90 min-w-[40px] sm:min-w-[36px]'
                }`}
                style={{
                  boxShadow: justAdded 
                    ? 'none' 
                    : isQuote
                      ? 'rgba(180, 83, 9, 0.28) 0px 2px 6px -1px'
                      : 'rgba(23, 102, 69, 0.24) 0px 2px 6px -1px, rgba(65, 160, 111, 0.24) 0px 6px 14px 0px inset'
                }}
              >
                {justAdded ? (
                  <Check className="w-4 h-4 stroke-[2.5]" />
                ) : isQuote ? (
                  <>
                    <FileText className="w-3.5 h-3.5" />
                    <span className="hidden xs:inline">Devis</span>
                  </>
                ) : (
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                )}
              </button>
          </div>
        </div>
      </article>

      {/* DETAIL VIEW: BOTTOM SHEET ON MOBILE, MODAL ON DESKTOP */}
      {isDetailOpen && (
        <div 
          onClick={() => setIsDetailOpen(false)}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs animate-in fade-in duration-200"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 relative max-h-[90vh] flex flex-col overflow-hidden animate-in slide-in-from-bottom duration-200"
          >
            {/* Mobile Sheet Drag Handle Bar */}
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-12 h-1.5 rounded-full bg-slate-300"></div>
            </div>

            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="min-w-0 pr-3">
                <span className="text-[11px] font-semibold text-[#6a6a6b] block">
                  {product.category} {product.subcategory ? `· ${product.subcategory}` : ''}
                </span>
                <h2 className="text-base sm:text-lg font-bold text-[#161618] truncate leading-tight mt-0.5">
                  {product.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsDetailOpen(false)}
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                title="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="p-4 sm:p-6 overflow-y-auto space-y-5 flex-1">
              {/* Photo Area */}
              <div className="space-y-2">
                <div className="relative rounded-2xl overflow-hidden bg-slate-50 border border-slate-100 h-52 sm:h-64 flex items-center justify-center">
                  <ProductImage
                    product={product}
                    src={activePhoto}
                    className="absolute inset-0 h-full w-full"
                    imageClassName="p-2"
                  />
                    {activePhoto && <button
                      type="button"
                      onClick={() => setIsImageExpanded(true)}
                      className="absolute bottom-2.5 right-2.5 bg-black/75 hover:bg-black text-white text-[10px] font-bold px-2.5 py-1 rounded-lg flex items-center gap-1 backdrop-blur-xs transition-colors"
                    >
                      <Maximize2 className="w-3 h-3" />
                      Grand format
                    </button>}
                </div>
                {allImages.length > 1 && (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {allImages.map((img, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setSelectedImageIndex(idx)}
                          className={`w-14 h-14 rounded-xl overflow-hidden border-2 shrink-0 transition-all cursor-pointer ${
                            selectedImageIndex === idx
                              ? 'border-emerald-700 ring-2 ring-emerald-700/20'
                              : 'border-slate-200 opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img src={img} alt="" className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                )}
              </div>

              {/* Technical Description */}
              <div>
                <h4 className="text-xs font-bold text-[#161618] uppercase tracking-wider mb-1.5">
                  Informations produit
                </h4>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed bg-slate-50/80 p-3.5 rounded-xl border border-slate-100">
                  {product.description || 'Aucune description technique renseignée.'}
                </p>
              </div>

              <div>
                <h4 className="text-xs font-bold text-[#161618] uppercase tracking-wider mb-1.5">
                  Mode de fonctionnement / d’utilisation
                </h4>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed whitespace-pre-line bg-slate-50/80 p-3.5 rounded-xl border border-slate-100">
                  {product.modeOfOperation || 'Mode d’utilisation à confirmer à partir de la notice du fabricant.'}
                </p>
              </div>

              {/* Technical Notice PDF if available */}
              {product.pdfNoticeUrl && (
                <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-100 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-5 h-5 text-emerald-800 shrink-0" />
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-slate-900 block truncate">
                        Fiche technique (PDF)
                      </span>
                      <span className="text-[11px] text-[#6a6a6b] truncate block">
                        {product.pdfNoticeName || 'Notice_medicale.pdf'}
                      </span>
                    </div>
                  </div>
                  <a
                    href={product.pdfNoticeUrl}
                    download={product.pdfNoticeName || 'Notice_medicale.pdf'}
                    target={product.pdfNoticeUrl.startsWith('data:') || product.pdfNoticeUrl.startsWith('blob:') ? undefined : '_blank'}
                    rel="noopener noreferrer"
                    className="py-1.5 px-3 rounded-lg bg-emerald-800 text-white text-xs font-bold shrink-0 hover:bg-emerald-900 transition-colors"
                  >
                    Télécharger / Ouvrir
                  </a>
                </div>
              )}

              {/* Conditionnements / Variants Selector */}
              <div>
                <label className="block text-xs font-bold text-[#161618] uppercase tracking-wider mb-2">
                  Conditionnement & Tarif :
                </label>
                <div className="space-y-1.5">
                  {product.variants.map((v, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setSelectedVariantIndex(i)}
                      className={`w-full p-3 rounded-xl flex items-center justify-between text-xs text-left transition-all cursor-pointer ${
                        selectedVariantIndex === i
                          ? 'bg-emerald-50 border-2 border-emerald-700 font-bold text-emerald-900'
                          : 'bg-white border border-slate-200 hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <span>{v.label}</span>
                      <div className="text-right">
                        {v.price > 0 ? (
                          <div className="flex items-center gap-1.5 justify-end">
                            {((v.discountPercentage && v.discountPercentage > 0) || (product.discountPercentage && product.discountPercentage > 0)) && (v.originalPrice || product.originalPrice) && (
                              <span className="text-[10px] text-slate-400 line-through">
                                {(v.originalPrice || product.originalPrice)!.toLocaleString('fr-FR')} F
                              </span>
                            )}
                            <span className="font-extrabold tabular-nums">
                              {v.price.toLocaleString('fr-FR')} FCFA
                            </span>
                          </div>
                        ) : (
                          <span className="font-extrabold text-amber-700">Sur devis</span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Volume Discount Schedule */}
              {!isQuote && volumeConfig.enabled && (
                <div className="p-3.5 bg-blue-50/70 border border-blue-100 rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs font-bold text-[#0d44e8]">
                    <span className="flex items-center gap-1.5">
                      <TrendingDown className="w-3.5 h-3.5" />
                      Tarifs dégressifs gros volume clinique :
                    </span>
                    <span className="text-[10px] text-blue-600 font-medium">Auto</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 text-center text-[11px]">
                    <div className={`p-1.5 rounded-lg transition-all ${quantity >= volumeConfig.tier1Qty && quantity < volumeConfig.tier2Qty ? 'bg-white shadow-xs border border-blue-300 font-bold text-[#0d44e8]' : 'bg-white/60 text-slate-600'}`}>
                      <div className="text-[10px] text-slate-500">{volumeConfig.tier1Qty}-{volumeConfig.tier2Qty - 1} unités</div>
                      <div className="font-extrabold text-emerald-600">-{volumeConfig.tier1Percent}%</div>
                    </div>
                    <div className={`p-1.5 rounded-lg transition-all ${quantity >= volumeConfig.tier2Qty && quantity < volumeConfig.tier3Qty ? 'bg-white shadow-xs border border-blue-300 font-bold text-[#0d44e8]' : 'bg-white/60 text-slate-600'}`}>
                      <div className="text-[10px] text-slate-500">{volumeConfig.tier2Qty}-{volumeConfig.tier3Qty - 1} unités</div>
                      <div className="font-extrabold text-emerald-600">-{volumeConfig.tier2Percent}%</div>
                    </div>
                    <div className={`p-1.5 rounded-lg transition-all ${quantity >= volumeConfig.tier3Qty ? 'bg-white shadow-xs border border-blue-300 font-bold text-[#0d44e8]' : 'bg-white/60 text-slate-600'}`}>
                      <div className="text-[10px] text-slate-500">{volumeConfig.tier3Qty}+ unités</div>
                      <div className="font-extrabold text-emerald-600">-{volumeConfig.tier3Percent}%</div>
                    </div>
                  </div>
                </div>
              )}

              {/* Quantity Stepper */}
              {(
                <div className="space-y-2">
                  <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200">
                    <span className="text-xs font-bold text-slate-700">Quantité désirée :</span>
                    <div className="flex items-center bg-white border border-slate-300 rounded-lg p-0.5">
                      <button
                        type="button"
                        onClick={decrementQty}
                        disabled={quantity <= 1}
                        className="w-8 h-8 flex items-center justify-center text-slate-700 hover:bg-slate-100 rounded disabled:opacity-30 cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-10 text-center font-bold text-xs tabular-nums text-slate-900">
                        {quantity}
                      </span>
                      <button
                        type="button"
                        onClick={incrementQty}
                        className="w-8 h-8 flex items-center justify-center text-slate-700 hover:bg-slate-100 rounded cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {!isQuote && (() => {
                    const calc = calculateItemVolumePrice(selectedVariant.price, quantity, false);
                    return calc.savings > 0 ? (
                      <p className="text-[11px] font-semibold text-emerald-600 flex items-center justify-end gap-1">
                        <TrendingDown className="w-3 h-3" />
                        Remise volume : -{calc.savings.toLocaleString('fr-FR')} FCFA ({calc.discountPercent}%)
                      </p>
                    ) : null;
                  })()}
                </div>
              )}
            </div>

            {/* Bottom Actions Bar (Fixed in Sheet) */}
            <div className="p-4 bg-white border-t border-slate-100 flex items-center gap-2.5 shrink-0">
              <a
                href={generateWhatsAppInquiryUrl()}
                target="_blank"
                rel="noopener noreferrer"
                className="w-12 h-12 rounded-xl border border-slate-200 hover:bg-slate-50 flex items-center justify-center text-emerald-700 shrink-0 transition-colors"
                title="Poser une question sur WhatsApp"
              >
                <MessageCircle className="w-5 h-5" />
              </a>

              <button
                type="button"
                onClick={handleModalAdd}
                className={`flex-1 h-12 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md ${
                  justAdded
                    ? 'bg-emerald-600 text-white'
                    : isQuote
                      ? 'bg-amber-600 hover:bg-amber-700 text-white active:scale-[0.98]'
                      : 'bg-[#0d44e8] hover:bg-[#0b3ac7] text-white active:scale-[0.98]'
                }`}
                style={{
                  boxShadow: justAdded
                    ? 'none'
                    : isQuote
                      ? 'rgba(180, 83, 9, 0.28) 0px 2px 6px -1px'
                      : 'rgba(4, 24, 85, 0.28) 0px 2px 6px -1px, rgba(66, 174, 247, 0.48) 0px 6px 14px 0px inset'
                }}
              >
                {justAdded ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>{isQuote ? 'Ajouté à la demande de devis !' : 'Ajouté au panier !'}</span>
                  </>
                ) : isQuote ? (
                  <>
                    <FileText className="w-4 h-4" />
                    <span>Demander un devis ({quantity} unité{quantity > 1 ? 's' : ''})</span>
                  </>
                ) : (
                  <>
                    <Plus className="w-4 h-4" />
                    <span>
                      Ajouter · {(() => {
                        const calc = calculateItemVolumePrice(selectedVariant.price, quantity, false);
                        return `${calc.totalWithDiscount.toLocaleString('fr-FR')} F`;
                      })()}
                    </span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {isImageExpanded && activePhoto && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Image agrandie : ${product.name}`}
          onClick={() => setIsImageExpanded(false)}
          className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/95 p-3 sm:p-8 animate-in fade-in duration-150"
        >
          <div className="absolute inset-x-0 top-0 flex items-center justify-between gap-3 p-3 sm:p-5 text-white">
            <p className="min-w-0 truncate text-sm font-semibold">{product.name}</p>
            <button
              type="button"
              onClick={() => setIsImageExpanded(false)}
              aria-label="Fermer l’image agrandie"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div
            onClick={(event) => event.stopPropagation()}
            className="h-[86vh] max-h-[86vh] w-[96vw] max-w-[96vw] select-none"
          >
            <ProductImage
              product={product}
              src={activePhoto}
              className="h-full w-full"
            />
          </div>
        </div>
      )}
    </>
  );
};
