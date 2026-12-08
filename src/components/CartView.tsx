import React, { useState, useEffect, useRef } from 'react';
import { 
  Trash2, 
  Plus, 
  Minus, 
  ShoppingBag, 
  ArrowRight, 
  Building2, 
  MapPin, 
  Truck, 
  FileText,
  AlertTriangle,
  HelpCircle,
  Clock,
  Compass,
  ShieldCheck,
  TrendingDown,
  CheckCircle2,
  Smartphone
} from 'lucide-react';
import { CartItem, Coordinates, CustomerInfo, Order, Product, User } from '../types';
import { ProductImage } from './ProductImage';
import { PhoneNumberInput } from './PhoneNumberInput';
import { FREE_DELIVERY_THRESHOLD_FCFA, getOrderRemainingBalance } from '../utils/orderFinance';
import { calculateCartVolumeSummary, calculateItemVolumePrice } from '../utils/volumeDiscount';
import { 
  getNeighborhoodById, 
  detectNeighborhoodFromAddress,
  extractDeliveryInstructions,
  computeDeliveryTimeWindow
} from '../data/librevilleZones';
import { buildGabonDeliveryAddress, isGrandLibrevilleLocality } from '../data/gabonLocations';
import { GabonLocationPicker } from './GabonLocationPicker';

interface CartViewProps {
  items: CartItem[];
  products?: Product[];
  currentUser?: User | null;
  clientOrders?: Order[];
  onOpenAuth?: () => void;
  onUpdateQuantity: (index: number, quantity: number) => void;
  onRemoveItem: (index: number) => void;
  onClearCart: () => void;
  onProceedToPreview: (customerInfo: CustomerInfo) => void;
  onContinueShopping: () => void;
  onOpenDraftsModal?: () => void;
  draftsCount?: number;
  initialCustomerInfo?: Partial<CustomerInfo>;
  workspaceSyncStatus?: 'loading' | 'syncing' | 'synced' | 'local';
}

