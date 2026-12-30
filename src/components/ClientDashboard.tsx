import React, { useCallback, useState, useMemo, useEffect, useRef } from 'react';
import { 
  Building2, 
  Package, 
  TrendingUp, 
  Clock, 
  RotateCcw, 
  RefreshCw,
  Pencil,
  FileText, 
  FileDown,
  MessageCircle, 
  Truck, 
  CreditCard,
  Printer,
  Smartphone, 
  ShieldCheck, 
  Check, 
  Search,
  MapPin,
  CheckCircle2,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  History,
  ListFilter,
  CalendarDays,
  CalendarClock,
  UserRound,
  Bell,
  Camera,
  ImagePlus,
  X,
  ArrowRight,
  Send,
  LoaderCircle
} from 'lucide-react';
import { Order, OrderStatus, OrderTimelineEvent, User, MobilePaymentDetails, ClientRemainderChoice, DirectMessage, DirectMessageAttachment } from '../types';
import { formatCollectionDueDate, getOrderPaidAmount, getOrderRemainingBalance, isCollectionOverdue } from '../utils/orderFinance';
import { getOrderBillingTotal, getOrderClosedRemainderQuantity, getOrderDeliveredQuantity, getOrderOriginalQuantity, getOrderRemainingQuantity } from '../utils/orderFulfillment';
import { downloadInvoiceProjectPdf, generateInternalPurchaseOrderPdf } from '../utils/pdfGenerator';
import { 
  computeDeliveryTimeWindow, 
  detectNeighborhoodFromAddress, 
  getNeighborhoodById 
} from '../data/librevilleZones';
import { api } from '../api';
import { advanceDirectMessageCursor, mergeDirectMessages, type DirectMessageCursor } from '../utils/directMessagePolling';
import { playAppSound } from '../utils/appSound';
import { formatProductNameWithVariant } from '../utils/productDisplay';
import { MobilePaymentModal } from './MobilePaymentModal';
import { ClientProfileModal, type ClientProfileSection } from './ClientProfileModal';
import { OrderConversationModal } from './OrderConversationModal';
import { getFacilityDisplayName } from '../utils/facilityDisplay';

interface ClientDashboardProps {
  orders: Order[];
  currentUser: User | null;
  onReorder: (order: Order) => void;
  onOpenAuth: () => void;
  onRefreshOrders: () => Promise<void>;
  onViewOrderPdf: (order: Order) => void;
  onTrackDelivery?: (order: Order) => void;
  onProfileUpdated?: (user: User) => void;
  onOpenNotifications?: () => void;
  onOpenHelp?: () => void;
  onOpenClientMenu?: () => void;
  profileModalOpen?: boolean;
  onProfileModalOpenChange?: (isOpen: boolean) => void;
  profileInitialSection?: ClientProfileSection;
  notificationTarget?: { sequence: number; orderKey?: string; view: 'messages' | 'orders' | 'payments' | 'invoices'; openConversation?: boolean } | null;
  onNotificationTargetHandled?: (sequence: number) => void;
  homeRequestVersion?: number;
}

interface ResolvedOrderSchedule {
  order: Order;
  dateKey: string; // YYYY-MM-DD
  dateObj: Date;
  timeSlot: string;
  zoneLabel: string;
  isExpress: boolean;
  isDelivered: boolean;
  isCancelled: boolean;
  isOngoing: boolean;
  isCustomScheduled: boolean;
}

const WEEKDAYS_FR = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

const DELIVERY_SLOTS = [
  'Matin · 08h30 - 12h00 (1ère tournée)',
  'Après-midi · 13h30 - 17h30 (2ème tournée)',
  'Express Prioritaire Bloc (30 - 60 min)',
  'Retrait Dépôt Central Oloumi (08h00 - 17h30)'
];

function toLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

function summarizeOrderItems(order: Order): string {
  return order.items.map((item, index) => {
    const delivered = getOrderDeliveredQuantity(order, index);
    const remaining = getOrderRemainingQuantity(order, index);
    const progress = (order.deliveryFulfillments || []).length > 0 ? ` · remis ${delivered}/${item.quantity}${remaining ? ` · reste à livrer ${remaining}` : ''}` : '';
    return `${item.quantity}x ${formatProductNameWithVariant(item.productName, item.variant)}${progress}`;
  }).join(', ');
}

function formatClientEventDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Africa/Libreville',
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

function getClientOrderTimeline(order: Order): OrderTimelineEvent[] {
  const events = Array.isArray(order.timelineEvents) ? [...order.timelineEvents] : [];
  if (!events.some((event) => event.type === 'order_received')) {
    events.push({ id: `received-${order.id}`, type: 'order_received', label: 'Commande reçue', timestamp: order.createdAt });
  }
  for (const fulfillment of order.deliveryFulfillments || []) {
    if (events.some((event) => event.id === `fulfillment-${fulfillment.id}`)) continue;
    const details = fulfillment.lines.map((line) => `${line.quantity} × ${order.items[line.itemIndex]?.productName || 'article'}`);
    events.push({
      id: `fulfillment-${fulfillment.id}`,
      type: 'delivery_fulfillment',
      label: 'Remise d’articles enregistrée',
      timestamp: fulfillment.fulfilledAt,
      ...(details.length ? { description: details.join(' · ').slice(0, 400) } : {}),
    });
  }
  for (const invoice of order.invoices || []) {
    if (events.some((event) => event.id === `invoice-${invoice.id}`)) continue;
    events.push({
      id: `invoice-${invoice.id}`,
      type: 'status_changed',
      label: `${invoice.type === 'facture' ? 'Facture' : 'Avoir'} émis · ${invoice.number}`,
      timestamp: invoice.issueDate,
      description: `${invoice.totalTTC.toLocaleString('fr-FR')} FCFA`,
    });
  }
  for (const installment of order.installments || []) {
    if (events.some((event) => event.id === `payment-${installment.id}`)) continue;
    events.push({
      id: `payment-${installment.id}`,
      type: 'status_changed',
      label: installment.status === 'valide'
        ? 'Paiement confirmé'
        : installment.status === 'rejete'
          ? 'Versement refusé'
          : 'Versement en attente de validation',
      timestamp: installment.paidAt,
      description: `${installment.amount.toLocaleString('fr-FR')} FCFA · ${installment.type === 'acompte' ? 'acompte' : 'règlement du solde'}`,
    });
  }
  if (order.deliveryProof?.timestamp && !events.some((event) => event.id === `proof-${order.deliveryProof?.timestamp}`)) {
    events.push({
      id: `proof-${order.deliveryProof.timestamp}`,
      type: 'delivery_stage',
      label: 'Preuve de réception enregistrée',
      timestamp: order.deliveryProof.timestamp,
      description: `Réceptionnaire : ${order.deliveryProof.receivedBy}${order.deliveryProof.receiptReference ? ` · Bon ${order.deliveryProof.receiptReference}` : ''}`,
    });
  }
  return events
    .filter((event) => Number.isFinite(Date.parse(event.timestamp)))
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
}

function safeProofImageSource(value?: string): string | undefined {
  const source = value?.trim();
  if (!source) return undefined;
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,/i.test(source) || source.startsWith('blob:')) return source;
  if (source.startsWith('/') && !source.startsWith('//')) return source;
  try {
    const url = new URL(source);
    return url.protocol === 'https:' ? source : undefined;
  } catch {
    return undefined;
  }
}

function resolveOrderDeliverySchedule(order: Order): ResolvedOrderSchedule {
  const createdDate = new Date(order.createdAt);
  const safeCreated = Number.isNaN(createdDate.getTime()) ? new Date() : createdDate;

  const neighborhood = order.customer.neighborhoodId
    ? getNeighborhoodById(order.customer.neighborhoodId)
    : detectNeighborhoodFromAddress(order.customer.deliveryAddress);

  const windowInfo = computeDeliveryTimeWindow(neighborhood?.id, safeCreated);

  let targetDate = new Date(safeCreated);
  let isCustomScheduled = false;

  if (order.expectedDeliveryDate && /^\d{4}-\d{2}-\d{2}$/.test(order.expectedDeliveryDate)) {
    targetDate = parseDateKey(order.expectedDeliveryDate);
    isCustomScheduled = true;
  } else if (order.status === 'Livrée' && order.deliveryProof?.timestamp) {
    const proofDate = new Date(order.deliveryProof.timestamp);
    if (!Number.isNaN(proofDate.getTime())) {
      targetDate = proofDate;
    }
  } else if (windowInfo.isTomorrow) {
    targetDate = new Date(safeCreated);
    targetDate.setDate(targetDate.getDate() + 1);
  }

  const dateKey = toLocalDateKey(targetDate);

  let timeSlot = order.expectedDeliverySlot || '';
  if (!timeSlot) {
    if (order.courier?.estimatedTime) {
      timeSlot = order.courier.estimatedTime;
    } else if (order.customer.deliveryMode === 'retrait') {
      timeSlot = 'Retrait Dépôt Oloumi (20 - 30 min)';
    } else if (windowInfo.isTomorrow) {
      timeSlot = 'Matin dès 08h30 (1ère tournée)';
    } else {
      timeSlot = `${windowInfo.shortWindow} (${neighborhood?.estimatedMinutes || '45 - 60 min'})`;
    }
  }

  const zoneLabel = order.customer.deliveryMode === 'retrait'
    ? 'Retrait au Dépôt Central Oloumi'
    : neighborhood
      ? `${neighborhood.name} · ${neighborhood.zone}`
      : order.deliveryZone || order.customer.deliveryAddress || 'Grand Libreville';

  return {
    order,
    dateKey,
    dateObj: targetDate,
    timeSlot,
    zoneLabel,
    isExpress: Boolean(neighborhood?.isExpressEligible && order.customer.deliveryMode !== 'retrait'),
    isDelivered: order.status === 'Livrée',
    isCancelled: order.status === 'Annulée',
    isOngoing: order.status !== 'Livrée' && order.status !== 'Annulée',
    isCustomScheduled
  };
}

const GoogleIcon = ({ className = "w-3.5 h-3.5" }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
    />
  </svg>
);

