import React, { useEffect, useRef, useState } from 'react';
import { 
  X, 
  CreditCard, 
  FileText, 
  Truck, 
  CheckCircle2, 
  AlertCircle, 
  DollarSign, 
  Receipt, 
  Camera, 
  UserCheck, 
  Clock,
  Plus,
  Download,
  Pencil,
  Trash2,
} from 'lucide-react';
import { Order, User, Courier, PaymentInstallment, InvoiceRecord, InvoiceLineItem, Product, OrderRemainderClosure } from '../types';
import { formatCollectionDueDate, getOrderCreditBalance, getOrderPaidAmount, getOrderRemainingBalance, isCollectionOverdue } from '../utils/orderFinance';
import { getOrderBillingTotal } from '../utils/orderFulfillment';
import { normalizeCourierPhone } from '../utils/courierDirectory';
import { logAuditEvent } from '../utils/auditLogger';
import { downloadDeliveryNotePdf, downloadInvoiceProjectPdf } from '../utils/pdfGenerator';
import { formatProductNameWithVariant } from '../utils/productDisplay';
import { api } from '../api';
import { getInvoiceReadyLineItems, getOrderAllocatedStockRemaining, getOrderClosableShortage, getOrderDeliveredQuantity, getOrderRemainingQuantity } from '../utils/orderFulfillment';
import { calculateInvoiceTaxAmounts } from '../utils/invoiceTax';
import { normalizeText } from '../utils/search';
import { formatInvoiceDate } from '../utils/formatInvoiceDate';
import { formatProductReference } from '../utils/productDisplay';
import { getFacilityDisplayName } from '../utils/facilityDisplay';

interface OrderFinanceModalProps {
  order: Order;
  currentUser: User;
  products: Product[];
  canViewInvoices: boolean;
  canManageInvoices: boolean;
  canManageInvoiceCorrections: boolean;
  canViewPayments: boolean;
  canManagePayments: boolean;
  canManageCollectionDate: boolean;
  canManageLogistics: boolean;
  initialTab?: 'installments' | 'invoices' | 'delivery' | 'partial';
  onClose: () => void;
  onUpdateOrder: (updated: Order) => Promise<Order | void> | Order | void;
  onOrderUpdated: (updated: Order) => void;
}

const PAYMENT_METHOD_LABELS: Record<PaymentInstallment['paymentMethod'], string> = {
  especes: 'Espèces',
  airtel_money: 'Airtel Money',
  moov_money: 'Moov Money',
  virement: 'Virement',
  cheque: 'Chèque',
};

