import React, { useEffect, useMemo, useState } from 'react';
import { 
  FileText, 
  Plus, 
  Trash2, 
  MessageCircle, 
  X,
  Briefcase,
  Search
} from 'lucide-react';
import { CommercialQuote, Product, SalesProspect, User } from '../types';
import { api } from '../api';
import { formatProductNameWithVariant } from '../utils/productDisplay';
import { getFacilityDisplayName, getFacilitySearchText } from '../utils/facilityDisplay';
import { calculateInvoiceTaxAmounts } from '../utils/invoiceTax';

interface CommercialQuotesModuleProps {
  quotes: CommercialQuote[];
  assignedClients: any[];
  products: Product[];
  currentCommercial: User;
  onRefreshQuotes: () => void;
  initialProspect?: SalesProspect | null;
  onInitialProspectConsumed?: () => void;
}

const createEmptyQuoteLine = () => ({
  productId: '',
  variantIndex: 0,
  quantity: 1,
  discountPercent: 0,
  unitPriceOverride: undefined as number | undefined,
});

export const CommercialQuotesModule: React.FC<CommercialQuotesModuleProps> = ({
  quotes,
  assignedClients,
  products,
  currentCommercial,
  onRefreshQuotes,
  initialProspect,
  onInitialProspectConsumed,
}) => {
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(true);
  const [mobileQuoteView, setMobileQuoteView] = useState<'portfolio' | 'create'>('portfolio');
  const [recipientType, setRecipientType] = useState<'client' | 'prospect'>(initialProspect ? 'prospect' : 'client');
  const [selectedClientId, setSelectedClientId] = useState(initialProspect?.id || '');
  const [prospects, setProspects] = useState<SalesProspect[]>([]);
  const [prospectsLoading, setProspectsLoading] = useState(false);
  const [selectedItems, setSelectedItems] = useState<{ productId: string; variantIndex: number; quantity: number; discountPercent: number; unitPriceOverride?: number }[]>([
    createEmptyQuoteLine()
  ]);
  const [productFilter, setProductFilter] = useState('');
  const [discountType, setDiscountType] = useState<'percent' | 'amount'>('percent');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [applyCssToQuote, setApplyCssToQuote] = useState(false);
  const [validDays, setValidDays] = useState<number>(15);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [quoteSearch, setQuoteSearch] = useState('');
  const [quoteFolder, setQuoteFolder] = useState<'active' | 'drafts' | 'followup' | 'archives'>('active');
  const [quoteStatusFilter, setQuoteStatusFilter] = useState<'all' | CommercialQuote['status']>('all');
  const [quotePeriodFilter, setQuotePeriodFilter] = useState<'all' | 'current' | 'history'>('all');
  const [quoteDateFrom, setQuoteDateFrom] = useState('');
  const [quoteDateTo, setQuoteDateTo] = useState('');
  const today = new Date();
  const localToday = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

  useEffect(() => {
    let active = true;
    setProspectsLoading(true);
    api.getProspects()
      .then(rows => { if (active) setProspects(rows); })
      .catch(() => { if (active) setProspects([]); })
      .finally(() => { if (active) setProspectsLoading(false); });
    return () => { active = false; };
  }, []);

  const selectableProspects = useMemo(() => {
    const combined = initialProspect && !prospects.some(prospect => prospect.id === initialProspect.id)
      ? [...prospects, initialProspect]
      : prospects;
    return combined.filter(prospect => prospect.stage !== 'client' && prospect.stage !== 'non_interesse'
      && (currentCommercial.role !== 'Commercial' || prospect.ownerId === currentCommercial.id));
  }, [prospects, initialProspect, currentCommercial.id, currentCommercial.role]);

  const productQuery = productFilter.trim().toLocaleLowerCase('fr');
  const matchingProducts = productQuery.length < 2 ? [] : products.filter((product) =>
    `${product.name} ${product.reference || ''} ${product.category} ${product.subcategory || ''}`
      .toLocaleLowerCase('fr')
      .includes(productQuery)
  );
  const quoteStatuses = Array.from(new Set(quotes.map(quote => quote.status)));
  const quoteFolderCounts = useMemo(() => {
    const isArchived = (quote: CommercialQuote) => ['Accepté', 'Refusé'].includes(quote.status) || (quote.validUntil.slice(0, 10) && quote.validUntil.slice(0, 10) < localToday);
    const isDraft = (quote: CommercialQuote) => quote.status.toLocaleLowerCase('fr').includes('brouillon');
    const isFollowup = (quote: CommercialQuote) => /relancer|attente/i.test(quote.status);
    return {
      active: quotes.filter(quote => !isArchived(quote) && !isDraft(quote) && !isFollowup(quote)).length,
      drafts: quotes.filter(isDraft).length,
      followup: quotes.filter(isFollowup).length,
      archives: quotes.filter(isArchived).length,
    };
  }, [quotes, localToday]);
  const visibleQuotes = useMemo(() => {
    const search = quoteSearch.trim().toLocaleLowerCase('fr');
    return quotes.filter(quote => {
      const createdDate = quote.createdAt.slice(0, 10);
      const expiryDate = quote.validUntil.slice(0, 10);
      const isHistory = ['Accepté', 'Refusé'].includes(quote.status) || (expiryDate && expiryDate < localToday);
      const isDraft = quote.status.toLocaleLowerCase('fr').includes('brouillon');
      const isFollowup = /relancer|attente/i.test(quote.status);
      const matchesFolder = quoteFolder === 'active'
        ? !isHistory && !isDraft && !isFollowup
        : quoteFolder === 'drafts'
          ? isDraft
          : quoteFolder === 'followup'
            ? isFollowup
            : isHistory;
      const matchesPeriod = quotePeriodFilter === 'all'
        || (quotePeriodFilter === 'history' ? isHistory : !isHistory);
      const matchesSearch = !search || [
        quote.reference,
        getFacilitySearchText(quote.customer),
        quote.customer.contactName,
        quote.customer.phone,
        ...quote.items.map(item => `${item.productName} ${item.variant}`),
      ].some(value => String(value || '').toLocaleLowerCase('fr').includes(search));
      return (quoteStatusFilter === 'all' || quote.status === quoteStatusFilter)
        && matchesPeriod
        && matchesFolder
        && matchesSearch
        && (!quoteDateFrom || createdDate >= quoteDateFrom)
        && (!quoteDateTo || createdDate <= quoteDateTo);
    }).sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }, [quotes, quoteSearch, quoteStatusFilter, quoteFolder, quotePeriodFilter, quoteDateFrom, quoteDateTo, localToday]);

  const updateSelectedItem = (index: number, changes: Partial<(typeof selectedItems)[number]>) => {
    setSelectedItems((previous) => previous.map((item, itemIndex) => itemIndex === index ? { ...item, ...changes } : item));
  };

  const handleAddItem = () => {
    if (products.length === 0) return;
    setSelectedItems(prev => [...prev, createEmptyQuoteLine()]);
  };

  const openCreateModal = () => {
    setRecipientType('client');
    setSelectedClientId('');
    setSelectedItems([createEmptyQuoteLine()]);
    setProductFilter('');
    setDiscountType('percent');
    setDiscountValue(0);
    setApplyCssToQuote(false);
    setValidDays(15);
    setNotes('');
    setError(null);
    setIsCreateModalOpen(true);
    setMobileQuoteView('create');
  };

  const handleRemoveItem = (idx: number) => {
    if (selectedItems.length <= 1) return;
    setSelectedItems(prev => prev.filter((_, i) => i !== idx));
  };

  const calculateSubtotal = () => {
    return selectedItems.reduce((sum, item) => {
      const prod = products.find(p => p.id === item.productId);
      const v = prod?.variants[item.variantIndex] || prod?.variants[0];
      if (prod?.isQuote) return sum;
      const p = item.unitPriceOverride ?? v?.price ?? 0;
      return sum + p * Math.max(1, Math.trunc(Number(item.quantity) || 1));
    }, 0);
  };

  const subtotal = calculateSubtotal();
  const lineDiscountAmount = selectedItems.reduce((sum, item) => {
    const product = products.find((candidate) => candidate.id === item.productId);
    const variant = product?.variants[item.variantIndex] || product?.variants[0];
    if (product?.isQuote) return sum;
    const grossLineTotal = (Number(item.unitPriceOverride ?? variant?.price) || 0) * Math.max(1, Math.trunc(Number(item.quantity) || 1));
    return sum + Math.round(grossLineTotal * Math.min(100, Math.max(0, Number(item.discountPercent) || 0)) / 100);
  }, 0);
  const subtotalAfterLineDiscount = Math.max(0, subtotal - lineDiscountAmount);
  const generalDiscountAmount = discountType === 'percent'
    ? Math.round((subtotalAfterLineDiscount * Math.min(100, discountValue)) / 100)
    : Math.min(subtotalAfterLineDiscount, Math.round(discountValue));
  const discountAmount = lineDiscountAmount + generalDiscountAmount;
  const finalTotalBeforeCss = Math.max(0, subtotalAfterLineDiscount - generalDiscountAmount);
  const quoteCssAmount = calculateInvoiceTaxAmounts(finalTotalBeforeCss, applyCssToQuote).cssAmount;
  const finalTotal = finalTotalBeforeCss + quoteCssAmount;

  const handleCreateQuote = async (status: Extract<CommercialQuote['status'], 'Brouillon' | 'Transmis'>) => {
    if (!selectedClientId) {
      setError(recipientType === 'prospect' ? 'Veuillez sélectionner un prospect.' : 'Veuillez sélectionner un client déjà référencé.');
      return;
    }
    if (!Number.isFinite(discountValue) || discountValue < 0 || (discountType === 'percent' && discountValue > 100)) {
      setError('La remise générale doit être positive et ne peut pas dépasser 100 %.');
      return;
    }
    if (selectedItems.length === 0 || selectedItems.some((item) => {
      const product = products.find((candidate) => candidate.id === item.productId);
      const variant = product?.variants?.[item.variantIndex] || product?.variants?.[0];
      return !product || !variant || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 10000
        || !Number.isFinite(item.discountPercent) || item.discountPercent < 0 || item.discountPercent > 100
        || (item.unitPriceOverride !== undefined && (!Number.isSafeInteger(item.unitPriceOverride) || item.unitPriceOverride < 0 || item.unitPriceOverride > 1_000_000_000 || item.unitPriceOverride * item.quantity > 1_000_000_000));
    })) {
      setError('Vérifiez chaque produit, conditionnement et quantité (1 à 10 000).');
      return;
    }
    const prospectRecipient = recipientType === 'prospect'
      ? selectableProspects.find(prospect => prospect.id === selectedClientId)
      : undefined;
    const client = recipientType === 'client'
      ? assignedClients.find(candidate => candidate.id === selectedClientId)
      : prospectRecipient ? {
        id: prospectRecipient.id,
        prospectId: prospectRecipient.id,
        isProspect: true,
        facilityName: prospectRecipient.facilityName,
        facilityType: prospectRecipient.facilityType,
        contactName: prospectRecipient.contactName,
        companyPhone: prospectRecipient.phone,
        phone: prospectRecipient.phone,
        secondaryPhone: prospectRecipient.secondaryPhone,
        city: prospectRecipient.city,
        deliveryAddress: [prospectRecipient.address, prospectRecipient.neighborhood, prospectRecipient.city].filter(Boolean).join(', '),
      } : undefined;
    if (!client) {
      setError(recipientType === 'prospect' ? 'Prospect introuvable ou non accessible à votre portefeuille.' : 'Client introuvable ou non assigné à votre compte.');
      return;
    }
    try {
      setSubmitting(true);
      setError(null);
      const itemsPayload = selectedItems.map(item => {
        const prod = products.find(p => p.id === item.productId);
        if (!prod) throw new Error('Choisissez un produit sur chaque ligne du devis.');
        const v = prod.variants[item.variantIndex] || prod.variants[0];
        if (!v) throw new Error('Choisissez un conditionnement pour chaque produit.');
        const unitPrice = Math.max(0, Math.trunc(Number(item.unitPriceOverride ?? v.price) || 0));
        const isQuote = unitPrice <= 0 || (Boolean(prod.isQuote) && item.unitPriceOverride === undefined);
        return {
          productId: prod.id,
          productReference: prod.reference,
          productName: prod.name,
          variant: v.label,
          price: unitPrice,
          unitPriceOverride: item.unitPriceOverride,
          quantity: item.quantity,
          total: isQuote ? 0 : unitPrice * item.quantity,
          discountPercent: item.discountPercent,
          savings: isQuote ? 0 : Math.round(unitPrice * item.quantity * item.discountPercent / 100),
          isQuote
        };
      });

      const createdQuote = await api.createQuote({
        customerId: client.id,
        ...(client.isProspect && client.prospectId ? { prospectId: client.prospectId } : {}),
        customer: {
          facilityName: client.facilityName,
          contactName: client.contactName || client.facilityName,
          phone: client.companyPhone || client.phone,
          deliveryAddress: client.deliveryAddress || 'Libreville',
          deliveryMode: 'livraison',
          paymentMethod: 'airtel_money'
        },
        items: itemsPayload,
        discountType,
        discountValue,
        applyCss: applyCssToQuote,
        validDays,
        notes
      });
      if (status === 'Transmis') await api.updateQuoteStatus(createdQuote.id, 'Transmis');
      onRefreshQuotes();
      setIsCreateModalOpen(false);
      setMobileQuoteView('portfolio');
      if (client.isProspect) {
        setSelectedClientId('');
        onInitialProspectConsumed?.();
      }
    } catch (err: any) {
      setError(err.message || 'Erreur lors de la création du devis');
    } finally {
      setSubmitting(false);
    }
  };

  const generateWhatsAppQuoteUrl = (quote: CommercialQuote) => {
    const cleanPhone = quote.customer.phone.replace(/[^0-9]/g, '');
    const lines = [
      `Bonjour ${quote.customer.facilityName},`,
      `Voici votre proposition commerciale de Gloryday Pharma :`,
      `📄 *Devis N° ${quote.reference}*`,
      `📅 Validité : jusqu'au ${new Date(quote.validUntil).toLocaleDateString('fr-FR')}`,
      '',
      '*Détail des articles :*'
    ];
    quote.items.forEach((it, i) => {
      lines.push(`${i + 1}. ${it.quantity}x ${formatProductNameWithVariant(it.productName, it.variant)} = ${it.isQuote ? 'Sur devis' : `${it.total.toLocaleString('fr-FR')} FCFA${it.savings ? ` · remise article ${it.savings.toLocaleString('fr-FR')} FCFA` : ''}`}`);
    });
    lines.push('');
    lines.push(`💰 Sous-total : ${quote.subtotal.toLocaleString('fr-FR')} FCFA`);
    if (quote.discountAmount > 0) {
      lines.push(`🏷️ Remise accordée : -${quote.discountAmount.toLocaleString('fr-FR')} FCFA`);
    }
    lines.push(`CSS 1 % (C2S) ${quote.cssApplied ? 'appliquée' : 'non appliquée'} : ${(quote.cssAmount || 0).toLocaleString('fr-FR')} FCFA`);
    lines.push(`⭐ *TOTAL NET À PAYER :* ${quote.finalTotal.toLocaleString('fr-FR')} FCFA (Sans TVA)`);
    if (quote.notes) lines.push(`📝 Note : ${quote.notes}`);
    lines.push('');
    lines.push('Merci de confirmer votre accord pour lancer la livraison.');
    return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(lines.join('\n'))}`;
  };

  return (
    <div className="mx-auto grid w-full max-w-[1500px] grid-cols-1 items-start gap-4 px-2 pb-24 sm:px-0 xl:grid-cols-[minmax(21rem,0.78fr)_minmax(0,1.22fr)] xl:gap-5">
      {/* Top Banner */}
      <div className="col-span-1 flex flex-col justify-between gap-3 rounded-2xl bg-[#10251b] p-5 text-white shadow-sm sm:flex-row sm:items-center xl:col-span-2">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
            Espace Négociation & Devis
          </span>
          <h2 className="text-base sm:text-lg font-bold text-white mt-0.5">
            Portefeuille Commercial · {currentCommercial.contactName || currentCommercial.facilityName}
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            Établissez des propositions avec remise personnalisée pour vos clients et transmettez-les sur WhatsApp.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="h-10 shrink-0 rounded-xl bg-[#176645] px-4 text-xs font-bold text-white hover:bg-[#125238] flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          Nouvelle proforma
        </button>
      </div>

      {/* Quotes List */}
      <div className={`${mobileQuoteView === 'create' ? 'hidden' : 'block'} overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs xl:col-start-1 xl:row-start-2 xl:block`}>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-bold text-sm text-slate-900">
              Portefeuille · {visibleQuotes.length} affiché(s)
            </h3>
            <span className="text-xs text-[#6a6a6b]">
            {assignedClients.length} client(s) dans votre portefeuille
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="Dossiers de devis">
            {([
              ['active', 'Actifs', quoteFolderCounts.active, 'emerald'],
              ['drafts', 'Brouillons', quoteFolderCounts.drafts, 'slate'],
              ['followup', 'À relancer', quoteFolderCounts.followup, 'amber'],
              ['archives', 'Archives', quoteFolderCounts.archives, 'slate'],
            ] as const).map(([folder, label, count, color]) => (
              <button key={folder} type="button" aria-pressed={quoteFolder === folder} onClick={() => setQuoteFolder(folder)} className={`min-h-9 rounded-full px-3 text-left text-[10px] font-black transition ${quoteFolder === folder ? (color === 'amber' ? 'bg-amber-100 text-amber-950 ring-1 ring-amber-200' : color === 'emerald' ? 'bg-emerald-100 text-emerald-950 ring-1 ring-emerald-200' : 'bg-slate-200 text-slate-900 ring-1 ring-slate-300') : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                {label} · {count}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-5">
            <label className="relative sm:col-span-2 xl:col-span-2">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={quoteSearch} onChange={event => setQuoteSearch(event.target.value)} placeholder="Rechercher une référence, un client ou un produit…" aria-label="Rechercher dans les devis" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs outline-none focus:border-emerald-600 focus:bg-white focus:ring-2 focus:ring-emerald-100" />
            </label>
            <label className="text-[10px] font-bold text-slate-500">État
              <select value={quoteStatusFilter} onChange={event => setQuoteStatusFilter(event.target.value as typeof quoteStatusFilter)} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800">
                <option value="all">Tous les états</option>
                {quoteStatuses.map(status => <option key={status} value={status}>{status}</option>)}
              </select>
            </label>
            <label className="text-[10px] font-bold text-slate-500">Période
              <select value={quotePeriodFilter} onChange={event => setQuotePeriodFilter(event.target.value as typeof quotePeriodFilter)} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800">
                <option value="all">Tout l’historique</option>
                <option value="current">En cours</option>
                <option value="history">Historique / expirés</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2 sm:col-span-2 xl:col-span-5 xl:grid-cols-5">
              <label className="text-[10px] font-bold text-slate-500">Créé à partir du
                <input type="date" value={quoteDateFrom} onChange={event => setQuoteDateFrom(event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800" />
              </label>
              <label className="text-[10px] font-bold text-slate-500">Jusqu’au
                <input type="date" value={quoteDateTo} onChange={event => setQuoteDateTo(event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-800" />
              </label>
              <div className="flex items-end xl:col-span-3">
                <button type="button" onClick={() => { setQuoteSearch(''); setQuoteFolder('active'); setQuoteStatusFilter('all'); setQuotePeriodFilter('all'); setQuoteDateFrom(''); setQuoteDateTo(''); }} className="min-h-9 rounded-xl px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-50">Effacer les filtres</button>
              </div>
            </div>
          </div>
        </div>

        {quotes.length === 0 ? (
          <div className="p-10 text-center text-slate-400 text-xs">
            Aucun devis émis pour l'instant. Cliquez sur "Nouveau devis" pour créer une offre.
          </div>
        ) : visibleQuotes.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">Aucun devis ne correspond à ces filtres. Les devis enregistrés restent conservés.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {visibleQuotes.map((quote) => (
              <div key={quote.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 transition-colors">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-mono font-bold text-xs text-[#176645]">
                      {quote.reference}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700">
                      {quote.status}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      Valable jusqu'au {new Date(quote.validUntil).toLocaleDateString('fr-FR')}
                    </span>
                  </div>
                  <div className="text-xs text-slate-800">
                    <strong>{getFacilityDisplayName(quote.customer)}</strong> · Contact : {quote.customer.contactName} ({quote.customer.phone})
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-2">
                    <span>Sous-total : {quote.subtotal.toLocaleString('fr-FR')} F</span>
                    {quote.discountAmount > 0 && (
                      <span className="text-emerald-700 font-bold">
                        Remise : -{quote.discountAmount.toLocaleString('fr-FR')} F
                      </span>
                    )}
                    <span className="font-black text-slate-900">
                      Net : {quote.finalTotal.toLocaleString('fr-FR')} FCFA
                    </span>
                  </div>
                </div>

                <a
                  href={generateWhatsAppQuoteUrl(quote)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center gap-1.5 self-start sm:self-center"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  Envoyer WhatsApp
                </a>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Modal create quote */}
      {isCreateModalOpen && (
        <div className={`${mobileQuoteView === 'create' ? 'block' : 'hidden'} min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs xl:col-start-2 xl:row-start-2 xl:block`}>
          <form onSubmit={(event) => { event.preventDefault(); void handleCreateQuote('Transmis'); }} className="flex max-h-[82vh] flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-100 bg-white p-4 sm:px-5">
              <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-[#176645]" />
                Créer une proforma
              </h3>
              <button 
                type="button" 
                onClick={() => { setIsCreateModalOpen(false); setMobileQuoteView('portfolio'); }}
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
                aria-label="Fermer le formulaire de devis"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {error && (
              <div className="m-4 p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl">
                {error}
              </div>
            )}

            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4 text-xs sm:p-5">
              <div>
                <p className="mb-2 text-[10px] font-black uppercase tracking-wide text-emerald-800">1. Destinataire → 2. Articles → 3. Vérification</p>
                <span className="mb-2 block font-bold text-slate-700">À qui préparez-vous cette proforma ?</span>
                <div className="mb-3 grid grid-cols-2 gap-2" role="group" aria-label="Type de destinataire de la proforma">
                  <button type="button" aria-pressed={recipientType === 'client'} onClick={() => { setRecipientType('client'); setSelectedClientId(''); }} className={`min-h-11 rounded-xl border px-3 text-xs font-extrabold ${recipientType === 'client' ? 'border-emerald-800 bg-emerald-800 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>Client référencé</button>
                  <button type="button" aria-pressed={recipientType === 'prospect'} onClick={() => { setRecipientType('prospect'); setSelectedClientId(''); }} className={`min-h-11 rounded-xl border px-3 text-xs font-extrabold ${recipientType === 'prospect' ? 'border-blue-700 bg-blue-700 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}`}>Prospect</button>
                </div>
                {recipientType === 'client' ? <>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Client déjà enregistré dans le répertoire</label>
                  <select required value={selectedClientId} onChange={event => setSelectedClientId(event.target.value)} className="w-full rounded-xl border border-slate-300 p-2.5 text-sm font-bold">
                    <option value="">Choisir un client…</option>
                    {assignedClients.map(client => <option key={client.id} value={client.id}>{getFacilityDisplayName(client)} · {client.companyPhone || client.phone}</option>)}
                  </select>
                </> : <>
                  <label className="mb-1 block text-xs font-bold text-slate-700">Prospect à qui adresser la proforma</label>
                  <select required value={selectedClientId} onChange={event => setSelectedClientId(event.target.value)} className="w-full rounded-xl border border-blue-200 bg-blue-50/40 p-2.5 text-sm font-bold">
                    <option value="">Choisir un prospect…</option>
                    {selectableProspects.map(prospect => <option key={prospect.id} value={prospect.id}>{getFacilityDisplayName(prospect)} · {prospect.contactName} · {prospect.phone}</option>)}
                  </select>
                  <p className="mt-2 rounded-lg border border-blue-100 bg-blue-50 px-3 py-2.5 text-[11px] leading-relaxed text-blue-950">Une proforma pour un prospect ne le transforme pas en client. Il reste dans la rubrique Prospection jusqu’à ce que vous choisissiez séparément <strong>Passer en client</strong> après son accord.</p>
                  {prospectsLoading && <p className="mt-1.5 text-[10px] text-slate-500">Chargement des prospects…</p>}
                  {!prospectsLoading && selectableProspects.length === 0 && <p className="mt-1.5 text-[10px] text-slate-500">Aucun prospect actif disponible pour ce compte.</p>}
                </>}
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-slate-700 uppercase">Ajouter un produit</span>
                  <button
                    type="button"
                    onClick={handleAddItem}
                    className="text-[#176645] font-bold hover:underline flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter une ligne
                  </button>
                </div>
                <label className="relative mb-2 block">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                  <input
                    type="search"
                    value={productFilter}
                    onChange={(event) => setProductFilter(event.target.value)}
                    placeholder="Filtrer par nom, référence ou catégorie…"
                    className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs"
                  />
                </label>
                <p className="mb-2 text-[10px] text-slate-500">
                  {productQuery.length < 2 ? 'Saisissez au moins 2 caractères pour afficher les produits à choisir.' : `${matchingProducts.length} produit(s) correspondant(s)`}
                </p>
                <div className="space-y-2">
                  {selectedItems.map((item, idx) => {
                    const selectedProduct = products.find((candidate) => candidate.id === item.productId);
                    const selectedVariant = selectedProduct?.variants[item.variantIndex] || selectedProduct?.variants[0];
                    const selectedUnitPrice = Number(item.unitPriceOverride ?? selectedVariant?.price ?? 0);
                    const quoteLine = !selectedVariant || selectedUnitPrice <= 0 || (Boolean(selectedProduct?.isQuote) && item.unitPriceOverride === undefined);
                    const lineGross = quoteLine ? 0 : selectedUnitPrice * Math.max(1, item.quantity || 1);
                    const lineDiscount = Math.round(lineGross * item.discountPercent / 100);
                    return <div key={idx} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,0.9fr)_92px_76px_92px_32px] sm:items-center">
                      <select
                        value={item.productId}
                        onChange={(e) => updateSelectedItem(idx, { productId: e.target.value, variantIndex: 0, discountPercent: 0, unitPriceOverride: undefined })}
                        disabled={productQuery.length < 2 && !item.productId}
                        aria-label={`Produit ligne ${idx + 1}`}
                        className="min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-xs"
                      >
                        <option value="">{productQuery.length < 2 ? 'Filtrer les produits d’abord' : 'Choisir un produit'}</option>
                        {productQuery.length >= 2 && matchingProducts.length === 0 && <option value="" disabled>Aucun résultat</option>}
                        {(() => {
                          const selectedProduct = products.find((candidate) => candidate.id === item.productId);
                          const options = matchingProducts.some((candidate) => candidate.id === item.productId) || !selectedProduct
                            ? matchingProducts
                            : [selectedProduct, ...matchingProducts];
                          return options.map(p => (
                          <option key={p.id} value={p.id}>{p.reference ? `${p.reference} · ` : ''}{p.name}</option>
                        ));
                        })()}
                      </select>
                      <select
                        aria-label={`Conditionnement ligne ${idx + 1}`}
                        value={item.variantIndex}
                        onChange={(event) => updateSelectedItem(idx, { variantIndex: Number(event.target.value), discountPercent: 0, unitPriceOverride: undefined })}
                        className="min-w-0 rounded-lg border border-slate-300 bg-white p-2 text-xs"
                      >
                        {(products.find((candidate) => candidate.id === item.productId)?.variants || []).map((variant, variantIndex) => (
                          <option key={`${variant.label}-${variantIndex}`} value={variantIndex}>{variant.label} · {variant.price > 0 ? `${variant.price.toLocaleString('fr-FR')} FCFA` : 'Sur devis'}</option>
                        ))}
                      </select>
                      <label className="text-[10px] font-bold text-slate-600">Prix unitaire · FCFA
                        <input
                          type="number"
                          min="0"
                          max="1000000000"
                          step="1"
                          value={item.unitPriceOverride ?? selectedVariant?.price ?? 0}
                          onChange={(event) => updateSelectedItem(idx, { unitPriceOverride: Math.max(0, Math.trunc(Number(event.target.value) || 0)) })}
                          disabled={!selectedVariant}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-center text-xs font-bold"
                          aria-label={`Prix unitaire de l’article ${idx + 1} dans cette proforma`}
                        />
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="10000"
                        step="1"
                        value={item.quantity}
                        onChange={(e) => updateSelectedItem(idx, { quantity: Number(e.target.value) })}
                        className="w-full rounded-lg border border-slate-300 bg-white p-2 text-center text-xs font-bold"
                      />
                      <label className="text-[10px] font-bold text-slate-600">Remise article %
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="1"
                          value={item.discountPercent}
                          onChange={(event) => updateSelectedItem(idx, { discountPercent: Math.min(100, Math.max(0, Number(event.target.value) || 0)) })}
                          disabled={quoteLine}
                          className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-center text-xs font-bold"
                          aria-label={`Remise pour l’article ${idx + 1}`}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => handleRemoveItem(idx)}
                        disabled={selectedItems.length <= 1}
                        className="justify-self-end p-1 text-slate-400 hover:text-rose-600 disabled:opacity-20"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                      {lineDiscount > 0 && <p className="text-[10px] font-semibold text-emerald-700 sm:col-span-6">Remise sur cette ligne : −{lineDiscount.toLocaleString('fr-FR')} FCFA · net après remise : {(lineGross - lineDiscount).toLocaleString('fr-FR')} FCFA</p>}
                    </div>
                  })}
                </div>
              </div>

              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">
                    Type de remise
                  </label>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => { setDiscountType('percent'); setDiscountValue(value => Math.min(100, value)); }}
                      className={`flex-1 py-1.5 rounded-lg font-bold text-xs ${
                        discountType === 'percent' ? 'bg-[#176645] text-white' : 'bg-white border text-slate-700'
                      }`}
                    >
                      Pourcentage (%)
                    </button>
                    <button
                      type="button"
                      onClick={() => setDiscountType('amount')}
                      className={`flex-1 py-1.5 rounded-lg font-bold text-xs ${
                        discountType === 'amount' ? 'bg-[#176645] text-white' : 'bg-white border text-slate-700'
                      }`}
                    >
                      Montant (F)
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 uppercase mb-1">
                    Valeur remise
                  </label>
                  <input
                    type="number"
                    min="0"
                    max={discountType === 'percent' ? 100 : undefined}
                    step="1"
                    value={discountValue}
                    onChange={(e) => {
                      const entered = parseFloat(e.target.value) || 0;
                      setDiscountValue(Math.max(0, discountType === 'percent' ? Math.min(100, entered) : entered));
                    }}
                    className="w-full p-1.5 rounded-lg border border-slate-300 bg-white font-bold text-right"
                  />
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
                <div className="flex justify-between text-slate-600">
                  <span>Sous-total avant remises :</span>
                  <span className="font-bold tabular-nums">{subtotal.toLocaleString('fr-FR')} FCFA</span>
                </div>
                {lineDiscountAmount > 0 && <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Remises par article :</span>
                  <span className="tabular-nums">−{lineDiscountAmount.toLocaleString('fr-FR')} FCFA</span>
                </div>}
                {generalDiscountAmount > 0 && <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Remise générale :</span>
                  <span className="tabular-nums">−{generalDiscountAmount.toLocaleString('fr-FR')} FCFA</span>
                </div>}
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>Total des remises :</span>
                  <span className="tabular-nums">-{discountAmount.toLocaleString('fr-FR')} FCFA</span>
                </div>
                <div className="border-t pt-1 flex justify-between font-black text-slate-900 text-sm">
                  <span>Total après remises :</span>
                  <span className="text-[#176645] tabular-nums">{finalTotalBeforeCss.toLocaleString('fr-FR')} FCFA</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1 text-[11px] text-slate-600">
                  <span>TVA</span><span>0 % · non appliquée</span>
                </div>
                <label className="flex cursor-pointer items-start gap-2 border-t border-slate-200 pt-2 text-[11px] text-slate-700">
                  <input type="checkbox" checked={applyCssToQuote} onChange={event => setApplyCssToQuote(event.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-700" />
                  <span><strong className="block">Appliquer la CSS 1 % (C2S) · facultatif</strong><span className="text-slate-500">{applyCssToQuote ? `Ajoutée : ${quoteCssAmount.toLocaleString('fr-FR')} FCFA.` : 'Non ajoutée au total tant que la case n’est pas cochée.'}</span></span>
                </label>
                <div className="flex justify-between text-[11px] text-slate-600"><span>CSS 1 % (C2S)</span><span>{quoteCssAmount.toLocaleString('fr-FR')} FCFA</span></div>
                <div className="flex justify-between border-t pt-1 font-black text-slate-900 text-sm"><span>Total à payer</span><span className="tabular-nums">{finalTotal.toLocaleString('fr-FR')} FCFA</span></div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 uppercase mb-1">
                  Conditions particulières
                </label>
                <textarea
                  rows={2}
                  placeholder="Ex: Livraison prioritaire offerte, paiement à 30 jours..."
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-300"
                />
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                onClick={() => { setIsCreateModalOpen(false); setMobileQuoteView('portfolio'); }}
                className="py-2 px-4 rounded-xl border border-slate-200 text-slate-600 font-medium"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleCreateQuote('Brouillon')}
                className="py-2 px-4 rounded-xl border border-emerald-200 bg-white text-emerald-900 font-bold disabled:opacity-50"
              >
                {submitting ? 'Enregistrement…' : 'Enregistrer le brouillon'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="py-2 px-5 rounded-xl bg-[#176645] hover:bg-[#125238] text-white font-bold shadow-md"
              >
                {submitting ? 'Création...' : 'Créer la proforma'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
