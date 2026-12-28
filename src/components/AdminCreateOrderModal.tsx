import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileText, LoaderCircle, MessageCircle, PackagePlus, Plus, Search, Trash2, X } from 'lucide-react';
import type { CartItem, InvoiceRecord, Order, Product } from '../types';
import { api } from '../api';
import { GabonLocationPicker } from './GabonLocationPicker';
import { downloadInvoiceProjectPdf } from '../utils/pdfGenerator';
import { calculateInvoiceTaxAmounts } from '../utils/invoiceTax';
import { groupInventoryPackagingProducts } from '../utils/catalogPackaging';
import { normalizeText } from '../utils/search';
import { ProductImage } from './ProductImage';
import { buildGabonDeliveryAddress, isGrandLibrevilleLocality } from '../data/gabonLocations';
import { detectNeighborhoodFromAddress, extractDeliveryInstructions, getNeighborhoodById } from '../data/librevilleZones';
import { getFacilityDisplayName, getFacilitySearchText } from '../utils/facilityDisplay';

interface AdminCreateOrderModalProps {
  clients: any[];
  products: Product[];
  canManageInvoices: boolean;
  canOfferDiscount: boolean;
  initialDocumentChoice?: DocumentChoice;
  onClose: () => void;
  onOrderCreated: (order: Order) => void;
  onViewOrderPdf?: (order: Order) => void;
}

type DraftLine = CartItem & { key: string };
type DocumentChoice = 'bon' | 'facture';

const createIdempotencyKey = () => {
  const value = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  return `staff-${value}`.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 120);
};

const todayInLibreville = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const formatMoney = (amount: number) => `${Math.max(0, Math.round(amount)).toLocaleString('fr-FR')} FCFA`;

const normalizeLocationPart = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('fr');

const getSavedClientLocation = (client: any) => {
  const address = String(client?.deliveryAddress || '').trim();
  const city = String(client?.city || '').trim();
  const directNeighborhoodId = String(client?.neighborhoodId || '').trim();
  const neighborhood = getNeighborhoodById(directNeighborhoodId) || detectNeighborhoodFromAddress(address);
  const neighborhoodId = isGrandLibrevilleLocality(city) ? neighborhood?.id || '' : '';
  const savedNeighborhoodName = String(client?.neighborhoodName || '').trim();
  const addressParts = address.split(/[·,;|]+/).map((part: string) => part.trim()).filter(Boolean);
  const inferredNeighborhoodName = addressParts.find((part: string) => {
    const normalized = normalizeLocationPart(part);
    return normalized !== normalizeLocationPart(city)
      && normalized !== 'gabon'
      && !/^rep[eè]re\s*:/i.test(part)
      && !/^zone\s*\d+/i.test(part)
      && !/^\d+\s*(?:er|e|ème)\s+arrondissement/i.test(part);
  }) || '';
  const neighborhoodName = isGrandLibrevilleLocality(city)
    ? savedNeighborhoodName || neighborhood?.name || ''
    : savedNeighborhoodName || inferredNeighborhoodName;
  const savedInstructions = String(client?.deliveryInstructions || '').trim();
  const repereMatch = address.match(/rep[eè]re\s*:\s*([\s\S]*)$/i);
  const parsedInstructions = neighborhoodId
    ? extractDeliveryInstructions(address, neighborhoodId)
    : repereMatch?.[1].replace(/\s*[·,;|]\s*gabon\s*$/i, '').trim()
      || addressParts.filter((part: string) => {
        const normalized = normalizeLocationPart(part);
        return normalized !== normalizeLocationPart(city)
          && normalized !== normalizeLocationPart(neighborhoodName)
          && normalized !== 'gabon'
          && !/^zone\s*\d+/i.test(part)
          && !/^\d+\s*(?:er|e|ème)\s+arrondissement/i.test(part);
      }).join(', ');

  return {
    city,
    neighborhoodId,
    neighborhoodName,
    deliveryInstructions: Array.from(new Set([parsedInstructions, savedInstructions].filter(Boolean))).join(' · '),
  };
};