export const CartView: React.FC<CartViewProps> = ({
  items,
  products = [],
  currentUser,
  clientOrders = [],
  onOpenAuth,
  onUpdateQuantity,
  onRemoveItem,
  onClearCart,
  onProceedToPreview,
  onContinueShopping,
  workspaceSyncStatus = 'local'
}) => {
  const [facilityName, setFacilityName] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Libreville');
  const [neighborhoodId, setNeighborhoodId] = useState('centre-ville');
  const [neighborhoodName, setNeighborhoodName] = useState('');
  const [customerOrderNumber, setCustomerOrderNumber] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('Centre-Ville, Libreville');
  const [addressDetails, setAddressDetails] = useState('');
  const [deliveryMode, setDeliveryMode] = useState<'livraison' | 'retrait'>('livraison');
  const [paymentMethod, setPaymentMethod] = useState<'especes' | 'airtel_money' | 'moov_money' | 'virement' | 'cheque' | 'en_compte'>('especes');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [deliveryCoordinates, setDeliveryCoordinates] = useState<Coordinates | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsMessage, setGpsMessage] = useState('');
  const [isLocatingGps, setIsLocatingGps] = useState(false);

  const formRef = useRef<HTMLFormElement | null>(null);
  const facilityInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (currentUser) {
      if (currentUser.facilityName) setFacilityName(currentUser.facilityName);
      if (currentUser.contactName) setContactName(currentUser.contactName);
      if (currentUser.companyPhone || currentUser.phone) setPhone(currentUser.companyPhone || currentUser.phone);
      const profileCity = currentUser.city || 'Libreville';
      setCity(profileCity);
      setCustomerOrderNumber('');
      setDeliveryCoordinates(null);
      setGpsMessage('Relevez le GPS à l’adresse de livraison pour associer un point exact à cette commande.');
      const detected = isGrandLibrevilleLocality(profileCity)
        ? (currentUser.neighborhoodId && getNeighborhoodById(currentUser.neighborhoodId))
          || detectNeighborhoodFromAddress(currentUser.deliveryAddress || '')
        : undefined;
      const instructions = currentUser.deliveryInstructions !== undefined
        ? currentUser.deliveryInstructions
        : extractDeliveryInstructions(currentUser.deliveryAddress || '', detected?.id);
      if (detected) {
        setNeighborhoodId(detected.id);
        setNeighborhoodName(detected.name);
        setAddressDetails(instructions);
        setDeliveryAddress(buildGabonDeliveryAddress(profileCity, detected.name, instructions, detected.id));
      } else if (currentUser.deliveryAddress) {
        setNeighborhoodId('');
        setNeighborhoodName(currentUser.neighborhoodName || '');
        setAddressDetails(instructions);
        setDeliveryAddress(buildGabonDeliveryAddress(profileCity, currentUser.neighborhoodName || '', instructions) || currentUser.deliveryAddress);
      } else {
        setNeighborhoodId('');
        setNeighborhoodName('');
        setAddressDetails('');
        setDeliveryAddress(buildGabonDeliveryAddress(profileCity, '', ''));
      }
    } else {
      setFacilityName('');
      setContactName('');
      setPhone('');
      setCity('Libreville');
      setNeighborhoodId('centre-ville');
      setNeighborhoodName('Centre-Ville');
      setCustomerOrderNumber('');
      setDeliveryAddress(buildGabonDeliveryAddress('Libreville', 'Centre-Ville'));
      setAddressDetails('');
      setNotes('');
      setDeliveryCoordinates(null);
      setGpsError(null);
      setGpsMessage('');
    }
  }, [currentUser]);

  const quoteItems = items.filter(it => it.isQuote);
  const volumeSummary = calculateCartVolumeSummary(items);
  const itemsSubtotal = volumeSummary.netTotal;

  const isGrandLibrevilleDelivery = isGrandLibrevilleLocality(city);
  const selectedNeighborhood = isGrandLibrevilleDelivery ? getNeighborhoodById(neighborhoodId) : undefined;
  const selectedNeighborhoodName = selectedNeighborhood?.name || neighborhoodName;
  const deliveryWindow = selectedNeighborhood ? computeDeliveryTimeWindow(selectedNeighborhood.id) : undefined;

  // Centre-Ville remains chargeable even when the order passes the other-zone threshold.
  const baseDeliveryFee = deliveryMode === 'retrait' ? 0 : (selectedNeighborhood?.baseDeliveryFee || 0);
  const hasThresholdFreeDelivery = Boolean(selectedNeighborhood && selectedNeighborhood.id !== 'centre-ville' && itemsSubtotal >= FREE_DELIVERY_THRESHOLD_FCFA);
  const deliveryFee = deliveryMode === 'retrait' || hasThresholdFreeDelivery ? 0 : baseDeliveryFee;
  const deliveryFeePending = deliveryMode === 'livraison' && !isGrandLibrevilleDelivery;
  const estimatedTotal = itemsSubtotal + deliveryFee;
  const hasAccountCreditLine = Boolean(
    currentUser?.role === 'client'
    && currentUser.accountStatus === 'actif'
    && Number(currentUser.creditLimit) > 0
  );
  const canUseAccountCredit = Boolean(
    hasAccountCreditLine
    && currentUser?.paymentTerms
    && currentUser.paymentTerms !== 'comptant'
    && currentUser.paymentTerms !== 'acompte_solde'
  );
  const minimumCreditOrderAmount = Math.max(0, Math.trunc(Number(currentUser?.minimumCreditOrderAmount ?? 50000) || 0));
  const currentOutstandingBalance = currentUser
    ? clientOrders.filter((order) => order.userId === currentUser.id && order.status !== 'Annulée')
      .reduce((sum, order) => sum + getOrderRemainingBalance(order), 0)
    : 0;
  const availableCredit = Math.max(0, Math.trunc(Number(currentUser?.creditLimit) || 0) - currentOutstandingBalance);

  const handleCityChange = (newCity: string) => {
    setCity(newCity);
    setNeighborhoodId('');
    setNeighborhoodName('');
    setAddressDetails('');
    setDeliveryCoordinates(null);
    setGpsError(null);
    setGpsMessage('Ville modifiée : choisissez le quartier et précisez l’adresse de livraison.');
    setDeliveryAddress(buildGabonDeliveryAddress(newCity, '', ''));
  };

  const handleNeighborhoodIdChange = (newId: string) => {
    if (!newId) {
      setNeighborhoodId('');
      if (isGrandLibrevilleLocality(city)) setNeighborhoodName('');
      return;
    }
    const found = getNeighborhoodById(newId);
    setNeighborhoodId(newId);
    setNeighborhoodName(found?.name || '');
    setDeliveryCoordinates(null);
    setGpsError(null);
    setGpsMessage('Quartier modifié : reprenez le GPS à l’adresse de livraison pour confirmer le point exact.');
    setDeliveryAddress(buildGabonDeliveryAddress(city, found?.name || '', addressDetails, newId || undefined));
  };

  const handleNeighborhoodNameChange = (newName: string) => {
    if (isGrandLibrevilleLocality(city) && !newName) {
      setNeighborhoodName('');
      return;
    }
    setNeighborhoodName(newName);
    setNeighborhoodId('');
    setDeliveryCoordinates(null);
    setGpsError(null);
    setGpsMessage('Quartier modifié : reprenez le GPS à l’adresse de livraison pour confirmer le point exact.');
    setDeliveryAddress(buildGabonDeliveryAddress(city, newName, addressDetails));
  };

  const handleAddressDetailsChange = (details: string) => {
    setAddressDetails(details);
    setDeliveryCoordinates(null);
    setGpsError(null);
    setGpsMessage('Adresse modifiée : reprenez le GPS à l’adresse de livraison pour confirmer le point exact.');
    setDeliveryAddress(buildGabonDeliveryAddress(city, selectedNeighborhoodName, details, selectedNeighborhood?.id));
  };

  const captureDeliveryGps = () => {
    setGpsError(null);
    if (!navigator.geolocation) {
      setGpsError('La localisation GPS n’est pas disponible dans ce navigateur.');
      return;
    }
    setIsLocatingGps(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setDeliveryCoordinates({
          lat: position.coords.latitude,
          lng: position.coords.longitude,
          accuracy: position.coords.accuracy,
          source: 'checkout',
        });
        setGpsMessage('Point relevé sur ce téléphone. Vérifiez que vous êtes bien à l’adresse de livraison.');
        setIsLocatingGps(false);
      },
      (geoError) => {
        setIsLocatingGps(false);
        setGpsError(geoError.code === geoError.PERMISSION_DENIED
          ? 'Autorisez la localisation du navigateur, puis réessayez.'
          : geoError.code === geoError.TIMEOUT
            ? 'Le GPS met trop de temps à répondre. Réessayez dehors ou vérifiez le réseau.'
            : 'Position GPS indisponible. Vous pouvez tout de même commander avec l’adresse écrite.');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 }
    );
  };

  const triggerOrderConfirmation = () => {
    setError(null);
    if (items.length === 0) {
      setError('Votre panier est vide.');
      return;
    }
    if (!currentUser && onOpenAuth) {
      onOpenAuth();
      return;
    }
    if (currentUser && currentUser.role !== 'client') {
      setError('La validation de commande est réservée aux comptes Établissements / Clients.');
      return;
    }
    if (paymentMethod === 'en_compte' && !canUseAccountCredit) {
      setError('Le paiement à terme n’est pas activé sur votre compte. Contactez Gloryday Pharma.');
      return;
    }
    if (paymentMethod === 'en_compte' && deliveryFeePending) {
      setError('Le tarif de livraison de cette ville doit être confirmé par Gloryday avant une demande de paiement à terme.');
      return;
    }
    if (paymentMethod === 'en_compte' && estimatedTotal < minimumCreditOrderAmount) {
      setError(`Le montant minimum pour payer à terme est de ${minimumCreditOrderAmount.toLocaleString('fr-FR')} FCFA. Il vous manque ${(minimumCreditOrderAmount - estimatedTotal).toLocaleString('fr-FR')} FCFA.`);
      return;
    }
    if (paymentMethod === 'en_compte' && quoteItems.length > 0) {
      setError('Les articles sur devis doivent être chiffrés avant de pouvoir payer à terme.');
      return;
    }
    if (!facilityName.trim() || !phone.trim()) {
      setError('Veuillez vérifier le nom de l\'établissement et le téléphone WhatsApp ci-dessous.');
      facilityInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      facilityInputRef.current?.focus();
      return;
    }
    if (deliveryMode === 'livraison' && (!city.trim() || !selectedNeighborhoodName.trim())) {
      setError('Choisissez la ville et le quartier de livraison avant de vérifier la proforma.');
      return;
    }

    const fullAddress = deliveryMode === 'retrait'
      ? 'Retrait sur place : Dépôt Central Gloryday Pharma, Zone Industrielle Oloumi, Libreville'
      : (deliveryAddress.trim() || buildGabonDeliveryAddress(city, selectedNeighborhoodName, addressDetails, selectedNeighborhood?.id));

    const customerInfo: CustomerInfo = {
      facilityName: facilityName.trim(),
      contactName: contactName.trim() || facilityName.trim(),
      phone: phone.trim(),
      secondaryPhone: currentUser?.secondaryPhone,
      customerOrderNumber: customerOrderNumber.trim().slice(0, 100) || undefined,
      city: city.trim() || undefined,
      deliveryAddress: fullAddress,
      coordinates: deliveryMode === 'livraison' ? deliveryCoordinates || undefined : undefined,
      neighborhoodId: selectedNeighborhood?.id,
      neighborhoodName: selectedNeighborhoodName || undefined,
      notes: notes.trim() || undefined,
      deliveryMode,
      paymentMethod,
      deliveryFee,
      deliveryFeePending
    };

    onProceedToPreview(customerInfo);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    triggerOrderConfirmation();
  };

  if (items.length === 0) {
    return (
      <div className="max-w-xl mx-auto py-16 px-4 text-center">
        <div className="w-16 h-16 rounded-2xl bg-slate-100 flex items-center justify-center mx-auto mb-4 text-slate-400">
          <ShoppingBag className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold text-slate-900 mb-2">Votre panier est vide</h2>
        <p className="text-xs text-slate-500 mb-6 max-w-sm mx-auto">
          Sélectionnez les consommables ou packs dont votre structure médicale a besoin.
        </p>
        <button
          type="button"
          onClick={onContinueShopping}
          className="px-6 py-3 rounded-[14px] bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-xs shadow-md transition-all cursor-pointer"
          style={{
            boxShadow: 'rgba(20, 83, 45, 0.22) 0px 2px 6px -1px, rgba(22, 101, 52, 0.16) 0px 3px 10px 0px inset'
          }}
        >
          Parcourir le catalogue
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto pb-36 lg:pb-24 px-2 sm:px-0">
      {/* Header with Immediate Top CTA so the user never has to scroll */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200 mb-5">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-[#161618] tracking-tight">
            Mon panier & demande de proforma
          </h1>
          <p className="text-xs text-[#6a6a6b] mt-0.5">
            {items.length} ligne(s) · Total estimé : <strong className="text-slate-900">{estimatedTotal.toLocaleString('fr-FR')} FCFA</strong> (sans TVA)
          </p>
          <p className={`mt-1 text-[10px] font-semibold ${workspaceSyncStatus === 'synced' ? 'text-emerald-700' : workspaceSyncStatus === 'local' ? 'text-amber-700' : 'text-slate-500'}`} aria-live="polite">
            {workspaceSyncStatus === 'synced'
              ? 'Panier et brouillons synchronisés avec votre compte.'
              : workspaceSyncStatus === 'loading'
                ? 'Récupération de votre panier et de vos brouillons…'
                : workspaceSyncStatus === 'syncing'
                  ? 'Synchronisation en cours…'
                  : currentUser?.role === 'client'
                    ? 'Mode local : vos données restent sur cet appareil jusqu’au retour de la connexion.'
                    : 'Connectez-vous pour retrouver votre panier et vos brouillons sur vos autres appareils.'}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onClearCart}
            className="px-3 py-2 rounded-xl border border-rose-200 text-xs text-rose-600 hover:bg-rose-50 font-bold flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Vider
          </button>
          <button
            type="button"
            onClick={triggerOrderConfirmation}
            className="px-4 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Confirmer la demande de proforma</span>
          </button>
        </div>
      </div>

      {/* Session / Account Attribution Notice */}
      <div className={`p-3 rounded-xl mb-4 text-xs flex items-center justify-between border ${
        currentUser
          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
          : 'bg-amber-50 border-amber-200 text-amber-950'
      }`}>
        <div className="flex items-center gap-2.5">
          <Building2 className={`w-4 h-4 shrink-0 ${currentUser ? 'text-emerald-800' : 'text-amber-700'}`} />
          <div>
            <span className="font-bold">
              {currentUser
                ? `Panier attribué à : ${currentUser.facilityName}`
                : 'Connexion requise pour enregistrer et générer la proforma PDF'}
            </span>
            <p className="text-[11px] text-slate-600 mt-0.5">
              {currentUser
                ? `Compte actif (${currentUser.phone}) · Vos coordonnées sont pré-remplies automatiquement.`
                : 'Connectez-vous ou créez votre compte établissement en 30 secondes. Votre panier actuel est conservé.'}
            </p>
          </div>
        </div>
        {!currentUser && onOpenAuth && (
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-3 py-1.5 rounded-xl bg-emerald-800 text-white font-bold text-xs hover:bg-emerald-900 transition-colors shrink-0 cursor-pointer shadow-xs ml-2"
          >
            Se connecter / S'inscrire
          </button>
        )}
      </div>

      {error && (
        <div className="mb-5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Cart Items */}
        <div className="lg:col-span-7 space-y-3">
          <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden shadow-2xs">
            {items.map((item, index) => {
              const calc = calculateItemVolumePrice(item.price, item.quantity, item.isQuote);
              const product = products.find(candidate => candidate.id === item.productId || candidate.variants.some(variant => variant.inventoryProductId === item.productId));
              return (
                <div key={`${item.productId}-${item.variant}-${index}`} className="grid grid-cols-[44px_minmax(0,1fr)] items-start gap-3 p-3.5 sm:grid-cols-[52px_minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:p-4">
                  <ProductImage
                    product={product || { id: item.productId, name: item.productName, category: item.category, variants: [], status: 'rupture' }}
                    src={product?.thumbnailUrl || product?.image}
                    className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-slate-50 sm:h-13 sm:w-13"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] text-[#6a6a6b] font-medium truncate">
                        {item.category}
                      </span>
                      {calc.discountPercent > 0 && (
                        <span className="text-[9px] font-extrabold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                          Remise -{calc.discountPercent}%
                        </span>
                      )}
                    </div>
                    <h4 className="mt-0.5 text-xs font-bold leading-snug text-slate-900 sm:text-sm">{item.productName}</h4>
                    {item.productReference && <p className="mt-0.5 text-[10px] font-medium text-slate-500">Réf. {item.productReference}</p>}
                    <div className="mt-1.5 inline-flex max-w-full flex-wrap items-center gap-x-1.5 gap-y-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] leading-snug text-slate-700">
                      <span className="font-semibold uppercase tracking-wide text-slate-500">Conditionnement</span>
                      <span className="font-bold text-slate-900">{item.variant || 'Standard'}</span>
                    </div>
                    {item.availabilityToConfirm && (
                      <p className="mt-1 inline-flex items-start gap-1 rounded-lg bg-amber-50 px-2 py-1 text-[10px] font-semibold leading-snug text-amber-900">
                        <span aria-hidden="true">!</span>
                        {item.otherPackagingAvailable ? 'Un autre conditionnement est en stock; l’équipe confirmera le format demandé. Votre demande reste possible.' : 'Disponibilité à confirmer; votre demande reste possible.'}
                      </p>
                    )}
                    <div className="mt-1 text-xs">
                      {item.isQuote ? (
                        <span className="text-[11px] font-bold text-amber-700">Tarif sur devis</span>
                      ) : (
                        <span className="text-slate-600 font-medium">
                          {calc.discountedUnitPrice.toLocaleString('fr-FR')} FCFA l'unité
                          {calc.discountPercent > 0 && (
                            <span className="text-[10px] text-slate-400 line-through ml-1.5">
                              {item.price.toLocaleString('fr-FR')} F
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Stepper and line total */}
                  <div className="col-span-2 flex min-w-0 items-center justify-between gap-3 border-t border-slate-100 pt-2.5 sm:col-span-1 sm:flex-col sm:items-end sm:justify-center sm:border-0 sm:pt-0">
                    <span className="text-[10px] font-medium text-slate-500 sm:hidden">Quantité et montant</span>
                    <div className="flex items-center border border-slate-200 rounded-lg bg-slate-50 p-0.5">
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(index, item.quantity - 1)}
                        className="w-7 h-7 flex items-center justify-center text-slate-600 hover:text-slate-900 rounded cursor-pointer"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="w-8 text-center font-bold text-xs tabular-nums text-slate-900">
                        {item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateQuantity(index, item.quantity + 1)}
                        className="w-7 h-7 flex items-center justify-center text-slate-600 hover:text-slate-900 rounded cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-2">
                      {!item.isQuote ? (
                        <span className="font-bold text-xs sm:text-sm text-slate-900 tabular-nums">
                          {calc.totalWithDiscount.toLocaleString('fr-FR')} FCFA
                        </span>
                      ) : (
                        <span className="text-[11px] font-bold text-amber-700">À chiffrer</span>
                      )}
                      <button
                        type="button"
                        onClick={() => onRemoveItem(index)}
                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                        title="Retirer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {quoteItems.length > 0 && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs leading-relaxed flex items-start gap-2">
              <HelpCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Articles sur devis :</strong> Votre proforma indicative sera générée immédiatement et transmise à notre équipe commerciale pour confirmation.
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={onContinueShopping}
            className="text-xs text-emerald-800 font-bold hover:underline flex items-center gap-1 cursor-pointer pt-1"
          >
            ← Ajouter d'autres articles
          </button>
        </div>

        {/* Right Column: Sticky Summary + Compact Confirmation Form */}
        <div className="lg:col-span-5 lg:sticky lg:top-20">
          <form ref={formRef} onSubmit={handleSubmit} className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 space-y-4 shadow-sm">
            {/* TOP CONFIRMATION SUMMARY CARD (No scrolling required to see total & confirm button) */}
            <div className="p-3.5 rounded-2xl bg-slate-900 text-white space-y-2.5">
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>Sous-total articles</span>
                <span className="font-bold tabular-nums text-white">{volumeSummary.grossTotal.toLocaleString('fr-FR')} FCFA</span>
              </div>
              {volumeSummary.totalSavings > 0 && (
                <div className="flex items-center justify-between text-xs text-emerald-400 font-bold">
                  <span className="flex items-center gap-1">
                    <TrendingDown className="w-3.5 h-3.5" />
                    Remise sur volume appliquée
                  </span>
                  <span>-{volumeSummary.totalSavings.toLocaleString('fr-FR')} FCFA</span>
                </div>
              )}
              <div className="flex items-center justify-between text-[11px] text-slate-300">
                <span>
                  {deliveryMode === 'livraison'
                    ? `Livraison (${[selectedNeighborhoodName, city].filter(Boolean).join(', ') || 'à préciser'})`
                    : 'Retrait Dépôt Oloumi'}
                </span>
                <span className="font-semibold text-emerald-300">
                  {deliveryMode === 'retrait'
                    ? 'Sans frais'
                    : deliveryFeePending
                      ? 'Tarif à confirmer'
                      : !selectedNeighborhood
                        ? 'À calculer'
                        : hasThresholdFreeDelivery
                          ? 'Offerte'
                          : `${deliveryFee.toLocaleString('fr-FR')} FCFA`}
                </span>
              </div>

              {deliveryFeePending && deliveryMode === 'livraison' && (
                <p className="text-[10px] leading-relaxed text-amber-200">
                  Le total affiché est provisoire : l’équipe confirmera les frais et le délai de livraison avant validation de la proforma.
                </p>
              )}
              <div className="border-t border-slate-700 pt-2 flex items-baseline justify-between">
                <span className="font-bold text-xs text-slate-200">Total net estimé (Sans TVA)</span>
                <div className="text-right">
                  <span className="text-xl font-black text-white tabular-nums">
                    {estimatedTotal.toLocaleString('fr-FR')}
                  </span>
                  <span className="text-xs font-bold text-slate-300 ml-1">FCFA</span>
                </div>
              </div>

              <button
                type="submit"
                className="w-full h-11 rounded-xl bg-emerald-800 hover:bg-emerald-900 active:scale-[0.98] text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer mt-1"
              >
                <span>Vérifier & confirmer la demande de proforma</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <h3 className="font-bold text-xs uppercase tracking-wider text-slate-500 flex items-center gap-2 pt-1">
              <FileText className="w-3.5 h-3.5 text-emerald-800" />
              Coordonnées de l'établissement
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Nom de l'établissement *
                </label>
                <input
                  ref={facilityInputRef}
                  type="text"
                  required
                  placeholder="Clinique, Pharmacie, Hôpital..."
                  value={facilityName}
                  onChange={(e) => setFacilityName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Responsable / Contact
                </label>
                <input
                  type="text"
                  placeholder="Dr. / Approvisionnement"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-700"
                />
              </div>

              <div>
                <label htmlFor="checkout-phone" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Téléphone WhatsApp *
                </label>
                <PhoneNumberInput id="checkout-phone" required value={phone} onChange={setPhone} placeholder="77 00 30 04" className="text-xs" />
                {currentUser?.secondaryPhone && <p className="mt-1 text-[10px] text-slate-500">Deuxième numéro enregistré : {currentUser.secondaryPhone}</p>}
              </div>
            </div>

            <div>
              <label htmlFor="checkout-customer-order-number" className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                N° de commande du client (NB commande client)
              </label>
              <input
                id="checkout-customer-order-number"
                type="text"
                maxLength={100}
                placeholder="Votre référence interne, si vous en avez une"
                value={customerOrderNumber}
                onChange={(event) => setCustomerOrderNumber(event.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-700"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                Mode de réception
              </label>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setDeliveryMode('livraison')}
                  className={`p-2 rounded-xl border font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    deliveryMode === 'livraison'
                      ? 'bg-[#0f0f12] text-white border-[#0f0f12]'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <Truck className="w-3.5 h-3.5" />
                  Livraison sur site
                </button>
                <button
                  type="button"
                  onClick={() => setDeliveryMode('retrait')}
                  className={`p-2 rounded-xl border font-semibold flex items-center justify-center gap-1.5 cursor-pointer ${
                    deliveryMode === 'retrait'
                      ? 'bg-[#0f0f12] text-white border-[#0f0f12]'
                      : 'border-slate-200 text-slate-600'
                  }`}
                >
                  <Building2 className="w-3.5 h-3.5" />
                  Retrait au dépôt
                </button>
              </div>
            </div>

            {deliveryMode === 'livraison' ? (
              <div className="space-y-2.5 p-3 rounded-2xl bg-slate-50/80 border border-slate-200">
                <div>
                  <label className="text-[11px] font-bold text-slate-800 uppercase flex items-center gap-1 mb-1">
                    <MapPin className="w-3.5 h-3.5 text-emerald-800" />
                    <span>Ville et quartier de livraison *</span>
                  </label>
                  <GabonLocationPicker
                    idPrefix="checkout"
                    city={city}
                    neighborhoodName={neighborhoodName}
                    neighborhoodId={neighborhoodId}
                    onCityChange={handleCityChange}
                    onNeighborhoodNameChange={handleNeighborhoodNameChange}
                    onNeighborhoodIdChange={handleNeighborhoodIdChange}
                    compact
                  />
                </div>

                {selectedNeighborhood && (
                  <div className="p-2.5 rounded-xl bg-emerald-50/90 border border-emerald-200 flex items-center justify-between text-xs text-emerald-950">
                    <span className="font-bold flex items-center gap-1.5 text-emerald-800">
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      <span>Arrivée estimée : <strong>{deliveryWindow?.timeWindow || 'à confirmer'}</strong></span>
                    </span>
                    <span className="text-[10px] font-bold text-emerald-800">
                      {hasThresholdFreeDelivery ? 'Livraison offerte dès 30 000 FCFA' : `${baseDeliveryFee.toLocaleString('fr-FR')} F`}
                    </span>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                    Précision d'adresse & Repère médical *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ex: Face Clinique Chambrier, 1er étage..."
                    value={addressDetails}
                    onChange={(e) => handleAddressDetailsChange(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white focus:ring-2 focus:ring-emerald-700"
                  />
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-[11px] text-slate-600">
                    {deliveryCoordinates
                      ? `✓ Point GPS relevé (${deliveryCoordinates.lat.toFixed(4)}, ${deliveryCoordinates.lng.toFixed(4)})`
                      : 'Point GPS optionnel pour le livreur'}
                  </span>
                  <button
                    type="button"
                    onClick={captureDeliveryGps}
                    disabled={isLocatingGps}
                    className="px-2.5 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-800 font-bold text-[11px] hover:bg-emerald-50 cursor-pointer shrink-0"
                  >
                    {isLocatingGps ? 'Recherche GPS…' : deliveryCoordinates ? 'Actualiser GPS' : '📍 Relever GPS'}
                  </button>
                </div>
                {gpsError && <p role="alert" className="text-[10px] font-semibold text-rose-700">{gpsError}</p>}
              </div>
            ) : (
              <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900">
                <div className="font-bold flex items-center gap-1.5 text-amber-950">
                  <Building2 className="w-4 h-4 text-amber-700" />
                  <span>Retrait Dépôt Central Oloumi (20-30 min · Sans frais)</span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Mode de règlement souhaité
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e: any) => setPaymentMethod(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium bg-white"
                >
                  <option value="especes">Espèces à la livraison</option>
                  <option value="airtel_money">Airtel Money (+241 77 003 004)</option>
                  <option value="moov_money">Moov Money (+241 66 240 399)</option>
                  <option value="virement">Virement bancaire</option>
                  <option value="cheque">Chèque</option>
                  {canUseAccountCredit && (
                    <option value="en_compte" disabled={estimatedTotal < minimumCreditOrderAmount || quoteItems.length > 0}>
                      Paiement à terme · plafond {Number(currentUser?.creditLimit || 0).toLocaleString('fr-FR')} FCFA
                    </option>
                  )}
                </select>
                <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                  Ce choix indique au service le règlement prévu ; il ne confirme pas le paiement. Gloryday vérifie chaque encaissement et décide de l’autorisation ainsi que de l’échéance du paiement à terme selon les conditions validées du compte.
                </p>
                {hasAccountCreditLine && currentUser?.paymentTerms === 'acompte_solde' && (
                  <p className="mt-1 text-[10px] font-medium text-emerald-800">
                    Votre compte exige un acompte. Sélectionnez un mode de règlement direct pour enregistrer la commande, puis l’équipe suivra le solde.
                  </p>
                )}
                {canUseAccountCredit && estimatedTotal < minimumCreditOrderAmount && (
                  <p className="mt-1 text-[10px] font-medium text-amber-700">
                    Il vous manque {(minimumCreditOrderAmount - estimatedTotal).toLocaleString('fr-FR')} FCFA pour atteindre le seuil fixé par Gloryday Pharma.
                  </p>
                )}
                {canUseAccountCredit && paymentMethod === 'en_compte' && estimatedTotal > availableCredit && (
                  <p className="mt-1 text-[10px] font-medium text-rose-700">
                    Le solde affiché dépasse le plafond disponible estimé ({availableCredit.toLocaleString('fr-FR')} FCFA). Le serveur revérifiera l’encours actuel à la validation.
                  </p>
                )}
                {canUseAccountCredit && paymentMethod === 'en_compte' && estimatedTotal <= availableCredit && estimatedTotal >= minimumCreditOrderAmount && quoteItems.length === 0 && (
                  <p className="mt-1 text-[10px] font-medium text-emerald-800">
                    Échéance prévue selon vos conditions de compte. Le plafond est revérifié à la validation et le solde sera visible dans votre espace client.
                  </p>
                )}
                {paymentMethod === 'en_compte' && quoteItems.length > 0 && (
                  <p className="mt-1 text-[10px] font-medium text-rose-700">
                    Les commandes avec des articles sur devis ne peuvent pas être payées à terme avant validation du devis.
                  </p>
                )}
                {paymentMethod === 'airtel_money' && (
                  <div className="mt-1.5 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-[10px] leading-relaxed text-rose-900">
                    <p>Sur un téléphone Airtel, ouvrez le menu <strong>*150#</strong>, choisissez le transfert vers un numéro, saisissez le numéro Gloryday indiqué et le montant de la proforma. Vérifiez le bénéficiaire avant de confirmer. Le paiement sera contrôlé par Gloryday.</p>
                    <a href={`tel:${encodeURIComponent('*150#')}`} className="mt-2 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-rose-700 px-3 font-bold text-white hover:bg-rose-800">
                      <Smartphone className="h-4 w-4" /> Ouvrir Airtel Money (*150#)
                    </a>
                  </div>
                )}
                {paymentMethod === 'moov_money' && (
                  <div className="mt-1.5 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-[10px] leading-relaxed text-emerald-950">
                    <p>Sur un téléphone Moov, ouvrez le menu <strong>*555#</strong>, choisissez le transfert vers un numéro, saisissez le numéro Gloryday indiqué et le montant de la proforma. Vérifiez le bénéficiaire avant de confirmer. Le paiement sera contrôlé par Gloryday.</p>
                    <a href={`tel:${encodeURIComponent('*555#')}`} className="mt-2 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-emerald-800 px-3 font-bold text-white hover:bg-emerald-900">
                      <Smartphone className="h-4 w-4" /> Ouvrir Moov Money (*555#)
                    </a>
                  </div>
                )}
                {paymentMethod === 'virement' && (
                  <p className="mt-1.5 rounded-lg bg-amber-50 p-2 text-[10px] leading-relaxed text-amber-900">
                    Les coordonnées bancaires sont communiquées par l’équipe commerciale. Indiquez la référence de la commande dans le libellé du virement et transmettez le justificatif ; la commande ne sera marquée payée qu’après vérification.
                  </p>
                )}
                {paymentMethod === 'cheque' && (
                  <p className="mt-1.5 rounded-lg bg-amber-50 p-2 text-[10px] leading-relaxed text-amber-900">
                    Remettez le chèque à l’équipe Gloryday Pharma lors du retrait ou de la livraison. Le règlement sera confirmé après contrôle et encaissement ; la commande enregistrée n’est pas une facture.
                  </p>
                )}
                {paymentMethod === 'especes' && (
                  <p className="mt-1.5 rounded-lg bg-slate-50 p-2 text-[10px] leading-relaxed text-slate-700">
                    Le règlement en espèces est remis à la réception de la commande. Le paiement sera confirmé par l’équipe après encaissement.
                  </p>
                )}
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase mb-1">
                  Remarques (facultatif)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Urgent avant 12h"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full h-12 rounded-[14px] bg-emerald-800 hover:bg-emerald-900 active:scale-[0.98] text-white font-bold text-xs sm:text-sm flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
              style={{
                boxShadow: 'rgba(20, 83, 45, 0.22) 0px 2px 6px -1px, rgba(22, 101, 52, 0.16) 0px 3px 10px 0px inset'
              }}
            >
              <span>Vérifier la proforma</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        </div>
      </div>

      {/* MOBILE FIXED BOTTOM CONFIRMATION BAR (Always visible without scrolling) */}
      <div
        className="fixed left-0 right-0 z-30 md:hidden bg-white/95 backdrop-blur-md border-t border-slate-200 px-3.5 py-2.5 shadow-[0_-4px_20px_rgba(0,0,0,0.08)]"
        style={{ bottom: 'calc(4rem + env(safe-area-inset-bottom, 0px))' }}
      >
        <div className="max-w-xl mx-auto flex items-center justify-between gap-3">
          <div>
            <span className="text-[10px] font-bold uppercase text-slate-400 block leading-none">
              Total estimé ({items.length} réf.)
            </span>
            <span className="text-base font-black text-slate-900 tabular-nums">
              {estimatedTotal.toLocaleString('fr-FR')} <span className="text-xs font-bold text-slate-500">FCFA</span>
            </span>
          </div>
          <button
            type="button"
            onClick={triggerOrderConfirmation}
            className="px-4 py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 active:scale-95 text-white font-extrabold text-xs flex items-center gap-1.5 shadow-md cursor-pointer"
          >
            <span>Vérifier la proforma</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