export const OrderFinanceModal: React.FC<OrderFinanceModalProps> = ({
  order,
  currentUser,
  products,
  canViewInvoices,
  canManageInvoices,
  canManageInvoiceCorrections,
  canViewPayments,
  canManagePayments,
  canManageCollectionDate,
  canManageLogistics,
  initialTab,
  onClose,
  onUpdateOrder,
  onOrderUpdated
}) => {
  const availableTabs = [
    ...(canViewPayments || canManageCollectionDate ? ['installments' as const] : []),
    ...(canViewInvoices ? ['invoices' as const] : []),
    ...(canManageLogistics ? ['delivery' as const, 'partial' as const] : []),
  ];
  const [activeTab, setActiveTab] = useState<'installments' | 'invoices' | 'delivery' | 'partial'>(
    initialTab && availableTabs.includes(initialTab) ? initialTab : availableTabs[0] || 'invoices'
  );
  const [isSaving, setIsSaving] = useState(false);
  const paymentSubmitLockRef = useRef(false);
  const invoiceSubmitLockRef = useRef(false);
  const deliverySubmitLockRef = useRef(false);
  const [saveError, setSaveError] = useState('');
  const [couriers, setCouriers] = useState<Courier[]>([]);
  const [courierDirectoryError, setCourierDirectoryError] = useState('');

  // Installment State
  const [installmentAmount, setInstallmentAmount] = useState(String(Math.round(order.estimatedTotal / 2)));
  const [installmentType, setInstallmentType] = useState<'acompte' | 'solde'>('acompte');
  const [installmentMethod, setInstallmentMethod] = useState<'especes' | 'airtel_money' | 'moov_money' | 'virement' | 'cheque'>('airtel_money');
  const [installmentRef, setInstallmentRef] = useState('');
  const [installmentReceiptVerified, setInstallmentReceiptVerified] = useState(false);
  const [collectionDueDate, setCollectionDueDate] = useState(order.collectionDueDate || '');

  // Invoice State
  const [invoiceType, setInvoiceType] = useState<'facture' | 'avoir'>('facture');
  const [invoiceCssApplied, setInvoiceCssApplied] = useState(false);
  const [includeStampOnInvoice, setIncludeStampOnInvoice] = useState(false);
  const [payInvoiceInFull, setPayInvoiceInFull] = useState(false);
  const [invoicePaymentMethod, setInvoicePaymentMethod] = useState<PaymentInstallment['paymentMethod']>('especes');
  const [invoicePaymentReference, setInvoicePaymentReference] = useState('');
  const [invoicePaymentConfirmed, setInvoicePaymentConfirmed] = useState(false);
  const [invoiceLinePriceOverrides, setInvoiceLinePriceOverrides] = useState<Record<string, string>>({});
  useEffect(() => {
    setInvoiceLinePriceOverrides({});
    setInvoiceCssApplied(false);
  }, [order.id]);
  const [creditReason, setCreditReason] = useState('');
  const [editingInvoiceId, setEditingInvoiceId] = useState<string | null>(null);
  const [correctionReason, setCorrectionReason] = useState('');
  const [correctionDate, setCorrectionDate] = useState('');
  const [correctionCssApplied, setCorrectionCssApplied] = useState(true);
  const [correctionLines, setCorrectionLines] = useState<InvoiceLineItem[]>([]);
  const [correctionProductQueries, setCorrectionProductQueries] = useState<Record<number, string>>({});
  const [additionalInvoiceProductQuery, setAdditionalInvoiceProductQuery] = useState('');
  const [additionalInvoiceProductId, setAdditionalInvoiceProductId] = useState('');
  const [additionalInvoiceVariant, setAdditionalInvoiceVariant] = useState('');
  const [additionalInvoiceQuantity, setAdditionalInvoiceQuantity] = useState('1');
  const [additionalInvoiceUnitPrice, setAdditionalInvoiceUnitPrice] = useState('');
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<string | null>(null);
  const [invoiceDownloadError, setInvoiceDownloadError] = useState('');
  const [downloadingDeliveryNote, setDownloadingDeliveryNote] = useState(false);
  const [deliveryNoteError, setDeliveryNoteError] = useState('');
  const [remainderResponseNote, setRemainderResponseNote] = useState('');
  const [isSavingRemainderResponse, setIsSavingRemainderResponse] = useState(false);
  const [remainderClosureQuantities, setRemainderClosureQuantities] = useState<Record<number, string>>({});
  const [remainderAgreementContact, setRemainderAgreementContact] = useState(order.customer.contactName || '');
  const [remainderAgreementNote, setRemainderAgreementNote] = useState('');
  const [isSavingRemainderClosure, setIsSavingRemainderClosure] = useState(false);
  const remainderClosureSubmitLockRef = useRef(false);

  // Delivery Proof State
  const [selectedCourierId, setSelectedCourierId] = useState(order.courier?.courierId || '');
  const [customerOrderNumber, setCustomerOrderNumber] = useState(order.customerOrderNumber || '');
  const [receivedByName, setReceivedByName] = useState(order.deliveryProof?.receivedBy || order.customer.contactName || '');
  const [signatureText, setSignatureText] = useState(order.deliveryProof?.signatureUrl || 'Émargé sur bon de livraison papier');
  const [photoProof, setPhotoProof] = useState(order.deliveryProof?.photoUrl || '');

  // Partial Delivery State
  const [partialNotes, setPartialNotes] = useState(order.partialDeliveryNotes || '');
  const [showPartialNotes, setShowPartialNotes] = useState(Boolean(order.partialDeliveryNotes));
  const [deliveryQuantities, setDeliveryQuantities] = useState<Record<number, string>>({});
  const [unreservedStockSaleItems, setUnreservedStockSaleItems] = useState<Record<number, boolean>>({});

  useEffect(() => {
    setIncludeStampOnInvoice(false);
  }, [order.id]);

  useEffect(() => {
    setCustomerOrderNumber(order.customerOrderNumber || '');
  }, [order.id, order.customerOrderNumber]);

  useEffect(() => {
    if (!canManageLogistics) return;
    let active = true;
    void api.getCourierDirectory().then((directory) => {
      if (!active) return;
      const activeCouriers = directory.filter((courier) => courier.active !== false);
      setCouriers(activeCouriers);
      setCourierDirectoryError('');
      const currentPhone = normalizeCourierPhone(order.courier?.phone);
      const selected = activeCouriers.find((courier) =>
        courier.id === order.courier?.courierId || normalizeCourierPhone(courier.phone) === currentPhone
      );
      setSelectedCourierId(selected?.id || activeCouriers[0]?.id || '');
    }).catch((error) => {
      if (active) setCourierDirectoryError(error instanceof Error ? error.message : 'Impossible de charger l’annuaire des coursiers.');
    });
    return () => { active = false; };
  }, [canManageLogistics, order.id, order.courier?.courierId, order.courier?.phone]);

  const totalPaid = getOrderPaidAmount(order);
  const remainingDue = getOrderRemainingBalance(order);
  const customerCredit = getOrderCreditBalance(order);
  const deliveryTrackingActive = (order.deliveryFulfillments || []).length > 0;
  const hasInvoiceDocument = (order.invoices || []).some((invoice) => invoice.type === 'facture');
  const invoiceReadyLines = getInvoiceReadyLineItems(order);
  const invoiceReadyTotal = invoiceReadyLines.reduce((sum, line) => sum + line.lineTotal, 0);
  const invoiceDraftLineKey = (line: InvoiceLineItem, index: number) => `${line.itemIndex}:${line.productId}:${index}`;
  const invoiceDraftLines = invoiceReadyLines.map((line, index) => {
    const rawOverride = invoiceLinePriceOverrides[invoiceDraftLineKey(line, index)];
    if (rawOverride === undefined) return line;
    const unitPrice = Math.max(0, Math.trunc(Number(rawOverride) || 0));
    const quantity = Math.max(0, Math.trunc(Number(line.quantity) || 0));
    const originalGross = Math.max(0, Math.trunc(Number(line.unitPrice) || 0)) * quantity;
    const originalSavings = Math.max(0, Math.trunc(Number(line.savings) || (originalGross - line.lineTotal)));
    const discountPercent = line.discountPercent !== undefined
      ? Math.min(100, Math.max(0, Number(line.discountPercent) || 0))
      : originalGross > 0 ? Math.min(100, Math.max(0, originalSavings / originalGross * 100)) : 0;
    const savings = Math.round(unitPrice * quantity * discountPercent / 100);
    return { ...line, unitPrice, savings, lineTotal: Math.max(0, unitPrice * quantity - savings) };
  });
  const invoiceDraftTotal = invoiceDraftLines.reduce((sum, line) => sum + line.lineTotal, 0);
  const invoicePreviewTaxes = calculateInvoiceTaxAmounts(invoiceDraftTotal, invoiceCssApplied);
  const invoicePreviewRecord: InvoiceRecord = {
    id: 'invoice-preview',
    orderId: order.id,
    orderReference: order.reference,
    type: 'facture',
    number: '',
    issueDate: new Date().toISOString().slice(0, 10),
    clientFacilityName: order.customer.invoiceName || order.customer.facilityName,
    customerOrderNumber: customerOrderNumber.trim() || undefined,
    tvaRate: invoicePreviewTaxes.tvaRate,
    tvaAmount: invoicePreviewTaxes.tvaAmount,
    cssRate: invoicePreviewTaxes.cssRate,
    cssAmount: invoicePreviewTaxes.cssAmount,
    totalHT: invoicePreviewTaxes.totalHT,
    totalTTC: invoicePreviewTaxes.totalTTC,
    lineItems: invoiceDraftLines,
  };
  const fullInvoicePaymentAmount = invoiceDraftTotal > 0
    ? Math.max(0, getOrderBillingTotal({ ...order, invoices: [...(order.invoices || []), invoicePreviewRecord] }) - totalPaid)
    : 0;
  const collectionOverdue = canViewPayments && isCollectionOverdue({ ...order, collectionDueDate: collectionDueDate || undefined });
  const latestClientRemainderRequest = order.clientRemainderRequests?.[order.clientRemainderRequests.length - 1];
  const invoiceBeingCorrected = order.invoices?.find((invoice) => invoice.id === editingInvoiceId);
  const additionalInvoiceProduct = products.find((product) => product.id === additionalInvoiceProductId);
  const additionalInvoiceProductMatches = products.filter((product) => {
    const query = normalizeText(additionalInvoiceProductQuery);
    return !query || normalizeText([
      product.name,
      product.reference || '',
      product.brand || '',
      product.category,
      product.variants.map((variant) => variant.label).join(' '),
    ].join(' ')).includes(query);
  }).slice(0, 100);
  const clientRemainderChoiceLabels = {
    continue_partial: 'Recevoir les articles disponibles puis le reste',
    wait_for_restock: 'Attendre que les articles manquants soient disponibles',
    cancel_remaining: 'Demander l’annulation des articles manquants',
    request_equivalent: 'Demander une proposition d’article équivalent',
  };

  const saveUpdatedOrder = async (updatedOrder: Order): Promise<Order | null> => {
    setIsSaving(true);
    setSaveError('');
    try {
      const savedOrder = await onUpdateOrder(updatedOrder);
      return savedOrder || updatedOrder;
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'L’enregistrement a échoué. Réessayez.');
      return null;
    } finally {
      setIsSaving(false);
    }
  };

  const handleReviewClientRemainderRequest = async (decision: 'accepted' | 'declined') => {
    if (!canManageLogistics || !latestClientRemainderRequest || latestClientRemainderRequest.status !== 'pending' || !remainderResponseNote.trim() || isSavingRemainderResponse) return;
    setIsSavingRemainderResponse(true);
    setSaveError('');
    try {
      const updatedOrder = await api.respondToClientRemainderRequest(order.id, latestClientRemainderRequest.id, decision, remainderResponseNote.trim());
      onOrderUpdated(updatedOrder);
      setRemainderResponseNote('');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'La décision n’a pas pu être enregistrée. Réessayez.');
    } finally {
      setIsSavingRemainderResponse(false);
    }
  };

  const handleCloseRemainderByPhone = async () => {
    if (!canManageLogistics || isSavingRemainderClosure || remainderClosureSubmitLockRef.current) return;
    const contactName = remainderAgreementContact.trim();
    const note = remainderAgreementNote.trim();
    const requestedClosures = Object.entries(remainderClosureQuantities).flatMap(([rawIndex, rawQuantity]) => {
      const itemIndex = Number(rawIndex);
      const quantity = Number(rawQuantity);
      return Number.isSafeInteger(quantity) && quantity > 0 ? [{ itemIndex, quantity }] : [];
    });
    if (requestedClosures.length === 0 || !contactName || note.length < 3) {
      setSaveError('Indiquez les unités à clôturer, le nom du client joint et le contenu de son accord téléphonique.');
      return;
    }
    const shortageExceeded = requestedClosures.find(({ itemIndex, quantity }) => quantity > getOrderClosableShortage(order, itemIndex));
    if (shortageExceeded) {
      setSaveError(`La quantité clôturée dépasse le manque non réservé pour « ${order.items[shortageExceeded.itemIndex]?.productName || 'cet article'} ».`);
      return;
    }
    remainderClosureSubmitLockRef.current = true;
    setIsSavingRemainderClosure(true);
    try {
      const closures: OrderRemainderClosure[] = requestedClosures.map(({ itemIndex, quantity }) => {
        const item = order.items[itemIndex];
        const quantityBefore = Math.max(0, Math.trunc(Number(item.quantity) || 0));
        const quantityAfter = Math.max(0, quantityBefore - quantity);
        const lineTotalBefore = Math.max(0, Math.trunc(Number(item.total) || 0));
        return {
          id: globalThis.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
            const value = Math.floor(Math.random() * 16);
            return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16);
          }),
          itemIndex,
          productName: item.productName,
          variant: item.variant,
          quantity,
          quantityBefore,
          quantityAfter,
          lineTotalBefore,
          lineTotalAfter: quantityBefore > 0 ? Math.round(lineTotalBefore * quantityAfter / quantityBefore) : 0,
          contactMethod: 'telephone',
          agreedByName: contactName,
          note,
          agreedAt: new Date().toISOString(),
          recordedById: currentUser.id,
          recordedByName: currentUser.contactName || currentUser.facilityName || 'Collaborateur Gloryday',
        };
      });
      if (!await saveUpdatedOrder({ ...order, remainderClosures: [...(order.remainderClosures || []), ...closures] })) return;
      setRemainderClosureQuantities({});
      setRemainderAgreementNote('');
      logAuditEvent(
        currentUser,
        'statut_commande',
        'Reliquat clôturé après accord téléphonique',
        order.reference,
        closures.map((closure) => `${closure.quantity} × ${closure.productName} annulé(s), ${closure.quantityAfter} conservé(s) après accord de ${closure.agreedByName}`).join(' ; '),
      );
    } finally {
      remainderClosureSubmitLockRef.current = false;
      setIsSavingRemainderClosure(false);
    }
  };

  const handleAddInstallment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManagePayments || paymentSubmitLockRef.current || !installmentReceiptVerified || (installmentMethod !== 'especes' && !installmentRef.trim())) return;
    const cleanInstallmentAmount = Number(installmentAmount);
    if (!Number.isSafeInteger(cleanInstallmentAmount) || cleanInstallmentAmount <= 0 || cleanInstallmentAmount > remainingDue) {
      setSaveError(`Saisissez un montant entier compris entre 1 et ${remainingDue.toLocaleString('fr-FR')} FCFA.`);
      return;
    }
    paymentSubmitLockRef.current = true;
    try {

    const newInst: PaymentInstallment = {
      id: globalThis.crypto?.randomUUID?.() || `INST-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      type: installmentType,
      amount: cleanInstallmentAmount,
      paymentMethod: installmentMethod,
      transactionReference: installmentMethod === 'especes' ? '' : installmentRef.trim(),
      verificationConfirmed: true,
      status: 'valide',
      paidAt: new Date().toISOString(),
      validatedBy: currentUser.contactName || currentUser.facilityName
    };

    const updatedInstallments = [...(order.installments || []), newInst];
    const newTotalPaid = totalPaid + newInst.amount;
    const isNowFullyPaid = newTotalPaid >= getOrderBillingTotal(order);

    const updatedOrder: Order = {
      ...order,
      installments: updatedInstallments,
      amountPaid: newTotalPaid,
      isPaid: isNowFullyPaid,
      collectionDueDate: isNowFullyPaid ? undefined : order.collectionDueDate,
    };

    if (!await saveUpdatedOrder(updatedOrder)) return;
    if (isNowFullyPaid) setCollectionDueDate('');
    setInstallmentAmount('');
    setInstallmentReceiptVerified(false);

    logAuditEvent(
      currentUser,
      'validation_paiement',
      'Paiement Échelonné Commande',
      order.reference,
      `Enregistrement ${installmentType.toUpperCase()} de ${cleanInstallmentAmount.toLocaleString('fr-FR')} FCFA (${installmentMethod}) pour ${order.customer.facilityName}`,
      `Reste dû: ${remainingDue}`,
      `Nouveau total payé: ${newTotalPaid}`
    );

    setInstallmentRef('');
    } finally {
      paymentSubmitLockRef.current = false;
    }
  };

  const handleSaveCollectionDueDate = async () => {
    if (!canManageCollectionDate) return;
    const effectiveDueDate = canViewPayments && remainingDue <= 0 ? undefined : collectionDueDate || undefined;
    const updatedOrder: Order = { ...order, collectionDueDate: effectiveDueDate };
    if (!await saveUpdatedOrder(updatedOrder)) return;
    setCollectionDueDate(effectiveDueDate || '');
    logAuditEvent(
      currentUser,
      'mise_a_jour_financiere',
      'Échéance de recouvrement',
      order.reference,
      `Échéance de recouvrement mise à jour pour ${order.customer.facilityName}`,
      order.collectionDueDate ? formatCollectionDueDate(order.collectionDueDate) : 'Aucune échéance',
      collectionDueDate ? formatCollectionDueDate(collectionDueDate) : 'Échéance supprimée'
    );
  };
  const handleCreateInvoiceOrCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageInvoices || invoiceSubmitLockRef.current) return;
    invoiceSubmitLockRef.current = true;
    try {
    const isFacture = invoiceType === 'facture';

    const lineItems = isFacture ? invoiceDraftLines : [];
    if (isFacture && lineItems.some((line) => !Number.isSafeInteger(line.unitPrice) || line.unitPrice < 0 || line.unitPrice * line.quantity > 1_000_000_000)) {
      setSaveError('Chaque prix unitaire doit être entier, positif et rester sous la limite autorisée pour sa quantité.');
      return;
    }
    const merchandiseTotal = lineItems.reduce((sum, line) => sum + line.lineTotal, 0);
    const baseAmount = isFacture ? merchandiseTotal : getOrderBillingTotal(order);
    const taxAmounts = isFacture
      ? calculateInvoiceTaxAmounts(baseAmount, invoiceCssApplied)
      : { totalHT: baseAmount, tvaRate: 0, tvaAmount: 0, cssRate: 0, cssAmount: 0, totalTTC: baseAmount };
    if (isFacture && taxAmounts.totalTTC <= 0) {
      setSaveError('Aucun article commandé non facturé ne peut être ajouté à cette facture.');
      return;
    }

    const newDoc: InvoiceRecord = {
      id: `DOC-${Date.now()}`,
      orderId: order.id,
      orderReference: order.reference,
      type: invoiceType,
      number: '',
      issueDate: new Date().toISOString().slice(0, 10),
      clientFacilityName: order.customer.invoiceName || order.customer.facilityName,
      customerOrderNumber: customerOrderNumber.trim() || undefined,
      tvaRate: taxAmounts.tvaRate,
      tvaAmount: taxAmounts.tvaAmount,
      cssRate: taxAmounts.cssRate,
      cssAmount: taxAmounts.cssAmount,
      totalHT: taxAmounts.totalHT,
      totalTTC: taxAmounts.totalTTC,
      lineItems: isFacture ? lineItems : undefined,
      deliveryFee: 0,
      includeStamp: includeStampOnInvoice,
      reason: isFacture ? undefined : (creditReason.trim() || 'Retour dispositifs / ajustement tarifaire')
    };

    const invoicesAfterCreation = [...(order.invoices || []), newDoc];
    const billingTotalAfterCreation = getOrderBillingTotal({ ...order, invoices: invoicesAfterCreation });
    const paidBeforeCreation = getOrderPaidAmount(order);
    const paymentAmount = payInvoiceInFull && isFacture
      ? Math.max(0, billingTotalAfterCreation - paidBeforeCreation)
      : 0;
    if (payInvoiceInFull && isFacture && !canManagePayments) {
      setSaveError('Votre profil ne peut pas enregistrer le règlement. Demandez l’accès « Gérer les paiements ».');
      return;
    }
    if (paymentAmount > 0 && (!invoicePaymentConfirmed || (invoicePaymentMethod !== 'especes' && !invoicePaymentReference.trim()))) {
      setSaveError(invoicePaymentMethod === 'especes'
        ? 'Confirmez que le règlement en espèces a bien été reçu.'
        : 'Confirmez la réception des fonds et indiquez le numéro du reçu ou la référence du paiement.');
      return;
    }
    const paidInvoiceInstallment: PaymentInstallment | undefined = paymentAmount > 0 ? {
      id: globalThis.crypto?.randomUUID?.() || `INST-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      type: 'solde',
      amount: paymentAmount,
      paymentMethod: invoicePaymentMethod,
      transactionReference: invoicePaymentMethod === 'especes' ? '' : invoicePaymentReference.trim(),
      verificationConfirmed: true,
      status: 'valide',
      paidAt: new Date().toISOString(),
      validatedBy: currentUser.contactName || currentUser.facilityName,
    } : undefined;
    const installmentsAfterCreation = paidInvoiceInstallment
      ? [...(order.installments || []), paidInvoiceInstallment]
      : order.installments;
    const paidAfterCreation = paidBeforeCreation + paymentAmount;
    const isPaidAfterCreation = paidAfterCreation >= billingTotalAfterCreation;

    const updatedOrder: Order = {
      ...order,
      invoices: invoicesAfterCreation,
      installments: installmentsAfterCreation,
      amountPaid: paidAfterCreation,
      isPaid: isPaidAfterCreation,
      collectionDueDate: isPaidAfterCreation ? undefined : order.collectionDueDate,
    };

    const savedOrder = await saveUpdatedOrder(updatedOrder);
    if (!savedOrder) return;
    const savedInvoice = savedOrder.invoices?.find((invoice) => invoice.id === newDoc.id) || newDoc;
    setIncludeStampOnInvoice(false);
    setPayInvoiceInFull(false);
    setInvoicePaymentReference('');
    setInvoicePaymentConfirmed(false);

    logAuditEvent(
      currentUser,
      'export_donnees',
      'Facturation B2B',
      order.reference,
      `Émission de ${invoiceType === 'facture' ? 'Facture' : 'Avoir'} ${savedInvoice.number} (${taxAmounts.totalTTC.toLocaleString('fr-FR')} FCFA TTC)`
    );
    if (paidInvoiceInstallment) {
      logAuditEvent(
        currentUser,
        'validation_paiement',
        'Règlement intégral de facture',
        order.reference,
        `Paiement intégral de ${paymentAmount.toLocaleString('fr-FR')} F CFA par ${invoicePaymentMethod}${invoicePaymentReference.trim() ? ` · ${invoicePaymentReference.trim()}` : ''}`,
      );
    }
    } finally {
      invoiceSubmitLockRef.current = false;
    }
  };

  const beginInvoiceCorrection = (invoice: InvoiceRecord) => {
    if (!canManageInvoiceCorrections || invoice.type !== 'facture' || !invoice.lineItems?.length || invoice.correctedByInvoiceId) return;
    setSaveError('');
    setCorrectionReason('');
    setCorrectionDate(invoice.issueDate || new Date().toISOString().slice(0, 10));
    setCorrectionCssApplied(invoice.cssRate === undefined ? true : Number(invoice.cssRate) > 0);
    setCustomerOrderNumber(invoice.customerOrderNumber || order.customerOrderNumber || '');
    setCorrectionProductQueries({});
    setAdditionalInvoiceProductQuery('');
    setAdditionalInvoiceProductId('');
    setAdditionalInvoiceVariant('');
    setAdditionalInvoiceQuantity('1');
    setAdditionalInvoiceUnitPrice('');
    setCorrectionLines(invoice.lineItems.map((line) => ({ ...line })));
    setEditingInvoiceId(invoice.id);
  };

  const selectAdditionalInvoiceProduct = (productId: string) => {
    const product = products.find((candidate) => candidate.id === productId);
    setAdditionalInvoiceProductId(productId);
    const firstVariant = product?.variants[0];
    setAdditionalInvoiceVariant(firstVariant?.label || '');
    setAdditionalInvoiceUnitPrice(String(Math.max(0, Math.trunc(Number(firstVariant?.price) || 0))));
  };

  const addInvoiceCorrectionLine = () => {
    const product = products.find((candidate) => candidate.id === additionalInvoiceProductId);
    const variant = product?.variants.find((candidate) => candidate.label === additionalInvoiceVariant);
    const quantity = Math.trunc(Number(additionalInvoiceQuantity));
    const unitPrice = Math.trunc(Number(additionalInvoiceUnitPrice));
    if (!product || !variant || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1_000_000 || !Number.isSafeInteger(unitPrice) || unitPrice < 0 || unitPrice > 1_000_000_000 || unitPrice * quantity > 1_000_000_000) {
      setSaveError('Choisissez un produit et un conditionnement, puis vérifiez la quantité et le prix.');
      return;
    }
    const itemIndex = Math.max(-1, ...correctionLines.map((line) => line.itemIndex)) + 1;
    setCorrectionLines((previous) => [...previous, {
      itemIndex,
      productId: product.id,
      productReference: product.reference,
      productName: product.name,
      variant: variant.label,
      quantity,
      unitPrice,
      lineTotal: unitPrice * quantity,
      isAddedToInvoice: true,
      isQuote: false,
    }]);
    setSaveError('');
    setAdditionalInvoiceProductQuery('');
    setAdditionalInvoiceProductId('');
    setAdditionalInvoiceVariant('');
    setAdditionalInvoiceQuantity('1');
    setAdditionalInvoiceUnitPrice('');
  };

  const changeCorrectionProduct = (lineIndex: number, productId: string) => {
    const product = products.find((candidate) => candidate.id === productId);
    if (!product) return;
    const variant = product.variants[0];
    const unitPrice = Math.max(0, Math.trunc(Number(variant?.price) || 0));
    setCorrectionLines((previous) => previous.map((line, index) => index === lineIndex ? {
      ...line,
      productId: product.id,
      productReference: product.reference,
      productName: product.name,
      variant: variant?.label || 'Unité',
      unitPrice,
      lineTotal: unitPrice * line.quantity,
      savings: undefined,
      discountPercent: undefined,
      isQuote: false,
    } : line));
  };

  const changeCorrectionVariant = (lineIndex: number, variantLabel: string) => {
    setCorrectionLines((previous) => previous.map((line, index) => {
      if (index !== lineIndex) return line;
      const product = products.find((candidate) => candidate.id === line.productId);
      const variant = product?.variants.find((candidate) => candidate.label === variantLabel);
      if (!variant) return { ...line, variant: variantLabel };
      const unitPrice = Math.max(0, Math.trunc(Number(variant.price) || 0));
      return {
        ...line,
        variant: variant.label,
        unitPrice,
        lineTotal: unitPrice * line.quantity,
        savings: undefined,
        discountPercent: undefined,
      };
    }));
  };

  const changeCorrectionPrice = (lineIndex: number, rawValue: string) => {
    const unitPrice = rawValue === '' ? 0 : Math.max(0, Math.trunc(Number(rawValue) || 0));
    setCorrectionLines((previous) => previous.map((line, index) => index === lineIndex ? {
      ...line,
      unitPrice,
      lineTotal: unitPrice * line.quantity,
      savings: undefined,
      discountPercent: undefined,
    } : line));
  };

  const handleCorrectInvoice = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!invoiceBeingCorrected || !canManageInvoiceCorrections || !correctionReason.trim() || correctionLines.length === 0 || invoiceSubmitLockRef.current) return;
    invoiceSubmitLockRef.current = true;
    setIsSaving(true);
    setSaveError('');
    try {
      const savedOrder = await api.correctInvoice(order.id, {
        correctionId: crypto.randomUUID(),
        invoiceId: invoiceBeingCorrected.id,
        reason: correctionReason.trim(),
        issueDate: correctionDate,
        customerOrderNumber: customerOrderNumber.trim() || undefined,
        applyCss: correctionCssApplied,
        lineItems: correctionLines,
      });
      onOrderUpdated(savedOrder);
      setEditingInvoiceId(null);
      setCorrectionLines([]);
      setCorrectionReason('');
      setCorrectionDate('');
      setCorrectionProductQueries({});
      setAdditionalInvoiceProductQuery('');
      setAdditionalInvoiceProductId('');
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'La facture n’a pas pu être corrigée. Réessayez.');
    } finally {
      invoiceSubmitLockRef.current = false;
      setIsSaving(false);
    }
  };

  const handleDownloadInvoiceProject = async (invoice: InvoiceRecord) => {
    setDownloadingInvoiceId(invoice.id);
    setInvoiceDownloadError('');
    try {
      await downloadInvoiceProjectPdf(order, invoice);
    } catch (error) {
      console.error('Impossible de générer le PDF de facture:', error);
      setInvoiceDownloadError('Le PDF n’a pas pu être créé. Réessayez dans un instant.');
    } finally {
      setDownloadingInvoiceId(null);
    }
  };

  const handleDownloadDeliveryNote = async () => {
    setDownloadingDeliveryNote(true);
    setDeliveryNoteError('');
    try {
      const normalizedCustomerOrderNumber = customerOrderNumber.trim();
      const orderForDocument: Order = {
        ...order,
        customerOrderNumber: normalizedCustomerOrderNumber || undefined,
      };
      if (normalizedCustomerOrderNumber !== (order.customerOrderNumber || '')) {
        if (!await saveUpdatedOrder(orderForDocument)) {
          setDeliveryNoteError('Le numéro client n’a pas pu être enregistré. Le bon n’a pas été téléchargé.');
          return;
        }
      }
      await downloadDeliveryNotePdf(orderForDocument);
    } catch (error) {
      console.error('Impossible de générer le bon de livraison PDF:', error);
      setDeliveryNoteError(error instanceof Error ? error.message : 'Le bon de livraison PDF n’a pas pu être créé.');
    } finally {
      setDownloadingDeliveryNote(false);
    }
  };

  const handleSaveDeliveryProofAndCourier = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageLogistics) return;
    const courierFound = couriers.find(c => c.id === selectedCourierId);

    const updatedOrder: Order = {
      ...order,
      customerOrderNumber: customerOrderNumber.trim() || undefined,
      courier: courierFound ? {
        courierId: courierFound.id,
        name: courierFound.name,
        phone: courierFound.phone,
        vehicle: courierFound.vehicle,
        matricule: courierFound.matricule
      } : order.courier,
      deliveryProof: {
        receivedBy: receivedByName.trim(),
        signatureUrl: signatureText.trim(),
        photoUrl: photoProof.trim() || undefined,
        timestamp: new Date().toISOString()
      },
      isPartialDelivery: order.isPartialDelivery,
      partialDeliveryNotes: order.partialDeliveryNotes
    };

    if (!await saveUpdatedOrder(updatedOrder)) return;

    logAuditEvent(
      currentUser,
      'statut_commande',
      'Preuve de Livraison & Coursier',
      order.reference,
      `Assignation coursier ${courierFound?.name || 'Inchangé'} et preuve de livraison émargée par ${receivedByName}`
    );

    onClose();
  };

  const handleSaveDeliveryFulfillment = async () => {
    if (!canManageLogistics || isSaving || deliverySubmitLockRef.current) return;
    deliverySubmitLockRef.current = true;
    try {
    const lines = Object.entries(deliveryQuantities).flatMap(([rawIndex, rawQuantity]) => {
      const itemIndex = Number(rawIndex);
      const quantity = Number(rawQuantity);
      const item = order.items[itemIndex];
      const soldWithoutStockReservation = Boolean(item?.isDeferredStock && unreservedStockSaleItems[itemIndex]);
      return Number.isSafeInteger(quantity) && quantity > 0
        ? [{ itemIndex, quantity, ...(soldWithoutStockReservation ? { soldWithoutStockReservation: true } : {}) }]
        : [];
    });
    const notes = partialNotes.trim();
    if (!lines.length && !notes) {
      setSaveError('Saisissez au moins une quantité livrée, ou ajoutez une observation sur le reliquat.');
      return;
    }
    const overLimit = lines.find((line) => line.quantity > getOrderRemainingQuantity(order, line.itemIndex));
    if (overLimit) {
      setSaveError(`La quantité dépasse le reliquat de « ${order.items[overLimit.itemIndex]?.productName || 'cet article'} ».`);
      return;
    }
    if (lines.some((line) => {
      const item = order.items[line.itemIndex];
      return !item || item.isQuote || Number(item.price) <= 0 ||
        (line.soldWithoutStockReservation && !item.isDeferredStock) ||
        (item.isDeferredStock && !line.soldWithoutStockReservation && line.quantity > getOrderAllocatedStockRemaining(order, line.itemIndex));
    })) {
      setSaveError('Un article sur devis doit d’abord être chiffré. Pour une ligne en reliquat, réapprovisionnez d’abord la quantité que vous souhaitez remettre.');
      return;
    }
    const fulfillmentId = globalThis.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
      const value = Math.floor(Math.random() * 16);
      return (char === 'x' ? value : (value & 0x3) | 0x8).toString(16);
    });
    const fulfillment = {
      id: fulfillmentId,
      fulfilledAt: new Date().toISOString(),
      lines,
      notes: notes || undefined,
      recordedById: currentUser.id,
      recordedByName: currentUser.contactName || currentUser.facilityName || 'Collaborateur Gloryday',
    };
    const deliveryFulfillments = [...(order.deliveryFulfillments || []), fulfillment];
    const isPartialDelivery = order.items.some((_, itemIndex) => {
      const delivered = deliveryFulfillments.reduce((sum, record) => sum + record.lines
        .filter((line) => line.itemIndex === itemIndex)
        .reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
      return delivered < order.items[itemIndex].quantity;
    });
    if (!await saveUpdatedOrder({
      ...order,
      deliveryFulfillments,
      isPartialDelivery,
      partialDeliveryNotes: notes || undefined,
    })) return;
    setDeliveryQuantities({});
    setUnreservedStockSaleItems({});
    setPartialNotes('');
    logAuditEvent(
      currentUser,
      'statut_commande',
      'Quantités livrées / reliquat',
      order.reference,
      `${lines.reduce((sum, line) => sum + line.quantity, 0)} unité(s) livrées ; ${isPartialDelivery ? 'reliquat conservé à fournir' : 'commande entièrement livrée'}. ${notes}`
    );
    } finally {
      deliverySubmitLockRef.current = false;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-lg bg-white rounded-3xl shadow-2xl border border-slate-100 overflow-hidden my-auto text-xs">
        {/* Header */}
        <div className="bg-[#0f0f12] text-white p-4 px-5 flex items-center justify-between">
          <div>
            <h2 className="font-bold text-sm text-white flex items-center gap-2">
              <Receipt className="w-4 h-4 text-emerald-400" />
              <span>Gestion Financière & Logistique : {order.reference}</span>
            </h2>
            <p className="text-[11px] text-slate-400">
              {getFacilityDisplayName(order.customer)}{(canViewPayments || canViewInvoices) && <> · Total Commande : <strong className="text-white font-mono">{order.estimatedTotal.toLocaleString('fr-FR')} FCFA</strong></>}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Subtabs */}
        <div className="flex border-b border-slate-200 px-4 gap-2 bg-slate-50 font-semibold py-2">
          {availableTabs.includes('installments') && <button
            type="button"
            onClick={() => setActiveTab('installments')}
            className={`py-1 px-2.5 rounded-lg cursor-pointer ${
              activeTab === 'installments' ? 'bg-[#0f0f12] text-white' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Acomptes & Soldes
          </button>}
          {availableTabs.includes('invoices') && <button
            type="button"
            onClick={() => setActiveTab('invoices')}
            className={`py-1 px-2.5 rounded-lg cursor-pointer ${
              activeTab === 'invoices' ? 'bg-[#0f0f12] text-white' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Facture & Avoir
          </button>}
          {availableTabs.includes('delivery') && <button
            type="button"
            onClick={() => setActiveTab('delivery')}
            className={`py-1 px-2.5 rounded-lg cursor-pointer ${
              activeTab === 'delivery' ? 'bg-[#0f0f12] text-white' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Coursier & Preuve Livraison
          </button>}
          {availableTabs.includes('partial') && <button
            type="button"
            onClick={() => setActiveTab('partial')}
            className={`py-1 px-2.5 rounded-lg cursor-pointer ${
              activeTab === 'partial' ? 'bg-[#0f0f12] text-white' : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            Livraisons & reliquats
          </button>}
        </div>

        <div className="p-4 space-y-4">
          {isSaving && <p role="status" className="text-xs font-semibold text-blue-700">Enregistrement en cours…</p>}
          {saveError && (
            <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
              {saveError}
            </p>
          )}
          {/* TAB 1: INSTALLMENTS */}
          {activeTab === 'installments' && (canViewPayments || canManagePayments || canManageCollectionDate) && (
            <div className="space-y-3">
              {canViewPayments && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-relaxed text-amber-950">
                Un versement n’est comptabilisé qu’après contrôle de la réception réelle. Pour un paiement autre qu’en espèces, renseignez le reçu ou la référence vérifiée ; en espèces, ce numéro n’est pas requis.
              </p>}
              {canViewPayments && <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between font-mono">
                <div>
                  <span className="text-[10px] text-slate-500 uppercase block">Total Encaissé</span>
                  <strong className="text-emerald-700 text-sm">{totalPaid.toLocaleString('fr-FR')} FCFA</strong>
                </div>
                <div className="text-right">
                  <span className="text-[10px] text-slate-500 uppercase block">{hasInvoiceDocument ? 'Solde des factures' : 'Montant à facturer'}</span>
                  <strong className={`text-sm ${(hasInvoiceDocument ? remainingDue : invoiceReadyTotal) > 0 ? 'text-amber-700' : 'text-slate-500'}`}>
                    {(hasInvoiceDocument ? remainingDue : invoiceReadyTotal).toLocaleString('fr-FR')} FCFA
                  </strong>
                </div>
              </div>}

              {(canManageCollectionDate || canViewPayments) && <div className={`rounded-xl border p-3 ${collectionOverdue ? 'border-rose-200 bg-rose-50' : 'border-slate-200 bg-white'}`}>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                  <label className="flex-1 text-[11px] font-bold text-slate-700">
                    Date prévue de recouvrement
                    {canManageCollectionDate ? <input
                      type="date"
                      value={collectionDueDate}
                      onChange={(event) => setCollectionDueDate(event.target.value)}
                      disabled={(canViewPayments && remainingDue <= 0) || isSaving}
                      className={`mt-1 w-full rounded-lg border px-2.5 py-2 text-xs ${collectionOverdue ? 'border-rose-300 bg-white' : 'border-slate-300 bg-slate-50'}`}
                    /> : <span className="mt-1 block rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs">{collectionDueDate ? formatCollectionDueDate(collectionDueDate) : 'Aucune échéance enregistrée'}</span>}
                  </label>
                  {canManageCollectionDate && <button
                    type="button"
                    onClick={() => void handleSaveCollectionDueDate()}
                    disabled={isSaving || (canViewPayments && remainingDue <= 0) || collectionDueDate === (order.collectionDueDate || '')}
                    className="rounded-lg bg-slate-900 px-3 py-2 text-[11px] font-bold text-white transition hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Enregistrer l’échéance
                  </button>}
                </div>
                <p className={`mt-2 text-[10px] font-semibold ${collectionOverdue ? 'text-rose-700' : 'text-slate-500'}`}>
                  {canViewPayments && !hasInvoiceDocument
                    ? 'Aucune facture émise : ce montant reste à facturer ; il ne s’agit pas encore d’une créance à recouvrer.'
                    : canViewPayments && remainingDue <= 0
                      ? 'Commande soldée : aucune relance à prévoir.'
                    : collectionOverdue
                      ? `Échéance dépassée · reste ${remainingDue.toLocaleString('fr-FR')} FCFA à recouvrer.`
                      : 'Le reste dû et cette date apparaîtront dans le suivi client et le tableau admin.'}
                </p>
              </div>}

              {/* History of installments */}
              {canViewPayments && <div className="space-y-1">
                <span className="font-bold text-slate-700 text-[11px]">Historique des encaissements :</span>
                {(!order.installments || order.installments.length === 0) ? (
                  <p className="text-slate-400 italic">Aucun acompte spécifique enregistré (Paiement comptant standard).</p>
                ) : (
                  order.installments.map((inst) => (
                    <div key={inst.id} className="p-2 border border-slate-200 rounded-lg flex items-center justify-between">
                      <div>
                        <span className="font-bold uppercase text-slate-800">{inst.type}</span> · {PAYMENT_METHOD_LABELS[inst.paymentMethod]}
                        {inst.transactionReference && <span className="font-mono text-slate-500 ml-1">({inst.transactionReference})</span>}
                        <span className="block text-[10px] text-slate-500">
                          Vérifié le {new Date(inst.verificationConfirmedAt || inst.paidAt).toLocaleString('fr-FR', { timeZone: 'Africa/Libreville' })}
                          {inst.validatedBy ? ` · par ${inst.validatedBy}` : ''}
                        </span>
                      </div>
                      <strong className="text-emerald-700 font-mono">+{inst.amount.toLocaleString('fr-FR')} F</strong>
                    </div>
                  ))
                )}
              </div>}

              {/* Add installment form */}
              {canManagePayments && remainingDue > 0 && (
                <form onSubmit={handleAddInstallment} className="p-3 border border-slate-200 rounded-xl space-y-2 bg-slate-50/50">
                  <span className="font-bold text-slate-800">Enregistrer un versement (Acompte ou Solde) :</span>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-600 mb-0.5">Type</label>
                      <select
                        value={installmentType}
                        onChange={(e: any) => setInstallmentType(e.target.value)}
                        className="w-full p-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="acompte">Acompte initial</option>
                        <option value="solde">Règlement du solde</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-slate-600 mb-0.5">Montant (FCFA)</label>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        max={remainingDue}
                        required
                        value={installmentAmount}
                        onChange={(e) => setInstallmentAmount(e.target.value)}
                        className="w-full p-1.5 border border-slate-300 rounded-lg font-mono bg-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-slate-600 mb-0.5">Mode de Paiement</label>
                      <select
                        value={installmentMethod}
                        onChange={(e: any) => { setInstallmentMethod(e.target.value); setInstallmentRef(''); setInstallmentReceiptVerified(false); }}
                        className="w-full p-1.5 border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="airtel_money">Airtel Money</option>
                        <option value="moov_money">Moov Money</option>
                        <option value="especes">Espèces</option>
                        <option value="virement">Virement Bancaire (BGFI/UBA)</option>
                        <option value="cheque">Chèque</option>
                      </select>
                    </div>
                    <div>
                      {installmentMethod === 'especes' ? (
                        <p className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-2 text-[10px] leading-relaxed text-slate-600">Paiement en espèces : aucun numéro de reçu à saisir.</p>
                      ) : <>
                        <label className="block text-slate-600 mb-0.5">{installmentMethod === 'cheque' ? 'N° du chèque' : installmentMethod === 'virement' ? 'Référence du virement' : 'Référence de transaction'}</label>
                        <input type="text" required maxLength={120} placeholder={installmentMethod === 'cheque' ? 'Ex. CHQ-2026-0042' : installmentMethod === 'virement' ? 'Ex. VIR-2026-0042' : 'Ex. MP260408...'} value={installmentRef} onChange={(e) => setInstallmentRef(e.target.value)} className="w-full rounded-lg border border-slate-300 bg-white p-1.5 font-mono" />
                      </>}
                    </div>
                  </div>

                  <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-2.5 text-[11px] leading-relaxed text-emerald-950">
                    <input type="checkbox" required checked={installmentReceiptVerified} onChange={(e) => setInstallmentReceiptVerified(e.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-800" />
                    <span>Je confirme que ce montant a réellement été encaissé (ou que le reçu/relevé a été vérifié).</span>
                  </label>

                  <button
                    type="submit"
                    disabled={isSaving || !installmentReceiptVerified || (installmentMethod !== 'especes' && !installmentRef.trim())}
                    className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl cursor-pointer shadow-xs mt-1"
                  >
                    {isSaving ? 'Enregistrement…' : 'Valider l’encaissement'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* TAB 2: INVOICES & AVOIRS */}
          {activeTab === 'invoices' && canViewInvoices && (
            <div className="space-y-3">
              <div className="space-y-1">
                <span className="font-bold text-slate-700 text-[11px]">Historique des factures et avoirs :</span>
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[10px] text-amber-900">
                  Une correction annule l’ancienne facture par un avoir et crée une nouvelle facture. L’historique reste visible; les quantités livrées et le stock ne changent pas.
                </p>
                {deliveryTrackingActive && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50 p-2 text-[11px] text-blue-950">
                    <strong>Facturable à ce jour : {invoiceReadyTotal.toLocaleString('fr-FR')} FCFA.</strong>
                    <span className="block">La facture reprend toute la quantité commandée et non facturée, y compris les articles en reliquat. Le bon de livraison indique séparément les quantités livrées et celles qui restent à fournir.</span>
                    {invoiceReadyLines.length > 0 && <span className="mt-1 block">{invoiceReadyLines.map((line) => `${line.quantity} × ${formatProductNameWithVariant(line.productName, line.variant)}`).join(' · ')}</span>}
                  </div>
                )}
                {(!order.invoices || order.invoices.length === 0) ? (
                  <p className="text-slate-400 italic">Aucune facture ou note d'avoir générée pour cette commande.</p>
                ) : (
                  order.invoices.map((inv) => (
                    <div key={inv.id} className={`p-2.5 border rounded-xl flex items-center justify-between ${inv.correctedByInvoiceId ? 'border-slate-200 bg-slate-50 opacity-80' : 'border-emerald-100 bg-white'}`}>
                      <div>
                        <div className="font-bold text-slate-900 font-mono">{inv.number}</div>
                        <div className="text-[10px] text-slate-500">
                          {inv.type === 'facture' ? 'Facture' : 'Avoir'} · Créé le {formatInvoiceDate(inv.issueDate)}
                          {inv.reason && ` · Motif : ${inv.reason}`}
                          {inv.correctedByInvoiceId && ` · Remplacée par ${order.invoices?.find((item) => item.id === inv.correctedByInvoiceId)?.number || 'une facture corrigée'}`}
                          {inv.correctionOfInvoiceId && ` · Correction de ${order.invoices?.find((item) => item.id === inv.correctionOfInvoiceId)?.number || 'une facture précédente'}`}
                        </div>
                      </div>
                      <div className="text-right">
                        <strong className="font-mono text-slate-900">{inv.totalTTC.toLocaleString('fr-FR')} F CFA</strong>
                        <div className="text-[10px] text-slate-400">TVA {Math.round(inv.tvaRate * 100)}% · CSS {Math.round((inv.cssRate || 0) * 100)}%</div>
                        {canManageInvoiceCorrections && inv.type === 'facture' && !inv.correctedByInvoiceId && inv.lineItems?.length ? (
                          <button
                            type="button"
                            onClick={() => beginInvoiceCorrection(inv)}
                            className="mt-1 mr-1 inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Pencil className="h-3 w-3" /> Corriger
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() => void handleDownloadInvoiceProject(inv)}
                          disabled={downloadingInvoiceId === inv.id}
                          className="mt-1 inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[10px] font-bold text-[#0d44e8] hover:bg-blue-50 disabled:cursor-wait disabled:opacity-60"
                        >
                          <Download className="h-3 w-3" />
                          {downloadingInvoiceId === inv.id ? 'Création…' : `Télécharger ${inv.type === 'facture' ? 'la facture' : 'l’avoir'} PDF`}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
              {customerCredit > 0 && <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[11px] text-amber-950"><strong>Avance à réaffecter ou à rembourser : {customerCredit.toLocaleString('fr-FR')} FCFA.</strong> Les versements existants sont conservés; cette différence ne confirme pas un remboursement.</div>}

              {invoiceBeingCorrected && (
                <form onSubmit={handleCorrectInvoice} className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                  <div>
                    <h3 className="text-sm font-black text-emerald-950">Corriger {invoiceBeingCorrected.number}</h3>
                    <p className="mt-1 text-[10px] leading-4 text-emerald-900">L’ancienne facture sera conservée, annulée par un avoir, puis remplacée. La correction conserve les quantités livrées; elle ne modifie pas le stock.</p>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <label className="block text-[10px] font-bold text-slate-700">Date de la facture corrigée
                      <input type="date" required value={correctionDate} onChange={(event) => setCorrectionDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs" />
                    </label>
                    <label className="block text-[10px] font-bold text-slate-700">N° de commande client (BC) · facultatif
                      <input type="text" maxLength={100} value={customerOrderNumber} onChange={(event) => setCustomerOrderNumber(event.target.value)} placeholder="Ex. BC-2026-0148" className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs" />
                      <span className="mt-1 block text-[9px] font-normal text-slate-500">À renseigner seulement si le client vous a transmis son bon de commande.</span>
                    </label>
                  </div>
                  <div className="space-y-2">
                    {correctionLines.map((line, index) => {
                      const selectedProduct = products.find((product) => product.id === line.productId);
                      const variants = selectedProduct?.variants || [];
                      const productQuery = normalizeText(correctionProductQueries[index] || '');
                      const matchingProducts = products
                        .filter((product) => !productQuery || normalizeText([
                          product.name,
                          product.reference || '',
                          product.brand || '',
                          product.category,
                          product.variants.map((variant) => variant.label).join(' '),
                        ].join(' ')).includes(productQuery))
                        .slice(0, 100);
                      const correctionProductOptions = selectedProduct && !matchingProducts.some((product) => product.id === selectedProduct.id)
                        ? [selectedProduct, ...matchingProducts]
                        : matchingProducts;
                      return (
                        <div key={`${line.itemIndex}-${index}`} className="space-y-2 rounded-lg border border-emerald-100 bg-white p-2.5">
                          <div className="text-[10px] font-bold text-slate-500">Quantité livrée conservée : {line.quantity}</div>
                          <label className="block text-[10px] font-bold text-slate-600">Rechercher le produit de remplacement
                            <input type="search" value={correctionProductQueries[index] || ''} onChange={(event) => setCorrectionProductQueries((previous) => ({ ...previous, [index]: event.target.value }))} placeholder="Nom, référence, marque ou conditionnement…" autoComplete="off" className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs" />
                            <span className="mt-1 block font-normal text-slate-500">{matchingProducts.length} résultat(s). Choisissez ensuite le produit ci-dessous.</span>
                            <select value={line.productId} onChange={(event) => { changeCorrectionProduct(index, event.target.value); setCorrectionProductQueries((previous) => ({ ...previous, [index]: '' })); }} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs">
                              {!selectedProduct && <option value={line.productId}>{line.productName} · ancien produit</option>}
                              {correctionProductOptions.map((product) => <option key={product.id} value={product.id}>{product.reference ? `${product.reference} · ` : ''}{product.name}</option>)}
                            </select>
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block text-[10px] font-bold text-slate-600">Conditionnement
                              {variants.length > 0 ? (
                                <select value={line.variant} onChange={(event) => changeCorrectionVariant(index, event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs">
                                  {!variants.some((variant) => variant.label === line.variant) && <option value={line.variant}>{line.variant} · ancien</option>}
                                  {variants.map((variant) => <option key={variant.label} value={variant.label}>{variant.label}</option>)}
                                </select>
                              ) : <input value={line.variant} onChange={(event) => setCorrectionLines(previous => previous.map((item, itemIndex) => itemIndex === index ? { ...item, variant: event.target.value } : item))} maxLength={120} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs" />}
                            </label>
                            <label className="block text-[10px] font-bold text-slate-600">Prix unitaire (FCFA)
                              <input type="number" min={0} max={1_000_000_000} step={1} required value={line.unitPrice} onChange={(event) => changeCorrectionPrice(index, event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-xs tabular-nums" />
                            </label>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-xs font-black text-slate-800">
                            <span>Ligne : {line.lineTotal.toLocaleString('fr-FR')} F CFA{(line.savings || 0) > 0 && <span className="ml-1 text-[10px] font-medium text-slate-500">· remise conservée {line.savings!.toLocaleString('fr-FR')} F CFA</span>}</span>
                            <button
                              type="button"
                              onClick={() => setCorrectionLines((previous) => previous.length > 1 ? previous.filter((_, itemIndex) => itemIndex !== index) : previous)}
                              disabled={correctionLines.length <= 1}
                              title={correctionLines.length <= 1 ? 'La facture corrigée doit conserver au moins une ligne. Pour retirer toute la facture, utilisez son annulation.' : 'Retirer ce produit de la facture corrigée'}
                              aria-label={`Retirer ${line.productName} de la facture corrigée`}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-200 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40"
                            ><Trash2 className="h-3 w-3" />Retirer</button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="space-y-2 rounded-lg border border-dashed border-emerald-300 bg-white p-2.5">
                    <div className="text-[11px] font-bold text-emerald-950">Ajouter un produit à la facture corrigée</div>
                    <label className="block text-[10px] font-bold text-slate-600">Rechercher un produit
                      <input type="search" value={additionalInvoiceProductQuery} onChange={(event) => setAdditionalInvoiceProductQuery(event.target.value)} placeholder="Nom, référence, marque ou conditionnement…" autoComplete="off" className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs" />
                    </label>
                    <select value={additionalInvoiceProductId} onChange={(event) => selectAdditionalInvoiceProduct(event.target.value)} className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs">
                      <option value="">Choisir le produit ({additionalInvoiceProductMatches.length} résultat(s))</option>
                      {additionalInvoiceProductMatches.map((product) => <option key={product.id} value={product.id}>{formatProductReference(product.reference) ? `${formatProductReference(product.reference)} · ` : ''}{product.name}</option>)}
                    </select>
                    {additionalInvoiceProduct && <div className="grid grid-cols-2 gap-2">
                      <label className="block text-[10px] font-bold text-slate-600">Conditionnement
                        <select value={additionalInvoiceVariant} onChange={(event) => { setAdditionalInvoiceVariant(event.target.value); const nextVariant = additionalInvoiceProduct.variants.find((variant) => variant.label === event.target.value); setAdditionalInvoiceUnitPrice(String(Math.max(0, Math.trunc(Number(nextVariant?.price) || 0)))); }} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs">
                          {additionalInvoiceProduct.variants.map((variant) => <option key={variant.label} value={variant.label}>{variant.label}</option>)}
                        </select>
                      </label>
                      <label className="block text-[10px] font-bold text-slate-600">Quantité / prix unitaire
                        <div className="mt-1 flex gap-1">
                          <input type="number" min={1} max={1_000_000} step={1} value={additionalInvoiceQuantity} onChange={(event) => setAdditionalInvoiceQuantity(event.target.value)} className="w-20 rounded-lg border border-slate-300 p-2 text-xs" aria-label="Quantité du produit ajouté" />
                          <input type="number" min={0} max={1_000_000_000} step={1} value={additionalInvoiceUnitPrice} onChange={(event) => setAdditionalInvoiceUnitPrice(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-300 p-2 text-xs" aria-label="Prix unitaire du produit ajouté en F CFA" />
                        </div>
                      </label>
                    </div>}
                    <button type="button" onClick={addInvoiceCorrectionLine} disabled={!additionalInvoiceProductId || !additionalInvoiceVariant} className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-2 text-[10px] font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-3 w-3" />Ajouter à la facture</button>
                  </div>
                  <label className="block text-[10px] font-bold text-slate-700">Motif obligatoire
                    <textarea required maxLength={500} rows={2} value={correctionReason} onChange={(event) => setCorrectionReason(event.target.value)} placeholder="Ex. remplacement de l’article à la demande du client, erreur de prix…" className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs" />
                  </label>
                  {(() => {
                    const base = correctionLines.reduce((sum, line) => sum + line.lineTotal, 0);
                    const taxes = calculateInvoiceTaxAmounts(base, correctionCssApplied);
                    return <div className="space-y-2 rounded-lg bg-white p-2 text-[11px] text-slate-600"><label className="flex cursor-pointer items-start gap-2 text-left"><input type="checkbox" checked={correctionCssApplied} onChange={(event) => setCorrectionCssApplied(event.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-700" /><span><strong className="block text-slate-800">Appliquer la CSS 1 % (C2S) · facultatif</strong><span>La facture corrigée reprend la C2S si elle est cochée.</span></span></label><div className="border-t border-slate-100 pt-2 text-right">TVA 0 % · non appliquée · CSS {correctionCssApplied ? 'appliquée' : 'non appliquée'} : {taxes.cssAmount.toLocaleString('fr-FR')} F CFA <strong className="ml-2 text-sm text-emerald-900">Total : {taxes.totalTTC.toLocaleString('fr-FR')} F CFA</strong></div></div>;
                  })()}
                  <div className="flex gap-2">
                    <button type="button" onClick={() => { setEditingInvoiceId(null); setCorrectionLines([]); setCorrectionReason(''); setCorrectionProductQueries({}); }} disabled={isSaving} className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700">Annuler</button>
                    <button type="submit" disabled={isSaving || !correctionReason.trim() || correctionLines.some((line) => !Number.isSafeInteger(line.unitPrice) || line.unitPrice < 0)} className="flex-1 rounded-lg bg-emerald-700 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-800 disabled:opacity-50">{isSaving ? 'Enregistrement…' : 'Créer l’avoir et la facture corrigée'}</button>
                  </div>
                </form>
              )}

              {invoiceDownloadError && (
                <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                  {invoiceDownloadError}
                </p>
              )}

              {canManageInvoices && <form onSubmit={handleCreateInvoiceOrCredit} className="p-3 border border-slate-200 rounded-xl space-y-2 bg-slate-50/50">
                <span className="font-bold text-slate-800">Créer un document :</span>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-600 mb-0.5">Type de Document</label>
                    <select
                      value={invoiceType}
                      onChange={(e: any) => setInvoiceType(e.target.value)}
                      className="w-full p-1.5 border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="facture">Facture</option>
                      <option value="avoir">Avoir / retour</option>
                    </select>
                  </div>
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1.5 text-[10px] text-emerald-950">
                    <strong className="block">TVA : 0 % · non appliquée</strong>
                    <span>CSS / C2S : optionnelle sur la facture.</span>
                  </div>
                </div>

                {invoiceType === 'facture' && (
                  <>
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-emerald-200 bg-white p-2 text-xs text-slate-700">
                      <input type="checkbox" checked={invoiceCssApplied} onChange={(event) => setInvoiceCssApplied(event.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-700" />
                      <span><strong className="block">Appliquer la CSS 1 % (C2S) à cette facture</strong><span className="text-[10px] text-slate-500">Facultatif. Si la case reste décochée, la ligne CSS vaut 0 F CFA.</span></span>
                    </label>
                    {invoiceDraftLines.length > 0 && <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-2.5">
                      <div>
                        <strong className="block text-xs text-slate-800">Prix de cette facture</strong>
                        <span className="text-[10px] text-slate-500">Modifiez un prix pour ce document seulement; le prix du catalogue reste inchangé.</span>
                      </div>
                      {invoiceDraftLines.map((line, index) => {
                        const key = invoiceDraftLineKey(line, index);
                        const rawPrice = invoiceLinePriceOverrides[key];
                        return <label key={key} className="grid grid-cols-[minmax(0,1fr)_112px] items-center gap-2 border-t border-slate-100 pt-2 text-[10px] text-slate-700">
                          <span className="min-w-0"><strong className="block truncate">{line.productName}</strong><span className="text-slate-500">{line.variant} · {line.quantity} unité(s)</span></span>
                          <span className="font-semibold">Prix unitaire · FCFA
                            <input
                              type="number"
                              min="0"
                              max="1000000000"
                              step="1"
                              value={rawPrice ?? line.unitPrice}
                              onChange={(event) => setInvoiceLinePriceOverrides((previous) => ({ ...previous, [key]: event.target.value }))}
                              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-right text-xs tabular-nums"
                              aria-label={`Prix unitaire facturé pour ${line.productName} ${line.variant}`}
                            />
                          </span>
                          {rawPrice !== undefined && <button type="button" onClick={() => setInvoiceLinePriceOverrides((previous) => { const next = { ...previous }; delete next[key]; return next; })} className="justify-self-start text-[10px] font-semibold text-emerald-800">Reprendre le prix catalogue</button>}
                        </label>;
                      })}
                      <p className="border-t border-slate-100 pt-2 text-right text-xs font-bold text-slate-900">Total estimé {invoiceCssApplied ? 'avec CSS' : 'hors CSS'} : {calculateInvoiceTaxAmounts(invoiceDraftTotal, invoiceCssApplied).totalTTC.toLocaleString('fr-FR')} F CFA</p>
                    </div>}
                    <label className="block text-xs font-semibold text-slate-700">N° de commande client (BC) · facultatif
                      <input type="text" maxLength={100} value={customerOrderNumber} onChange={(event) => setCustomerOrderNumber(event.target.value)} placeholder="Ex. BC-2026-0148" className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs" />
                      <span className="mt-1 block text-[10px] font-normal text-slate-500">À renseigner si le client vous a donné un bon de commande; il sera imprimé sur la facture.</span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-700">
                      <input type="checkbox" checked={includeStampOnInvoice} onChange={(event) => setIncludeStampOnInvoice(event.target.checked)} className="mt-0.5 accent-emerald-700" />
                      <span><strong className="block">Imprimer le cachet Gloryday sur le PDF</strong><span className="text-slate-500">Sans cachet, un espace réservé reste disponible pour l’impression et la signature.</span></span>
                    </label>
                    {canManagePayments && <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-2.5">
                      <label className="flex cursor-pointer items-start gap-2 text-xs text-slate-800">
                        <input type="checkbox" checked={payInvoiceInFull} onChange={(event) => { setPayInvoiceInFull(event.target.checked); setSaveError(''); }} className="mt-0.5 accent-emerald-700" />
                        <span><strong className="block">Facture payée en totalité à l’émission</strong><span className="text-[10px] font-normal text-slate-600">Le montant à régler est calculé automatiquement. Le solde affiché sur la facture sera de 0 F CFA.</span></span>
                      </label>
                      {payInvoiceInFull && <>
                        <div className="rounded-lg bg-white px-2.5 py-2 text-xs text-slate-700">Montant automatique à enregistrer : <strong className="text-emerald-900">{fullInvoicePaymentAmount.toLocaleString('fr-FR')} F CFA</strong></div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <label className="block text-[10px] font-bold text-slate-600">Mode de règlement
                            <select value={invoicePaymentMethod} onChange={(event) => { const method = event.target.value as PaymentInstallment['paymentMethod']; setInvoicePaymentMethod(method); setInvoicePaymentReference(''); setInvoicePaymentConfirmed(false); }} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs">{Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
                          </label>
                          {invoicePaymentMethod === 'especes' ? (
                            <p className="self-end rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[10px] leading-relaxed text-slate-600">En espèces, aucun numéro de reçu ou référence n’est requis.</p>
                          ) : (
                            <label className="block text-[10px] font-bold text-slate-600">{invoicePaymentMethod === 'cheque' ? 'N° du chèque' : invoicePaymentMethod === 'virement' ? 'Référence du virement' : 'N° reçu / référence'}
                              <input required={payInvoiceInFull && fullInvoicePaymentAmount > 0} maxLength={120} value={invoicePaymentReference} onChange={(event) => setInvoicePaymentReference(event.target.value)} placeholder={invoicePaymentMethod === 'cheque' ? 'Ex. CHQ-2026-0042' : invoicePaymentMethod === 'virement' ? 'Ex. VIR-2026-0042' : 'N° de reçu ou transaction'} className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2 text-xs" />
                            </label>
                          )}
                        </div>
                        <label className="flex items-start gap-2 text-[10px] leading-4 text-slate-700"><input type="checkbox" checked={invoicePaymentConfirmed} onChange={(event) => setInvoicePaymentConfirmed(event.target.checked)} className="mt-0.5 accent-emerald-700" /><span>Je confirme que le paiement a été reçu et vérifié.</span></label>
                      </>}
                    </div>}
                  </>
                )}

                {invoiceType === 'avoir' && (
                  <div>
                    <label className="block text-slate-600 mb-0.5">Motif du Retour / Avoir</label>
                    <input
                      type="text"
                      required
                      placeholder="Ex: Retour 2 cartons gants défectueux, Erreur de commande"
                      value={creditReason}
                      onChange={(e) => setCreditReason(e.target.value)}
                      className="w-full p-1.5 border border-slate-300 rounded-lg bg-white"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isSaving || (invoiceType === 'facture' && (deliveryTrackingActive ? invoiceReadyTotal <= 0 : (order.invoices || []).some((invoice) => invoice.type === 'facture')))}
                  className="w-full py-2 bg-[#0d44e8] hover:bg-blue-700 text-white font-bold rounded-xl cursor-pointer shadow-xs mt-1"
                >
                  Créer {invoiceType === 'facture' ? 'la facture' : 'l’avoir'}
                </button>
              </form>}
            </div>
          )}

          {/* TAB 3: COURRIER & PREUVE DE LIVRAISON */}
          {activeTab === 'delivery' && canManageLogistics && (
            <form onSubmit={handleSaveDeliveryProofAndCourier} className="space-y-3">
              <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-bold text-blue-950"><FileText className="h-3.5 w-3.5" />Bon de livraison PDF</div>
                    <p className="mt-1 text-[10px] text-blue-800">Références, quantités commandées, unités livrées et reliquats, avec espace de signature. Aucun prix ni montant n’est affiché.</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDownloadDeliveryNote()}
                    disabled={downloadingDeliveryNote || (order.items || []).length === 0}
                    className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-3 py-2 text-[11px] font-bold text-white transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {downloadingDeliveryNote ? <Clock className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                    {downloadingDeliveryNote ? 'Préparation…' : 'Télécharger le bon'}
                  </button>
                </div>
                {deliveryNoteError && <p role="alert" className="mt-2 text-[11px] font-semibold text-rose-700">{deliveryNoteError}</p>}
              </div>
              <label className="block text-xs font-semibold text-slate-700">
                N° de commande client (facultatif)
                <input
                  type="text"
                  maxLength={100}
                  value={customerOrderNumber}
                  onChange={event => setCustomerOrderNumber(event.target.value)}
                  placeholder="Ex. BC-2026-0148"
                  className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-50"
                />
                <span className="mt-1 block text-[10px] font-normal text-slate-500">Ce numéro sera imprimé sur le bon de livraison et conservé sur la commande.</span>
              </label>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Sélectionner un coursier (annuaire configuré)
                </label>
                <select
                  value={selectedCourierId}
                  onChange={(e) => setSelectedCourierId(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-medium"
                >
                  {couriers.length === 0 && <option value="">Aucun coursier enregistré — affectez-en un dans le suivi livraison</option>}
                  {couriers.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.phone}{c.vehicle ? ` (${c.vehicle}` : ''}{c.matricule ? `${c.vehicle ? ' · ' : ' ('}${c.matricule}` : ''}{c.vehicle || c.matricule ? ')' : ''}
                    </option>
                  ))}
                </select>
                {courierDirectoryError && <p role="status" className="mt-1 text-[11px] text-amber-700">Annuaire indisponible : {courierDirectoryError}</p>}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Nom du Réceptionnaire à la Clinique / Pharmacie *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Major Ondo (Bloc), Dr. Obiang (Pharmacie)"
                  value={receivedByName}
                  onChange={(e) => setReceivedByName(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Émargement / Preuve de Signature
                </label>
                <input
                  type="text"
                  placeholder="Mention ou lien de signature émargée"
                  value={signatureText}
                  onChange={(e) => setSignatureText(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white font-mono"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Photo du Bordereau Émargé (Optionnel)
                </label>
                <input
                  type="text"
                  placeholder="URL photo ou fichier joint"
                  value={photoProof}
                  onChange={(e) => setPhotoProof(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl bg-white"
                />
              </div>

              <button
                type="submit"
                disabled={isSaving}
                className="w-full py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl cursor-pointer shadow-xs mt-2"
              >
                Valider Preuve & Affectation Coursier
              </button>
            </form>
          )}

          {/* TAB 4: PARTIAL DELIVERY */}
          {activeTab === 'partial' && canManageLogistics && (
            <div className="space-y-3">
              {order.status !== 'Annulée' && order.status !== 'Livrée' && (
                <section className="rounded-xl border border-emerald-200 bg-emerald-50/80 p-3 text-xs text-emerald-950">
                  <h3 className="font-black">Accord client par téléphone · clôturer le manque</h3>
                  <p className="mt-1 leading-relaxed">Après avoir appelé le client, indiquez les unités manquantes qu’il accepte de retirer de sa commande. Seules les unités non réservées et non réapprovisionnées peuvent être clôturées ici ; le stock déjà réservé reste protégé.</p>
                  <label className="mt-2 block font-bold">Personne ayant donné l’accord
                    <input value={remainderAgreementContact} onChange={(event) => setRemainderAgreementContact(event.target.value)} maxLength={120} placeholder="Nom du responsable joint" className="mt-1 w-full rounded-lg border border-emerald-200 bg-white px-2.5 py-2 text-xs font-normal outline-none focus:border-emerald-600" />
                  </label>
                  <div className="mt-2 space-y-2">
                    {order.items.map((item, itemIndex) => {
                      const shortage = getOrderClosableShortage(order, itemIndex);
                      if (shortage < 1 || item.isQuote || Number(item.price) <= 0) return null;
                      return (
                        <div key={`close-${order.id}-${itemIndex}`} className="grid grid-cols-1 gap-2 rounded-lg border border-emerald-100 bg-white p-2 sm:grid-cols-[minmax(0,1fr)_120px] sm:items-center">
                          <div className="min-w-0">
                            <strong className="block truncate">{formatProductNameWithVariant(item.productName, item.variant)}</strong>
                            <span className="text-[10px] text-emerald-800">Manquant sans réservation : {shortage} · commande actuelle : {item.quantity}</span>
                          </div>
                          <label className="text-[10px] font-bold text-slate-600">Unités annulées
                            <input type="number" min="0" max={shortage} step="1" value={remainderClosureQuantities[itemIndex] ?? ''} onChange={(event) => setRemainderClosureQuantities((current) => ({ ...current, [itemIndex]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm tabular-nums" aria-label={`Unités manquantes annulées pour ${item.productName}`} />
                          </label>
                        </div>
                      );
                    })}
                    {!order.items.some((item, itemIndex) => getOrderClosableShortage(order, itemIndex) > 0 && !item.isQuote && Number(item.price) > 0) && (
                      <p className="rounded-lg bg-white/80 p-2 text-[11px] text-slate-600">Aucun reliquat non réservé à clôturer. Les unités déjà réservées ou réapprovisionnées doivent d’abord être livrées ou réaffectées au stock.</p>
                    )}
                  </div>
                  <label className="mt-2 block font-bold">Note de l’appel et accord donné
                    <textarea rows={2} maxLength={500} value={remainderAgreementNote} onChange={(event) => setRemainderAgreementNote(event.target.value)} placeholder="Ex. : Le responsable confirme par téléphone qu’il maintient 3 unités et annule les 2 unités manquantes." className="mt-1 w-full rounded-lg border border-emerald-200 bg-white p-2 text-xs font-normal outline-none focus:border-emerald-600" />
                  </label>
                  <button type="button" onClick={() => void handleCloseRemainderByPhone()} disabled={isSavingRemainderClosure || !remainderAgreementContact.trim() || remainderAgreementNote.trim().length < 3 || !Object.values(remainderClosureQuantities).some((value) => Number(value) > 0)} className="mt-2 rounded-lg bg-emerald-800 px-3 py-2 text-[11px] font-bold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50">{isSavingRemainderClosure ? 'Enregistrement…' : 'Enregistrer l’accord et ajuster la commande'}</button>
                  <p className="mt-1 text-[10px] text-emerald-800">La quantité et le montant estimé seront ajustés. {order.userId ? 'Le client recevra l’information dans son espace.' : 'L’accord sera conservé dans l’historique ; transmettez le document ajusté au client par votre canal habituel.'} L’échange reste daté et attribué dans l’historique.</p>
                </section>
              )}
              {latestClientRemainderRequest && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-xs text-indigo-950">
                  <div className="font-black">Choix transmis par le client · {latestClientRemainderRequest.status === 'pending' ? 'à traiter' : 'traité'}</div>
                  <p className="mt-1">{latestClientRemainderRequest.requestedByName} demande : <strong>{clientRemainderChoiceLabels[latestClientRemainderRequest.choice]}</strong>.</p>
                  <p className="mt-0.5 text-[10px] text-indigo-800">Reçu le {new Date(latestClientRemainderRequest.requestedAt).toLocaleString('fr-FR', { timeZone: 'Africa/Libreville' })}. La commande ne change qu’après une décision explicite.</p>
                  {latestClientRemainderRequest.note && <p className="mt-1 rounded-lg bg-white/70 p-2">Précision du client : {latestClientRemainderRequest.note}</p>}
                  {latestClientRemainderRequest.status === 'pending' ? (
                    <div className="mt-2 space-y-2">
                      <label className="block text-[11px] font-bold">Réponse à transmettre au client
                        <textarea rows={2} maxLength={500} value={remainderResponseNote} onChange={(event) => setRemainderResponseNote(event.target.value)} placeholder={latestClientRemainderRequest.choice === 'request_equivalent' ? 'Ex. : Nous vous proposons le produit X, conditionnement Y, au prix de…' : 'Ex. : Nous avons noté votre choix. Les articles disponibles partent aujourd’hui ; le reste est prévu vendredi.'} className="mt-1 w-full rounded-lg border border-indigo-200 bg-white p-2 text-xs font-normal outline-none focus:border-indigo-500" />
                      </label>
                      {latestClientRemainderRequest.choice === 'cancel_remaining' && <p className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-[10px] text-amber-950">En acceptant, les unités manquantes non réservées seront retirées de la commande et du montant estimé. Une facture déjà émise devra d’abord être corrigée par un avoir et une nouvelle facture.</p>}
                      {latestClientRemainderRequest.choice === 'request_equivalent' && <p className="rounded-lg border border-blue-200 bg-blue-50 p-2 text-[10px] text-blue-950">L’acceptation enregistre une proposition à transmettre. Aucun produit ne remplacera l’article d’origine sans accord explicite du client.</p>}
                      <div className="flex flex-wrap gap-2">
                        <button type="button" onClick={() => void handleReviewClientRemainderRequest('accepted')} disabled={isSavingRemainderResponse || !remainderResponseNote.trim()} className="rounded-lg bg-emerald-700 px-3 py-2 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50">{isSavingRemainderResponse ? 'Enregistrement…' : latestClientRemainderRequest.choice === 'cancel_remaining' ? 'Accepter le retrait et ajuster' : latestClientRemainderRequest.choice === 'request_equivalent' ? 'Envoyer la proposition' : 'Accepter et informer le client'}</button>
                        <button type="button" onClick={() => void handleReviewClientRemainderRequest('declined')} disabled={isSavingRemainderResponse || !remainderResponseNote.trim()} className="rounded-lg border border-rose-200 bg-white px-3 py-2 text-[11px] font-bold text-rose-800 hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-50">Refuser et expliquer</button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-2 rounded-lg bg-white/70 p-2">Demande {latestClientRemainderRequest.decision === 'accepted' ? 'acceptée' : latestClientRemainderRequest.decision === 'declined' ? 'refusée' : 'traitée'} par {latestClientRemainderRequest.reviewedByName || 'l’équipe'} : {latestClientRemainderRequest.responseNote}</p>
                  )}
                </div>
              )}
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
                Ici, « livrer » signifie enregistrer les unités réellement données au client. La facture garde les quantités commandées ; le bon de livraison indique ce qui est livré aujourd’hui et ce qui reste à livrer. Le stock réservé n’est pas déduit une seconde fois.
              </div>
              <p className="rounded-lg border border-blue-100 bg-blue-50 px-3 py-2 text-[11px] text-blue-900">Après l’enregistrement, le client rattaché à un compte reçoit une notification dans son espace et sur son appareil si les notifications sont autorisées. Elle indique les quantités livrées et les articles restant à recevoir. La commande d’origine est conservée ; pour un client sans compte, transmettez le bon de livraison mis à jour par votre canal habituel.</p>
              <div className="space-y-2">
                  {order.items.map((item, itemIndex) => {
                  const delivered = getOrderDeliveredQuantity(order, itemIndex);
                  const remaining = getOrderRemainingQuantity(order, itemIndex);
                  const isDeferred = item.isQuote || item.isDeferredStock || Number(item.price) <= 0;
                  const allocatedReady = item.isDeferredStock ? getOrderAllocatedStockRemaining(order, itemIndex) : remaining;
                  return (
                    <div key={`${item.productId}-${item.variant}-${itemIndex}`} className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_115px_150px] sm:items-center">
                      <div>
                        <strong className="block text-sm text-slate-900">{formatProductNameWithVariant(item.productName, item.variant)}</strong>
                        <span className="text-xs text-slate-500">Commandé {item.quantity} · déjà livré {delivered} · reste {remaining}</span>
                        {item.isQuote || Number(item.price) <= 0 ? (
                          <span className="mt-0.5 block text-[11px] font-semibold text-amber-700">À chiffrer avant livraison</span>
                        ) : item.isDeferredStock ? (
                          <span className={`mt-1 block text-[11px] font-semibold ${allocatedReady > 0 ? 'text-emerald-800' : 'text-amber-800'}`}>
                            {allocatedReady > 0
                              ? `${allocatedReady} unité(s) réapprovisionnée(s), prête(s) à livrer${remaining > allocatedReady ? ` · ${remaining - allocatedReady} en reliquat` : ''}`
                              : 'Réapprovisionnement requis avant la livraison ; le reste reste à livrer.'}
                          </span>
                        ) : null}
                      </div>
                      <label className="text-xs font-semibold text-slate-600">
                        Livré aujourd’hui
                        <input
                          type="number"
                          min="0"
                          max={Math.min(remaining, allocatedReady)}
                          step="1"
                          value={deliveryQuantities[itemIndex] ?? ''}
                          disabled={remaining === 0 || (isDeferred && allocatedReady === 0)}
                          onChange={(event) => setDeliveryQuantities((current) => ({ ...current, [itemIndex]: event.target.value }))}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm tabular-nums disabled:bg-slate-100"
                          aria-label={`Quantité livrée aujourd’hui pour ${item.productName}`}
                        />
                      </label>
                      <span className={`rounded-full px-2.5 py-1 text-center text-[11px] font-bold ${remaining === 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'}`}>
                        {remaining === 0 ? 'Entièrement livré' : 'Reliquat à fournir'}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div>
                {!showPartialNotes ? (
                  <button type="button" onClick={() => setShowPartialNotes(true)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50">Ajouter une observation (facultatif)</button>
                ) : (
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <label htmlFor="delivery-fulfillment-note" className="font-semibold text-slate-700">Observation (facultatif)</label>
                      {!partialNotes && <button type="button" onClick={() => setShowPartialNotes(false)} className="text-[10px] font-bold text-slate-500 hover:text-slate-900">Masquer</button>}
                    </div>
                    <textarea
                      id="delivery-fulfillment-note"
                      rows={3}
                      placeholder="Ex. : le client a été informé ; le reliquat est prévu vendredi."
                      value={partialNotes}
                      onChange={(event) => setPartialNotes(event.target.value)}
                      className="w-full rounded-xl border border-slate-300 bg-white p-2"
                    />
                  </div>
                )}
              </div>
              {(order.deliveryFulfillments || []).length > 0 && (
                <details className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                  <summary className="cursor-pointer font-bold text-slate-700">Historique des livraisons ({order.deliveryFulfillments!.length})</summary>
                  <div className="mt-2 space-y-2">
                    {order.deliveryFulfillments!.map((record) => (
                      <div key={record.id} className="rounded-lg bg-white p-2">
                        <strong>{new Date(record.fulfilledAt).toLocaleString('fr-FR')} · {record.recordedByName}</strong>
                        <p>{record.lines.map((line) => `${line.quantity} × ${order.items[line.itemIndex]?.productName || 'article'}${line.soldWithoutStockReservation ? ' · vendu sans sortie de stock' : ''}`).join(', ') || 'Signalement de reliquat, sans quantité livrée'}</p>
                        {record.notes && <p className="text-slate-500">{record.notes}</p>}
                      </div>
                    ))}
                  </div>
                </details>
              )}
              {(order.remainderClosures || []).length > 0 && (
                <details className="rounded-xl border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-xs">
                  <summary className="cursor-pointer font-bold text-emerald-900">Accords téléphoniques et reliquats clôturés ({order.remainderClosures!.length})</summary>
                  <div className="mt-2 space-y-2">
                    {order.remainderClosures!.map((closure) => (
                      <div key={closure.id} className="rounded-lg bg-white p-2 text-slate-700">
                        <strong>{new Date(closure.agreedAt).toLocaleString('fr-FR')} · {closure.recordedByName}</strong>
                        <p>{closure.quantity} × {formatProductNameWithVariant(closure.productName, closure.variant || '')} annulé(s) après accord de {closure.agreedByName}. Quantité conservée : {closure.quantityAfter} sur {closure.quantityBefore}.</p>
                        <p className="text-slate-500">{closure.note}</p>
                      </div>
                    ))}
                  </div>
                </details>
              )}
              <button
                type="button"
                onClick={() => void handleSaveDeliveryFulfillment()}
                disabled={isSaving}
                className="w-full py-2 bg-slate-900 hover:bg-black text-white font-bold rounded-xl cursor-pointer shadow-xs"
              >
                {isSaving ? 'Enregistrement…' : 'Enregistrer les quantités livrées'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