export const ClientDashboard: React.FC<ClientDashboardProps> = ({
  orders,
  currentUser,
  onReorder,
  onOpenAuth,
  onRefreshOrders,
  onViewOrderPdf,
  onTrackDelivery,
  onProfileUpdated,
  onOpenNotifications,
  onOpenHelp,
  onOpenClientMenu,
  profileModalOpen,
  onProfileModalOpenChange,
  profileInitialSection = 'overview',
  notificationTarget,
  onNotificationTargetHandled,
  homeRequestVersion = 0
}) => {
  const [selectedPaymentOrder, setSelectedPaymentOrder] = useState<Order | null>(null);
  const [conversationOrder, setConversationOrder] = useState<Order | null>(null);
  const [conversationIntent, setConversationIntent] = useState<'message' | 'modification' | 'annulation'>('message');
  const [selectedActiveDeliveryId, setSelectedActiveDeliveryId] = useState('');
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [remainderChoiceOrderId, setRemainderChoiceOrderId] = useState<string | null>(null);
  const [remainderChoice, setRemainderChoice] = useState<ClientRemainderChoice>('continue_partial');
  const [remainderChoiceNote, setRemainderChoiceNote] = useState('');
  const [savingRemainderOrderId, setSavingRemainderOrderId] = useState<string | null>(null);
  const [remainderChoiceFeedback, setRemainderChoiceFeedback] = useState<{ orderId: string; type: 'success' | 'error'; message: string } | null>(null);
  const [changeReplyDrafts, setChangeReplyDrafts] = useState<Record<string, string>>({});
  const [changeReplyBusyId, setChangeReplyBusyId] = useState('');
  const [changeReplyFeedback, setChangeReplyFeedback] = useState<{ requestId: string; type: 'success' | 'error'; message: string } | null>(null);
  const [isRefreshingOrders, setIsRefreshingOrders] = useState(false);
  const [ordersRefreshError, setOrdersRefreshError] = useState<string | null>(null);
  const ordersRefreshInFlight = useRef(false);
  const lastNotificationSequenceHandled = useRef(0);
  const observedValidatedInstallments = useRef<Set<string> | null>(null);
  const lastOrdersRefreshAt = useRef(Date.now());
  const [statusFilter, setStatusFilter] = useState<'all' | 'in_progress' | 'delivered' | 'unpaid'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'overview' | 'list' | 'calendar' | 'payments' | 'invoices' | 'messages'>('overview');
  const [downloadingInvoiceId, setDownloadingInvoiceId] = useState<string | null>(null);
  const [invoiceDownloadError, setInvoiceDownloadError] = useState('');

  const todayKey = useMemo(() => toLocalDateKey(new Date()), []);
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);
  const [calendarMonth, setCalendarMonth] = useState<Date>(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  // State for rescheduling an order's expected delivery date
  const [editingScheduleOrderId, setEditingScheduleOrderId] = useState<string | null>(null);
  const [draftDeliveryDate, setDraftDeliveryDate] = useState<string>(todayKey);
  const [draftDeliverySlot, setDraftDeliverySlot] = useState<string>(DELIVERY_SLOTS[0]);
  const [savingSchedule, setSavingSchedule] = useState(false);
  const [scheduleFeedback, setScheduleFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const refreshOrders = useCallback(async () => {
    if (currentUser?.role !== 'client' || ordersRefreshInFlight.current) return;
    ordersRefreshInFlight.current = true;
    setIsRefreshingOrders(true);
    setOrdersRefreshError(null);
    try {
      await onRefreshOrders();
      lastOrdersRefreshAt.current = Date.now();
    } catch (error) {
      setOrdersRefreshError(error instanceof Error ? error.message : 'Impossible d’actualiser vos commandes. Vérifiez votre connexion et réessayez.');
    } finally {
      ordersRefreshInFlight.current = false;
      setIsRefreshingOrders(false);
    }
  }, [currentUser?.role, onRefreshOrders]);

  const submitRemainderChoice = async (order: Order) => {
    if (savingRemainderOrderId || remainderChoiceOrderId !== order.id) return;
    setSavingRemainderOrderId(order.id);
    setRemainderChoiceFeedback(null);
    try {
      await api.submitClientRemainderChoice(order.id, remainderChoice, remainderChoiceNote);
      setRemainderChoiceFeedback({ orderId: order.id, type: 'success', message: 'Votre demande a été transmise à l’équipe Gloryday.' });
      setRemainderChoiceOrderId(null);
      setRemainderChoiceNote('');
      void onRefreshOrders().catch(() => {});
    } catch (cause) {
      setRemainderChoiceFeedback({ orderId: order.id, type: 'error', message: cause instanceof Error ? cause.message : 'Votre choix n’a pas pu être transmis. Réessayez.' });
      void onRefreshOrders().catch(() => {});
    } finally {
      setSavingRemainderOrderId(null);
    }
  };

  const submitChangeRequestReply = async (order: Order, requestId: string) => {
    const message = changeReplyDrafts[requestId]?.trim() || '';
    if (message.length < 3 || changeReplyBusyId) return;
    setChangeReplyBusyId(requestId);
    setChangeReplyFeedback(null);
    try {
      await api.replyClientOrderChangeRequest(order.id, requestId, message);
      setChangeReplyDrafts(current => ({ ...current, [requestId]: '' }));
      setChangeReplyFeedback({ requestId, type: 'success', message: 'Votre réponse est envoyée. La demande revient dans la file de l’équipe.' });
      await onRefreshOrders();
    } catch (cause) {
      setChangeReplyFeedback({ requestId, type: 'error', message: cause instanceof Error ? cause.message : 'La réponse n’a pas pu être envoyée. Réessayez.' });
    } finally {
      setChangeReplyBusyId('');
    }
  };

  const openOrderConversation = (order: Order, intent: 'message' | 'modification' | 'annulation' = 'message') => {
    setConversationIntent(intent);
    setConversationOrder(order);
  };

  useEffect(() => {
    setViewMode('overview');
    window.requestAnimationFrame(() => document.scrollingElement?.scrollTo({ top: 0, behavior: 'smooth' }));
  }, [homeRequestVersion]);

  const openProfileModal = () => {
    // Profile entry points return to the account drawer, where every section
    // opens independently instead of showing a combined section picker.
    onOpenClientMenu?.();
  };

  const closeProfileModal = () => {
    setIsProfileModalOpen(false);
    onProfileModalOpenChange?.(false);
  };

  const isClientProfileOpen = profileModalOpen ?? isProfileModalOpen;

  const selectClientView = (view: 'overview' | 'list' | 'calendar' | 'payments' | 'invoices' | 'messages') => {
    setStatusFilter('all');
    setViewMode(view);
    window.requestAnimationFrame(() => {
      document.getElementById('client-dashboard-root')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  useEffect(() => {
    if (!remainderChoiceOrderId) return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(`remainder-choice-note-${remainderChoiceOrderId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [remainderChoiceOrderId]);

  useEffect(() => {
    if (!notificationTarget || notificationTarget.sequence === lastNotificationSequenceHandled.current) return;
    setStatusFilter('all');
    setViewMode(notificationTarget.view === 'orders' ? 'list' : notificationTarget.view);
    const order = notificationTarget.orderKey
      ? orders.find(item => item.id === notificationTarget.orderKey || item.reference === notificationTarget.orderKey)
      : undefined;
    if (notificationTarget.orderKey && !order) return;
    lastNotificationSequenceHandled.current = notificationTarget.sequence;
    if (notificationTarget.openConversation && order) setConversationOrder(order);
    onNotificationTargetHandled?.(notificationTarget.sequence);
    const firstFrame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const orderCard = order && [...document.querySelectorAll<HTMLElement>('[data-client-order-id]')]
          .find(element => element.dataset.clientOrderId === order.id);
        (orderCard || document.getElementById('client-orders-and-deliveries'))?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    return () => window.cancelAnimationFrame(firstFrame);
  }, [notificationTarget?.sequence, notificationTarget?.orderKey, notificationTarget?.openConversation, notificationTarget?.view, orders]);

  useEffect(() => {
    if (currentUser?.role !== 'client') return;
    const refreshIfStale = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastOrdersRefreshAt.current >= 30_000) {
        void refreshOrders();
      }
    };
    window.addEventListener('focus', refreshIfStale);
    document.addEventListener('visibilitychange', refreshIfStale);
    return () => {
      window.removeEventListener('focus', refreshIfStale);
      document.removeEventListener('visibilitychange', refreshIfStale);
    };
  }, [currentUser?.role, refreshOrders]);

  useEffect(() => {
    if (currentUser?.role !== 'client') return;
    const validatedIds = new Set(orders.flatMap((order) => (order.installments || [])
      .filter((installment) => installment.status === 'valide')
      .map((installment) => `${order.id}:${installment.id}`)));
    const previouslyValidated = observedValidatedInstallments.current;
    // The first populated order list is the baseline; only later transitions should notify.
    if (previouslyValidated === null) {
      if (orders.length > 0) observedValidatedInstallments.current = validatedIds;
      return;
    }
    const wasNewlyValidated = [...validatedIds].some((id) => !previouslyValidated.has(id));
    observedValidatedInstallments.current = validatedIds;
    if (wasNewlyValidated) playAppSound('payment');
  }, [orders, currentUser?.role]);

  const nonCancelledOrders = orders.filter(o => o.status !== 'Annulée');
  const totalOrdered = nonCancelledOrders.reduce((sum, o) => sum + o.estimatedTotal, 0);
  const pendingOrders = orders.filter(o => o.status === 'À confirmer' || o.status === 'Confirmée' || o.status === 'En préparation');
  const deliveredOrders = orders.filter(o => o.status === 'Livrée');
  const unpaidOrders = orders.filter(o => getOrderRemainingBalance(o) > 0 && o.status !== 'Annulée');
  const totalOutstanding = unpaidOrders.reduce((sum, order) => sum + getOrderRemainingBalance(order), 0);
  const overdueOrders = unpaidOrders.filter(isCollectionOverdue);
  const paymentAndRemainderOrders = useMemo(() => orders
    .filter((order) => order.status !== 'Annulée' && (
      getOrderRemainingBalance(order) > 0
      || order.items.some((_, index) => getOrderRemainingQuantity(order, index) > 0)
    ))
    .sort((a, b) => {
      const dueA = a.collectionDueDate ? Date.parse(a.collectionDueDate) : Number.MAX_SAFE_INTEGER;
      const dueB = b.collectionDueDate ? Date.parse(b.collectionDueDate) : Number.MAX_SAFE_INTEGER;
      return dueA - dueB || Date.parse(b.createdAt) - Date.parse(a.createdAt);
    }), [orders]);
  const remainingDeliveryUnits = paymentAndRemainderOrders.reduce((sum, order) =>
    sum + order.items.reduce((itemSum, _, index) => itemSum + getOrderRemainingQuantity(order, index), 0), 0);

  const invoiceRecords = useMemo(() => orders
    .flatMap((order) => (order.invoices || []).map((invoice) => ({ order, invoice })))
    .sort((a, b) => Date.parse(b.invoice.issueDate) - Date.parse(a.invoice.issueDate)), [orders]);
  const filteredInvoiceRecords = useMemo(() => {
    const query = searchQuery.trim().toLocaleLowerCase('fr');
    if (!query) return invoiceRecords;
    return invoiceRecords.filter(({ order, invoice }) => [
      invoice.number,
      invoice.orderReference,
      invoice.clientFacilityName,
      invoice.type,
      order.reference,
    ].some((value) => value?.toLocaleLowerCase('fr').includes(query)));
  }, [invoiceRecords, searchQuery]);

  const handleDownloadInvoice = async (order: Order, invoice: NonNullable<Order['invoices']>[number]) => {
    setDownloadingInvoiceId(invoice.id);
    setInvoiceDownloadError('');
    try {
      await downloadInvoiceProjectPdf(order, invoice);
    } catch {
      setInvoiceDownloadError(`Impossible de télécharger le document ${invoice.number}. Réessayez.`);
    } finally {
      setDownloadingInvoiceId(null);
    }
  };

  // Resolve delivery schedules for all orders
  const resolvedSchedules = useMemo(
    () => orders.map(resolveOrderDeliverySchedule),
    [orders]
  );

  // Filtered schedules matching current statusFilter & searchQuery
  const filteredSchedules = useMemo(() => {
    return resolvedSchedules.filter(({ order }) => {
      if (viewMode === 'payments' && getOrderRemainingBalance(order) <= 0
        && !order.items.some((_, index) => getOrderRemainingQuantity(order, index) > 0)) return false;
      if (statusFilter === 'in_progress' && (order.status === 'Livrée' || order.status === 'Annulée')) return false;
      if (statusFilter === 'delivered' && order.status !== 'Livrée') return false;
      if (statusFilter === 'unpaid' && (getOrderRemainingBalance(order) <= 0 || order.status === 'Annulée')) return false;

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchRef = order.reference.toLowerCase().includes(q);
        const matchItems = order.items.some(i => i.productName.toLowerCase().includes(q));
        const matchAddress = (order.customer.deliveryAddress || '').toLowerCase().includes(q);
        if (!matchRef && !matchItems && !matchAddress) return false;
      }
      return true;
    });
  }, [resolvedSchedules, statusFilter, searchQuery, viewMode]);

  const filteredOrders = useMemo(
    () => filteredSchedules.map(s => s.order),
    [filteredSchedules]
  );

  // Map dateKey -> ResolvedOrderSchedule[]
  const schedulesByDate = useMemo(() => {
    const map = new Map<string, ResolvedOrderSchedule[]>();
    for (const item of filteredSchedules) {
      const list = map.get(item.dateKey) || [];
      list.push(item);
      map.set(item.dateKey, list);
    }
    return map;
  }, [filteredSchedules]);

  // Automatically focus the calendar on the most relevant order date when orders load if today has none
  useEffect(() => {
    if (resolvedSchedules.length === 0) return;
    const hasToday = resolvedSchedules.some(s => s.dateKey === todayKey);
    if (!hasToday) {
      const ongoing = resolvedSchedules.find(s => s.isOngoing);
      const target = ongoing || resolvedSchedules[0];
      if (target) {
        setSelectedDateKey(target.dateKey);
        setCalendarMonth(new Date(target.dateObj.getFullYear(), target.dateObj.getMonth(), 1));
      }
    }
  }, [orders.length]);

  // Compute calendar grid days (42 cells = 6 weeks starting Monday)
  const calendarDays = useMemo(() => {
    const year = calendarMonth.getFullYear();
    const month = calendarMonth.getMonth();
    const firstDayOfMonth = new Date(year, month, 1);
    // Convert Sunday=0..Saturday=6 to Monday=0..Sunday=6
    const startWeekday = (firstDayOfMonth.getDay() + 6) % 7;
    const gridStartDate = new Date(year, month, 1 - startWeekday);

    const cells: Array<{
      date: Date;
      dateKey: string;
      dayNumber: number;
      isCurrentMonth: boolean;
      isToday: boolean;
      schedules: ResolvedOrderSchedule[];
    }> = [];

    for (let i = 0; i < 42; i++) {
      const cellDate = new Date(gridStartDate.getFullYear(), gridStartDate.getMonth(), gridStartDate.getDate() + i);
      const key = toLocalDateKey(cellDate);
      cells.push({
        date: cellDate,
        dateKey: key,
        dayNumber: cellDate.getDate(),
        isCurrentMonth: cellDate.getMonth() === month,
        isToday: key === todayKey,
        schedules: schedulesByDate.get(key) || []
      });
    }
    return cells;
  }, [calendarMonth, schedulesByDate, todayKey]);

  const selectedDaySchedules = useMemo(
    () => schedulesByDate.get(selectedDateKey) || [],
    [schedulesByDate, selectedDateKey]
  );

  // Upcoming / ongoing schedules sorted chronologically
  const upcomingOngoingSchedules = useMemo(() => {
    return filteredSchedules
      .filter(s => s.isOngoing)
      .sort((a, b) => a.dateKey.localeCompare(b.dateKey));
  }, [filteredSchedules]);

  // Let the customer switch between all active deliveries in the spotlight.
  const activeDeliveryOrders = orders
    .filter(order => order.status === 'Confirmée' || order.status === 'En préparation')
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const activeDeliveryOrder = activeDeliveryOrders.find(order => order.id === selectedActiveDeliveryId)
    || activeDeliveryOrders[0]
    || null;
  const homeOrder = [...orders]
    .filter(order => order.status !== 'Annulée')
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0] || null;
  const deliverySteps = [
    { key: 'preparation', label: '1. Colisage & Validation', desc: 'En préparation au dépôt' },
    { key: 'picked_up', label: '2. Pris en charge', desc: 'Coursier en départ' },
    { key: 'in_transit', label: '3. En acheminement', desc: 'Sur axe Libreville' },
    { key: 'delivered', label: '4. Livré & Émargé', desc: 'Mise à disposition' }
  ];

  const getDeliveryStageIndex = (stage?: string, status?: OrderStatus) => {
    if (stage === 'delivered' || status === 'Livrée') return 3;
    if (stage === 'in_transit') return 2;
    if (stage === 'picked_up') return 1;
    return 0;
  };

  const handleSaveMobilePayment = async (details: MobilePaymentDetails) => {
    if (!selectedPaymentOrder) return;
    await api.updateOrderMobilePayment(selectedPaymentOrder.id, details);
    await refreshOrders();
  };

  const handleStartEditSchedule = (item: ResolvedOrderSchedule) => {
    setEditingScheduleOrderId(item.order.id);
    setDraftDeliveryDate(item.dateKey);
    setDraftDeliverySlot(item.order.expectedDeliverySlot || DELIVERY_SLOTS[0]);
    setScheduleFeedback(null);
  };

  const handleSaveExpectedDelivery = async (orderId: string) => {
    if (!draftDeliveryDate) return;
    setSavingSchedule(true);
    setScheduleFeedback(null);
    try {
      await api.updateOrderExpectedDelivery(orderId, draftDeliveryDate, draftDeliverySlot);
      setEditingScheduleOrderId(null);
      setSelectedDateKey(draftDeliveryDate);
      const parsed = parseDateKey(draftDeliveryDate);
      setCalendarMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
      setScheduleFeedback({
        type: 'success',
        message: 'Date et créneau de livraison prévus mis à jour avec succès.'
      });
      void refreshOrders();
    } catch (error) {
      setScheduleFeedback({
        type: 'error',
        message: error instanceof Error ? error.message : 'Impossible de mettre à jour la date de livraison.'
      });
    } finally {
      setSavingSchedule(false);
    }
  };

  const handleJumpToDate = (dateKey: string) => {
    setSelectedDateKey(dateKey);
    const parsed = parseDateKey(dateKey);
    setCalendarMonth(new Date(parsed.getFullYear(), parsed.getMonth(), 1));
  };

  const selectedDateFormatted = useMemo(() => {
    const parsed = parseDateKey(selectedDateKey);
    return parsed.toLocaleDateString('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }, [selectedDateKey]);

  const monthDeliveriesStats = useMemo(() => {
    const y = calendarMonth.getFullYear();
    const m = calendarMonth.getMonth();
    const inMonth = filteredSchedules.filter(
      s => s.dateObj.getFullYear() === y && s.dateObj.getMonth() === m && !s.isCancelled
    );
    return {
      total: inMonth.length,
      ongoing: inMonth.filter(s => s.isOngoing).length,
      delivered: inMonth.filter(s => s.isDelivered).length
    };
  }, [calendarMonth, filteredSchedules]);

  return (
    <div id="client-dashboard-root" className="client-dashboard-enter max-w-5xl mx-auto pb-24 space-y-6 px-2 sm:px-0">
      {viewMode === 'overview' ? (
        <div className="mx-auto max-w-3xl space-y-5">
          <section className="rounded-3xl border border-emerald-100 bg-white p-5 shadow-sm sm:p-7">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-emerald-800">Espace client</p>
                <h1 className="mt-1 text-2xl font-black tracking-tight text-slate-950 sm:text-3xl">
                  Bonjour{currentUser?.contactName ? `, ${currentUser.contactName.trim().split(/\s+/)[0]}` : ''}
                </h1>
                <p className="mt-1 max-w-xl text-sm leading-relaxed text-slate-600">Votre activité avec Gloryday, vos commandes et vos documents réunis au même endroit.</p>
                {currentUser?.facilityName && <p className="mt-2 text-xs font-semibold text-slate-500">{currentUser.facilityName}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button type="button" onClick={onOpenNotifications} aria-label="Notifications" className="relative flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-50">
                  <Bell className="h-5 w-5" />
                </button>
                {currentUser && <button type="button" onClick={onOpenClientMenu} aria-label="Ouvrir mon profil et mes préférences" className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-2xl bg-[#f6e6ae] text-amber-950 transition hover:brightness-95">
                  {currentUser.avatarUrl ? <img src={currentUser.avatarUrl} alt="" className="h-full w-full object-cover" /> : <UserRound className="h-5 w-5" />}
                </button>}
              </div>
            </div>
          </section>

          {!currentUser ? (
            <section className="rounded-3xl border border-emerald-100 bg-emerald-50/60 p-5 sm:p-6">
              <h2 className="text-base font-extrabold text-slate-900">Connectez-vous pour retrouver votre suivi</h2>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">Vos commandes, factures, échanges et coordonnées seront accessibles dans cet espace.</p>
              <button type="button" onClick={onOpenAuth} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#176645] px-4 py-2.5 text-sm font-bold text-white transition hover:bg-[#125238]">
                <UserRound className="h-4 w-4" /> Se connecter ou créer un compte
              </button>
            </section>
          ) : (
            <>
              {currentUser.isDemoAccount && <div role="status" className="rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 text-xs leading-relaxed text-violet-900"><strong className="block text-sm">Compte de démonstration</strong>Les commandes de démonstration ne modifient pas le stock réel.</div>}
              {ordersRefreshError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900"><span>{ordersRefreshError}</span><button type="button" onClick={() => void refreshOrders()} disabled={isRefreshingOrders} className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-bold disabled:opacity-60">Réessayer</button></div>}

              {homeOrder ? (
                <section className="rounded-3xl border border-slate-200 bg-[#f4f6f3] p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-800">Commande à suivre</p>
                      <h2 className="mt-1 text-lg font-black text-slate-950">Commande {homeOrder.reference}</h2>
                      <p className="mt-1 text-xs leading-relaxed text-slate-600">{homeOrder.items.length} article(s) · {homeOrder.estimatedTotal.toLocaleString('fr-FR')} FCFA</p>
                      {homeOrder.customer.deliveryFeePending && <p className="mt-1 text-[11px] font-semibold text-amber-800">Total provisoire : frais et délai de livraison à confirmer.</p>}
                      <p className="mt-1 text-xs text-slate-600">{homeOrder.expectedDeliveryDate
                        ? `Livraison prévue le ${new Date(`${homeOrder.expectedDeliveryDate}T12:00:00`).toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville', day: 'numeric', month: 'long' })}${homeOrder.expectedDeliverySlot ? ` · ${homeOrder.expectedDeliverySlot}` : ''}`
                        : 'Date de livraison à confirmer par l’équipe.'}</p>
                    </div>
                    <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-bold text-emerald-900">{homeOrder.status}</span>
                  </div>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <button type="button" onClick={() => selectClientView('list')} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-white px-3.5 text-sm font-bold text-emerald-900 shadow-sm ring-1 ring-slate-200 transition hover:bg-emerald-50">Voir le détail <ArrowRight className="h-4 w-4" /></button>
                    {onTrackDelivery && <button type="button" onClick={() => onTrackDelivery(homeOrder)} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#176645] px-3.5 text-sm font-bold text-white transition hover:bg-[#125238]"><Truck className="h-4 w-4" /> Suivi de livraison</button>}
                    {currentUser.role === 'client' && <button type="button" onClick={() => openOrderConversation(homeOrder)} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-white px-3.5 text-sm font-bold text-emerald-900 transition hover:bg-emerald-50"><MessageCircle className="h-4 w-4" /> Discuter de cette commande</button>}
                  </div>
                </section>
              ) : (
                <section className="rounded-3xl border border-slate-200 bg-[#f4f6f3] p-5 sm:p-6">
                  <h2 className="text-base font-extrabold text-slate-900">Aucune commande pour le moment</h2>
                  <p className="mt-1 text-sm text-slate-600">Vos commandes et leur suivi apparaîtront ici après validation.</p>
                </section>
              )}

              <section aria-labelledby="client-quick-access-title" className="space-y-3">
                <h2 id="client-quick-access-title" className="text-sm font-black text-slate-900">Accès rapides</h2>
                <div className="divide-y divide-slate-200 rounded-3xl border border-slate-200 bg-white px-4 sm:px-5">
                  {currentUser.role === 'client' ? (
                    <button type="button" onClick={() => selectClientView('messages')} className="flex min-h-[76px] w-full items-center gap-3 py-3 text-left transition hover:bg-slate-50">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800"><MessageCircle className="h-5 w-5" /></span>
                      <span className="min-w-0 flex-1"><strong className="block text-sm font-extrabold text-slate-900">Messages</strong><span className="mt-0.5 block text-xs text-slate-500">Écrire à l’équipe, avec ou sans commande</span></span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  ) : (
                    <button type="button" onClick={onOpenNotifications} className="flex min-h-[76px] w-full items-center gap-3 py-3 text-left transition hover:bg-slate-50">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800"><Bell className="h-5 w-5" /></span>
                      <span className="min-w-0 flex-1"><strong className="block text-sm font-extrabold text-slate-900">Notifications</strong><span className="mt-0.5 block text-xs text-slate-500">Voir les nouvelles et mises à jour de votre compte</span></span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                    </button>
                  )}
                  <div className="flex min-h-[76px] items-center gap-3 py-3">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800"><FileText className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1"><strong className="block text-sm font-extrabold text-slate-900">Factures & paiements</strong><span className="mt-0.5 block text-xs text-slate-500">{invoiceRecords.length} facture(s) · {totalOutstanding.toLocaleString('fr-FR')} FCFA restant(s)</span></span>
                    <div className="flex shrink-0 gap-1.5">
                      <button type="button" onClick={() => selectClientView('invoices')} className="rounded-lg px-2.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50">Factures</button>
                      <button type="button" onClick={() => selectClientView('payments')} className="rounded-lg px-2.5 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-50">Paiements</button>
                    </div>
                  </div>
                  <button type="button" onClick={onOpenClientMenu} className="flex min-h-[76px] w-full items-center gap-3 py-3 text-left transition hover:bg-slate-50">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-800"><UserRound className="h-5 w-5" /></span>
                    <span className="min-w-0 flex-1"><strong className="block text-sm font-extrabold text-slate-900">Profil & préférences</strong><span className="mt-0.5 block text-xs text-slate-500">Coordonnées, adresse et apparence de l’application</span></span>
                    <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
                  </button>
                </div>
              </section>

            </>
          )}
        </div>
      ) : (
        <>
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
        <div className="flex min-w-0 items-center gap-2">
          <button type="button" onClick={() => selectClientView('overview')} className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-2.5 text-sm font-bold text-emerald-900 transition hover:bg-emerald-50"><ChevronLeft className="h-4 w-4" /> Mon espace</button>
          <span className="truncate text-xs font-semibold text-slate-500">{viewMode === 'list' ? 'Commandes' : viewMode === 'calendar' ? 'Suivi & réception' : viewMode === 'invoices' ? 'Factures' : viewMode === 'messages' ? 'Messages' : 'Paiements & reliquats'}</span>
        </div>
        {currentUser?.role === 'client' && <button type="button" onClick={() => void refreshOrders()} disabled={isRefreshingOrders} aria-label="Actualiser mes commandes" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-60"><RefreshCw className={`h-4 w-4 ${isRefreshingOrders ? 'animate-spin' : ''}`} />{isRefreshingOrders ? 'Actualisation…' : 'Actualiser'}</button>}
      </div>
      {/* 1. MODERN HEADER & PROFILE BANNER */}
      <div className="hidden bg-gradient-to-r from-slate-900 via-[#0f172a] to-slate-900 text-white p-5 sm:p-6 rounded-3xl border border-slate-800 shadow-xl relative overflow-hidden">
        <div className="dashboard-orb-float absolute top-0 right-0 w-80 h-80 bg-blue-600/15 rounded-full blur-3xl pointer-events-none -mr-20 -mt-20"></div>

        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="flex items-start sm:items-center gap-4">
            <div className="relative shrink-0">
              <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-white/10 border border-white/20 backdrop-blur-md text-white font-black text-2xl flex items-center justify-center overflow-hidden shadow-inner pulse-ring-blue">
                {currentUser?.avatarUrl ? (
                  <img src={currentUser.avatarUrl} alt={currentUser.facilityName} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                ) : currentUser ? currentUser.facilityName.charAt(0).toUpperCase() : <Building2 className="w-8 h-8 text-blue-400" />}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">
                  {currentUser ? currentUser.facilityName : 'Espace Client & Pharmacie Hospitalière'}
                </h1>
                {currentUser?.facilityType && (
                  <span className="text-xs text-blue-300 font-medium">
                    · {currentUser.facilityType}
                  </span>
                )}
                {currentUser?.authProvider === 'google' && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
                    · <GoogleIcon className="w-3.5 h-3.5" />
                    <span>Google Connecté</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-300 mt-1 flex-wrap">
                {(currentUser?.companyPhone || currentUser?.phone) && (
                  <span className="flex items-center gap-1 text-slate-300">
                    <MessageCircle className="w-3.5 h-3.5 text-emerald-400" />
                    Téléphone entreprise : <strong className="tabular-nums">{currentUser.companyPhone || currentUser.phone}</strong>
                  </span>
                )}
                {currentUser?.phone && (
                  <span className="text-slate-400">Connexion : <strong className="tabular-nums">{currentUser.phone}</strong></span>
                )}
                {currentUser?.directorName && <span className="text-slate-300">Direction : <strong>{currentUser.directorName}</strong></span>}
                {currentUser?.deliveryAddress && (
                  <span className="flex items-center gap-1 text-slate-300">
                    <MapPin className="w-3.5 h-3.5 text-blue-400" />
                    {currentUser.deliveryAddress}
                  </span>
                )}
                {currentUser?.email && (
                  <span className="text-slate-400">
                    ({currentUser.email})
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Action buttons in header */}
          <div className="flex items-center gap-2 self-start md:self-center flex-wrap">
            {!currentUser ? (
              <button
                type="button"
                onClick={onOpenAuth}
                className="btn-shine px-4 py-2 rounded-xl bg-[#0d44e8] hover:bg-[#0b3ac7] text-white text-xs font-bold shadow-md cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Building2 className="w-4 h-4" />
                <span>Se connecter</span>
              </button>
            ) : (
              <>
                <button type="button" onClick={openProfileModal} className="inline-flex items-center gap-1.5 rounded-xl border border-white/20 bg-white/10 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/20">
                  <UserRound className="h-4 w-4" /> Mon espace
                </button>
                <button
                  type="button"
                  onClick={onOpenHelp}
                  className="btn-shine border-0 px-3.5 py-2 rounded-xl bg-emerald-600/90 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1.5 shadow-xs whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <MessageCircle className="w-4 h-4 text-white" />
                  <span>Aide &amp; contact</span>
                </button>
              </>
            )}
            {currentUser?.role === 'client' && (
              <button
                type="button"
                onClick={() => void refreshOrders()}
                disabled={isRefreshingOrders}
                aria-label="Actualiser mes commandes"
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold backdrop-blur-xs cursor-pointer whitespace-nowrap shrink-0 disabled:cursor-wait disabled:opacity-70"
              >
                <span className="inline-flex items-center gap-1.5">
                  <RefreshCw className={`h-3.5 w-3.5 ${isRefreshingOrders ? 'animate-spin' : ''}`} />
                  {isRefreshingOrders ? 'Actualisation…' : 'Actualiser'}
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="!hidden client-dashboard-shortcuts sticky top-14 z-20 -mx-2 flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white/95 px-2 py-2 shadow-md backdrop-blur-md sm:top-24 sm:mx-0 sm:px-3">
        {currentUser ? (
          <button type="button" onClick={openProfileModal} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-xs font-extrabold text-white transition-colors hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
            <UserRound className="h-4 w-4" /> Mon espace
          </button>
        ) : (
          <button type="button" onClick={onOpenAuth} className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#0d44e8] px-3 text-xs font-extrabold text-white transition-colors hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600">
            <UserRound className="h-4 w-4" /> Connexion
          </button>
        )}
        <nav aria-label="Accès rapides à mon espace" className="scrollbar-none min-w-0 flex-1 overflow-x-auto">
          <div className="flex w-max items-center gap-1">
            <button type="button" onClick={() => selectClientView('list')} aria-pressed={viewMode === 'list'} className={`inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition-colors ${viewMode === 'list' ? 'bg-blue-50 text-blue-800' : 'text-slate-600 hover:bg-slate-100'}`}>
              <Package className="h-4 w-4" /> Commandes
            </button>
            <button type="button" onClick={() => selectClientView('calendar')} aria-pressed={viewMode === 'calendar'} className={`inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition-colors ${viewMode === 'calendar' ? 'bg-cyan-50 text-cyan-900' : 'text-slate-600 hover:bg-slate-100'}`}>
              <CalendarClock className="h-4 w-4" /> Calendrier
            </button>
            <button type="button" onClick={() => selectClientView('invoices')} aria-pressed={viewMode === 'invoices'} className={`inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition-colors ${viewMode === 'invoices' ? 'bg-emerald-50 text-emerald-900' : 'text-slate-600 hover:bg-slate-100'}`}>
              <FileText className="h-4 w-4" /> Factures
            </button>
            <button type="button" onClick={() => selectClientView('payments')} aria-pressed={viewMode === 'payments'} className={`inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 text-xs font-bold transition-colors ${viewMode === 'payments' ? 'bg-amber-50 text-amber-900' : 'text-slate-600 hover:bg-slate-100'}`}>
              <CreditCard className="h-4 w-4" /> Paiements
            </button>
          </div>
        </nav>
      </div>

      {currentUser?.isDemoAccount && (
        <div role="status" className="flex items-start gap-3 rounded-2xl border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-950">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-violet-700" />
          <div>
            <p className="font-extrabold">Compte de démonstration</p>
            <p className="mt-0.5 text-xs leading-relaxed text-violet-900">Vous pouvez passer des commandes pour la démonstration. Elles ne modifient pas le stock réel.</p>
          </div>
        </div>
      )}

      {ordersRefreshError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-900">
          <span>{ordersRefreshError}</span>
          <button type="button" onClick={() => void refreshOrders()} disabled={isRefreshingOrders} className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 font-bold disabled:opacity-60">
            Réessayer
          </button>
        </div>
      )}

      <section aria-labelledby="client-spaces-title" className="!hidden space-y-3">
        <div>
          <h2 id="client-spaces-title" className="text-sm font-black text-slate-900">Vos espaces</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">Choisissez ce que vous voulez consulter : commandes, livraisons, factures ou paiements.</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <button type="button" onClick={() => selectClientView('list')} aria-pressed={viewMode === 'list'} className={`group rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${viewMode === 'list' ? 'border-blue-300 bg-blue-50/70 ring-2 ring-blue-100' : 'border-slate-200 bg-white hover:border-blue-200'}`}>
            <div className="flex items-center justify-between gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-100 text-blue-700"><Package className="h-5 w-5" /></span>
              <span className="text-xl font-black tabular-nums text-slate-900">{orders.length}</span>
            </div>
            <span className="mt-3 block text-sm font-extrabold text-slate-900">Commandes</span>
            <span className="mt-1 block text-xs leading-relaxed text-slate-600">Voir les articles, les statuts et les échanges avec l’équipe.</span>
          </button>

          <button type="button" onClick={() => selectClientView('calendar')} aria-pressed={viewMode === 'calendar'} className={`group rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${viewMode === 'calendar' ? 'border-cyan-300 bg-cyan-50/70 ring-2 ring-cyan-100' : 'border-slate-200 bg-white hover:border-cyan-200'}`}>
            <div className="flex items-center justify-between gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-100 text-cyan-800"><CalendarClock className="h-5 w-5" /></span>
              <span className="text-xl font-black tabular-nums text-slate-900">{activeDeliveryOrders.length}</span>
            </div>
            <span className="mt-3 block text-sm font-extrabold text-slate-900">Suivi & réception</span>
            <span className="mt-1 block text-xs leading-relaxed text-slate-600">Consulter les livraisons prévues et enregistrer une réception.</span>
          </button>

          <button type="button" onClick={() => selectClientView('invoices')} aria-pressed={viewMode === 'invoices'} className={`group rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${viewMode === 'invoices' ? 'border-emerald-300 bg-emerald-50/70 ring-2 ring-emerald-100' : 'border-slate-200 bg-white hover:border-emerald-200'}`}>
            <div className="flex items-center justify-between gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-100 text-emerald-800"><FileText className="h-5 w-5" /></span>
              <span className="text-xl font-black tabular-nums text-slate-900">{invoiceRecords.length}</span>
            </div>
            <span className="mt-3 block text-sm font-extrabold text-slate-900">Factures</span>
            <span className="mt-1 block text-xs leading-relaxed text-slate-600">Retrouver les factures, les avoirs et leurs documents PDF.</span>
          </button>

          <button type="button" onClick={() => selectClientView('payments')} aria-pressed={viewMode === 'payments'} className={`group rounded-2xl border p-4 text-left transition-all hover:-translate-y-0.5 hover:shadow-md ${viewMode === 'payments' ? 'border-amber-300 bg-amber-50/70 ring-2 ring-amber-100' : 'border-slate-200 bg-white hover:border-amber-200'}`}>
            <div className="flex items-center justify-between gap-3">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-100 text-amber-800"><CreditCard className="h-5 w-5" /></span>
              <span className="text-xl font-black tabular-nums text-slate-900">{paymentAndRemainderOrders.length}</span>
            </div>
            <span className="mt-3 block text-sm font-extrabold text-slate-900">Paiements & reliquats</span>
            <span className="mt-1 block text-xs leading-relaxed text-slate-600">Voir les versements, les soldes restants et leurs échéances.</span>
          </button>
        </div>
      </section>

      {/* 2. MODERN HEALTHCARE KPI METRICS */}
      <div className="!hidden client-dashboard-kpis grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold text-slate-600">Total Commandes</span>
            <div className="kpi-icon-badge w-8 h-8 rounded-xl bg-blue-50 text-[#0d44e8] flex items-center justify-center">
              <Package className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-slate-900 tabular-nums">{orders.length}</div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1 tabular-nums">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>{deliveredOrders.length} livrées avec succès</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-blue-200 bg-blue-50/20 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold text-[#0d44e8]">Livraisons prévues</span>
            <div className="kpi-icon-badge w-8 h-8 rounded-xl bg-blue-100 text-[#0d44e8] flex items-center justify-center">
              <CalendarClock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-[#0d44e8] tabular-nums">{pendingOrders.length}</div>
          <button
            type="button"
            onClick={() => selectClientView('calendar')}
            className="text-[11px] text-blue-700 hover:text-blue-900 mt-1 flex items-center gap-1 font-semibold cursor-pointer underline-offset-2 hover:underline"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Voir sur le calendrier</span>
          </button>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold text-slate-600">Montant commandé</span>
            <div className="kpi-icon-badge w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl sm:text-2xl font-black text-slate-900 tabular-nums">
            {totalOrdered.toLocaleString('fr-FR')} <span className="text-xs font-bold text-slate-500">FCFA</span>
          </div>
          <div className="text-[11px] text-emerald-700 mt-1 flex items-center gap-1 font-semibold">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>Total hors commandes annulées</span>
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-[13px] font-bold text-slate-600">Soldes des commandes</span>
            <div className="kpi-icon-badge w-8 h-8 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center">
              <Smartphone className="w-4 h-4" />
            </div>
          </div>
          <div className="text-2xl font-black text-amber-800 tabular-nums">{unpaidOrders.length}</div>
          <div className="text-xs text-amber-700 mt-1">
            {unpaidOrders.length === 0
              ? 'Toutes vos commandes sont réglées'
              : `${totalOutstanding.toLocaleString('fr-FR')} FCFA restent à régler${overdueOrders.length ? ` · ${overdueOrders.length} en retard` : ''}`}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">Ce montant concerne le paiement, indépendamment de la préparation ou de la livraison.</div>
        </div>
      </div>

      {/* 3. SPOTLIGHT : DIRECT LIVE DELIVERY TRACKING (MODERN TRACKER) */}
      {viewMode === 'calendar' && activeDeliveryOrder && activeDeliveryOrder.status !== 'Annulée' && (
        <div className="dashboard-card-interactive bg-white rounded-3xl border border-blue-200 shadow-md p-5 sm:p-6 relative overflow-hidden">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 pb-4 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className="font-bold text-[#0d44e8]">
                  Suivi de livraison en direct
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Réf : <strong className="text-slate-900 font-mono tabular-nums">{activeDeliveryOrder.reference}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-slate-700">{activeDeliveryOrder.status}</span>
              </div>
              <h3 className="text-base sm:text-lg font-bold text-slate-900 mt-1">
                Livraison à {getFacilityDisplayName(activeDeliveryOrder.customer)}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {activeDeliveryOrder.customer.deliveryAddress} · {activeDeliveryOrder.items.length} produit(s) · {activeDeliveryOrder.estimatedTotal.toLocaleString('fr-FR')} FCFA
              </p>
            </div>

            <div className="flex items-center gap-2">
              {activeDeliveryOrders.length > 1 && activeDeliveryOrder && (
                <label className="sr-only" htmlFor="client-active-delivery-select">Choisir la commande à suivre</label>
              )}
              {activeDeliveryOrders.length > 1 && activeDeliveryOrder && (
                <select
                  id="client-active-delivery-select"
                  value={activeDeliveryOrder.id}
                  onChange={event => setSelectedActiveDeliveryId(event.target.value)}
                  className="max-w-[180px] rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs font-semibold text-slate-700"
                  aria-label="Choisir la commande à suivre"
                >
                  {activeDeliveryOrders.map(order => (
                    <option key={order.id} value={order.id}>
                      {order.reference} · {order.status}
                    </option>
                  ))}
                </select>
              )}
              {onTrackDelivery && (
                <button
                  type="button"
                  onClick={() => onTrackDelivery(activeDeliveryOrder)}
                  className="btn-shine py-2 px-3.5 rounded-xl bg-[#0d44e8] hover:bg-[#0b3ac7] text-white font-bold text-xs flex items-center gap-1.5 shadow-sm cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Truck className="w-4 h-4" />
                  <span>Détails du suivi</span>
                </button>
              )}
            </div>
          </div>

          {/* Stepper Progress Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
            {deliverySteps.map((step, idx) => {
              const currentStepIdx = getDeliveryStageIndex(activeDeliveryOrder.deliveryStage, activeDeliveryOrder.status);
              const isDone = idx < currentStepIdx;
              const isCurrent = idx === currentStepIdx;

              return (
                <div key={step.key} className="relative">
                  <div className={`p-3 rounded-2xl border transition-all ${
                    isCurrent
                      ? 'bg-blue-50/80 border-[#0d44e8] shadow-xs'
                      : isDone
                        ? 'bg-emerald-50/60 border-emerald-200'
                        : 'bg-slate-50/70 border-slate-200'
                  }`}>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold tabular-nums ${
                        isCurrent
                          ? 'bg-[#0d44e8] text-white shadow-xs'
                          : isDone
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-200 text-slate-500'
                      }`}>
                        {isDone ? '✓' : idx + 1}
                      </div>
                      {isCurrent && (
                        <span className="text-[10px] font-bold text-[#0d44e8]">En cours</span>
                      )}
                    </div>
                    <div className={`text-xs font-bold ${isCurrent ? 'text-[#0d44e8]' : isDone ? 'text-slate-900' : 'text-slate-400'}`}>
                      {step.label}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 line-clamp-1">
                      {step.desc}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Courier Card & Direct Contact (Only if assigned) */}
          {activeDeliveryOrder.courier && (
            <div className="mt-4 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-purple-100 text-purple-700 flex items-center justify-center font-bold text-sm shrink-0">
                  <Truck className="w-5 h-5 text-purple-700" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-900">Coursier : {activeDeliveryOrder.courier.name}</span>
                    <span className="text-[11px] font-mono text-slate-600">
                      · {activeDeliveryOrder.courier.matricule}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {activeDeliveryOrder.courier.vehicle} · {activeDeliveryOrder.courier.currentZone || 'Acheminement express'}
                  </div>
                </div>
              </div>

              <a
                href={`https://wa.me/${(activeDeliveryOrder.courier.phone || '').replace(/[^0-9]/g, '')}?text=${encodeURIComponent(`Bonjour ${activeDeliveryOrder.courier.name}, je vous contacte concernant la commande ${activeDeliveryOrder.reference} pour ${activeDeliveryOrder.customer.facilityName}.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 shadow-xs transition-colors self-start sm:self-center whitespace-nowrap shrink-0"
              >
                <MessageCircle className="w-3.5 h-3.5 text-white" />
                <span>Joindre le coursier (+241)</span>
              </a>
            </div>
          )}
        </div>
      )}

      {/* 4. ORDERS & DELIVERY CALENDAR CONTAINER */}
      <div id="client-orders-and-deliveries" className="scroll-mt-32 bg-white rounded-3xl border border-slate-200/90 shadow-2xs overflow-hidden sm:scroll-mt-36">
        {/* Top bar with View Switcher (Calendrier / Liste) & Search */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="font-bold text-base text-slate-900 flex items-center gap-2">
              {viewMode === 'messages' ? (
                <><MessageCircle className="w-5 h-5 text-emerald-700" /><span>Messages avec l’équipe Gloryday</span></>
              ) : viewMode === 'calendar' ? (
                <>
                  <CalendarDays className="w-5 h-5 text-[#0d44e8]" />
                  <span>Calendrier des livraisons prévues</span>
                </>
              ) : viewMode === 'payments' ? (
                <>
                  <CreditCard className="w-5 h-5 text-amber-700" />
                  <span>Paiements et reliquats ({filteredOrders.length})</span>
                </>
              ) : viewMode === 'invoices' ? (
                <>
                  <FileText className="w-5 h-5 text-emerald-700" />
                  <span>Mes factures ({filteredInvoiceRecords.length})</span>
                </>
              ) : (
                <>
                  <Package className="w-5 h-5 text-[#0d44e8]" />
                  <span>Historique des commandes ({filteredOrders.length})</span>
                </>
              )}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {viewMode === 'messages'
                ? 'Écrivez à l’équipe même si votre message ne concerne pas une commande précise.'
                : viewMode === 'calendar'
                ? 'Visualisez les dates et créneaux de livraison prévus pour vos commandes et ajustez vos réceptions.'
                : viewMode === 'payments'
                  ? 'Retrouvez les montants à régler, leurs échéances et les articles restant à livrer au même endroit.'
                  : viewMode === 'invoices'
                    ? 'Retrouvez ici vos factures et avoirs émis, avec leur commande associée et leur PDF.'
                  : 'Consultez vos commandes passées et téléchargez les bons de commande PDF.'}
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Segmented View Toggle: Calendrier vs Liste */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl border border-slate-200/80">
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'calendar'
                    ? 'bg-white text-[#0d44e8] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                <span>Vue Calendrier</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'list'
                    ? 'bg-white text-[#0d44e8] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <ListFilter className="w-3.5 h-3.5" />
                <span>Vue Liste ({filteredOrders.length})</span>
              </button>
              <button
                type="button"
                onClick={() => { setStatusFilter('all'); setViewMode('payments'); }}
                aria-pressed={viewMode === 'payments'}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'payments'
                    ? 'bg-white text-amber-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Échéances / reliquats ({paymentAndRemainderOrders.length})</span>
              </button>
              <button
                type="button"
                onClick={() => { setStatusFilter('all'); setViewMode('invoices'); }}
                aria-pressed={viewMode === 'invoices'}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                  viewMode === 'invoices'
                    ? 'bg-white text-emerald-800 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Factures ({invoiceRecords.length})</span>
              </button>
              {currentUser?.role === 'client' && <button
                type="button"
                onClick={() => { setStatusFilter('all'); setViewMode('messages'); }}
                aria-pressed={viewMode === 'messages'}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer whitespace-nowrap shrink-0 ${viewMode === 'messages' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'}`}
              >
                <MessageCircle className="w-3.5 h-3.5" />
                <span>Messages</span>
              </button>}
            </div>

            {viewMode !== 'messages' && <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                placeholder={viewMode === 'invoices' ? 'Rechercher n° facture ou commande…' : 'Rechercher réf, produit, zone...'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs focus:ring-2 focus:ring-[#0d44e8] w-48 sm:w-56"
              />
            </div>}
          </div>
        </div>

        {/* Filter tabs bar */}
        {viewMode !== 'invoices' && viewMode !== 'messages' && <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto text-xs">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-3 py-1 rounded-xl font-bold cursor-pointer transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              statusFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            Toutes ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('in_progress')}
            className={`px-3 py-1 rounded-xl font-bold cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 tabular-nums ${
              statusFilter === 'in_progress' ? 'bg-[#0d44e8] text-white' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Clock className="w-3 h-3" />
            <span>Livraisons prévues ({pendingOrders.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('delivered')}
            className={`px-3 py-1 rounded-xl font-bold cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 tabular-nums ${
              statusFilter === 'delivered' ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>Livrées ({deliveredOrders.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setStatusFilter('unpaid')}
            className={`px-3 py-1 rounded-xl font-bold cursor-pointer transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 tabular-nums ${
              statusFilter === 'unpaid' ? 'bg-amber-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>À régler ({unpaidOrders.length})</span>
          </button>
        </div>}

        {/* Feedback banner when delivery schedule is updated */}
        {viewMode !== 'messages' && scheduleFeedback && (
          <div className={`px-4 py-2.5 text-xs font-medium flex items-center justify-between border-b ${
            scheduleFeedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
              : 'bg-rose-50 text-rose-800 border-rose-200'
          }`}>
            <span>{scheduleFeedback.message}</span>
            <button
              type="button"
              onClick={() => setScheduleFeedback(null)}
              className="text-xs font-bold underline ml-3 cursor-pointer"
            >
              Fermer
            </button>
          </div>
        )}

        {/* VIEW MODE 1: INTERACTIVE CALENDAR VIEW */}
        {viewMode === 'messages' ? (
          <ClientGeneralMessages currentUser={currentUser} />
        ) : viewMode === 'calendar' ? (
          <div key="view-calendar" className="dashboard-tab-enter grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
            {/* Left 7 columns: Monthly Calendar Grid */}
            <div className="lg:col-span-7 p-4 sm:p-5 space-y-4">
              {/* Month Navigation Header */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-sm sm:text-base font-bold text-slate-900 capitalize">
                    {calendarMonth.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
                  </h4>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    <span>{monthDeliveriesStats.total} commande(s) ce mois</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#0d44e8] font-semibold">{monthDeliveriesStats.ongoing} prévue(s)</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-emerald-700 font-semibold">{monthDeliveriesStats.delivered} livrée(s)</span>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
                    className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
                    title="Mois précédent"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const now = new Date();
                      setCalendarMonth(new Date(now.getFullYear(), now.getMonth(), 1));
                      setSelectedDateKey(todayKey);
                    }}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Aujourd&apos;hui
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalendarMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))}
                    className="p-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 transition-colors cursor-pointer"
                    title="Mois suivant"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Legend */}
              <div className="flex items-center gap-4 text-[11px] text-slate-600 flex-wrap pt-1">
                <span className="flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-[#0d44e8]" />
                  <span>Livraison prévue / en cours</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Commande livrée</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5 text-amber-600" />
                  <span>Créneau personnalisé</span>
                </span>
              </div>

              {/* Weekday Headers */}
              <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-500 pb-1 border-b border-slate-100">
                {WEEKDAYS_FR.map(day => (
                  <div key={day} className="py-1">
                    {day}
                  </div>
                ))}
              </div>

              {/* 42-Day Calendar Cells */}
              <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                {calendarDays.map(cell => {
                  const isSelected = cell.dateKey === selectedDateKey;
                  const activeCount = cell.schedules.filter(s => s.isOngoing).length;
                  const deliveredCount = cell.schedules.filter(s => s.isDelivered).length;
                  const hasOrders = cell.schedules.length > 0;

                  return (
                    <button
                      key={cell.dateKey}
                      type="button"
                      onClick={() => setSelectedDateKey(cell.dateKey)}
                      className={`min-h-[72px] sm:min-h-[84px] p-1.5 rounded-xl border text-left flex flex-col justify-between transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#0d44e8] bg-blue-50/50 ring-2 ring-[#0d44e8]/20'
                          : cell.isToday
                            ? 'border-blue-300 bg-blue-50/20 hover:border-blue-400'
                            : hasOrders
                              ? 'border-slate-200 bg-white hover:border-slate-300'
                              : cell.isCurrentMonth
                                ? 'border-slate-100 bg-white hover:bg-slate-50/70'
                                : 'border-transparent bg-slate-50/40 text-slate-400 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between w-full">
                        <span className={`text-xs font-bold tabular-nums w-6 h-6 rounded-lg flex items-center justify-center ${
                          cell.isToday
                            ? 'bg-[#0d44e8] text-white'
                            : isSelected
                              ? 'text-[#0d44e8] font-black'
                              : cell.isCurrentMonth
                                ? 'text-slate-800'
                                : 'text-slate-400'
                        }`}>
                          {cell.dayNumber}
                        </span>

                        {hasOrders && (
                          <span className="text-[10px] font-bold tabular-nums text-slate-500">
                            {cell.schedules.length} cmd
                          </span>
                        )}
                      </div>

                      {/* Order items inside the day cell */}
                      <div className="space-y-1 mt-1 w-full overflow-hidden">
                        {cell.schedules.slice(0, 2).map(item => (
                          <div
                            key={item.order.id}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold truncate flex items-center gap-1 ${
                              item.isDelivered
                                ? 'bg-emerald-100/90 text-emerald-900'
                                : item.isCancelled
                                  ? 'bg-slate-100 text-slate-500 line-through'
                                  : 'bg-blue-100 text-[#0d44e8]'
                            }`}
                            title={`${item.order.reference} · ${item.timeSlot} (${item.order.status})`}
                          >
                            {item.isDelivered ? (
                              <Check className="w-2.5 h-2.5 shrink-0 text-emerald-700" />
                            ) : (
                              <Truck className="w-2.5 h-2.5 shrink-0 text-[#0d44e8]" />
                            )}
                            <span className="truncate font-mono">{item.order.reference.replace('GP-', '')}</span>
                          </div>
                        ))}
                        {cell.schedules.length > 2 && (
                          <div className="text-[10px] font-semibold text-slate-500 pl-1 tabular-nums">
                            +{cell.schedules.length - 2} autre(s)
                          </div>
                        )}
                      </div>

                      {/* Mobile compact summary if needed */}
                      {!hasOrders && cell.isToday && (
                        <span className="text-[9px] font-semibold text-[#0d44e8] truncate">
                          Aujourd&apos;hui
                        </span>
                      )}
                      {(activeCount > 0 || deliveredCount > 0) && cell.schedules.length === 0 && null}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Right 5 columns: Selected Date Deliveries & Planning Panel */}
            <div key={selectedDateKey} className="dashboard-tab-enter lg:col-span-5 p-4 sm:p-5 bg-slate-50/40 flex flex-col justify-between space-y-5">
              <div className="space-y-4">
                <div className="border-b border-slate-200/80 pb-3">
                  <div className="text-[11px] font-bold text-[#0d44e8] flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5" />
                    <span>Programme de livraison du jour</span>
                  </div>
                  <h4 className="text-base font-bold text-slate-900 capitalize mt-0.5">
                    {selectedDateFormatted}
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                    {selectedDaySchedules.length === 0
                      ? 'Aucune livraison programmée à cette date.'
                      : `${selectedDaySchedules.length} commande(s) prévue(s) à cette date.`}
                  </p>
                </div>

                {/* Selected Date Orders List */}
                {selectedDaySchedules.length === 0 ? (
                  <div className="p-6 rounded-2xl bg-white border border-slate-200/80 text-center space-y-2">
                    <CalendarClock className="w-8 h-8 text-slate-300 mx-auto" />
                    <p className="text-xs font-semibold text-slate-700">
                      Aucune livraison prévue pour le {parseDateKey(selectedDateKey).toLocaleDateString('fr-FR')}.
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Sélectionnez une date marquée sur le calendrier ou cliquez sur l&apos;une de vos prochaines livraisons ci-dessous.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {selectedDaySchedules.map(item => {
                      const { order } = item;
                      const isEditing = editingScheduleOrderId === order.id;

                      return (
                        <div
                          key={order.id}
                          className="dashboard-card-interactive p-4 rounded-2xl bg-white border border-slate-200/90 shadow-2xs space-y-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono font-black text-xs text-[#0d44e8]">
                                  {order.reference}
                                </span>
                                {order.customerOrderNumber && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">N° de commande client : {order.customerOrderNumber}</span>}
                                <span aria-hidden="true" className="text-slate-300">·</span>
                                <span className={`text-xs font-bold ${
                                  order.status === 'Livrée'
                                    ? 'text-emerald-700'
                                    : order.status === 'Annulée'
                                      ? 'text-rose-700'
                                      : 'text-[#0d44e8]'
                                }`}>
                                  {order.status}
                                </span>
                              </div>
                              <div className="text-xs font-bold text-slate-900 mt-1 tabular-nums">
                                {order.estimatedTotal.toLocaleString('fr-FR')} FCFA · {order.items.length} article(s)
                              </div>
                              {order.customer.deliveryFeePending && <p className="mt-1 text-[10px] font-semibold text-amber-800">Frais et délai de livraison à confirmer</p>}
                            </div>

                            {item.isOngoing && !isEditing && (
                              <button
                                type="button"
                                onClick={() => handleStartEditSchedule(item)}
                                className="px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50/70 hover:bg-blue-100 text-[#0d44e8] text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                              >
                                <CalendarClock className="w-3 h-3" />
                                <span>Modifier date</span>
                              </button>
                            )}
                          </div>

                          {/* Expected Time Window & Zone */}
                          <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200/70 space-y-1.5 text-xs">
                            <div className="flex items-center gap-1.5 text-slate-800 font-semibold">
                              <Clock className="w-3.5 h-3.5 text-[#0d44e8] shrink-0" />
                              <span>Créneau prévu : {item.timeSlot}</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-slate-600">
                              <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              <span className="truncate">{item.zoneLabel}</span>
                            </div>
                            {order.courier && (
                              <div className="flex items-center gap-1.5 text-purple-800 font-medium pt-0.5">
                                <Truck className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                                <span>Coursier : {order.courier.name} ({order.courier.matricule})</span>
                              </div>
                            )}
                          </div>

                          {/* Inline Reschedule Form */}
                          {isEditing && (
                            <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 space-y-2.5">
                              <div className="text-xs font-bold text-slate-900">
                                Choisir une date et un créneau de livraison souhaités
                              </div>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                    Date souhaitée
                                  </label>
                                  <input
                                    type="date"
                                    value={draftDeliveryDate}
                                    min={todayKey}
                                    onChange={(e) => setDraftDeliveryDate(e.target.value)}
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium tabular-nums"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                                    Créneau horaire
                                  </label>
                                  <select
                                    value={draftDeliverySlot}
                                    onChange={(e) => setDraftDeliverySlot(e.target.value)}
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium"
                                  >
                                    {DELIVERY_SLOTS.map(slot => (
                                      <option key={slot} value={slot}>{slot}</option>
                                    ))}
                                  </select>
                                </div>
                              </div>
                              <div className="flex items-center justify-end gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => setEditingScheduleOrderId(null)}
                                  className="px-3 py-1 rounded-lg border border-slate-200 bg-white text-slate-600 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                                >
                                  Annuler
                                </button>
                                <button
                                  type="button"
                                  disabled={savingSchedule}
                                  onClick={() => void handleSaveExpectedDelivery(order.id)}
                                  className="px-3 py-1 rounded-lg bg-[#0d44e8] hover:bg-[#0b3ac7] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                                >
                                  {savingSchedule ? 'Enregistrement...' : 'Enregistrer'}
                                </button>
                              </div>
                            </div>
                          )}

                          {/* Items list preview */}
                          <div className="text-[11px] text-slate-500 line-clamp-2">
                            {summarizeOrderItems(order)}
                          </div>

                          {/* Quick Action Buttons */}
                          <div className="flex items-center gap-2.5 flex-wrap pt-2 border-t border-slate-100">
                            {order.status !== 'Annulée' && order.status !== 'Livrée' && (
                              <button
                                type="button"
                                onClick={() => openOrderConversation(order, 'modification')}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                                title="Écrire à l’équipe pour demander une modification de cette commande"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Demander une modification
                              </button>
                            )}
                            {order.status !== 'Annulée' && order.status !== 'Livrée' && (
                              <button type="button" onClick={() => openOrderConversation(order, 'annulation')} className="py-1.5 px-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 text-xs font-bold whitespace-nowrap">
                                Demander l’annulation
                              </button>
                            )}
                            {onTrackDelivery && (
                              <button
                                type="button"
                                onClick={() => onTrackDelivery(order)}
                                className="py-1.5 px-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#0d44e8] font-bold text-xs flex items-center gap-1 cursor-pointer border border-blue-200 whitespace-nowrap shrink-0"
                              >
                                <Truck className="w-3.5 h-3.5" />
                                <span>Suivi Livreur</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onViewOrderPdf(order)}
                              className="py-1.5 px-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <FileText className="w-3.5 h-3.5 text-slate-400" />
                              <span>Bon PDF</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onReorder(order)}
                              className="py-1.5 px-2.5 rounded-xl bg-[#0d44e8] hover:bg-[#0b3ac7] text-white font-bold text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ml-auto"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                                <span>{order.status === 'Annulée' ? 'Reprendre et modifier' : 'Recommander'}</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Upcoming Planned Deliveries Quick-Jump List */}
              <div className="pt-4 border-t border-slate-200/80 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800">
                    Prochaines livraisons prévues ({upcomingOngoingSchedules.length})
                  </span>
                </div>

                {upcomingOngoingSchedules.length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    Aucune commande en attente de livraison pour le moment.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                    {upcomingOngoingSchedules.slice(0, 6).map(item => (
                      <button
                        key={item.order.id}
                        type="button"
                        onClick={() => handleJumpToDate(item.dateKey)}
                        className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                          item.dateKey === selectedDateKey
                            ? 'bg-blue-50/80 border-[#0d44e8]'
                            : 'bg-white border-slate-200/80 hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-xs">
                            <span className="font-mono font-bold text-[#0d44e8]">{item.order.reference}</span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="text-slate-700 font-semibold truncate">{item.timeSlot}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            {item.zoneLabel}
                          </div>
                        </div>
                        <span className="text-[11px] font-bold text-slate-700 tabular-nums whitespace-nowrap shrink-0">
                          {item.dateObj.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' })}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
          {viewMode === 'payments' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 border-b border-slate-100 bg-amber-50/50 p-4 sm:p-5">
              <div className="rounded-2xl border border-amber-200 bg-white p-4">
                <p className="text-xs font-semibold text-slate-500">Total restant à régler</p>
                <p className="mt-1 text-xl font-black tabular-nums text-amber-800">{totalOutstanding.toLocaleString('fr-FR')} FCFA</p>
                <p className="mt-1 text-[11px] text-slate-500">Sur {unpaidOrders.length} commande(s) non soldée(s)</p>
              </div>
              <div className="rounded-2xl border border-rose-200 bg-white p-4">
                <p className="text-xs font-semibold text-slate-500">Échéances dépassées</p>
                <p className="mt-1 text-xl font-black tabular-nums text-rose-700">{overdueOrders.length}</p>
                <p className="mt-1 text-[11px] text-slate-500">{overdueOrders.reduce((sum, order) => sum + getOrderRemainingBalance(order), 0).toLocaleString('fr-FR')} FCFA concernés</p>
              </div>
              <div className="rounded-2xl border border-blue-200 bg-white p-4">
                <p className="text-xs font-semibold text-slate-500">Articles restant à livrer</p>
                <p className="mt-1 text-xl font-black tabular-nums text-blue-800">{remainingDeliveryUnits}</p>
                <p className="mt-1 text-[11px] text-slate-500">Sur {paymentAndRemainderOrders.length} commande(s) à suivre</p>
              </div>
            </div>
          )}
          {/* VIEW MODE 2: CLASSIC ORDERS LIST */}
          {viewMode === 'invoices' ? (
            <div className="dashboard-tab-enter space-y-3 p-4 sm:p-5">
              <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-950">
                <History className="mt-0.5 h-4 w-4 shrink-0" />
                <p><strong>Historique des factures et avoirs.</strong> Une facture corrigée reste affichée avec le document qui la remplace et l’avoir associé.</p>
              </div>
              {invoiceDownloadError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{invoiceDownloadError}</p>}
              {filteredInvoiceRecords.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-5 py-12 text-center">
                  <FileText className="mx-auto h-10 w-10 text-slate-300" />
                  <p className="mt-3 text-sm font-bold text-slate-800">Aucun document de facturation trouvé</p>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">Les factures et avoirs apparaîtront ici dès qu’ils auront été émis pour vos commandes.</p>
                </div>
              ) : filteredInvoiceRecords.map(({ order, invoice }) => {
                const issueDate = new Date(invoice.issueDate);
                const issueDateLabel = Number.isNaN(issueDate.getTime())
                  ? invoice.issueDate
                  : issueDate.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
                const replacement = invoice.correctedByInvoiceId
                  ? order.invoices?.find((document) => document.id === invoice.correctedByInvoiceId)
                  : undefined;
                const correctionSource = invoice.correctionOfInvoiceId
                  ? order.invoices?.find((document) => document.id === invoice.correctionOfInvoiceId)
                  : undefined;
                const lineSummary = (invoice.lineItems || []).slice(0, 2).map((line) => `${line.quantity} × ${formatProductNameWithVariant(line.productName, line.variant)}`).join(' · ');
                const orderTotal = getOrderBillingTotal(order);
                const orderPaid = getOrderPaidAmount(order);
                const orderRemaining = getOrderRemainingBalance(order);
                const collectionDueLabel = orderRemaining > 0 && order.collectionDueDate
                  ? formatCollectionDueDate(order.collectionDueDate)
                  : '';
                return (
                  <article key={invoice.id} className="group flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-emerald-200 hover:shadow-md sm:flex-row sm:items-center sm:justify-between sm:px-5">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${invoice.type === 'facture' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}`}>
                        <FileText className="h-5 w-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="truncate font-mono text-sm font-black text-slate-950">{invoice.number}</h4>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ${invoice.type === 'facture' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                            {invoice.type === 'facture' ? 'Facture' : 'Avoir'}
                          </span>
                          {replacement && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">Remplacée par {replacement.number}</span>}
                          {correctionSource && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">Correction liée à {correctionSource.number}</span>}
                        </div>
                        <p className="mt-1 truncate text-xs font-semibold text-slate-700">Commande {invoice.orderReference || order.reference} · {issueDateLabel}</p>
                        {invoice.correctionReason && <p className="mt-1 line-clamp-1 text-[10px] text-slate-500">Motif de correction : {invoice.correctionReason}</p>}
                        <p className="mt-1 line-clamp-1 text-[11px] text-slate-500">{lineSummary || getFacilityDisplayName(order.customer)}</p>
                      </div>
                    </div>
                    <div className="flex flex-col gap-3 border-t border-slate-100 pt-3 sm:min-w-[250px] sm:items-end sm:border-0 sm:pt-0">
                      <div className="flex items-start justify-between gap-4 sm:justify-end">
                      <div className="text-left sm:text-right">
                        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Montant du document</div>
                        <div className="mt-0.5 whitespace-nowrap text-base font-black tabular-nums text-slate-950">{invoice.totalTTC.toLocaleString('fr-FR')} <span className="text-xs font-bold text-slate-500">FCFA</span></div>
                      </div>
                      <button
                        type="button"
                        disabled={downloadingInvoiceId === invoice.id}
                        onClick={() => void handleDownloadInvoice(order, invoice)}
                        className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-700 px-3.5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60"
                        aria-label={`Télécharger le PDF ${invoice.number}`}
                      >
                        <FileDown className="h-4 w-4" />
                        {downloadingInvoiceId === invoice.id ? 'Préparation…' : 'Télécharger'}
                      </button>
                      </div>
                      <div className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[10px] sm:w-full">
                        <div>
                          <span className="block font-semibold text-slate-500">Commande · total</span>
                          <strong className="mt-0.5 block tabular-nums text-xs text-slate-900">{orderTotal.toLocaleString('fr-FR')} FCFA</strong>
                        </div>
                        <div>
                          <span className="block font-semibold text-slate-500">Déjà réglé</span>
                          <strong className="mt-0.5 block tabular-nums text-xs text-slate-900">{orderPaid.toLocaleString('fr-FR')} FCFA</strong>
                        </div>
                        <div className="col-span-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-slate-200 pt-2">
                          <span className="font-bold text-slate-600">Reste à régler sur la commande</span>
                          <strong className={`tabular-nums text-xs ${orderRemaining > 0 ? 'text-amber-800' : 'text-emerald-800'}`}>{orderRemaining.toLocaleString('fr-FR')} FCFA</strong>
                          {collectionDueLabel && <span className="w-full text-slate-500">Échéance convenue : {collectionDueLabel}</span>}
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="p-12 text-center text-slate-400 space-y-2">
              <Package className="w-10 h-10 mx-auto text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">{viewMode === 'payments' ? 'Aucun paiement ni reliquat à suivre.' : 'Aucune commande ne correspond à ce filtre.'}</p>
              <p className="text-xs text-slate-400">{viewMode === 'payments' ? 'Toutes vos factures sont réglées et vos articles ont été livrés.' : 'Consultez notre catalogue pour initier un approvisionnement médical.'}</p>
            </div>
          ) : (
            <div key="view-list" className="dashboard-tab-enter divide-y divide-slate-100">
              {filteredSchedules.map((scheduleItem) => {
                const { order } = scheduleItem;
                const mp = order.mobilePayment || order.customer.mobilePayment;
                const isMobilePayment = order.customer.paymentMethod === 'airtel_money' || 
                                       order.customer.paymentMethod === 'moov_money' || 
                                       !!mp;
                const paidAmount = getOrderPaidAmount(order);
                const remainingBalance = getOrderRemainingBalance(order);
                const billingTotal = getOrderBillingTotal(order);
                const deliveryTrackingActive = (order.deliveryFulfillments || []).length > 0;
                const collectionOverdue = isCollectionOverdue(order);
                const pendingInstallments = (order.installments || []).filter(installment => installment.status === 'en_attente');
                const rejectedInstallments = (order.installments || []).filter(installment => installment.status === 'rejete');
                const hasPendingMobileReference = mp?.status === 'submitted' || (mp?.status === 'pending' && Boolean(mp.transactionReference));
                const hasDeliveryFulfillments = (order.deliveryFulfillments || []).length > 0;
                const pendingProductLines = order.items
                  .map((item, itemIndex) => ({
                    item,
                    itemIndex,
                    remainingQuantity: getOrderRemainingQuantity(order, itemIndex),
                  }))
                  .filter(({ item, remainingQuantity }) => remainingQuantity > 0 && !item.isQuote && (hasDeliveryFulfillments || Boolean(item.isDeferredStock)));
                const nextPendingDelivery = hasDeliveryFulfillments
                  && order.expectedDeliveryDate
                  && /^\d{4}-\d{2}-\d{2}$/.test(order.expectedDeliveryDate)
                  && order.expectedDeliveryDate >= todayKey
                  ? `${parseDateKey(order.expectedDeliveryDate).toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' })}${order.expectedDeliverySlot ? ` · ${order.expectedDeliverySlot}` : ''}`
                  : null;
                const paymentStatusLabel = order.status === 'Annulée'
                  ? 'Sans objet · commande annulée'
                  : deliveryTrackingActive && billingTotal <= 0
                    ? paidAmount > 0 ? 'Acompte reçu · affectation après facture' : 'À régler après facturation des articles remis'
                  : remainingBalance <= 0
                    ? deliveryTrackingActive && order.isPartialDelivery ? 'Facture soldée · reliquat en cours' : 'Soldée'
                    : collectionOverdue
                      ? 'Solde en retard'
                      : hasPendingMobileReference
                        ? 'Référence en vérification'
                        : pendingInstallments.length > 0
                          ? 'Acompte à valider'
                          : paidAmount > 0
                            ? 'Acompte confirmé'
                            : rejectedInstallments.length > 0 || mp?.status === 'failed'
                              ? 'Versement refusé · à régulariser'
                            : order.customer.paymentMethod === 'en_compte'
                              ? 'Paiement à terme'
                              : 'Aucun versement confirmé';
                const remainingProductUnits = pendingProductLines.reduce((sum, line) => sum + line.remainingQuantity, 0);
                const issuedInvoiceTotal = (order.invoices || []).reduce((sum, invoice) =>
                  sum + (invoice.type === 'facture' ? 1 : -1) * Math.max(0, Math.trunc(Number(invoice.totalTTC) || 0)), 0);
                const invoiceAwaitingDelivery = deliveryTrackingActive && issuedInvoiceTotal <= 0;
                const clientTimeline = getClientOrderTimeline(order);
                const hasTimestampedStatusHistory = (order.timelineEvents || []).some((event) =>
                  event.type === 'status_changed' || event.type === 'delivery_stage' || event.type === 'courier_assigned');
                const deliveryStatusLabel = order.status === 'Annulée'
                  ? 'Sans livraison · commande annulée'
                  : remainingProductUnits > 0
                    ? `${remainingProductUnits} unité(s) restent à livrer`
                    : order.status === 'Livrée' || order.deliveryStage === 'delivered'
                      ? 'Livraison terminée'
                      : order.deliveryStage === 'in_transit'
                        ? 'En cours de livraison'
                        : order.deliveryStage === 'picked_up'
                          ? 'Prise en charge'
                          : order.deliveryStage === 'preparation'
                            ? 'Préparation'
                            : order.customer.deliveryMode === 'retrait' ? 'Retrait à organiser' : 'À planifier';
                const latestRemainderRequest = order.clientRemainderRequests?.[order.clientRemainderRequests.length - 1];
                const latestChangeRequest = order.clientOrderChangeRequests?.[order.clientOrderChangeRequests.length - 1];
                const hasOpenChangeRequest = latestChangeRequest?.status === 'pending' || latestChangeRequest?.status === 'needs_info' || (latestChangeRequest?.type === 'modification' && latestChangeRequest.status === 'accepted');
                const remainderChoiceLabels: Record<ClientRemainderChoice, string> = {
                  continue_partial: 'Recevoir les articles disponibles puis le reste',
                  wait_for_restock: 'Attendre que les articles manquants soient disponibles',
                  cancel_remaining: 'Demander l’annulation des articles manquants',
                  request_equivalent: 'Demander une proposition d’article équivalent',
                };

                return (
                  <div key={order.id} data-client-order-id={order.id} className="dashboard-row-interactive p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2 flex-wrap text-[13px]">
                        <span className="font-mono font-black text-[#0d44e8]">
                          {order.reference}
                        </span>
                        {order.customerOrderNumber && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700">N° de commande client : {order.customerOrderNumber}</span>}
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className={`font-bold ${
                          order.status === 'Livrée'
                            ? 'text-emerald-700'
                            : order.status === 'Annulée'
                              ? 'text-rose-700'
                              : 'text-[#0d44e8]'
                        }`}>
                          <span className="text-slate-500">Commande :</span> {order.status}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className={`font-bold ${remainingProductUnits > 0 ? 'text-amber-800' : order.status === 'Livrée' ? 'text-emerald-700' : 'text-slate-700'}`}>
                          <span className="text-slate-500">Livraison :</span> {deliveryStatusLabel}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        {remainingBalance <= 0 && order.status !== 'Annulée' ? (
                          <span className="font-bold text-emerald-700 flex items-center gap-1">
                            <Check className="w-3 h-3 text-emerald-600" />
                            <span><span className="text-slate-500">Paiement :</span> Soldé</span>
                          </span>
                        ) : (
                          <span className={`font-bold ${collectionOverdue ? 'text-rose-700' : pendingInstallments.length > 0 || hasPendingMobileReference ? 'text-amber-800' : 'text-slate-700'}`}>
                            <span className="text-slate-500">Paiement :</span> {paymentStatusLabel}
                          </span>
                        )}

                        {isMobilePayment && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="text-slate-600 flex items-center gap-1">
                              <Smartphone className="w-3 h-3" />
                              <span>{(mp?.provider || order.customer.paymentMethod) === 'airtel_money' ? 'Airtel Money' : 'Moov Money'}</span>
                              {mp?.transactionReference && (
                                <span className="font-mono text-slate-700">
                                  ({mp.transactionReference})
                                </span>
                              )}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="text-xs text-slate-600 flex items-center gap-2 flex-wrap tabular-nums">
                        <span className="flex items-center gap-1 text-slate-500">
                          <Calendar className="w-3.5 h-3.5" />
                          Commandée le {new Date(order.createdAt).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })}
                        </span>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => {
                            setViewMode('calendar');
                            handleJumpToDate(scheduleItem.dateKey);
                          }}
                          className="flex items-center gap-1 text-[#0d44e8] hover:underline font-semibold cursor-pointer"
                        >
                          <CalendarClock className="w-3.5 h-3.5" />
                          <span>
                            Livraison prévue : {scheduleItem.dateObj.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })} ({scheduleItem.timeSlot})
                          </span>
                        </button>
                        <span aria-hidden="true">·</span>
                        <span>{order.items.length} article(s)</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-900 font-bold text-sm">
                          {deliveryTrackingActive ? `${billingTotal.toLocaleString('fr-FR')} FCFA facturés` : `${order.estimatedTotal.toLocaleString('fr-FR')} FCFA`}
                        </span>
                        {order.customer.deliveryFeePending && <span className="rounded-md bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-900">Frais de livraison à confirmer</span>}
                      </div>

                      <div className="text-xs text-slate-500 line-clamp-1">
                        {summarizeOrderItems(order)}
                      </div>
                      <details className="group mt-2 rounded-2xl border border-emerald-100 bg-white shadow-xs">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-xs font-extrabold text-emerald-900 transition hover:bg-emerald-50/70 [&::-webkit-details-marker]:hidden">
                          <span className="flex items-center gap-2"><Package className="h-4 w-4" /> Détail des produits, du suivi et de la réception</span>
                          <ChevronDown className="h-4 w-4 shrink-0 text-emerald-700 transition group-open:rotate-180" />
                        </summary>
                        <div className="grid gap-4 border-t border-emerald-100 p-3.5 sm:p-4 lg:grid-cols-2">
                          <section className="min-w-0">
                            <h4 className="mb-2 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">Quantités par produit</h4>
                            <div className="space-y-2">
                              {order.items.map((item, itemIndex) => {
                                const trackedDeliveries = (order.deliveryFulfillments || []).length > 0;
                                const deliveredQuantity = order.status === 'Livrée' && !trackedDeliveries
                                  ? item.quantity
                                  : getOrderDeliveredQuantity(order, itemIndex);
                                const remainingQuantity = order.status === 'Livrée' && !trackedDeliveries
                                  ? 0
                                  : getOrderRemainingQuantity(order, itemIndex);
                                const originalQuantity = getOrderOriginalQuantity(order, itemIndex);
                                const closedRemainderQuantity = getOrderClosedRemainderQuantity(order, itemIndex);
                                const deliveryLineStatus = item.isQuote
                                  ? 'À chiffrer'
                                  : remainingQuantity === 0
                                    ? 'Tout livré'
                                    : deliveredQuantity > 0
                                      ? 'Livraison partielle'
                                      : item.isDeferredStock
                                        ? 'Confirmation en cours'
                                        : 'En préparation';
                                return (
                                  <div key={`${order.id}-line-${itemIndex}`} className="rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                                    <div className="flex flex-wrap items-start justify-between gap-2">
                                      <div className="min-w-0">
                                        <div className="text-xs font-bold text-slate-900">{formatProductNameWithVariant(item.productName, item.variant)}</div>
                                      </div>
                                      <span className={`rounded-full px-2 py-1 text-[9px] font-extrabold ${remainingQuantity > 0 ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>{deliveryLineStatus}</span>
                                    </div>
                                    <div className="mt-2 grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
                                      <div className="rounded-lg bg-white px-1.5 py-1.5"><div className="text-[9px] font-bold text-slate-400">Demandé au départ</div><div className="mt-0.5 text-xs font-black tabular-nums text-slate-800">{originalQuantity}</div></div>
                                      <div className="rounded-lg bg-white px-1.5 py-1.5"><div className="text-[9px] font-bold text-slate-400">Quantité retenue</div><div className="mt-0.5 text-xs font-black tabular-nums text-slate-800">{item.quantity}</div></div>
                                      <div className="rounded-lg bg-white px-1.5 py-1.5"><div className="text-[9px] font-bold text-slate-400">Livré</div><div className="mt-0.5 text-xs font-black tabular-nums text-emerald-800">{deliveredQuantity}</div></div>
                                      <div className="rounded-lg bg-white px-1.5 py-1.5"><div className="text-[9px] font-bold text-slate-400">À livrer</div><div className="mt-0.5 text-xs font-black tabular-nums text-amber-800">{remainingQuantity}</div></div>
                                    </div>
                                    {closedRemainderQuantity > 0 && (
                                      <p className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50 px-2.5 py-2 text-[10px] leading-relaxed text-emerald-900">
                                        {closedRemainderQuantity} unité(s) manquante(s) clôturée(s) après accord téléphonique. Le montant estimé a été ajusté.
                                      </p>
                                    )}
                                    {remainingQuantity > 0 && !item.isQuote && (
                                      <p className="mt-2 text-[10px] leading-relaxed text-slate-600">
                                        {nextPendingDelivery
                                          ? <>Prochaine livraison prévue : <strong>{nextPendingDelivery}</strong></>
                                          : item.isDeferredStock
                                            ? 'Gloryday Pharma confirme les modalités et vous informera ici de la suite de votre commande.'
                                            : 'La date de livraison du reliquat sera affichée dès qu’elle sera confirmée.'}
                                      </p>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </section>

                          <section className="min-w-0">
                            <h4 className="mb-2 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500"><History className="h-3.5 w-3.5" /> Historique daté</h4>
                            <ol className="space-y-0 border-l-2 border-emerald-100 pl-3.5">
                              {clientTimeline.map((event) => (
                                <li key={event.id} className="relative pb-3 last:pb-0">
                                  <span className="absolute -left-[21px] top-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-600 ring-1 ring-emerald-200" />
                                  <div className="text-[11px] font-extrabold text-slate-800">{event.label}</div>
                                  <div className="mt-0.5 text-[10px] text-slate-500">{formatClientEventDate(event.timestamp)}</div>
                                  {event.description && <div className="mt-0.5 break-words text-[10px] leading-relaxed text-slate-600">{event.description}</div>}
                                </li>
                              ))}
                            </ol>
                            {!hasTimestampedStatusHistory && order.status !== 'À confirmer' && (
                              <p className="mt-3 rounded-lg border border-blue-100 bg-blue-50 px-2.5 py-2 text-[10px] leading-relaxed text-blue-900">Pour cette ancienne commande, les dates de confirmation ou de préparation n’avaient pas été conservées. Les dates disponibles sont affichées; les prochaines étapes seront horodatées.</p>
                            )}
                          </section>

                          <section className="rounded-xl border border-slate-200 bg-slate-50 p-3 sm:col-span-2 sm:p-3.5">
                            <h4 className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">Preuve de réception</h4>
                            {order.deliveryProof ? (
                              <div className="mt-2 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
                                <div className="space-y-1 text-[11px] text-slate-700">
                                  <p>Réceptionné par : <strong>{order.deliveryProof.receivedBy}</strong></p>
                                  {order.deliveryProof.receiptReference && <p>Bon de livraison : <strong>{order.deliveryProof.receiptReference}</strong></p>}
                                  <p>Réception enregistrée le : <strong>{formatClientEventDate(order.deliveryProof.timestamp)}</strong></p>
                                  {order.deliveryProof.signatureUrl && !safeProofImageSource(order.deliveryProof.signatureUrl) && <p className="rounded-lg bg-white p-2 text-slate-600">Émargement : {order.deliveryProof.signatureUrl}</p>}
                                  {!order.deliveryProof.photoUrl && !safeProofImageSource(order.deliveryProof.signatureUrl) && <p className="text-[10px] text-slate-500">Aucune photo ou signature image n’est jointe à cette preuve.</p>}
                                </div>
                                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                  {[
                                    { label: 'Photo de réception', source: safeProofImageSource(order.deliveryProof.photoUrl) },
                                    { label: 'Signature', source: safeProofImageSource(order.deliveryProof.signatureUrl) },
                                  ].filter((proof): proof is { label: string; source: string } => Boolean(proof.source)).map((proof) => (
                                    <a key={proof.label} href={proof.source} target="_blank" rel="noopener noreferrer" className="block overflow-hidden rounded-lg border border-slate-200 bg-white">
                                      <img src={proof.source} alt={proof.label} loading="lazy" referrerPolicy="no-referrer" className="h-32 w-full object-contain p-2" />
                                      <span className="block border-t border-slate-100 px-2 py-1.5 text-center text-[10px] font-bold text-emerald-800">{proof.label} · ouvrir</span>
                                    </a>
                                  ))}
                                </div>
                              </div>
                            ) : (
                              <p className="mt-1 text-[11px] text-slate-600">{order.status === 'Livrée' ? 'Aucune preuve numérique n’a été enregistrée pour cette réception.' : 'La preuve de réception apparaîtra ici après la livraison.'}</p>
                            )}
                          </section>
                        </div>
                      </details>
                      {order.status !== 'Annulée' && pendingProductLines.length > 0 && (
                        <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-950">
                          <div className="flex items-center gap-1.5 font-bold">
                            <Package className="h-3.5 w-3.5 shrink-0 text-amber-700" />
                            <span>Produits manquants dans votre commande</span>
                          </div>
                          <ul className="mt-1.5 space-y-1">
                            {pendingProductLines.map(({ item, itemIndex, remainingQuantity }) => (
                              <li key={`${order.id}-${item.productId}-${itemIndex}`} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                                <span>{formatProductNameWithVariant(item.productName, item.variant)}</span>
                                <strong className="tabular-nums">{remainingQuantity} restant{remainingQuantity > 1 ? 's' : ''} à livrer</strong>
                              </li>
                            ))}
                          </ul>
                          <p className="mt-1.5 text-[11px] text-amber-800">
                            {nextPendingDelivery
                              ? <>Prochaine livraison prévue : <strong>{nextPendingDelivery}</strong></>
                              : 'La date de livraison de ces produits n’est pas encore confirmée.'}
                          </p>
                          {currentUser?.role === 'client' && (
                            <div className="mt-2 border-t border-amber-200 pt-2">
                              {latestRemainderRequest && <p className="mb-2 text-[11px] text-amber-900">{latestRemainderRequest.source === 'telephone' ? 'Suite à votre échange avec l’équipe :' : 'Votre dernière demande :'} <strong>{remainderChoiceLabels[latestRemainderRequest.choice]}</strong> · {latestRemainderRequest.status === 'pending' ? 'en attente de traitement par l’équipe' : latestRemainderRequest.source === 'telephone' ? 'accord enregistré; le reliquat reste suivi' : latestRemainderRequest.decision === 'accepted' ? 'acceptée par l’équipe' : latestRemainderRequest.decision === 'declined' ? 'refusée par l’équipe' : 'traitée par l’équipe'}{latestRemainderRequest.responseNote ? ` · ${latestRemainderRequest.responseNote}` : ''}.</p>}
                              {remainderChoiceFeedback?.orderId === order.id && <p role={remainderChoiceFeedback.type === 'error' ? 'alert' : 'status'} className={`mb-2 text-[11px] font-semibold ${remainderChoiceFeedback.type === 'error' ? 'text-rose-700' : 'text-emerald-800'}`}>{remainderChoiceFeedback.message}</p>}
                              {latestRemainderRequest?.status === 'pending' ? (
                                <p className="rounded-lg border border-amber-200 bg-white/80 p-2 text-[11px] text-amber-950">Votre demande est déjà en cours de traitement. Pour ajouter une précision, utilisez « Message sur la commande ».</p>
                              ) : remainderChoiceOrderId === order.id ? (
                                <div className="space-y-2">
                                  <p className="font-bold">Que souhaitez-vous faire pour les produits manquants ?</p>
                                  {(Object.entries(remainderChoiceLabels) as [ClientRemainderChoice, string][]).map(([value, label]) => (
                                    <label key={value} className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-200 bg-white/80 p-2 text-[11px]">
                                      <input type="radio" name={`remainder-choice-${order.id}`} checked={remainderChoice === value} onChange={() => setRemainderChoice(value)} className="mt-0.5 accent-amber-700" />
                                      <span>{label}{value === 'request_equivalent' && <span className="block text-[10px] text-slate-600">Aucun remplacement ne sera fait sans votre accord.</span>}</span>
                                    </label>
                                  ))}
                                  <textarea id={`remainder-choice-note-${order.id}`} rows={2} maxLength={500} value={remainderChoiceNote} onChange={(event) => setRemainderChoiceNote(event.target.value)} placeholder="Précision facultative pour l’équipe" className="w-full rounded-lg border border-amber-200 bg-white px-2.5 py-2 text-[11px] outline-none focus:border-amber-500" />
                                  <p className="text-[10px] text-amber-900">C’est une demande : l’équipe confirme avant toute annulation ou tout remplacement. Votre commande ne change pas automatiquement.</p>
                                  <div className="flex flex-wrap gap-2">
                                    <button type="button" disabled={savingRemainderOrderId === order.id} onClick={() => void submitRemainderChoice(order)} className="rounded-lg bg-amber-800 px-3 py-2 text-[11px] font-bold text-white hover:bg-amber-900 disabled:opacity-60">{savingRemainderOrderId === order.id ? 'Envoi…' : 'Transmettre mon choix'}</button>
                                    <button type="button" disabled={savingRemainderOrderId === order.id} onClick={() => setRemainderChoiceOrderId(null)} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-[11px] font-bold text-amber-950 disabled:opacity-60">Fermer</button>
                                  </div>
                                </div>
                              ) : (
                                <button type="button" onClick={() => { setRemainderChoiceOrderId(order.id); setRemainderChoice('continue_partial'); setRemainderChoiceNote(''); setRemainderChoiceFeedback(null); }} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-[11px] font-bold text-amber-950 hover:bg-amber-100">Choisir la suite pour les produits manquants</button>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                      {order.status !== 'Annulée' && (
                        <section className="mt-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3 sm:p-3.5" aria-label={`Résumé financier de la commande ${order.reference}`}>
                          <h4 className="mb-2.5 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
                            <CreditCard className="h-3.5 w-3.5 text-emerald-700" /> Résumé financier
                          </h4>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                            <div className="rounded-xl bg-white px-2.5 py-2 ring-1 ring-slate-900/5">
                              <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Total proforma</div>
                              <div className="mt-0.5 text-xs font-extrabold tabular-nums text-slate-900">{order.estimatedTotal.toLocaleString('fr-FR')} FCFA</div>
                            </div>
                            <div className="rounded-xl bg-white px-2.5 py-2 ring-1 ring-slate-900/5">
                              <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Facturé à date</div>
                              <div className="mt-0.5 text-xs font-extrabold tabular-nums text-slate-900">{issuedInvoiceTotal.toLocaleString('fr-FR')} FCFA</div>
                            </div>
                            <div className="rounded-xl bg-white px-2.5 py-2 ring-1 ring-slate-900/5">
                              <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">Paiements validés</div>
                              <div className="mt-0.5 text-xs font-extrabold tabular-nums text-emerald-800">{paidAmount.toLocaleString('fr-FR')} FCFA</div>
                            </div>
                            <div className={`rounded-xl bg-white px-2.5 py-2 ring-1 ring-slate-900/5 ${collectionOverdue ? 'ring-rose-200' : ''}`}>
                              <div className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{invoiceAwaitingDelivery ? 'Solde' : 'Reste à régler'}</div>
                              <div className={`mt-0.5 text-xs font-extrabold tabular-nums ${collectionOverdue ? 'text-rose-700' : 'text-amber-800'}`}>
                                {invoiceAwaitingDelivery ? 'Après facturation' : `${remainingBalance.toLocaleString('fr-FR')} FCFA`}
                              </div>
                            </div>
                          </div>
                          {deliveryTrackingActive && <p className="mt-2 text-[10px] leading-relaxed text-slate-600">La proforma initiale est estimative. Les produits sont facturés au fur et à mesure de leur remise.</p>}
                          {order.collectionDueDate && remainingBalance > 0 && !invoiceAwaitingDelivery && (
                            <p className={`mt-2 text-[11px] font-semibold ${collectionOverdue ? 'text-rose-700' : 'text-slate-600'}`}>
                              {collectionOverdue ? 'Échéance dépassée : ' : 'Échéance de paiement : '}{formatCollectionDueDate(order.collectionDueDate)}
                            </p>
                          )}
                        </section>
                      )}
                      {order.status !== 'Annulée' && ((order.installments?.length || 0) > 0 || Boolean(mp?.transactionReference)) && (
                        <details className="mt-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
                          <summary className="cursor-pointer font-bold text-slate-700">Détail des avances et justificatifs ({(order.installments?.length || 0) + (mp?.transactionReference ? 1 : 0)})</summary>
                          <div className="mt-2 space-y-2">
                            {(order.installments || []).map(installment => {
                              const paymentDate = new Date(installment.paidAt);
                              const paymentDateLabel = Number.isNaN(paymentDate.getTime())
                                ? ''
                                : paymentDate.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' });
                              const installmentStatus = installment.status === 'valide'
                                ? 'Validé et compté dans le montant encaissé'
                                : installment.status === 'rejete'
                                  ? 'Refusé · non compté dans le montant encaissé'
                                  : 'En attente de validation · non compté dans le montant encaissé';
                              return (
                                <div key={installment.id} className="flex flex-col gap-0.5 rounded-lg bg-slate-50 px-2.5 py-2 sm:flex-row sm:items-center sm:justify-between">
                                  <span>{installment.type === 'acompte' ? 'Acompte' : 'Versement du solde'}{paymentDateLabel ? ` · ${paymentDateLabel}` : ''} · {installmentStatus}</span>
                                  <strong className="shrink-0 tabular-nums">{installment.amount.toLocaleString('fr-FR')} FCFA</strong>
                                </div>
                              );
                            })}
                            {mp?.transactionReference && (
                              <div className="rounded-lg bg-amber-50 px-2.5 py-2 text-amber-900">
                                <p className="font-bold">Justificatif {mp.provider === 'airtel_money' ? 'Airtel Money' : 'Moov Money'} · {mp.status === 'verified' ? 'référence vérifiée' : mp.status === 'failed' ? 'référence refusée' : 'en attente de vérification'}</p>
                                <p className="mt-0.5">Référence : <span className="font-mono">{mp.transactionReference}</span>{mp.amount ? ` · ${mp.paymentType === 'partial' ? 'Versement partiel' : 'Versement total'} : ${mp.amount.toLocaleString('fr-FR')} FCFA` : ''}</p>
                                {mp.paymentType === 'partial' && mp.plannedRemainderDueDate && <p className="mt-0.5">Date proposée pour le solde : {formatCollectionDueDate(mp.plannedRemainderDueDate)}</p>}
                                <p className="mt-0.5">{mp.status === 'verified' ? 'Référence validée par Gloryday Pharma ; le montant confirmé figure dans le résumé de la commande.' : mp.status === 'failed' ? 'Référence refusée ; le montant n’est pas compté comme encaissé.' : 'Référence non encore validée ; le montant n’est pas compté comme encaissé.'}</p>
                              </div>
                            )}
                          </div>
                        </details>
                      )}
                    </div>

                    {/* Actions buttons */}
                    <div className="flex items-center gap-3 self-end lg:self-center flex-wrap">
                      {order.status !== 'Annulée' && order.status !== 'Livrée' && (
                        <button
                          type="button"
                          onClick={() => openOrderConversation(order, 'modification')}
                          disabled={hasOpenChangeRequest}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100 whitespace-nowrap"
                          title="Écrire à l’équipe pour demander une modification de cette commande"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>{hasOpenChangeRequest ? 'Demande en cours' : 'Demander une modification'}</span>
                        </button>
                      )}
                      {order.status !== 'Annulée' && order.status !== 'Livrée' && (
                        <button type="button" disabled={hasOpenChangeRequest} onClick={() => openOrderConversation(order, 'annulation')} className="py-1.5 px-3 rounded-xl border border-rose-200 bg-rose-50 text-rose-800 hover:bg-rose-100 font-bold text-xs whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60">
                          {hasOpenChangeRequest ? 'Demande en cours' : 'Demander l’annulation'}
                        </button>
                      )}
                      {latestChangeRequest && (
                        <div className={`basis-full rounded-xl border px-3 py-2.5 text-[11px] ${latestChangeRequest.status === 'pending' ? 'border-amber-200 bg-amber-50 text-amber-950' : latestChangeRequest.status === 'needs_info' ? 'border-blue-200 bg-blue-50 text-blue-950' : latestChangeRequest.status === 'rejected' ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-emerald-200 bg-emerald-50 text-emerald-950'}`}>
                          <strong>Demande de {latestChangeRequest.type === 'modification' ? 'modification' : 'annulation'} : </strong>
                          {latestChangeRequest.status === 'pending' ? 'en attente de décision de l’équipe.' : latestChangeRequest.status === 'needs_info' ? 'l’équipe attend votre précision.' : latestChangeRequest.status === 'rejected' ? 'refusée par l’équipe.' : latestChangeRequest.type === 'annulation' ? 'acceptée, la commande est annulée.' : latestChangeRequest.status === 'completed' ? 'traitée par l’équipe.' : 'acceptée, l’équipe finalise la mise à jour.'}
                          <span className="mt-1 block"><strong>Votre demande :</strong> {latestChangeRequest.message}</span>
                          {latestChangeRequest.clarificationHistory?.length ? <span className="mt-1 block"><strong>Précision demandée par l’équipe :</strong> {latestChangeRequest.clarificationHistory[latestChangeRequest.clarificationHistory.length - 1].message}</span> : null}
                          {latestChangeRequest.responseNote && latestChangeRequest.status !== 'pending' && <span className="mt-1 block"><strong>Réponse de Gloryday :</strong> {latestChangeRequest.responseNote}</span>}
                          {latestChangeRequest.clientReply && <span className="mt-1 block"><strong>Votre dernière réponse :</strong> {latestChangeRequest.clientReply.message}</span>}
                          {latestChangeRequest.status === 'needs_info' && (
                            <div className="mt-2 border-t border-blue-200 pt-2">
                              <label htmlFor={`change-reply-${latestChangeRequest.id}`} className="block font-bold">Votre précision
                                <textarea id={`change-reply-${latestChangeRequest.id}`} rows={2} maxLength={1500} value={changeReplyDrafts[latestChangeRequest.id] || ''} onChange={event => setChangeReplyDrafts(current => ({ ...current, [latestChangeRequest.id]: event.target.value }))} placeholder="Répondez à la question de l’équipe…" className="mt-1 w-full rounded-lg border border-blue-200 bg-white px-2.5 py-2 text-xs font-normal text-slate-900 outline-none focus:border-blue-500" />
                              </label>
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                <button type="button" disabled={changeReplyBusyId === latestChangeRequest.id || (changeReplyDrafts[latestChangeRequest.id]?.trim().length || 0) < 3} onClick={() => void submitChangeRequestReply(order, latestChangeRequest.id)} className="rounded-lg bg-emerald-800 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50">{changeReplyBusyId === latestChangeRequest.id ? 'Envoi…' : 'Envoyer la précision'}</button>
                                <span className="text-[10px] text-blue-900">La demande repart ensuite en attente de décision.</span>
                              </div>
                              {changeReplyFeedback?.requestId === latestChangeRequest.id && <p role={changeReplyFeedback.type === 'error' ? 'alert' : 'status'} className={`mt-2 font-semibold ${changeReplyFeedback.type === 'error' ? 'text-rose-700' : 'text-emerald-800'}`}>{changeReplyFeedback.message}</p>}
                            </div>
                          )}
                        </div>
                      )}
                      {isMobilePayment && remainingBalance > 0 && (
                        <button
                          type="button"
                          onClick={() => setSelectedPaymentOrder(order)}
                          disabled={mp?.status === 'submitted'}
                          className={`py-1.5 px-3 rounded-xl font-bold text-xs flex items-center gap-1 cursor-pointer border shadow-2xs transition-colors whitespace-nowrap shrink-0 ${
                            mp?.status === 'verified'
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                              : 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                          }`}
                          title={mp?.status === 'submitted' ? 'La demande est en cours de vérification.' : mp?.status === 'verified' ? 'Versement vérifié. Vous pouvez payer le solde restant.' : mp?.transactionReference ? 'Référence refusée : corrigez le justificatif.' : 'Transmettre une référence de paiement pour vérification.'}
                        >
                          <ShieldCheck className={`w-3.5 h-3.5 ${mp?.status === 'verified' ? 'text-emerald-600' : 'text-amber-600'}`} />
                          <span>{mp?.status === 'verified' ? 'Versement vérifié · payer le solde' : mp?.status === 'submitted' ? 'Versement en vérification' : mp?.status === 'failed' ? 'Corriger le justificatif' : 'Transmettre un justificatif'}</span>
                        </button>
                      )}

                      {onTrackDelivery && (
                        <button
                          type="button"
                          onClick={() => onTrackDelivery(order)}
                          className="py-1.5 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#0d44e8] font-bold text-xs flex items-center gap-1 cursor-pointer border border-blue-200 whitespace-nowrap shrink-0"
                          title="Suivi de livraison en direct & contact coursier"
                        >
                          <Truck className="w-3.5 h-3.5" />
                          <span>Suivi Livreur</span>
                        </button>
                      )}

                      <button type="button" onClick={() => openOrderConversation(order)} className="py-1.5 px-3 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ml-2 sm:ml-3 sm:border-l-2 sm:border-l-indigo-200 sm:pl-4" title="Conversation privée avec l’équipe au sujet de cette commande; vous pourrez lire la réponse ici">
                        <MessageCircle className="w-3.5 h-3.5" /><span>Échange sur la commande</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onViewOrderPdf(order)}
                        className="py-1.5 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <FileText className="w-3.5 h-3.5 text-slate-400" />
                        <span>PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const { blob } = await generateInternalPurchaseOrderPdf(order, {
                              department: 'Bloc Chirurgical / Pharmacie',
                              requesterTitle: order.customer.contactName || 'Major de Bloc'
                            });
                            const url = URL.createObjectURL(blob);
                            const a = document.createElement('a');
                            a.href = url;
                            a.download = `Bon_Visa_Interne_${order.reference}.pdf`;
                            document.body.appendChild(a);
                            a.click();
                            document.body.removeChild(a);
                            setTimeout(() => URL.revokeObjectURL(url), 1000);
                          } catch (e) {
                            console.error('Error generating visa pdf', e);
                          }
                        }}
                        className="py-1.5 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-bold text-xs flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                        title="Télécharger la fiche de visas hiérarchiques A4"
                      >
                        <Printer className="w-3.5 h-3.5 text-slate-500" />
                        <span>Visa A4</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onReorder(order)}
                        className="btn-shine py-1.5 px-3.5 rounded-xl bg-[#0d44e8] hover:bg-[#0b3ac7] text-white font-bold text-xs flex items-center gap-1.5 shadow-xs cursor-pointer whitespace-nowrap shrink-0 ml-auto sm:ml-3"
                        title={order.status === 'Annulée'
                          ? 'Reprendre cette commande dans le panier pour la modifier avant de la renvoyer'
                          : 'Recharger ces articles dans le panier pour créer une nouvelle commande'}
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{order.status === 'Annulée' ? 'Reprendre et modifier' : 'Recommander'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          </>
        )}
      </div>
        </>
      )}

      {/* 5. MOBILE PAYMENT MODAL FOR DIRECT SETTLEMENT */}
      {selectedPaymentOrder && (
        <MobilePaymentModal
          isOpen={true}
          onClose={() => setSelectedPaymentOrder(null)}
          order={selectedPaymentOrder}
          allOrders={orders}
          onPaymentConfirmed={async ({ transactionId, operator, amount, paymentType, plannedRemainderDueDate }) => {
            await handleSaveMobilePayment({
              provider: operator,
              merchantPhone: operator === 'moov_money' ? '066240399' : '077003004',
              paymentType,
              transactionReference: transactionId,
              senderPhone: selectedPaymentOrder.customer.phone,
              isPrePaid: false,
              status: 'submitted',
              amount,
              plannedRemainderDueDate
            });
          }}
        />
      )}
      {isClientProfileOpen && currentUser && (
        <ClientProfileModal
          user={currentUser}
          onClose={closeProfileModal}
          onProfileUpdated={onProfileUpdated}
          initialSection={profileInitialSection}
        />
      )}
      {conversationOrder && currentUser?.role === 'client' && (
        <OrderConversationModal order={conversationOrder} currentUser={currentUser} intent={conversationIntent} onRefreshOrder={onRefreshOrders} onClose={() => setConversationOrder(null)} />
      )}
    </div>
  );
};

const ClientGeneralMessages: React.FC<{ currentUser: User | null }> = ({ currentUser }) => {
  type PendingImage = { id: string; file: File; preview: string };
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [content, setContent] = useState('');
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const previewUrls = useRef(new Set<string>());
  const messageCursor = useRef<DirectMessageCursor | undefined>(undefined);
  const refreshInFlight = useRef(false);
  const lastFullRefreshAt = useRef(0);

  useEffect(() => () => {
    previewUrls.current.forEach(url => URL.revokeObjectURL(url));
    previewUrls.current.clear();
  }, []);

  const refresh = useCallback(async (quiet = false) => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const fullRefresh = !quiet || !messageCursor.current || Date.now() - lastFullRefreshAt.current >= 10 * 60 * 1000;
      const allMessages = await api.getDirectMessages(fullRefresh ? undefined : messageCursor.current);
      messageCursor.current = advanceDirectMessageCursor(allMessages, fullRefresh ? undefined : messageCursor.current);
      const thread = allMessages.filter(message => !message.orderId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      setMessages(previous => fullRefresh ? mergeDirectMessages([], thread) : mergeDirectMessages(previous, thread));
      if (fullRefresh) lastFullRefreshAt.current = Date.now();
      const unreadIds = thread.filter(message => message.senderId !== currentUser?.id && !message.isRead).map(message => message.id);
      if (unreadIds.length) {
        void api.markDirectMessagesRead(unreadIds).then(updatedIds => {
          const updated = new Set(updatedIds);
          if (updated.size) setMessages(previous => previous.map(message => updated.has(message.id) ? { ...message, isRead: true } : message));
        }).catch(() => {});
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Les messages ne sont pas disponibles. Réessayez.');
    } finally {
      refreshInFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    if (currentUser?.role !== 'client') return;
    void refresh();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh(true);
    };
    const intervalId = window.setInterval(refreshWhenVisible, 10_000);
    window.addEventListener('focus', refreshWhenVisible);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', refreshWhenVisible);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [currentUser?.id, currentUser?.role, refresh]);

  const addImages = (files: FileList | null) => {
    if (!files?.length) return;
    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const accepted: PendingImage[] = [];
    let nextError = '';
    for (const file of Array.from(files)) {
      if (!allowedTypes.has(file.type)) {
        nextError = 'Choisissez une photo JPEG, PNG ou WebP.';
        continue;
      }
      if (!file.size || file.size > 5 * 1024 * 1024) {
        nextError = 'Chaque photo doit peser au maximum 5 Mo.';
        continue;
      }
      if (pendingImages.length + accepted.length >= 3) {
        nextError = 'Trois photos maximum peuvent être jointes à un message.';
        continue;
      }
      const preview = URL.createObjectURL(file);
      previewUrls.current.add(preview);
      accepted.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, preview });
    }
    if (accepted.length) setPendingImages(current => [...current, ...accepted]);
    setError(nextError);
  };

  const removeImage = (id: string) => {
    const removed = pendingImages.find(image => image.id === id);
    if (removed) {
      URL.revokeObjectURL(removed.preview);
      previewUrls.current.delete(removed.preview);
    }
    setPendingImages(current => current.filter(image => image.id !== id));
    setError('');
  };

  const clearImages = () => {
    pendingImages.forEach(image => {
      URL.revokeObjectURL(image.preview);
      previewUrls.current.delete(image.preview);
    });
    setPendingImages([]);
  };

  const send = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const messageText = content.trim();
    if (!currentUser || currentUser.role !== 'client' || (!messageText && !pendingImages.length) || sending) return;
    setSending(true);
    setError('');
    try {
      const attachments: DirectMessageAttachment[] = [];
      for (const image of pendingImages) attachments.push(await api.uploadDirectMessageAttachment(image.file));
      await api.sendDirectMessage({
        subject: `Message privé · ${currentUser.facilityName || 'Compte client'}`,
        content: messageText,
        attachments,
        channel: 'in_app',
      });
      setContent('');
      clearImages();
      await refresh(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Le message n’a pas pu être envoyé. Réessayez.');
    } finally {
      setSending(false);
    }
  };

  if (!currentUser || currentUser.role !== 'client') {
    return <div className="p-6 text-center text-sm text-slate-600">Connectez-vous à votre compte client pour écrire à l’équipe.</div>;
  }

  return (
    <section aria-label="Conversation générale avec Gloryday" className="flex min-h-[420px] flex-col">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-3 sm:px-5">
        <div><p className="text-xs font-extrabold text-slate-900">Équipe Gloryday</p><p className="mt-0.5 text-[10px] text-slate-500">Message général · actualisation automatique toutes les 10 secondes</p></div>
        <button type="button" onClick={() => void refresh(true)} disabled={refreshing || loading} aria-label="Actualiser la conversation" className="rounded-xl p-2 text-slate-500 transition hover:bg-white disabled:opacity-50">{refreshing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}</button>
      </div>
      <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</p>}
        {loading ? <div className="flex items-center justify-center gap-2 py-12 text-sm font-semibold text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" />Chargement des messages…</div> : messages.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-8 text-center"><MessageCircle className="mx-auto h-7 w-7 text-slate-300" /><p className="mt-2 text-sm font-bold text-slate-700">Aucun message pour l’instant</p><p className="mt-1 text-xs text-slate-500">Écrivez à l’équipe pour une question générale ou un renseignement.</p></div>
        ) : messages.map(message => {
          const ownMessage = message.senderId === currentUser.id;
          const date = new Date(message.createdAt);
          return <article key={message.id} className={`max-w-[92%] rounded-2xl px-3.5 py-3 ${ownMessage ? 'ml-auto bg-emerald-800 text-white' : 'mr-auto border border-slate-200 bg-slate-50 text-slate-900'}`}>
            <div className="flex items-center justify-between gap-4 text-[10px] opacity-75"><strong>{ownMessage ? 'Vous' : 'Équipe Gloryday'}</strong><time dateTime={message.createdAt}>{Number.isNaN(date.getTime()) ? '' : date.toLocaleString('fr-FR', { timeZone: 'Africa/Libreville', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</time></div>
            {message.content && <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{message.content}</p>}
            {message.attachments?.length ? <div className="mt-2 grid grid-cols-2 gap-2">{message.attachments.map(attachment => attachment.signedUrl ? <a key={attachment.path} href={attachment.signedUrl} target="_blank" rel="noreferrer" className="overflow-hidden rounded-xl border border-white/20 bg-white/10"><img src={attachment.signedUrl} alt={attachment.originalName || 'Photo jointe au message'} loading="lazy" className="aspect-square w-full object-cover" /></a> : <span key={attachment.path} className="rounded-lg bg-slate-100 px-3 py-4 text-center text-[10px] text-slate-500">Photo indisponible</span>)}</div> : null}
            <p className={`mt-1 text-right text-[9px] ${ownMessage ? 'text-emerald-100' : 'text-slate-400'}`}>{ownMessage ? (message.isRead ? 'Lu par l’équipe' : 'Envoyé') : (message.isRead ? 'Lu par vous' : '')}</p>
          </article>;
        })}
      </div>
      <form onSubmit={send} className="border-t border-slate-100 bg-white p-3 sm:p-4">
        <label htmlFor="client-general-message" className="sr-only">Votre message à l’équipe</label>
        {pendingImages.length > 0 && <div className="mb-3 flex flex-wrap gap-2" aria-label="Photos à envoyer">{pendingImages.map(image => <div key={image.id} className="relative h-16 w-16 overflow-hidden rounded-xl border border-slate-200"><img src={image.preview} alt={image.file.name || 'Aperçu de la photo'} className="h-full w-full object-cover" /><button type="button" onClick={() => removeImage(image.id)} disabled={sending} aria-label="Retirer la photo" className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded-full bg-slate-950/75 text-white disabled:opacity-50"><X className="h-3.5 w-3.5" /></button></div>)}</div>}
        <textarea id="client-general-message" rows={2} maxLength={5000} value={content} onChange={event => setContent(event.target.value)} disabled={sending} placeholder="Écrivez votre question à l’équipe…" className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-50 disabled:bg-slate-50" />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => galleryRef.current?.click()} disabled={sending || pendingImages.length >= 3} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><ImagePlus className="h-4 w-4" />Photo</button>
            <button type="button" onClick={() => cameraRef.current?.click()} disabled={sending || pendingImages.length >= 3} className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"><Camera className="h-4 w-4" />Prendre une photo</button>
            <input ref={galleryRef} type="file" accept="image/jpeg,image/png,image/webp" multiple className="hidden" onChange={event => { addImages(event.target.files); event.target.value = ''; }} />
            <input ref={cameraRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={event => { addImages(event.target.files); event.target.value = ''; }} />
          </div>
          <button type="submit" disabled={sending || (!content.trim() && !pendingImages.length)} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white transition hover:bg-emerald-900 disabled:cursor-not-allowed disabled:bg-slate-300">{sending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{sending ? 'Envoi…' : 'Envoyer'}</button>
        </div>
        <p className="mt-2 text-[10px] text-slate-500">Jusqu’à 3 photos JPEG, PNG ou WebP, 5 Mo chacune. Vous pouvez joindre une photo seule ou avec un message.</p>
      </form>
    </section>
  );
};