export const AdminCreateOrderModal: React.FC<AdminCreateOrderModalProps> = ({
  clients,
  products,
  canManageInvoices,
  canOfferDiscount,
  initialDocumentChoice = 'bon',
  onClose,
  onOrderCreated,
  onViewOrderPdf,
}) => {
  const eligibleClients = useMemo(() => clients
    .filter(client => client?.id && (client.hasAccount !== false || client.hasDirectoryRecord === true))
    .sort((a, b) => String(a.facilityName || '').localeCompare(String(b.facilityName || ''), 'fr')),
  [clients]);
  const orderProducts = useMemo(() => groupInventoryPackagingProducts(products), [products]);
  const [clientId, setClientId] = useState('');
  const [clientSearch, setClientSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [selectedProductId, setSelectedProductId] = useState('');
  const [selectedVariant, setSelectedVariant] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [deliveryMode, setDeliveryMode] = useState<'livraison' | 'retrait'>('livraison');
  const [city, setCity] = useState('');
  const [neighborhoodId, setNeighborhoodId] = useState('');
  const [neighborhoodName, setNeighborhoodName] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<'especes' | 'airtel_money' | 'moov_money' | 'virement' | 'cheque'>('virement');
  const [documentChoice, setDocumentChoice] = useState<DocumentChoice>(initialDocumentChoice);
  const [applyCssToDocument, setApplyCssToDocument] = useState(false);
  const [includeStampOnInvoice, setIncludeStampOnInvoice] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [addedLineMessage, setAddedLineMessage] = useState('');
  const [successOrder, setSuccessOrder] = useState<Order | null>(null);
  const [successInvoice, setSuccessInvoice] = useState<InvoiceRecord | null>(null);
  const requestKey = useRef(createIdempotencyKey());

  const client = eligibleClients.find(candidate => candidate.id === clientId);
  const product = orderProducts.find(candidate => candidate.id === selectedProductId);
  const variant = product?.variants?.find(candidate => (candidate.inventoryProductId || candidate.label) === selectedVariant);
  const matchingClients = eligibleClients.filter(candidate =>
    [getFacilitySearchText(candidate), candidate.contactName, candidate.phone, candidate.companyPhone, candidate.loginPhone, candidate.secondaryPhone]
      .some(value => String(value || '').toLocaleLowerCase('fr').includes(clientSearch.trim().toLocaleLowerCase('fr'))));
  const productQuery = productSearch.trim();
  const normalizedProductQuery = normalizeText(productQuery);
  const indexedOrderProducts = useMemo(() => orderProducts.map(candidate => ({
    candidate,
    searchText: normalizeText([
      candidate.name,
      candidate.category,
      candidate.reference || '',
      candidate.id,
      ...candidate.variants.flatMap(item => [item.label, item.inventoryProductName || '', item.inventoryProductReference || '']),
    ].join(' ')),
  })), [orderProducts]);
  const matchingProducts = useMemo(() => {
    if (normalizedProductQuery.length < 2) return [];
    const queryParts = normalizedProductQuery.split(/\s+/).filter(Boolean);
    return indexedOrderProducts
      .map(row => ({
        candidate: row.candidate,
        score: queryParts.every(part => row.searchText.includes(part))
          ? (row.searchText.startsWith(normalizedProductQuery) ? 2 : 1)
          : 0,
      }))
      .filter(result => result.score > 0)
      .sort((left, right) => right.score - left.score || left.candidate.name.localeCompare(right.candidate.name, 'fr'))
      .map(result => result.candidate);
  }, [indexedOrderProducts, normalizedProductQuery]);
  const previewSubtotal = lines.reduce((sum, line) => sum + (line.isQuote ? 0 : (Number(line.price) || 0) * line.quantity), 0);
  const previewCommercialDiscount = lines.reduce((sum, line) => sum + (line.isQuote ? 0 : Math.round((Number(line.price) || 0) * line.quantity * (Number(line.discountPercent) || 0) / 100)), 0);
  const hasUnknownPrice = lines.some(line => line.isQuote || line.price <= 0);
  const hasSavedAddress = Boolean(client?.deliveryAddress || client?.deliveryInstructions);
  const selectedClientPhone = String(client?.phone || '').replace(/\D/g, '');
  const whatsappMessage = successOrder
    ? `Bonjour ${successOrder.customer.contactName || ''}, votre commande ${successOrder.reference} auprès de Gloryday Pharma a été enregistrée. Le document PDF est prêt à être joint à ce message.`
    : '';
  const whatsappUrl = selectedClientPhone && whatsappMessage
    ? `https://wa.me/${selectedClientPhone}?text=${encodeURIComponent(whatsappMessage)}`
    : '';

  const selectClient = (nextClientId: string) => {
    const selected = eligibleClients.find(candidate => candidate.id === nextClientId);
    const location = getSavedClientLocation(selected);
    setClientId(nextClientId);
    setCity(location.city);
    setNeighborhoodId(location.neighborhoodId);
    setNeighborhoodName(location.neighborhoodName);
    setDeliveryAddress(location.deliveryInstructions);
  };

  const addLine = () => {
    const requestedQuantity = Number(quantity);
    if (!product || !variant || !Number.isSafeInteger(requestedQuantity) || requestedQuantity < 1 || requestedQuantity > 10000) {
      setError('Saisissez une quantité entière comprise entre 1 et 10 000.');
      return;
    }
    const nextLine: DraftLine = {
      key: `${variant.inventoryProductId || product.id}:${variant.label}`,
      productId: variant.inventoryProductId || product.id,
      productReference: variant.inventoryProductReference || product.reference,
      productName: product.name,
      category: product.category,
      variant: variant.label,
      price: Number(variant.price) || 0,
      quantity: requestedQuantity,
      discountPercent: 0,
      isQuote: Number(variant.price) <= 0 || Boolean(product.isQuote && product.variants.length === 1),
    };
    setLines(previous => {
      const existing = previous.findIndex(line => line.key === nextLine.key);
      if (existing < 0) return [...previous, nextLine];
      return previous.map((line, index) => index === existing ? { ...line, quantity: line.quantity + requestedQuantity } : line);
    });
    setProductSearch('');
    setProductPickerOpen(false);
    setSelectedProductId('');
    setSelectedVariant('');
    setQuantity('1');
    setAddedLineMessage(`${product.name} · ${variant.label} ajouté à la commande.`);
  };

  const createInvoice = async (order: Order, applyCss: boolean) => {
    const taxAmounts = calculateInvoiceTaxAmounts(order.estimatedTotal, applyCss);
    const invoice: InvoiceRecord = {
      id: `DOC-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      orderId: order.id,
      orderReference: order.reference,
      type: 'facture',
      number: '',
      issueDate: todayInLibreville(),
      clientFacilityName: order.customer.invoiceName || order.customer.facilityName,
      tvaRate: taxAmounts.tvaRate,
      tvaAmount: taxAmounts.tvaAmount,
      cssRate: taxAmounts.cssRate,
      cssAmount: taxAmounts.cssAmount,
      totalHT: taxAmounts.totalHT,
      totalTTC: taxAmounts.totalTTC,
      includeStamp: includeStampOnInvoice,
    };
    const saved = await api.updateOrderFinance(order.id, { invoices: [...(order.invoices || []), invoice] });
    const savedInvoice = saved.invoices?.find((record) => record.id === invoice.id) || invoice;
    onOrderCreated(saved);
    setSuccessOrder(saved);
    setSuccessInvoice(savedInvoice);
    try {
      await downloadInvoiceProjectPdf(saved, savedInvoice);
    } catch {
      setError('La facture est enregistrée, mais son téléchargement automatique a échoué. Utilisez le bouton de téléchargement ci-dessous.');
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!client || lines.length === 0 || saving) return;
    const hasValidNeighborhood = isGrandLibrevilleLocality(city)
      ? Boolean(neighborhoodId && getNeighborhoodById(neighborhoodId))
      : Boolean(city.trim() && neighborhoodName.trim());
    if (deliveryMode === 'livraison' && (!hasValidNeighborhood || (!deliveryAddress.trim() && !hasSavedAddress))) {
      setError(!hasValidNeighborhood
        ? 'Le quartier enregistré sur la fiche client est incomplet. Choisissez la ville et le quartier avant de continuer.'
        : 'Renseignez une adresse ou un repère de livraison pour ce client.');
      return;
    }
    if (documentChoice === 'facture' && !canManageInvoices) {
      setError('Votre compte n’a pas le droit de créer une facture. Demandez au Super Admin d’activer « Gérer factures & avoirs ».');
      return;
    }
    if (documentChoice === 'facture' && hasUnknownPrice) {
      setError('Une ligne est encore sur devis. Enregistrez d’abord la proforma, puis ajoutez le prix validé avant de facturer.');
      return;
    }

    setSaving(true);
    setError('');
    let createdOrder: Order | null = null;
    try {
      const items: CartItem[] = lines.map(({ key: _key, ...line }) => line);
      const order = await api.createOrderForClient(client.id, {
        deliveryMode,
        paymentMethod,
        city: city.trim() || client.city,
        deliveryAddress: deliveryMode === 'retrait'
          ? 'Retrait au dépôt Gloryday Pharma'
          : buildGabonDeliveryAddress(city, neighborhoodName, deliveryAddress.trim(), neighborhoodId),
        neighborhoodId: deliveryMode === 'retrait' ? undefined : neighborhoodId,
        neighborhoodName: deliveryMode === 'retrait' ? undefined : neighborhoodName.trim() || getNeighborhoodById(neighborhoodId)?.name,
        notes: 'Commande créée par un collaborateur Gloryday.',
      }, items, requestKey.current, applyCssToDocument);
      createdOrder = order;
      onOrderCreated(order);
      if (documentChoice === 'facture') {
        if (order.items.some(item => item.isQuote || Number(item.price) <= 0)) {
          setSuccessOrder(order);
          setError('Commande enregistrée en proforma. Chiffrez d’abord les articles sur devis avant d’émettre la facture. Les articles en reliquat peuvent figurer sur la facture ; le bon de livraison précisera les quantités remises et manquantes.');
          return;
        }
        await createInvoice(order, applyCssToDocument);
      } else {
        setSuccessOrder(order);
      }
    } catch (cause) {
      setSuccessOrder(createdOrder);
      setError(createdOrder
        ? `La commande ${createdOrder.reference} est enregistrée, mais la facture n’a pas pu être créée. ${cause instanceof Error ? cause.message : 'Actualisez puis réessayez.'}`
        : cause instanceof Error ? cause.message : 'La commande n’a pas pu être enregistrée. Réessayez.');
    } finally {
      setSaving(false);
    }
  };

  const handleWhatsApp = () => {
    if (!whatsappUrl) {
      setError('Le client n’a pas de numéro de téléphone exploitable pour WhatsApp.');
      return;
    }
    window.open(whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-3 sm:p-6" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="admin-create-order-title" className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <header className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-4 sm:px-6">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-blue-700">Commandes clients</p>
            <h2 id="admin-create-order-title" className="mt-1 text-lg font-black text-slate-950">
              {documentChoice === 'facture' ? 'Créer une facture client' : 'Saisir une commande et préparer la proforma'}
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              {documentChoice === 'facture'
                ? 'La commande est enregistrée puis facturée si les prix, le stock et vos droits sont valides.'
                : 'Choisissez une fiche client et les produits. Un compte de connexion n’est pas nécessaire pour préparer la proforma.'}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-500 hover:bg-white hover:text-slate-900" aria-label="Fermer"><X className="h-5 w-5" /></button>
        </header>

        {successOrder ? (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950">
              <div className="flex items-center gap-2 font-bold"><CheckCircle2 className="h-5 w-5" />{successInvoice ? `Facture ${successInvoice.number} créée` : `Commande enregistrée : ${successOrder.reference}`}</div>
              <p className="mt-1 text-sm">Client : {getFacilityDisplayName(successOrder.customer)} · Total calculé : {formatMoney(successOrder.estimatedTotal)}</p>
              {successOrder.hasQuoteItems && <p className="mt-2 text-xs font-semibold text-amber-800">Certains articles nécessitent un devis ou un réapprovisionnement. Le PDF de commande reste disponible.</p>}
            </div>
            {error && <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900">{error}</p>}
            <div className="flex flex-wrap gap-2">
              {successInvoice ? (
                <button type="button" onClick={() => void downloadInvoiceProjectPdf(successOrder, successInvoice)} className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-900"><FileText className="h-4 w-4" />Télécharger la facture PDF</button>
              ) : onViewOrderPdf && (
                <button type="button" onClick={() => { onViewOrderPdf(successOrder); onClose(); }} className="inline-flex items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-900"><FileText className="h-4 w-4" />Ouvrir la proforma PDF</button>
              )}
              <button type="button" onClick={handleWhatsApp} className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-2.5 text-sm font-bold text-emerald-900 hover:bg-emerald-100"><MessageCircle className="h-4 w-4" />Préparer WhatsApp</button>
              <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">Terminer</button>
            </div>
            <p className="text-[11px] text-slate-500">WhatsApp ouvre un message prérempli ; joins le PDF téléchargé avant l’envoi. L’application ne transmet pas de pièce jointe sans WhatsApp Business connecté.</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
            <label className="block text-xs font-bold text-slate-700">
              Fiche client / établissement
              <input value={clientSearch} onChange={event => setClientSearch(event.target.value)} placeholder="Rechercher nom, type de structure ou téléphone" className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium outline-none focus:border-blue-500" />
              <select required value={clientId} onChange={event => selectClient(event.target.value)} className="mt-2 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold outline-none focus:border-blue-500">
                <option value="">Choisir un client</option>
                {matchingClients.map(candidate => <option key={candidate.id} value={candidate.id}>{getFacilityDisplayName(candidate)} — entreprise {candidate.companyPhone || candidate.phone || 'sans téléphone'}{candidate.loginPhone ? ` · connexion ${candidate.loginPhone}` : ' · sans compte'}</option>)}
              </select>
            </label>

            <section className="rounded-2xl border border-slate-200 p-4">
              <h3 className="text-sm font-black text-slate-900">Articles dans la commande ({lines.length})</h3>
              <p className="mt-1 text-[11px] font-normal text-slate-500">Choisissez un produit, son conditionnement et sa quantité, puis cliquez sur « Ajouter à la commande ».</p>
              <div className="mt-3 space-y-3">
                <div className="block min-w-0 text-[11px] font-bold text-slate-600">
                  <label htmlFor="admin-create-order-product-search">Rechercher un produit</label>
                  <div className="relative mt-1" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setProductPickerOpen(false); }}>
                    <div className="relative">
                      <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                      <input
                        id="admin-create-order-product-search"
                        role="combobox"
                        aria-autocomplete="list"
                        aria-expanded={productPickerOpen}
                        aria-controls="admin-create-order-product-results"
                        autoComplete="off"
                        value={productSearch}
                        onFocus={event => { setProductPickerOpen(true); if (selectedProductId) event.currentTarget.select(); }}
                        onChange={event => { setProductSearch(event.target.value); setSelectedProductId(''); setSelectedVariant(''); setProductPickerOpen(true); }}
                        onKeyDown={event => { if (event.key === 'Escape') setProductPickerOpen(false); }}
                        placeholder="Nom ou référence"
                        className="w-full min-w-0 rounded-xl border border-slate-300 py-2 pl-9 pr-3 text-sm"
                      />
                    </div>
                    {productPickerOpen && <div id="admin-create-order-product-results" role="listbox" className="absolute inset-x-0 top-full z-[120] mt-1 max-h-56 overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl">
                      {normalizedProductQuery.length < 2 ? <p className="px-3 py-2 text-xs font-normal text-slate-500">Saisissez au moins 2 caractères pour rechercher.</p> : matchingProducts.length === 0 ? <p className="px-3 py-2 text-xs font-normal text-slate-500">Aucun produit correspondant.</p> : matchingProducts.slice(0, 30).map(item => <button key={item.id} type="button" role="option" aria-selected={item.id === selectedProductId} onClick={() => { setSelectedProductId(item.id); setProductSearch(item.name); setSelectedVariant(''); setProductPickerOpen(false); }} className="block w-full rounded-lg px-3 py-2 text-left hover:bg-blue-50 focus:bg-blue-50 focus:outline-none">
                        <span className="block truncate text-xs font-semibold text-slate-800">{item.name}</span>
                        <span className="mt-0.5 block truncate text-[10px] font-normal text-slate-500">{item.reference ? `${item.reference} · ` : ''}{item.category} · {item.variants?.length || 0} conditionnement(s)</span>
                      </button>)}
                      {matchingProducts.length > 30 && <p className="px-3 py-2 text-[10px] text-slate-500">30 résultats affichés. Affinez la recherche pour les autres.</p>}
                    </div>}
                  </div>
                </div>
                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_76px] gap-2 sm:grid-cols-[minmax(0,1fr)_110px_auto] sm:items-end">
                  <label className="min-w-0 text-[11px] font-bold text-slate-600">Conditionnement
                    <select disabled={!product} value={selectedVariant} onChange={event => setSelectedVariant(event.target.value)} className="mt-1 w-full min-w-0 rounded-xl border border-slate-300 bg-white px-2.5 py-2 text-xs disabled:bg-slate-100">
                      <option value="">Choisir</option>{(product?.variants || []).map(item => <option key={`${item.inventoryProductId || item.label}-${item.label}`} value={item.inventoryProductId || item.label}>{item.label} · {item.price > 0 ? formatMoney(item.price) : 'Sur devis'}{item.otherPackagingAvailable ? ' · autre format en stock' : item.availabilityToConfirm ? ' · à confirmer' : ''}</option>)}
                    </select>
                  </label>
                  <label className="text-[11px] font-bold text-slate-600">Qté<input type="number" min={1} max={10000} step={1} required value={quantity} onChange={event => setQuantity(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-2.5 py-2 text-sm" /></label>
                  <button type="button" disabled={!variant || !Number.isSafeInteger(Number(quantity)) || Number(quantity) < 1 || Number(quantity) > 10000} onClick={addLine} title={!variant ? 'Choisissez d’abord un produit et son conditionnement.' : 'Ajouter le produit à la liste de commande'} className="col-span-2 inline-flex min-h-10 items-center justify-center gap-1 rounded-xl bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300 sm:col-span-1"><Plus className="h-4 w-4" />Ajouter à la commande</button>
                </div>
              </div>
              {product && !product.variants?.length && <p role="alert" className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">Ce produit n’a aucun conditionnement enregistré ; il ne peut pas être ajouté à une commande.</p>}
              {addedLineMessage && <p role="status" aria-live="polite" className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800">{addedLineMessage}</p>}
              {lines.length > 0 ? <div className="mt-4 divide-y divide-slate-100 rounded-xl border border-slate-100">
                {lines.map(line => {
                  const lineGross = (Number(line.price) || 0) * line.quantity;
                  const lineDiscount = Math.round(lineGross * (Number(line.discountPercent) || 0) / 100);
                  const lineProduct = products.find(candidate => candidate.id === line.productId);
                  return <div key={line.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-2.5 text-xs sm:grid-cols-[minmax(0,1fr)_104px_auto_auto]">
                    <div className="flex min-w-0 items-center gap-2.5"><ProductImage product={lineProduct || { id: line.productId, name: line.productName, category: line.category, variants: [], status: 'rupture' }} src={lineProduct?.thumbnailUrl || lineProduct?.image} className="h-9 w-9 shrink-0 rounded-lg border border-slate-200" /><div className="min-w-0"><p className="text-xs font-bold leading-snug text-slate-800">{line.productName}</p><span className="mt-1 inline-flex max-w-full rounded-md border border-blue-100 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold leading-snug text-blue-900">Conditionnement · {line.variant || 'Standard'}</span><p className="mt-0.5 truncate text-[10px] text-slate-500">{line.productReference ? `${line.productReference} · ` : ''}{line.quantity} × {line.isQuote ? 'Sur devis' : formatMoney(line.price)}</p></div></div>
                    {canOfferDiscount && !line.isQuote && <label className="text-[10px] font-bold text-slate-600">Remise %<input aria-label={`Remise pour ${line.productName}`} type="number" min={0} max={100} step={1} value={line.discountPercent || 0} onChange={event => { const value = event.target.value === '' ? 0 : Number(event.target.value); setLines(previous => previous.map(item => item.key === line.key ? { ...item, discountPercent: Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0)) } : item)); }} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-center text-xs" /></label>}
                    <div className="text-right"><strong className="whitespace-nowrap">{line.isQuote ? 'Sur devis' : formatMoney(lineGross - lineDiscount)}</strong>{lineDiscount > 0 && <p className="text-[10px] font-semibold text-emerald-700">−{formatMoney(lineDiscount)}</p>}</div>
                    <button type="button" onClick={() => setLines(previous => previous.filter(item => item.key !== line.key))} className="rounded-lg p-1 text-rose-700 hover:bg-rose-50" aria-label={`Retirer ${line.productName}`}><Trash2 className="h-4 w-4" /></button>
                  </div>;
                })}
              </div> : <p className="mt-3 rounded-xl bg-slate-50 p-3 text-xs text-slate-500">Aucun article dans la commande pour le moment.</p>}
              <p className="mt-3 text-right text-sm font-black text-slate-900">Sous-total indicatif après remise commerciale : {formatMoney(previewSubtotal - previewCommercialDiscount)}{hasUnknownPrice && ' + articles sur devis'}</p>
              <p className="mt-1 text-[10px] text-slate-500">Les remises commerciales sont appliquées par article. Les remises de volume, frais de livraison et disponibilité sont recalculés côté serveur.</p>
            </section>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">Mode de réception
                <select value={deliveryMode} onChange={event => setDeliveryMode(event.target.value as 'livraison' | 'retrait')} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"><option value="livraison">Livraison</option><option value="retrait">Retrait au dépôt</option></select>
              </label>
              <label className="text-xs font-bold text-slate-700">Mode de paiement
                <select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value as typeof paymentMethod)} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"><option value="virement">Virement bancaire</option><option value="cheque">Chèque</option><option value="especes">Espèces</option><option value="airtel_money">Airtel Money</option><option value="moov_money">Moov Money</option></select>
              </label>
            </div>
            {deliveryMode === 'livraison' && <div className="grid gap-4 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <GabonLocationPicker
                  idPrefix="admin-order"
                  city={city}
                  neighborhoodName={neighborhoodName}
                  neighborhoodId={neighborhoodId}
                  onCityChange={(nextCity) => { setCity(nextCity); setNeighborhoodId(''); setNeighborhoodName(''); }}
                  onNeighborhoodNameChange={setNeighborhoodName}
                  onNeighborhoodIdChange={setNeighborhoodId}
                  compact
                />
                {city && (neighborhoodId || neighborhoodName) && <p className="mt-1.5 text-[10px] font-medium text-emerald-800">Ville et quartier repris depuis la fiche client. Vérifiez-les avant d’enregistrer.</p>}
              </div>
              <label className="text-xs font-bold text-slate-700">Adresse ou repère exact
                <input required={!hasSavedAddress} value={deliveryAddress} onChange={event => setDeliveryAddress(event.target.value)} maxLength={300} placeholder="Rue, établissement, repère" className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" />
              </label>
            </div>}

            <fieldset className="rounded-2xl border border-slate-200 p-4">
              <legend className="px-1 text-xs font-black text-slate-800">Document à préparer</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 p-3 text-xs"><input type="radio" name="admin-document-choice" checked={documentChoice === 'bon'} onChange={() => setDocumentChoice('bon')} /><span><strong className="block">Proforma</strong><span className="text-slate-500">Disponible après l’enregistrement de la commande.</span></span></label>
                <label className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${canManageInvoices ? 'cursor-pointer border-slate-200' : 'cursor-not-allowed border-slate-100 bg-slate-50 text-slate-400'}`}><input type="radio" name="admin-document-choice" disabled={!canManageInvoices || hasUnknownPrice} checked={documentChoice === 'facture'} onChange={() => setDocumentChoice('facture')} /><span><strong className="block">Facture</strong><span className="text-slate-500">Droit requis; les articles facturés doivent avoir été remis.</span></span></label>
              </div>
              {!canManageInvoices && <p className="mt-2 text-[11px] text-amber-800">La secrétaire peut préparer une proforma. Le Super Admin doit lui attribuer « Gérer factures & avoirs » pour créer une facture.</p>}
              {canManageInvoices && hasUnknownPrice && <p className="mt-2 text-[11px] text-amber-800">Une ligne nécessite un devis : enregistrez la proforma, puis facturez après validation du prix.</p>}
              <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-[11px] text-emerald-950">
                <input type="checkbox" checked={applyCssToDocument} onChange={event => setApplyCssToDocument(event.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-700" />
                <span><strong className="block">Appliquer la CSS 1 % (C2S) à ce document</strong><span>Facultatif. TVA : 0 % non appliquée. {applyCssToDocument ? 'La CSS sera ajoutée au total.' : 'La CSS ne sera pas ajoutée au total.'}</span></span>
              </label>
              {documentChoice === 'facture' && canManageInvoices && <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-white p-3 text-[11px] text-slate-700">
                <input type="checkbox" checked={includeStampOnInvoice} onChange={event => setIncludeStampOnInvoice(event.target.checked)} className="mt-0.5 accent-blue-700" />
                <span><strong className="block">Inclure le cachet Gloryday sur le PDF</strong><span className="text-slate-500">Décoché : aucun cachet ni cadre de cachet ne sera imprimé.</span></span>
              </label>}
            </fieldset>

            {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">{error}</p>}
            <footer className="sticky bottom-0 -mx-5 flex flex-col-reverse justify-between gap-2 border-t border-slate-100 bg-white/95 px-5 pb-1 pt-4 backdrop-blur sm:-mx-6 sm:flex-row sm:items-center sm:px-6">
              <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50">Annuler</button>
              <button type="submit" disabled={saving || !client || lines.length === 0} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-bold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:bg-slate-300">
                {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <PackagePlus className="h-4 w-4" />}{saving ? 'Enregistrement…' : documentChoice === 'facture' ? 'Enregistrer et créer la facture' : 'Enregistrer et préparer la proforma'}
              </button>
            </footer>
          </form>
        )}
      </section>
    </div>
  );
};
