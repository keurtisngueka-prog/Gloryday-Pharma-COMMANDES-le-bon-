import React, { useEffect, useRef, useState } from 'react';
import './adminDashboardEnhancements.css';
import { 
  ShieldCheck, 
  TrendingUp, 
  Package, 
  Truck, 
  Users, 
  Plus, 
  Search, 
  AlertTriangle,
  Edit,
  Trash2,
  CheckCircle2,
  XCircle,
  MessageCircle,
  Download,
  Database,
  Smartphone,
  CreditCard,
  Zap,
  Filter,
  Clock,
  Layers,
  MapPin,
  Calendar,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Check,
  Settings,
  Megaphone,
  Activity,
  FileText,
  Receipt,
  RefreshCw,
  ArrowUpRight,
  FileSpreadsheet,
  Upload
} from 'lucide-react';
import { Order, OrderStatus, AdminStats, Pack, Product, User, AppRole, DeliveryStage, AppNotification, VolumeDiscountSettings, StaffPermission, PaymentTerms, ClientAccountStatus, ClientRecord, CommercialQuote, MobilePaymentVerificationDecision, SalesProspect, StockAdjustmentMetadata } from '../types';
import { api } from '../api';
import { getActiveVolumeDiscountSettings, setActiveVolumeDiscountSettings } from '../utils/volumeDiscount';
import { isProductPromoted } from '../utils/productPromotions';
import { getProductBrand } from '../utils/productBrandMetadata';
import { ProductImage, hasKnownProductBrand } from './ProductImage';
import { formatCollectionDueDate, getOrderPaidAmount, getOrderRemainingBalance, isCollectionOverdue } from '../utils/orderFinance';
import { getOrderAllocatedStockRemaining, getOrderDeliveredQuantity } from '../utils/orderFulfillment';
import { matchesProductSearch } from '../utils/search';
import { ProductFormModal } from './ProductFormModal';
import { ProductStockWorkspace } from './ProductStockWorkspace';
import { StockReceiptModal } from './StockReceiptModal';
import { BestClientsModule } from './BestClientsModule';
const ProspectingModule = React.lazy(() => import('./ProspectingModule').then(module => ({ default: module.ProspectingModule })));
const CommercialPerformanceModule = React.lazy(() => import('./CommercialPerformanceModule').then(module => ({ default: module.CommercialPerformanceModule })));
const CommercialQuotesModule = React.lazy(() => import('./CommercialQuotesModule').then(module => ({ default: module.CommercialQuotesModule })));
import { DirectMessagingModal } from './DirectMessagingModal';
import { ClientAnnouncementModal } from './ClientAnnouncementModal';
import { AdminPacksModule } from './AdminPacksModule';
import { ClientPurchasesStatsModule } from './ClientPurchasesStatsModule';
import { ClientPurchaseHistoryView } from './ClientPurchaseHistoryView';
import { userHasPermission } from '../permissions';
import { AdminWorkspaceOverview, AdminWorkspaceTopbar } from './AdminWorkspaceChrome';
const DataExportModule = React.lazy(() => import('./DataExportModule').then(module => ({ default: module.DataExportModule })));
const FinanceModule = React.lazy(() => import('./FinanceModule').then(module => ({ default: module.FinanceModule })));
const ReceivablesModule = React.lazy(() => import('./ReceivablesModule').then(module => ({ default: module.ReceivablesModule })));
const InvoiceArchiveModule = React.lazy(() => import('./InvoiceArchiveModule').then(module => ({ default: module.InvoiceArchiveModule })));
const StaffMessagesModule = React.lazy(() => import('./StaffMessagesModule').then(module => ({ default: module.StaffMessagesModule })));
const OrderPackingModule = React.lazy(() => import('./OrderPackingModule').then(module => ({ default: module.OrderPackingModule })));
import { AuditLogModule } from './AuditLogModule';
import { StockLotsModule } from './StockLotsModule';
import { SystemSettingsModule } from './SystemSettingsModule';
import { StaffAccountsModule } from './StaffAccountsModule';
import { StaffLogsRealtimeModule } from './StaffLogsRealtimeModule';
import { AdminDeliveryCalendar } from './AdminDeliveryCalendar';
const SalesMonthlyChart = React.lazy(() => import('./SalesMonthlyChart').then(module => ({ default: module.SalesMonthlyChart })));
import { generateWhatsAppMessageForStage } from '../utils/whatsappNotifications';
import type { CatalogImportPreviewResult } from '../utils/dataExport';
import { CatalogExcelImportModal } from './CatalogExcelImportModal';
import { AdminCreateOrderModal } from './AdminCreateOrderModal';
import { AdminClientRecordModal } from './AdminClientRecordModal';
import { ClientDirectoryExcelModal } from './ClientDirectoryExcelModal';
import { OrderDiscountModal } from './OrderDiscountModal';
import { OrderChangeRequestsPanel } from './OrderChangeRequestsPanel';
import type { ClientOrderChangeRequest } from '../types';
import { downloadClientDirectoryXlsx } from '../utils/clientDirectorySpreadsheet';
import { getFacilityDisplayName, getFacilitySearchText } from '../utils/facilityDisplay';

const hasValidOrderCoordinates = (order: Order): boolean => {
  const coordinates = order.customer.coordinates;
  return Boolean(coordinates && Number.isFinite(coordinates.lat) && coordinates.lat >= -90 && coordinates.lat <= 90 &&
    Number.isFinite(coordinates.lng) && coordinates.lng >= -180 && coordinates.lng <= 180);
};

const hasConfirmedOrderGps = (order: Order): boolean =>
  hasValidOrderCoordinates(order) && order.customer.coordinates?.source === 'checkout';

const PendingDeliveryFeeConfirmation: React.FC<{ order: Order; onSaved: () => void }> = ({ order, onSaved }) => {
  const [deliveryFee, setDeliveryFee] = useState('0');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const todayParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const minDate = `${todayParts.find(part => part.type === 'year')?.value}-${todayParts.find(part => part.type === 'month')?.value}-${todayParts.find(part => part.type === 'day')?.value}`;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await api.confirmOrderDeliveryFee(order.id, {
        deliveryFee: Number(deliveryFee),
        expectedDeliveryDate,
      });
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Les frais de livraison n’ont pas pu être enregistrés.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="mt-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
      <p className="text-[11px] font-extrabold text-amber-950">Confirmer les frais et la date de livraison</p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <label className="text-[10px] font-bold text-slate-700">Frais (FCFA)
          <input required type="number" min="0" max="1000000000" step="1" value={deliveryFee} onChange={event => setDeliveryFee(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs tabular-nums" />
        </label>
        <label className="text-[10px] font-bold text-slate-700">Date prévue
          <input required type="date" min={minDate} value={expectedDeliveryDate} onChange={event => setExpectedDeliveryDate(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs" />
        </label>
      </div>
      {error && <p role="alert" className="mt-2 text-[10px] font-semibold text-rose-800">{error}</p>}
      <button type="submit" disabled={saving} className="mt-2 min-h-9 rounded-lg bg-emerald-800 px-3 text-[11px] font-bold text-white disabled:opacity-60">
        {saving ? 'Enregistrement…' : 'Confirmer et informer le client'}
      </button>
    </form>
  );
};

const MobilePaymentReviewModal: React.FC<{
  order: Order;
  approved: boolean;
  onClose: () => void;
  onSubmit: (decision: MobilePaymentVerificationDecision) => Promise<void>;
}> = ({ order, approved, onClose, onSubmit }) => {
  const payment = order.mobilePayment;
  const [verificationConfirmed, setVerificationConfirmed] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (!payment) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving || (approved && !verificationConfirmed) || (!approved && reason.trim().length < 5)) return;
    setSaving(true);
    setError('');
    try {
      await onSubmit({
        approved,
        ...(approved ? { verificationConfirmed: true } : { reason: reason.trim() }),
      });
      onClose();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La vérification du versement a échoué. Actualisez et réessayez.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-sm" role="presentation">
      <form onSubmit={submit} role="dialog" aria-modal="true" aria-labelledby="mobile-payment-review-title" className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6">
        <header className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.14em] text-emerald-800">Contrôle du paiement</p>
            <h2 id="mobile-payment-review-title" className="mt-1 text-lg font-black text-slate-950">{approved ? 'Confirmer le versement reçu' : 'Refuser le versement'}</h2>
            <p className="mt-1 text-xs text-slate-600">Commande {order.reference} · {getFacilityDisplayName(order.customer)}</p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label="Fermer" className="rounded-full border border-slate-200 px-3 py-1.5 text-sm font-bold text-slate-500 hover:bg-slate-50 disabled:opacity-50">×</button>
        </header>

        <dl className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
          <div><dt className="text-slate-500">Opérateur</dt><dd className="mt-0.5 font-bold text-slate-900">{payment.provider === 'airtel_money' ? 'Airtel Money' : 'Moov Money'}</dd></div>
          <div><dt className="text-slate-500">Montant déclaré</dt><dd className="mt-0.5 font-bold tabular-nums text-slate-900">{Number(payment.amount || 0).toLocaleString('fr-FR')} FCFA</dd></div>
          <div className="col-span-2"><dt className="text-slate-500">Référence de transaction</dt><dd className="mt-0.5 break-all font-mono font-bold text-slate-900">{payment.transactionReference || 'Non fournie'}</dd></div>
          {payment.senderPhone && <div className="col-span-2"><dt className="text-slate-500">Numéro expéditeur</dt><dd className="mt-0.5 font-bold text-slate-900">{payment.senderPhone}</dd></div>}
          <div className="col-span-2 border-t border-slate-200 pt-2"><dt className="text-slate-500">Solde actuel à recevoir</dt><dd className="mt-0.5 font-bold tabular-nums text-slate-900">{getOrderRemainingBalance(order).toLocaleString('fr-FR')} FCFA</dd></div>
        </dl>

        {approved ? (
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs leading-relaxed text-emerald-950">
            <input type="checkbox" required checked={verificationConfirmed} onChange={event => setVerificationConfirmed(event.target.checked)} className="mt-0.5 h-4 w-4 accent-emerald-800" />
            <span>J’ai vérifié la référence et le montant dans le relevé ou le canal de l’opérateur, et je confirme que les fonds ont réellement été reçus.</span>
          </label>
        ) : (
          <label className="block text-xs font-bold text-slate-700">
            Motif du refus
            <textarea required minLength={5} maxLength={300} value={reason} onChange={event => setReason(event.target.value)} placeholder="Ex. Référence introuvable dans le relevé opérateur" className="mt-1.5 min-h-20 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-normal" />
          </label>
        )}
        {error && <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</p>}
        <footer className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Retour</button>
          <button type="submit" disabled={saving || (approved && !verificationConfirmed) || (!approved && reason.trim().length < 5)} className={`rounded-xl px-4 py-2.5 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 ${approved ? 'bg-emerald-800 hover:bg-emerald-900' : 'bg-rose-700 hover:bg-rose-800'}`}>
            {saving ? 'Enregistrement…' : approved ? 'Confirmer le reçu' : 'Enregistrer le refus'}
          </button>
        </footer>
      </form>
    </div>
  );
};

export type AdminSubTab = 'kpi' | 'sales-evolution' | 'commercial-performance' | 'orders' | 'quotes' | 'clients' | 'prospecting' | 'packs' | 'stock' | 'packing' | 'lots' | 'movements' | 'stats-achats' | 'receivables' | 'invoices' | 'finance' | 'messages' | 'logs' | 'audit' | 'settings' | 'staff' | 'export-deploy';

interface AdminDashboardProps {
  stats: AdminStats | null;
  orders: Order[];
  packs: Pack[];
  products: Product[];
  clients: any[];
  quotes: CommercialQuote[];
  currentUser: User;
  notifications?: AppNotification[];
  onOpenNotifications?: () => void;
  onOpenHelpCenter?: () => void;
  onOpenAccountMenu?: () => void;
  onToggleTheme?: () => void;
  isDarkTheme?: boolean;
  onActiveSectionChange?: (section: AdminSubTab) => void;
  onUpdateStatus: (orderId: string, status: OrderStatus, reason?: string) => Promise<void>;
  onRecordPhonePartialAgreement: (orderId: string) => Promise<Order>;
  onDecideClientOrderChangeRequest: (orderId: string, request: ClientOrderChangeRequest, decision: 'accepted' | 'rejected' | 'needs_info' | 'completed', responseNote: string) => Promise<void>;
  onVerifyMobilePayment: (orderId: string, decision: MobilePaymentVerificationDecision) => Promise<void>;
  onCreatePack: (pack: Omit<Pack, 'id'>) => Promise<void>;
  onUpdatePack: (id: string, pack: Partial<Pack>) => Promise<void>;
  onDeletePack: (id: string) => Promise<void>;
  onDeleteProduct: (id: string) => Promise<void>;
  onProductSaved: (product: Product) => void;
  onToggleProductStock: (productId: string, currentStatus: 'disponible' | 'rupture') => Promise<void>;
  onUpdateProductStock?: (productId: string, quantityAvailable: number, status?: 'disponible' | 'rupture', metadata?: StockAdjustmentMetadata) => Promise<void>;
  onRefresh: () => void;
  onRefreshQuotes: () => void;
  defaultSubTab?: AdminSubTab;
  initialProspectId?: string;
  onInitialProspectConsumed?: () => void;
  onOpenDeliveryModal?: (order: Order) => void;
  onOpenFinanceModal?: (order: Order, initialTab?: 'installments' | 'invoices' | 'delivery' | 'partial') => void;
  onViewOrderPdf?: (order: Order) => void;
  onOrderCreated: (order: Order) => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  stats,
  orders,
  packs,
  products,
  clients,
  quotes,
  currentUser,
  notifications = [],
  onOpenNotifications,
  onOpenHelpCenter,
  onOpenAccountMenu,
  onToggleTheme,
  isDarkTheme = false,
  onActiveSectionChange,
  onUpdateStatus,
  onRecordPhonePartialAgreement,
  onDecideClientOrderChangeRequest,
  onVerifyMobilePayment,
  onCreatePack,
  onUpdatePack,
  onDeletePack,
  onDeleteProduct,
  onProductSaved,
  onToggleProductStock,
  onUpdateProductStock,
  onRefresh,
  onRefreshQuotes,
  defaultSubTab = 'kpi',
  initialProspectId,
  onInitialProspectConsumed,
  onOpenDeliveryModal,
  onOpenFinanceModal,
  onViewOrderPdf,
  onOrderCreated
}) => {
  const role: AppRole = currentUser.role;
  const isSuperAdmin = role === 'Super-Admin';
  const hasPerm = (perm: StaffPermission) => isSuperAdmin || userHasPermission(currentUser, perm);
  const canViewCommercialPerformance = hasPerm('stats_view') || role === 'Commercial';
  const canViewOrders = hasPerm('orders_view') || hasPerm('orders_create_for_client') || hasPerm('orders_confirm') || hasPerm('orders_cancel') || hasPerm('orders_status_manage') || hasPerm('orders_finance_view') || hasPerm('orders_finance_manage') || hasPerm('payments_manage') || hasPerm('logistics_view') || hasPerm('logistics_manage') || hasPerm('receivables_view') || hasPerm('receivables_payments_manage') || hasPerm('receivables_reminders_manage') || hasPerm('finance_view');
  const canConfirmOrders = hasPerm('orders_confirm') || hasPerm('orders_status_manage');
  const canCancelOrders = hasPerm('orders_cancel') || hasPerm('orders_status_manage');
  const canViewOrderDocuments = hasPerm('orders_view') || hasPerm('orders_create_for_client') || hasPerm('orders_finance_view') || hasPerm('orders_finance_manage');
  const canViewDelivery = hasPerm('logistics_view') || hasPerm('logistics_manage');
  const canViewOrderFinance = hasPerm('orders_finance_view') || hasPerm('orders_finance_manage') || hasPerm('payments_manage') || hasPerm('receivables_view') || hasPerm('receivables_payments_manage') || hasPerm('stats_view') || hasPerm('finance_view');
  const canManageFinance = hasPerm('orders_finance_manage');
  const canManageOrderDiscount = role !== 'client';
  const canManagePayments = hasPerm('payments_manage') || hasPerm('receivables_payments_manage');
  const canVerifyMobilePayments = hasPerm('payments_manage');
  const reviewMobilePayment = async (order: Order, approved: boolean) => {
    if (!order.mobilePayment) return;
    setMobilePaymentReview({ order, approved });
  };
  const canOpenOrderFinanceModal = onOpenFinanceModal && (
    hasPerm('orders_finance_view') || hasPerm('orders_invoice_correct') || canManageFinance || hasPerm('payments_manage') ||
    hasPerm('receivables_view') || hasPerm('receivables_payments_manage') ||
    hasPerm('receivables_reminders_manage') || hasPerm('logistics_manage')
  );
  const canViewReceivables = hasPerm('receivables_view') || hasPerm('receivables_payments_manage') || hasPerm('receivables_reminders_manage');
  const canManageReceivables = canViewReceivables;
  const canViewInvoiceArchive = hasPerm('orders_finance_view') || hasPerm('orders_finance_manage') || hasPerm('orders_invoice_correct') || hasPerm('payments_manage') || hasPerm('receivables_view') || hasPerm('receivables_payments_manage') || hasPerm('stats_view') || hasPerm('finance_view');
  const canViewFinance = hasPerm('finance_view') || hasPerm('expenses_manage');
  const canManageExpenses = hasPerm('expenses_manage');
  const canManageCatalog = hasPerm('catalog_manage') || hasPerm('catalog_stock');
  const canManagePacks = hasPerm('packs_manage') || hasPerm('catalog_stock');
  const canViewCatalog = canManageCatalog || hasPerm('catalog_view');
  const canReceiveStock = hasPerm('stock_receive') || hasPerm('catalog_stock');
  const canAdjustStock = hasPerm('stock_adjust') || hasPerm('catalog_stock');
  const canManageStockAvailability = hasPerm('stock_availability_manage') || hasPerm('catalog_stock');
  const canManageStockBatches = hasPerm('stock_batches_manage') || hasPerm('catalog_stock');
  const canExportStock = hasPerm('stock_export') || hasPerm('catalog_stock');
  const canViewStock = hasPerm('stock_view') || canReceiveStock || canAdjustStock || canManageStockAvailability || canExportStock;
  const canViewStockCosts = hasPerm('stock_costs_view') || hasPerm('stock_costs_manage') || hasPerm('catalog_stock');
  const canManagePurchasePrice = hasPerm('stock_costs_manage') || hasPerm('catalog_stock');
  const isGestionnaire = canManageCatalog || canViewCatalog || canViewStock || canReceiveStock || canAdjustStock || canManageStockAvailability || canViewStockCosts || hasPerm('settings_manage');
  const canViewClients = hasPerm('clients_view') || hasPerm('clients_manage') || hasPerm('clients_credit_manage');
  const canUseProspecting = role !== 'client';
  const canViewQuotes = hasPerm('quotes_view') || hasPerm('quotes_manage');
  const canManageClients = hasPerm('clients_manage');
  const canManageClientCredit = hasPerm('clients_credit_manage');
  const canManageCampaigns = hasPerm('campaigns_manage');
  const canManageSettings = isSuperAdmin || hasPerm('settings_manage');
  const canViewAudit = hasPerm('audit_view');

  const availableSubTabs: AdminSubTab[] = [
    ...(hasPerm('stats_view') ? ['kpi', 'sales-evolution', 'stats-achats'] as AdminSubTab[] : []),
    ...(canViewCommercialPerformance ? ['commercial-performance'] as AdminSubTab[] : []),
    ...(canViewOrders ? ['orders'] as AdminSubTab[] : []),
    ...(canViewQuotes ? ['quotes'] as AdminSubTab[] : []),
    ...(canUseProspecting ? ['prospecting'] as AdminSubTab[] : []),
    ...(canManagePacks ? ['packs'] as AdminSubTab[] : []),
    ...(isGestionnaire ? ['stock'] as AdminSubTab[] : []),
    ...((canViewOrders || hasPerm('logistics_view')) ? ['packing'] as AdminSubTab[] : []),
    ...(canViewStock ? ['lots', 'movements'] as AdminSubTab[] : []),
    ...(canViewReceivables ? ['receivables'] as AdminSubTab[] : []),
    ...(canViewInvoiceArchive ? ['invoices'] as AdminSubTab[] : []),
    ...(canViewFinance ? ['finance'] as AdminSubTab[] : []),
    ...(canViewClients ? ['clients'] as AdminSubTab[] : []),
    ...(hasPerm('messages_view') ? ['messages'] as AdminSubTab[] : []),
    ...(canViewAudit ? ['logs', 'audit'] as AdminSubTab[] : []),
    ...(canManageSettings ? ['settings'] as AdminSubTab[] : []),
    ...(isSuperAdmin ? ['staff', 'export-deploy'] as AdminSubTab[] : []),
  ];

  const permissionsSignature = currentUser.permissions?.join('|') || currentUser.role;
  const resolvedDefaultSubTab = availableSubTabs.includes(defaultSubTab)
    ? defaultSubTab
    : availableSubTabs[0] || 'kpi';
  const [activeTab, setActiveTab] = useState<AdminSubTab>(resolvedDefaultSubTab);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [desktopNavigationCollapsed, setDesktopNavigationCollapsed] = useState(false);
  useEffect(() => {
    if (!mobileNavigationOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileNavigationOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [mobileNavigationOpen]);
  useEffect(() => {
    if (availableSubTabs.length === 0) return;

    // Keep the in-page dashboard tab aligned with the app route. This matters
    // for the fixed mobile tabs and for collaborators who don't have KPI access.
    if (activeTab !== resolvedDefaultSubTab) setActiveTab(resolvedDefaultSubTab);
    if (defaultSubTab !== resolvedDefaultSubTab) onActiveSectionChange?.(resolvedDefaultSubTab);
  }, [activeTab, defaultSubTab, resolvedDefaultSubTab, permissionsSignature, currentUser.role]);
  const [focusedMessageConversationId, setFocusedMessageConversationId] = useState<string | undefined>();
  const [quoteProspect, setQuoteProspect] = useState<SalesProspect | null>(null);
  const selectAdminTab = (tab: AdminSubTab) => {
    setActiveTab(tab);
    setMobileNavigationOpen(false);
    onActiveSectionChange?.(tab);
    window.requestAnimationFrame(() => {
      document.getElementById('admin-dashboard-main')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };
  const [isCreateOrderModalOpen, setIsCreateOrderModalOpen] = useState(false);
  const [createOrderInitialDocument, setCreateOrderInitialDocument] = useState<'bon' | 'facture'>('bon');
  const [discountModalOrder, setDiscountModalOrder] = useState<Order | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [ordersView, setOrdersView] = useState<'list' | 'calendar'>('list');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'all' | 'to_confirm' | 'confirmed' | 'preparation' | 'delivered' | 'cancelled' | 'payment_review'>('all');
  const [financialFilter, setFinancialFilter] = useState<'all' | 'outstanding' | 'overdue'>('all');
  const [stockSearchQuery, setStockSearchQuery] = useState('');
  const [cancelModalOrder, setCancelModalOrder] = useState<Order | null>(null);
  const [mobilePaymentReview, setMobilePaymentReview] = useState<{ order: Order; approved: boolean } | null>(null);
  const [cancellationReason, setCancellationReason] = useState('');
  const [isCancellingOrder, setIsCancellingOrder] = useState(false);
  const [cancelOrderError, setCancelOrderError] = useState<string | null>(null);
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [receivingStockProduct, setReceivingStockProduct] = useState<Product | null>(null);
  const [receivingStockOrder, setReceivingStockOrder] = useState<{ id: string; reference: string; neededQuantity: number } | null>(null);
  const [processingOrderId, setProcessingOrderId] = useState<string | null>(null);
  const [orderStatusError, setOrderStatusError] = useState<{ orderId: string; message: string } | null>(null);
  const processingOrderLockRef = useRef(false);
  const [isMessageModalOpen, setIsMessageModalOpen] = useState(false);
  const [targetMessageClient, setTargetMessageClient] = useState<any | null>(null);
  const [isAnnouncementModalOpen, setIsAnnouncementModalOpen] = useState(false);
  const [isClientRecordModalOpen, setIsClientRecordModalOpen] = useState(false);
  const [isClientDirectoryExcelOpen, setIsClientDirectoryExcelOpen] = useState(false);
  const [clientDirectoryFeedback, setClientDirectoryFeedback] = useState('');
  const [editingClientRecord, setEditingClientRecord] = useState<(ClientRecord & { linkedUserId?: string }) | null>(null);
  const [selectedHistoryClientId, setSelectedHistoryClientId] = useState<string | null>(null);
  const [clientsModuleView, setClientsModuleView] = useState<'directory' | 'purchase-history'>('directory');
  const [clientDirectorySearch, setClientDirectorySearch] = useState('');
  const [creditTermsClient, setCreditTermsClient] = useState<User | null>(null);
  const [creditLimitDraft, setCreditLimitDraft] = useState('0');
  const [creditMinimumDraft, setCreditMinimumDraft] = useState('50000');
  const [creditPaymentTermsDraft, setCreditPaymentTermsDraft] = useState<PaymentTerms>('comptant');
  const [creditAccountStatusDraft, setCreditAccountStatusDraft] = useState<ClientAccountStatus>('actif');
  const [savingCreditTerms, setSavingCreditTerms] = useState(false);
  const [creditTermsError, setCreditTermsError] = useState('');
  const [creditTermsFeedback, setCreditTermsFeedback] = useState('');
  const [isRefreshingData, setIsRefreshingData] = useState(false);
  // Volume discount settings state
  const [discountSettings, setDiscountSettings] = useState<VolumeDiscountSettings>(() => getActiveVolumeDiscountSettings());
  const [savingDiscounts, setSavingDiscounts] = useState(false);
  const [discountSavedMsg, setDiscountSavedMsg] = useState('');

  // Inline stock draft quantities per product
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});
  const [savingStockId, setSavingStockId] = useState<string | null>(null);
  const [stockSaveError, setStockSaveError] = useState<{ productId: string; message: string } | null>(null);
  const savingStockIdsRef = useRef(new Set<string>());
  const [lastSavedStockId, setLastSavedStockId] = useState<string | null>(null);
  const [excelImportPreview, setExcelImportPreview] = useState<CatalogImportPreviewResult | null>(null);
  const [excelImportFeedback, setExcelImportFeedback] = useState<string | null>(null);

  const handleConfirmAndPrepare = async (order: Order) => {
    if (processingOrderLockRef.current) return;
    processingOrderLockRef.current = true;
    setProcessingOrderId(order.id);
    setOrderStatusError(null);
    let confirmed = false;
    try {
      await onUpdateStatus(order.id, 'Confirmée');
      confirmed = true;
      await onUpdateStatus(order.id, 'En préparation');
    } catch (error) {
      setOrderStatusError({
        orderId: order.id,
        message: confirmed
          ? 'Commande confirmée, mais la préparation n’a pas démarré. Utilisez le bouton « Démarrer la préparation ».'
          : 'La commande n’a pas pu être confirmée. Vérifiez la connexion puis réessayez.',
      });
    } finally {
      processingOrderLockRef.current = false;
      setProcessingOrderId(null);
    }
  };

  const handleRecordPhonePartialAgreement = async (order: Order) => {
    if (processingOrderLockRef.current) return;
    const confirmed = window.confirm(
      `Confirmez-vous que ${order.customer.contactName || order.customer.facilityName} a accepté par téléphone la remise des quantités déjà prêtes, avec le reste conservé en reliquat ? Aucune quantité ne sera annulée.`
    );
    if (!confirmed) return;
    processingOrderLockRef.current = true;
    setProcessingOrderId(order.id);
    setOrderStatusError(null);
    try {
      await onRecordPhonePartialAgreement(order.id);
    } catch (error) {
      setOrderStatusError({
        orderId: order.id,
        message: error instanceof Error ? error.message : 'L’accord téléphonique n’a pas pu être enregistré. Réessayez.',
      });
    } finally {
      processingOrderLockRef.current = false;
      setProcessingOrderId(null);
    }
  };

  const openCreateOrderModal = (document: 'bon' | 'facture') => {
    setCreateOrderInitialDocument(document);
    setOrderStatusFilter('all');
    setFinancialFilter('all');
    selectAdminTab('orders');
    setIsCreateOrderModalOpen(true);
  };

  const handleExcelFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setExcelImportFeedback('Le fichier doit peser au maximum 5 Mo.');
      return;
    }
    const { parseCatalogSpreadsheet } = await import('../utils/dataExport');
    const preview = await parseCatalogSpreadsheet(file, products);
    if (!preview.success) {
      setExcelImportFeedback(preview.message);
      return;
    }
    setExcelImportFeedback(null);
    setExcelImportPreview(preview);
  };

  const handleProductExport = async (format: 'xlsx' | 'csv') => {
    try {
      const exports = await import('../utils/dataExport');
      if (format === 'xlsx') await exports.downloadProductsXLSX(displayedProducts);
      else exports.downloadProductsCSV(displayedProducts);
    } catch {
      setExcelImportFeedback('L’export n’a pas pu être préparé. Réessayez dans un instant.');
    }
  };

  const handleClientDirectoryExport = async () => {
    try {
      await downloadClientDirectoryXlsx(clients);
      setClientDirectoryFeedback('Le répertoire clients a été exporté en Excel.');
    } catch {
      setClientDirectoryFeedback('L’export Excel du répertoire clients a échoué. Réessayez dans un instant.');
    }
  };

  useEffect(() => {
    setActiveTab(availableSubTabs.includes(defaultSubTab) ? defaultSubTab : (availableSubTabs[0] || 'orders'));
  }, [defaultSubTab, currentUser.permissions?.join('|')]);

  useEffect(() => {
    // Remove a legacy GitHub token left by older dashboard builds.
    try { sessionStorage.removeItem('gloryday_gh_pat'); } catch {}
  }, []);

  useEffect(() => {
    api.getVolumeDiscountSettings()
      .then((s) => {
        setActiveVolumeDiscountSettings(s);
        setDiscountSettings(s);
      })
      .catch(() => {});
  }, []);

  const handleSaveVolumeDiscounts = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingDiscounts(true);
    setDiscountSavedMsg('');
    try {
      const updated = await api.updateVolumeDiscountSettings(discountSettings);
      setActiveVolumeDiscountSettings(updated);
      setDiscountSettings(updated);
      setDiscountSavedMsg('Seuils de réduction enregistrés et appliqués côté client !');
      setTimeout(() => setDiscountSavedMsg(''), 4000);
    } catch {
      setDiscountSavedMsg('Erreur lors de la sauvegarde des paliers.');
    } finally {
      setSavingDiscounts(false);
    }
  };

  const openCreditTerms = (client: User) => {
    setCreditTermsFeedback('');
    setCreditTermsClient(client);
    setCreditLimitDraft(String(Math.max(0, Number(client.creditLimit) || 0)));
    setCreditMinimumDraft(String(Math.max(0, Number(client.minimumCreditOrderAmount ?? 50000) || 0)));
    setCreditPaymentTermsDraft(client.paymentTerms || 'comptant');
    setCreditAccountStatusDraft(client.accountStatus || 'actif');
    setCreditTermsError('');
  };

  const handleSaveCreditTerms = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!creditTermsClient) return;
    setSavingCreditTerms(true);
    setCreditTermsError('');
    try {
      await api.updateClientCreditTerms(creditTermsClient.id, {
        creditLimit: Math.trunc(Number(creditLimitDraft)),
        minimumCreditOrderAmount: Math.trunc(Number(creditMinimumDraft)),
        paymentTerms: creditPaymentTermsDraft,
        accountStatus: creditAccountStatusDraft,
      });
      setCreditTermsFeedback('Conditions enregistrées. Le client est informé dans son espace ; une alerte push sera envoyée si son appareil y est abonné.');
      setCreditTermsClient(null);
      onRefresh();
    } catch (error) {
      setCreditTermsError(error instanceof Error ? error.message : 'Les conditions de crédit n’ont pas pu être enregistrées.');
    } finally {
      setSavingCreditTerms(false);
    }
  };

  const handleInlineStockSave = async (product: Product, nextQty: number, metadata: StockAdjustmentMetadata) => {
    if (savingStockIdsRef.current.has(product.id)) return;
    const cleanQty = Math.max(0, Math.round(nextQty));
    savingStockIdsRef.current.add(product.id);
    setSavingStockId(product.id);
    setStockSaveError(null);
    try {
      if (onUpdateProductStock) {
        await onUpdateProductStock(product.id, cleanQty, 'disponible', metadata);
      } else {
        const updated = await api.updateProductStock(product.id, cleanQty, 'disponible', metadata);
        onProductSaved(updated);
      }
      setStockDrafts(prev => {
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      });
      setLastSavedStockId(product.id);
      setTimeout(() => setLastSavedStockId(curr => (curr === product.id ? null : curr)), 2500);
    } catch (error) {
      setStockSaveError({
        productId: product.id,
        message: error instanceof Error ? error.message : 'La quantité n’a pas pu être enregistrée.',
      });
    } finally {
      savingStockIdsRef.current.delete(product.id);
      setSavingStockId(null);
    }
  };

  // Filtered orders with search and status chips
  const filteredOrders = orders.filter(o => {
    // Status filter
    if (orderStatusFilter === 'payment_review' && o.mobilePayment?.status !== 'submitted') return false;
    if (orderStatusFilter === 'to_confirm' && o.status !== 'À confirmer') return false;
    if (orderStatusFilter === 'confirmed' && o.status !== 'Confirmée') return false;
    if (orderStatusFilter === 'preparation' && o.status !== 'En préparation') return false;
    if (orderStatusFilter === 'delivered' && o.status !== 'Livrée') return false;
    if (orderStatusFilter === 'cancelled' && o.status !== 'Annulée') return false;
    if (financialFilter === 'outstanding' && (o.status === 'Annulée' || getOrderRemainingBalance(o) <= 0)) return false;
    if (financialFilter === 'overdue' && !isCollectionOverdue(o)) return false;

    // Search query
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return o.reference.toLowerCase().includes(q) || 
           getFacilitySearchText(o.customer).toLocaleLowerCase('fr').includes(q) ||
           o.customer.phone.toLowerCase().includes(q) ||
           (o.customer.secondaryPhone || '').toLowerCase().includes(q);
  });

  const displayedProducts = products.filter(p => {
    if (!stockSearchQuery.trim()) return true;
    return matchesProductSearch(p, stockSearchQuery);
  });

  const submitWorkspaceSearch = () => {
    const query = searchQuery.trim();
    if (!query) return;
    const normalized = query.toLocaleLowerCase('fr');
    const orderMatch = orders.some(order => [order.reference, getFacilitySearchText(order.customer), order.customer.phone, order.customer.secondaryPhone]
      .some(value => String(value || '').toLocaleLowerCase('fr').includes(normalized)));
    if (orderMatch && canViewOrders) {
      setOrderStatusFilter('all');
      selectAdminTab('orders');
      return;
    }
    const clientMatch = clients.some(client => [getFacilitySearchText(client), client.contactName, client.phone, client.loginPhone]
      .some(value => String(value || '').toLocaleLowerCase('fr').includes(normalized)));
    if (clientMatch && canViewClients) {
      setClientDirectorySearch(query);
      setClientsModuleView('directory');
      selectAdminTab('clients');
      return;
    }
    if (canViewOrders) {
      setOrderStatusFilter('all');
      selectAdminTab('orders');
    } else if (canViewClients) {
      setClientDirectorySearch(query);
      setClientsModuleView('directory');
      selectAdminTab('clients');
    }
  };

  const openOrderList = (order?: Order) => {
    setSearchQuery(order?.reference || '');
    setOrderStatusFilter('all');
    setFinancialFilter('all');
    selectAdminTab('orders');
  };

  const applyOrderStatusFilter = (status: typeof orderStatusFilter) => {
    setSearchQuery('');
    setFinancialFilter('all');
    setOrderStatusFilter(status);
  };

  const openOrdersWithStatus = (status: typeof orderStatusFilter) => {
    applyOrderStatusFilter(status);
    selectAdminTab('orders');
  };

  const openDeliveryCalendar = () => {
    setSearchQuery('');
    setOrderStatusFilter('all');
    setFinancialFilter('all');
    setOrdersView('calendar');
    selectAdminTab('orders');
  };

  const openOrdersToConfirm = () => {
    setSearchQuery('');
    setFinancialFilter('all');
    setOrderStatusFilter('to_confirm');
    selectAdminTab('orders');
  };

  const openPaymentReview = () => {
    setSearchQuery('');
    setFinancialFilter('all');
    setOrderStatusFilter('payment_review');
    selectAdminTab('orders');
  };

  const openMessages = (conversationId?: string) => {
    setFocusedMessageConversationId(conversationId);
    selectAdminTab('messages');
  };

  const handleConfirmCancel = async () => {
    if (!cancelModalOrder || !cancellationReason.trim() || isCancellingOrder) return;
    setIsCancellingOrder(true);
    setCancelOrderError(null);
    try {
      await onUpdateStatus(cancelModalOrder.id, 'Annulée', cancellationReason.trim());
      setCancelModalOrder(null);
      setCancellationReason('');
    } catch (error) {
      setCancelOrderError(error instanceof Error && error.message.trim()
        ? error.message
        : 'L’annulation n’a pas abouti. Vérifiez votre connexion puis réessayez.');
    } finally {
      setIsCancellingOrder(false);
    }
  };

  // Helper counts
  const toConfirmCount = orders.filter(o => o.status === 'À confirmer').length;
  const unreadAdminMessagesCount = notifications.filter(notification => notification.type === 'admin_message' && !notification.read).length;
  const inPreparationCount = orders.filter(o => o.status === 'En préparation').length;
  const outstandingOrders = orders.filter(order => order.status !== 'Annulée' && getOrderRemainingBalance(order) > 0);
  const overdueCollectionOrders = outstandingOrders.filter(isCollectionOverdue);
  const outstandingAmount = outstandingOrders.reduce((sum, order) => sum + getOrderRemainingBalance(order), 0);
  const overdueAmount = overdueCollectionOrders.reduce((sum, order) => sum + getOrderRemainingBalance(order), 0);
  const inTransitCount = orders.filter(o => o.deliveryStage === 'in_transit').length;
  const outOfStockCount = products.filter(p => p.status === 'rupture').length;
  const activeDeliveryOrders = orders.filter(order =>
    order.customer.deliveryMode === 'livraison' &&
    ['Confirmée', 'En préparation'].includes(order.status)
  );
  const activeDeliveriesWithConfirmedGps = activeDeliveryOrders.filter(hasConfirmedOrderGps).length;
  const deliveryOrdersToAssign = activeDeliveryOrders.filter(order => !order.courier?.name?.trim());
  const courierLoads = Array.from(activeDeliveryOrders.reduce((loads, order) => {
    const courier = order.courier;
    if (!courier?.name?.trim()) return loads;
    const key = courier.phone?.trim() || courier.name.trim().toLocaleLowerCase('fr');
    const load = loads.get(key) || { name: courier.name.trim(), count: 0 };
    load.count += 1;
    loads.set(key, load);
    return loads;
  }, new Map<string, { name: string; count: number }>()).entries()).map(([key, load]) => ({ key, ...load }));

  return (
    <div className={`admin-dashboard-enter admin-dashboard-shell admin-workspace-shell ${desktopNavigationCollapsed ? 'admin-workspace-shell-collapsed' : ''}`}>
      {creditTermsFeedback && (
        <div role="status" aria-live="polite" className="fixed right-4 top-20 z-[70] flex max-w-md items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-900 shadow-xl">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <span>{creditTermsFeedback}</span>
          <button type="button" onClick={() => setCreditTermsFeedback('')} className="ml-1 rounded-lg px-2 py-1 text-xs font-bold text-emerald-800 hover:bg-emerald-100">Fermer</button>
        </div>
      )}
      <AdminWorkspaceTopbar
        user={currentUser}
        searchValue={searchQuery}
        unreadCount={notifications.filter(notification => !notification.read).length}
        isDarkTheme={isDarkTheme}
        onSearchChange={setSearchQuery}
        onSearchSubmit={submitWorkspaceSearch}
        onOpenNotifications={onOpenNotifications || (() => {})}
        onOpenHelp={onOpenHelpCenter || (() => {})}
        onOpenQuickEntry={() => openCreateOrderModal('bon')}
        canCreateQuickEntry={hasPerm('orders_create_for_client')}
        onOpenAccountMenu={onOpenAccountMenu || (() => {})}
        onOpenNavigation={() => {
          if (window.innerWidth > 1100) setDesktopNavigationCollapsed(value => !value);
          else setMobileNavigationOpen(value => !value);
        }}
        navigationExpanded={mobileNavigationOpen}
        navigationCollapsed={desktopNavigationCollapsed}
        onToggleTheme={onToggleTheme || (() => {})}
        onRefresh={() => {
          setIsRefreshingData(true);
          onRefresh();
          window.setTimeout(() => setIsRefreshingData(false), 650);
        }}
        refreshing={isRefreshingData}
        canCreateCampaign={canManageCampaigns}
        onCreateCampaign={() => setIsAnnouncementModalOpen(true)}
      />

      {/* 2. SUB-TABS NAVIGATION WITH DYNAMIC BADGES */}
      <div className="admin-dashboard-layout admin-workspace-layout">
      {mobileNavigationOpen && <button type="button" aria-label="Fermer la navigation" onClick={() => setMobileNavigationOpen(false)} className="admin-workspace-nav-backdrop" />}
      <nav id="admin-workspace-navigation" aria-label="Sections du tableau de bord" tabIndex={0} className={`admin-dashboard-nav admin-workspace-nav flex gap-1.5 overflow-x-auto text-xs font-bold lg:flex-col lg:overflow-x-visible ${mobileNavigationOpen ? 'admin-workspace-nav-open' : ''} ${desktopNavigationCollapsed ? 'admin-workspace-nav-collapsed' : ''}`}>
        <div className="admin-workspace-brand" aria-label="Gloryday Pharma Gabon">
          <img src="/gloryday-emblem-transparent.png" alt="" />
          <span><strong>GLORYDAY</strong><small>PHARMA · GABON</small></span>
        </div>
        {(hasPerm('messages_view') || canViewQuotes || canViewClients || canUseProspecting) && <span className="admin-dashboard-nav-group-label admin-nav-group-relation">Ventes & relation client</span>}
        {canViewQuotes && (
          <button
            type="button"
            aria-current={activeTab === 'quotes' ? 'page' : undefined}
            onClick={() => selectAdminTab('quotes')}
            className={`admin-nav-quotes py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'quotes' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Devis commerciaux</span>
          </button>
        )}
        {canUseProspecting && (
          <button
            type="button"
            aria-current={activeTab === 'prospecting' ? 'page' : undefined}
            onClick={() => selectAdminTab('prospecting')}
            className={`admin-nav-prospecting py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'prospecting' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <MapPin className="w-3.5 h-3.5" />
            <span>Prospection & relances</span>
          </button>
        )}
        {hasPerm('messages_view') && (
          <button
            type="button"
            aria-current={activeTab === 'messages' ? 'page' : undefined}
            onClick={() => selectAdminTab('messages')}
            className={`admin-nav-messages py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'messages' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>Conversations avec les clients</span>
            {unreadAdminMessagesCount > 0 && <span aria-label={`${unreadAdminMessagesCount} message(s) non lu(s)`} className="ml-auto inline-flex min-w-5 items-center justify-center rounded-full bg-amber-200 px-1.5 py-0.5 text-[10px] font-black text-amber-950">{unreadAdminMessagesCount > 99 ? '99+' : unreadAdminMessagesCount}</span>}
          </button>
        )}
        {canViewCommercialPerformance && <span className="admin-dashboard-nav-group-label admin-nav-group-overview">Pilotage</span>}
        {hasPerm('stats_view') && (
          <button
            type="button"
            aria-current={activeTab === 'sales-evolution' ? 'page' : undefined}
            onClick={() => selectAdminTab('sales-evolution')}
            className={`admin-nav-sales-evolution py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'sales-evolution' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Évolution des ventes</span>
          </button>
        )}
        {canViewCommercialPerformance && (
          <button
            type="button"
            aria-current={activeTab === 'commercial-performance' ? 'page' : undefined}
            onClick={() => selectAdminTab('commercial-performance')}
            className={`admin-nav-commercial-performance py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'commercial-performance' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Performance commerciale</span>
          </button>
        )}
        {hasPerm('stats_view') && (
          <button
            type="button"
            onClick={() => selectAdminTab('kpi')}
            className={`admin-nav-overview py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'kpi' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Vue d’ensemble et indicateurs</span>
          </button>
        )}
        {canViewOrders && (
          <button
            type="button"
            onClick={() => selectAdminTab('orders')}
            className={`admin-nav-orders py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'orders' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span>Commandes & Expéditions</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
              activeTab === 'orders' ? 'bg-white text-emerald-900' : 'bg-slate-200 text-slate-700'
            }`}>
              {orders.length}
            </span>
            {toConfirmCount > 0 && (
              <span className="w-2 h-2 rounded-full bg-amber-400"></span>
            )}
          </button>
        )}
        {canViewClients && (
          <button
            type="button"
            aria-current={activeTab === 'clients' ? 'page' : undefined}
            onClick={() => selectAdminTab('clients')}
            className={`admin-nav-clients py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'clients' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Clients & structures ({clients.length})</span>
          </button>
        )}
        {(canManagePacks || isGestionnaire || canViewStock) && <span className="admin-dashboard-nav-group-label admin-nav-group-catalog">Catalogue & stock</span>}
        {canManagePacks && (
          <button
            type="button"
            onClick={() => selectAdminTab('packs')}
            className={`admin-nav-packs py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'packs' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Packs médicaux</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
              activeTab === 'packs' ? 'bg-white text-emerald-900' : 'bg-slate-200 text-slate-700'
            }`}>
              {packs.length}
            </span>
          </button>
        )}
        {isGestionnaire && (
          <button
            type="button"
            onClick={() => selectAdminTab('stock')}
            className={`admin-nav-stock py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'stock' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Catalogue & Produits</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
              activeTab === 'stock' ? 'bg-white text-emerald-800' : 'bg-slate-200 text-slate-700'
            }`}>
              {products.length}
            </span>
          </button>
        )}
        {canViewStock && (
          <button
            type="button"
            onClick={() => selectAdminTab('lots')}
            className={`admin-nav-lots py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'lots' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Réassort & Disponibilité</span>
            {outOfStockCount > 0 && (
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                activeTab === 'lots' ? 'bg-white text-amber-800' : 'bg-rose-100 text-rose-800'
              }`}>
                {outOfStockCount}
              </span>
            )}
          </button>
        )}
        {canViewStock && (
          <button
            type="button"
            onClick={() => selectAdminTab('movements')}
            className={`admin-nav-movements py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'movements' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Journal des mouvements</span>
          </button>
        )}
        {(canViewOrders || hasPerm('logistics_view')) && <span className="admin-dashboard-nav-group-label admin-nav-group-logistics">Logistique</span>}
        {(canViewOrders || hasPerm('logistics_view')) && (
          <button
            type="button"
            aria-current={activeTab === 'packing' ? 'page' : undefined}
            onClick={() => selectAdminTab('packing')}
            className={`admin-nav-packing py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${activeTab === 'packing' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}
          >
            <Package className="w-3.5 h-3.5" />
            <span>Colisage</span>
            <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${activeTab === 'packing' ? 'bg-white text-emerald-900' : 'bg-slate-200 text-slate-700'}`}>
              {inPreparationCount + orders.filter(order => order.status === 'Confirmée').length}
            </span>
          </button>
        )}
        {(hasPerm('stats_view') || canManageReceivables || canViewFinance) && <span className="admin-dashboard-nav-group-label admin-nav-group-finance">Gestion</span>}
        {hasPerm('stats_view') && (
          <button
            type="button"
            onClick={() => selectAdminTab('stats-achats')}
            className={`admin-nav-stats py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'stats-achats' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
          <span>Historique des achats clients</span>
          </button>
        )}
        {canManageReceivables && (
          <button
            type="button"
            onClick={() => selectAdminTab('receivables')}
            className={`admin-nav-receivables py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'receivables' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>Factures & paiements</span>
          </button>
        )}
        {canViewInvoiceArchive && (
          <button
            type="button"
            onClick={() => selectAdminTab('invoices')}
            className={`admin-nav-invoices py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'invoices' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Toutes les factures</span>
          </button>
        )}
        {canViewFinance && (
          <button
            type="button"
            onClick={() => selectAdminTab('finance')}
            className={`admin-nav-finance py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'finance' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Receipt className="w-3.5 h-3.5" />
            <span>Dépenses</span>
          </button>
        )}
        {(canViewAudit || canManageSettings || isSuperAdmin) && <span className="admin-dashboard-nav-group-label admin-nav-group-admin">Administration</span>}
        {canViewAudit && (
          <button
            type="button"
            onClick={() => selectAdminTab('logs')}
            className={`admin-nav-logs py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'logs' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Activity className={`w-3.5 h-3.5 ${activeTab === 'logs' ? 'text-emerald-400' : 'text-emerald-600'}`} />
            <span>Journal en direct</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" title="Flux temps réel actif" />
          </button>
        )}
        {canViewAudit && (
          <button
            type="button"
            onClick={() => selectAdminTab('audit')}
            className={`admin-nav-audit py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'audit' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Journal d’audit</span>
          </button>
        )}
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => selectAdminTab('staff')}
            className={`admin-nav-staff py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'staff' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Équipe & permissions</span>
          </button>
        )}
        {canManageSettings && (
          <button
            type="button"
            onClick={() => selectAdminTab('settings')}
            className={`admin-nav-settings py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'settings' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Settings className="w-3.5 h-3.5" />
            <span>Paramètres</span>
          </button>
        )}
        {isSuperAdmin && (
          <button
            type="button"
            onClick={() => selectAdminTab('export-deploy')}
            className={`admin-nav-export py-2 px-4 rounded-xl transition-all cursor-pointer whitespace-nowrap flex items-center gap-2 ${
              activeTab === 'export-deploy' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Database className="w-3.5 h-3.5" />
            <span>Sauvegardes & Déploiement</span>
          </button>
        )}
      </nav>

      <main id="admin-dashboard-main" className="admin-dashboard-main admin-workspace-main min-w-0 space-y-5 scroll-mt-32 sm:scroll-mt-36">
      {availableSubTabs.length === 0 && (
        <div role="status" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-bold">Aucune rubrique opérationnelle n’est encore accessible.</p>
          <p className="mt-1">{canManageCampaigns
            ? 'Votre accès permet de gérer les campagnes depuis le bouton « Campagne » en haut de page. Demandez au Super Admin les rubriques dont vous avez besoin.'
            : 'Demandez au Super Admin d’ajouter les droits nécessaires à votre rôle.'}</p>
        </div>
      )}

      {/* 3. TAB 1: EXECUTIVE KPIS */}
      {activeTab === 'kpi' && hasPerm('stats_view') && (
        <div key="tab-kpi" className="dashboard-tab-enter space-y-5">
          <AdminWorkspaceOverview
            orders={orders}
            clients={clients}
            notifications={notifications}
            canCreateOrder={hasPerm('orders_create_for_client')}
            canCreateInvoice={canManageFinance}
            canSeePayments={canVerifyMobilePayments}
            canSeeMessages={hasPerm('messages_view')}
            canReplyToMessages={hasPerm('messages_send')}
            onOpenQuickEntry={() => openCreateOrderModal('bon')}
            onCreateOrder={() => openCreateOrderModal('facture')}
            onOpenOrders={openOrderList}
            onOpenCalendar={openDeliveryCalendar}
            onOpenOrdersToConfirm={openOrdersToConfirm}
            onOpenPayments={openPaymentReview}
            onOpenMessages={openMessages}
          />
          <button type="button" onClick={() => selectAdminTab('sales-evolution')} className="inline-flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-white px-4 py-3 text-left text-sm font-bold text-emerald-900 shadow-sm transition hover:border-emerald-400 hover:bg-emerald-50 sm:w-auto">
            <span className="inline-flex items-center gap-2"><TrendingUp className="h-4 w-4" />Voir l’évolution détaillée des ventes</span>
            <ArrowUpRight className="h-4 w-4 shrink-0" />
          </button>
          {stats && <details className="admin-workspace-metrics">
            <summary>Indicateurs détaillés et évolution des ventes</summary>
            <div className="space-y-5 pt-4">
          <div className="admin-dashboard-section-heading">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[#0d44e8]">Pilotage</p>
              <h2 className="mt-1 text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">Activité & indicateurs</h2>
              <p className="mt-0.5 text-xs text-slate-500">Les chiffres clés et les priorités opérationnelles de votre activité.</p>
            </div>
          </div>
          <div className="admin-dashboard-kpis grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs relative overflow-hidden">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase block tracking-wider">Montant des commandes</span>
                <span className="kpi-icon-badge w-7 h-7 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                  <TrendingUp className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-base sm:text-lg font-black text-slate-900 mt-1 tabular-nums">
                {stats.totalRevenue.toLocaleString('fr-FR')} <span className="text-[10px] font-bold text-slate-500">FCFA</span>
              </div>
              <div className="text-[10px] text-slate-600 font-bold mt-1">Commandes payées et en attente</div>
            </div>

            <button
              type="button"
              onClick={() => openOrdersWithStatus('to_confirm')}
              className="admin-dashboard-kpi-action bg-white p-4 rounded-2xl border border-amber-200 bg-amber-50/30 shadow-2xs cursor-pointer relative overflow-hidden text-left"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-amber-800 uppercase block tracking-wider">À confirmer</span>
                <span className="kpi-icon-badge w-7 h-7 rounded-xl bg-amber-100/80 text-amber-700 flex items-center justify-center shrink-0">
                  <Clock className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-xl font-black text-amber-900 mt-1 tabular-nums">
                {stats.ordersToConfirm}
              </div>
              <div className="text-[10px] text-amber-700 mt-1 font-medium">Confirmation manuelle à effectuer</div>
            </button>

            <button
              type="button"
              onClick={() => openOrdersWithStatus('preparation')}
              className="admin-dashboard-kpi-action bg-white p-4 rounded-2xl border border-blue-200 bg-blue-50/20 shadow-2xs cursor-pointer relative overflow-hidden text-left"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-[#0d44e8] uppercase block tracking-wider">En cours logistique</span>
                <span className="kpi-icon-badge w-7 h-7 rounded-xl bg-blue-100/80 text-[#0d44e8] flex items-center justify-center shrink-0">
                  <Truck className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-xl font-black text-[#0d44e8] mt-1 tabular-nums">
                {inPreparationCount + inTransitCount}
              </div>
              <div className="text-[10px] text-blue-700 mt-1 font-medium">Colisage / En transit</div>
            </button>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs relative overflow-hidden">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase block tracking-wider">Commandes du mois</span>
                <span className="kpi-icon-badge w-7 h-7 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                  <Calendar className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-xl font-black text-slate-900 mt-1 tabular-nums">
                {stats.monthOrdersCount}
              </div>
              <div className="text-[10px] text-slate-500 mt-1">Flux régulier</div>
            </div>

            <div className="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-2xs relative overflow-hidden">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-slate-500 uppercase block tracking-wider">Panier Moyen</span>
                <span className="kpi-icon-badge w-7 h-7 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <CreditCard className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-base sm:text-lg font-black text-slate-900 mt-1 tabular-nums">
                {stats.averageBasket.toLocaleString('fr-FR')} <span className="text-[10px] font-bold text-slate-500">F</span>
              </div>
              <div className="text-[10px] text-slate-500 mt-1">Par commande clinique</div>
            </div>

            <button
              type="button"
              onClick={() => selectAdminTab('lots')}
              className="admin-dashboard-kpi-action bg-white p-4 rounded-2xl border border-rose-200 bg-rose-50/30 shadow-2xs cursor-pointer relative overflow-hidden text-left"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[10px] font-bold text-rose-800 uppercase block tracking-wider">Alertes Stock</span>
                <span className="kpi-icon-badge w-7 h-7 rounded-xl bg-rose-100/80 text-rose-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-3.5 h-3.5" />
                </span>
              </div>
              <div className="text-xl font-black text-rose-900 mt-1 tabular-nums">
                {outOfStockCount}
              </div>
              <div className="text-[10px] text-rose-700 mt-1 font-medium">Articles en rupture</div>
            </button>
          </div>

          <div className="dashboard-card-interactive rounded-3xl border border-slate-200/90 bg-white p-3 shadow-sm sm:p-5">
            <React.Suspense fallback={<div className="flex h-72 items-center justify-center text-sm font-semibold text-slate-500">Chargement du graphique…</div>}>
              <SalesMonthlyChart orders={orders} stats={stats} />
            </React.Suspense>
          </div>

          <button
            type="button"
            onClick={() => openOrderList()}
            className="dashboard-card-interactive group flex w-full cursor-pointer items-start gap-3 rounded-2xl border border-blue-200 bg-gradient-to-r from-blue-50 to-white p-4 text-left shadow-sm hover:border-blue-400"
          >
            <span className="kpi-icon-badge flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-100 text-[#0d44e8]"><MapPin className="h-5 w-5" /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-black text-slate-900">Localisation GPS par commande</span>
              <span className="mt-1 block text-[11px] leading-relaxed text-slate-600">{activeDeliveriesWithConfirmedGps} sur {activeDeliveryOrders.length} livraison(s) active(s) ont un point GPS relevé pour cette commande. Ouvrez la liste pour consulter chaque adresse et sa carte.</span>
            </span>
            <span className="btn-shine shrink-0 rounded-xl bg-[#0d44e8] px-3 py-2 text-[10px] font-extrabold text-white flex items-center gap-1">
              <span>Voir les commandes</span>
              <ArrowUpRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
            </span>
          </button>

          {/* Quick Thematic Navigation Cards */}
          {isSuperAdmin && <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <button
              type="button"
              onClick={() => selectAdminTab('lots')}
              className="dashboard-card-interactive group p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-amber-400 text-left shadow-2xs flex items-start gap-3 cursor-pointer"
            >
              <div className="kpi-icon-badge w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                <Layers className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-bold text-slate-900 text-xs sm:text-sm">Réassort & Disponibilité Stocks</h4>
                  <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-amber-600 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0" />
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Gérez les états Disponible / Rupture et copiez la liste de réapprovisionnement fournisseur.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectAdminTab('audit')}
              className="dashboard-card-interactive group p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-indigo-400 text-left shadow-2xs flex items-start gap-3 cursor-pointer"
            >
              <div className="kpi-icon-badge w-10 h-10 rounded-xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-bold text-slate-900 text-xs sm:text-sm">Journal d'Audit & Traçabilité</h4>
                  <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0" />
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Journal local au navigateur. Aucun envoi WhatsApp automatique n'est configuré.
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => selectAdminTab('settings')}
              className="dashboard-card-interactive group p-4 rounded-2xl bg-white border border-slate-200/90 hover:border-blue-400 text-left shadow-2xs flex items-start gap-3 cursor-pointer"
            >
              <div className="kpi-icon-badge w-10 h-10 rounded-xl bg-blue-50 text-[#0d44e8] flex items-center justify-center shrink-0">
                <Settings className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-bold text-slate-900 text-xs sm:text-sm">Paramètres Système & Mobile Money</h4>
                  <ArrowUpRight className="w-4 h-4 text-slate-400 group-hover:text-[#0d44e8] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0" />
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Configurez les comptes Airtel/Moov Money, les seuils de livraison et les modèles WhatsApp.
                </p>
              </div>
            </button>
          </div>}
            </div>
          </details>}
        </div>
      )}

      {activeTab === 'sales-evolution' && hasPerm('stats_view') && (
        <section key="tab-sales-evolution" className="dashboard-tab-enter space-y-5">
          <header className="admin-dashboard-section-heading">
            <div>
              <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-emerald-800">Pilotage</p>
              <h2 className="mt-1 text-xl font-black tracking-tight text-slate-900 sm:text-2xl">Évolution des ventes</h2>
              <p className="mt-1 text-sm text-slate-600">Retrouvez les indicateurs et leur évolution dans une page dédiée.</p>
            </div>
            <button type="button" onClick={() => selectAdminTab('kpi')} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-bold text-slate-700 hover:bg-slate-50">Retour à la vue d’ensemble</button>
          </header>
          {stats ? (
            <>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Montant des commandes</p><p className="mt-2 text-xl font-black tabular-nums text-slate-950">{stats.totalRevenue.toLocaleString('fr-FR')} <span className="text-xs font-bold text-slate-500">FCFA</span></p></article>
                <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Commandes du mois</p><p className="mt-2 text-xl font-black tabular-nums text-slate-950">{stats.monthOrdersCount}</p></article>
                <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Panier moyen</p><p className="mt-2 text-xl font-black tabular-nums text-slate-950">{stats.averageBasket.toLocaleString('fr-FR')} <span className="text-xs font-bold text-slate-500">FCFA</span></p></article>
                <button type="button" onClick={() => openOrdersWithStatus('to_confirm')} className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-left shadow-sm transition hover:border-amber-300"><p className="text-[11px] font-bold uppercase tracking-wide text-amber-800">À confirmer</p><p className="mt-2 text-xl font-black tabular-nums text-amber-950">{toConfirmCount}</p><span className="mt-1 block text-[11px] font-semibold text-amber-800">Ouvrir les commandes à traiter</span></button>
              </div>
              <div className="rounded-3xl border border-slate-200 bg-white p-3 shadow-sm sm:p-5">
                <React.Suspense fallback={<div className="flex h-72 items-center justify-center text-sm font-semibold text-slate-500">Chargement du graphique…</div>}>
                  <SalesMonthlyChart orders={orders} stats={stats} />
                </React.Suspense>
              </div>
            </>
          ) : (
            <div role="status" className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Les indicateurs ne sont pas encore disponibles. Actualisez les données puis réessayez.</div>
          )}
        </section>
      )}

      {activeTab === 'commercial-performance' && canViewCommercialPerformance && (
        <React.Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Chargement des performances commerciales…</div>}>
          <CommercialPerformanceModule orders={orders} clients={clients} products={products} currentUser={currentUser} onOpenProspecting={() => selectAdminTab('prospecting')} />
        </React.Suspense>
      )}

      {/* 4. TAB 2: ORDERS & LOGISTIC STAGES */}
      {activeTab === 'orders' && canViewOrders && (
        <div key="tab-orders" className="dashboard-tab-enter bg-white rounded-3xl border border-slate-200/90 shadow-2xs overflow-hidden">
          {/* Top Filters & Search */}
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-base text-slate-900">
                Commandes et suivi des livraisons ({filteredOrders.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Les alertes dans l’application sont envoyées aux rôles concernés. Les messages WhatsApp au client et au coursier sont à transmettre avec les boutons ci-dessous.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div role="group" aria-label="Affichage des commandes" className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setOrdersView('list')}
                  aria-pressed={ordersView === 'list'}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 font-bold transition-colors ${ordersView === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:bg-white'}`}
                >
                  <FileText className="h-3.5 w-3.5" /> Liste
                </button>
                <button
                  type="button"
                  onClick={() => setOrdersView('calendar')}
                  aria-pressed={ordersView === 'calendar'}
                  className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 font-bold transition-colors ${ordersView === 'calendar' ? 'bg-emerald-800 text-white shadow-sm' : 'text-slate-600 hover:bg-white'}`}
                >
                  <Calendar className="h-3.5 w-3.5" /> Calendrier
                </button>
              </div>
              {hasPerm('orders_create_for_client') && (
                <button type="button" onClick={() => setIsCreateOrderModalOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-3 py-2 text-xs font-bold text-white hover:bg-blue-800">
                  <Plus className="h-4 w-4" />Créer pour un client
                </button>
              )}
              {hasPerm('orders_view') && <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Rechercher référence ou nom/type de structure…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:ring-2 focus:ring-[#0d44e8] w-56 sm:w-64"
                />
              </div>}
            </div>
          </div>

          {/* Status Filter Chips */}
          <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto text-xs">
            <button
              type="button"
              onClick={() => applyOrderStatusFilter('all')}
              className={`px-3 py-1 rounded-xl font-bold cursor-pointer transition-colors ${
                orderStatusFilter === 'all' ? 'bg-slate-900 text-white' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              Toutes ({orders.length})
            </button>
            {canVerifyMobilePayments && (
              <button
                type="button"
                onClick={() => applyOrderStatusFilter('payment_review')}
                aria-pressed={orderStatusFilter === 'payment_review'}
                className={`rounded-xl px-3 py-1 font-bold transition-colors ${orderStatusFilter === 'payment_review' ? 'bg-amber-700 text-white' : 'border border-amber-200 bg-white text-amber-800 hover:bg-amber-50'}`}
              >
                Paiements à vérifier ({orders.filter(order => order.mobilePayment?.status === 'submitted').length})
              </button>
            )}
            <button
              type="button"
              onClick={() => applyOrderStatusFilter('to_confirm')}
              className={`px-3 py-1 rounded-xl font-bold cursor-pointer transition-colors flex items-center gap-1 ${
                orderStatusFilter === 'to_confirm' ? 'bg-amber-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <span>À confirmer ({toConfirmCount})</span>
            </button>
            <button
              type="button"
              onClick={() => applyOrderStatusFilter('confirmed')}
              className={`px-3 py-1 rounded-xl font-bold cursor-pointer transition-colors flex items-center gap-1 ${
                orderStatusFilter === 'confirmed' ? 'bg-blue-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <span>Confirmées</span>
            </button>
            <button
              type="button"
              onClick={() => applyOrderStatusFilter('preparation')}
              className={`px-3 py-1 rounded-xl font-bold cursor-pointer transition-colors flex items-center gap-1 ${
                orderStatusFilter === 'preparation' ? 'bg-indigo-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <span>Colisage ({inPreparationCount})</span>
            </button>
            <button
              type="button"
              onClick={() => applyOrderStatusFilter('delivered')}
              className={`px-3 py-1 rounded-xl font-bold cursor-pointer transition-colors flex items-center gap-1 ${
                orderStatusFilter === 'delivered' ? 'bg-emerald-700 text-white' : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <span>Livrées</span>
            </button>
          </div>

          {canViewOrderFinance && <div className="px-4 py-3 border-b border-rose-100 bg-rose-50/50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-600">Suivi des règlements</p>
              <p className="mt-0.5 text-[11px] text-slate-600">
                {outstandingOrders.length} commande(s) à recouvrer · {outstandingAmount.toLocaleString('fr-FR')} FCFA dus
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => setFinancialFilter('all')}
                aria-pressed={financialFilter === 'all'}
                className={`rounded-lg px-2.5 py-1.5 font-bold transition-colors ${financialFilter === 'all' ? 'bg-slate-900 text-white' : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-100'}`}
              >
                Toutes
              </button>
              <button
                type="button"
                onClick={() => setFinancialFilter('outstanding')}
                aria-pressed={financialFilter === 'outstanding'}
                className={`rounded-lg px-2.5 py-1.5 font-bold transition-colors ${financialFilter === 'outstanding' ? 'bg-amber-700 text-white' : 'border border-amber-200 bg-white text-amber-800 hover:bg-amber-50'}`}
              >
                À recouvrer ({outstandingOrders.length})
              </button>
              <button
                type="button"
                onClick={() => setFinancialFilter('overdue')}
                aria-pressed={financialFilter === 'overdue'}
                className={`rounded-lg px-2.5 py-1.5 font-bold transition-colors ${financialFilter === 'overdue' ? 'bg-rose-700 text-white' : 'border border-rose-200 bg-white text-rose-800 hover:bg-rose-100'}`}
              >
                En retard ({overdueCollectionOrders.length}) · {overdueAmount.toLocaleString('fr-FR')} F
              </button>
            </div>
          </div>}

          {ordersView === 'calendar' && (
            <AdminDeliveryCalendar
              orders={filteredOrders}
              onOpenOrder={(order) => {
                setSearchQuery(order.reference);
                setOrderStatusFilter('all');
                setFinancialFilter('all');
                setOrdersView('list');
              }}
            />
          )}

          {ordersView === 'list' && <>
          {/* Compact dispatch overview: one courier per delivery, with reusable couriers across orders. */}
          <section className="p-4 sm:p-5 border-b border-slate-100 bg-white" aria-label="Organisation des livreurs">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 mb-3">
              <div>
                <h4 className="font-bold text-sm text-slate-900">Organisation des livraisons</h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Une commande = un livreur affecté. Un même livreur peut prendre plusieurs commandes.
                </p>
              </div>
              <span className="text-[10px] text-slate-400">Commandes confirmées ou en préparation</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="rounded-2xl border border-blue-100 bg-blue-50/70 px-3.5 py-3 flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl bg-white text-blue-700 flex items-center justify-center shadow-sm">
                  <Truck className="w-4 h-4" />
                </span>
                <div>
                  <p className="text-[10px] font-semibold text-blue-800">Livraisons actives</p>
                  <p className="text-xl leading-6 font-black text-slate-900">{activeDeliveryOrders.length}</p>
                </div>
              </div>
              <div className={`rounded-2xl border px-3.5 py-3 flex items-center gap-3 ${deliveryOrdersToAssign.length ? 'border-amber-200 bg-amber-50/80' : 'border-emerald-100 bg-emerald-50/70'}`}>
                <span className={`w-9 h-9 rounded-xl bg-white flex items-center justify-center shadow-sm ${deliveryOrdersToAssign.length ? 'text-amber-700' : 'text-emerald-700'}`}>
                  <Clock className="w-4 h-4" />
                </span>
                <div>
                  <p className={`text-[10px] font-semibold ${deliveryOrdersToAssign.length ? 'text-amber-800' : 'text-emerald-800'}`}>À affecter</p>
                  <p className="text-xl leading-6 font-black text-slate-900">{deliveryOrdersToAssign.length}</p>
                </div>
              </div>
              <div className="rounded-2xl border border-violet-100 bg-violet-50/70 px-3.5 py-3 flex items-center gap-3">
                <span className="w-9 h-9 rounded-xl bg-white text-violet-700 flex items-center justify-center shadow-sm">
                  <Users className="w-4 h-4" />
                </span>
                <div>
                  <p className="text-[10px] font-semibold text-violet-800">Livreurs mobilisés</p>
                  <p className="text-xl leading-6 font-black text-slate-900">{courierLoads.length}</p>
                </div>
              </div>
            </div>

            {courierLoads.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2" aria-label="Nombre de commandes par livreur">
                {courierLoads.map(load => (
                  <span key={load.key} className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-700">
                    <Truck className="w-3.5 h-3.5 text-violet-600" />
                    <strong>{load.name}</strong>
                    <span className="text-slate-500">· {load.count} commande{load.count > 1 ? 's' : ''}</span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-[11px] text-slate-500">Aucun livreur n’est encore affecté à une livraison active.</p>
            )}

            <p className="mt-3 text-[10px] leading-4 text-slate-400">
              La charge compte les commandes actives. Le trajet GPS est propre à chaque commande ; aucune capacité maximale ni tournée groupée automatique n’est encore définie.
            </p>
          </section>

          {/* Orders List items */}
          <div className="divide-y divide-slate-100">
            {filteredOrders.length === 0 ? (
              <div className="p-10 text-center text-slate-400 text-xs">
                Aucune commande ne correspond à ces critères.
              </div>
            ) : (
              filteredOrders.map((order) => {
                const paidAmount = getOrderPaidAmount(order);
                const remainingBalance = getOrderRemainingBalance(order);
                const collectionOverdue = isCollectionOverdue(order);
                const deferredLineEntries = order.items.map((item, itemIndex) => ({
                  item,
                  itemIndex,
                  remaining: Math.max(0, item.quantity - getOrderDeliveredQuantity(order, itemIndex)),
                })).filter(({ item, remaining }) => Boolean(item.isDeferredStock) && remaining > 0);
                const deferredItemsByProduct = new Map<string, typeof deferredLineEntries>();
                for (const entry of deferredLineEntries) {
                  const key = entry.item.productId || entry.item.productName;
                  deferredItemsByProduct.set(key, [...(deferredItemsByProduct.get(key) || []), entry]);
                }
                const deferredLines = Array.from(deferredItemsByProduct.values()).map((entries) => {
                  const first = entries[0].item;
                  const availableAtOrder = entries.find(({ item }) => item.stockAvailableAtOrder !== undefined)?.item.stockAvailableAtOrder;
                  const requested = entries.reduce((sum, { item }) => sum + item.quantity, 0);
                  const variantEntries = new Map<string, typeof entries>();
                  for (const entry of entries) {
                    const variant = entry.item.variant?.trim() || 'Conditionnement non précisé';
                    variantEntries.set(variant, [...(variantEntries.get(variant) || []), entry]);
                  }
                  return {
                    productId: first.productId,
                    productName: first.productName,
                    variants: Array.from(variantEntries, ([variant, variantItems]) => ({
                      variant,
                      requested: variantItems.reduce((sum, { item }) => sum + item.quantity, 0),
                      allocatedReady: variantItems.reduce((sum, { itemIndex }) => sum + getOrderAllocatedStockRemaining(order, itemIndex), 0),
                      restockNeed: variantItems.reduce((sum, { itemIndex, remaining }) => sum + Math.max(0, remaining - getOrderAllocatedStockRemaining(order, itemIndex)), 0),
                      delivered: variantItems.reduce((sum, { itemIndex }) => sum + getOrderDeliveredQuantity(order, itemIndex), 0),
                    })),
                    availableAtOrder,
                    requested: first.stockRequestedAtOrder ?? requested,
                    shortfall: first.stockShortfallAtOrder ?? Math.max(0, requested - (availableAtOrder ?? 0)),
                    remaining: entries.reduce((sum, entry) => sum + entry.remaining, 0),
                    allocatedReady: entries.reduce((sum, { itemIndex }) => sum + getOrderAllocatedStockRemaining(order, itemIndex), 0),
                    restockNeed: entries.reduce((sum, { itemIndex, remaining }) => sum + Math.max(0, remaining - getOrderAllocatedStockRemaining(order, itemIndex)), 0),
                    delivered: entries.reduce((sum, { itemIndex }) => sum + getOrderDeliveredQuantity(order, itemIndex), 0),
                    isQuote: entries.every(({ item }) => item.isQuote),
                  };
                });
                const unresolvedDeferredLines = deferredLines.filter(({ isQuote, restockNeed }) => !isQuote && restockNeed > 0);
                const totalStockoutLines = unresolvedDeferredLines.filter(({ availableAtOrder }) => availableAtOrder === 0).length;
                const insufficientStockLines = unresolvedDeferredLines.filter(({ availableAtOrder }) => Number(availableAtOrder) > 0).length;
                const stockRecheckLines = unresolvedDeferredLines.filter(({ availableAtOrder }) => availableAtOrder === undefined).length;
                const totalRestockNeed = unresolvedDeferredLines.reduce((sum, line) => sum + line.restockNeed, 0);
                const partialReadyQuantity = deferredLines.reduce((sum, line) => sum + Math.min(line.allocatedReady, line.remaining), 0);
                const latestRemainderRequest = order.clientRemainderRequests?.[order.clientRemainderRequests.length - 1];
                const canPrepareAcceptedPartial = latestRemainderRequest?.status === 'reviewed'
                  && latestRemainderRequest.choice === 'continue_partial'
                  && deferredLines.some((line) => line.allocatedReady > 0);
                const hasQuoteItems = order.items.some((item) => item.isQuote);
                const hasPendingClientRequest = order.clientOrderChangeRequests?.some((request) => request.status === 'pending') || false;
                const canConfirmAndPrepareDirectly = (totalRestockNeed === 0 || canPrepareAcceptedPartial)
                  && !hasQuoteItems
                  && !order.customer.deliveryFeePending
                  && !hasPendingClientRequest;
                return (
                <div key={order.id} className="dashboard-row-interactive grid grid-cols-1 gap-4 p-4 text-xs sm:p-5 xl:grid-cols-[minmax(0,1fr)_260px] xl:items-start">
                  <div className="min-w-0 space-y-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono font-black text-[#0d44e8] bg-blue-50 px-2 py-0.5 rounded border border-blue-200">
                        {order.reference}
                      </span>
                      <span className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                        order.status === 'Livrée'
                          ? 'bg-emerald-100 text-emerald-800'
                          : order.status === 'Annulée'
                            ? 'bg-rose-100 text-rose-800'
                            : order.status === 'En préparation'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-amber-100 text-amber-800'
                      }`}>
                        {order.status}
                      </span>

                      {order.isDemoOrder && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-violet-50 text-violet-800 border border-violet-200">
                          Démo · sans mouvement de stock
                        </span>
                      )}

                      {unresolvedDeferredLines.length > 0 && <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-900">Manque à traiter · {totalRestockNeed} unité(s){totalStockoutLines > 0 ? ` · ${totalStockoutLines} en rupture` : ''}{insufficientStockLines > 0 ? ` · ${insufficientStockLines} stock partiel` : ''}{stockRecheckLines > 0 ? ` · ${stockRecheckLines} à vérifier` : ''}</span>}
                      {order.items.some(item => item.isQuote && !item.isDeferredStock) && <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-slate-700">Sur devis à chiffrer</span>}

                      <span className={`ml-1 rounded px-2 py-0.5 font-bold ${order.isPaid ? 'bg-emerald-50 text-emerald-800' : paidAmount > 0 ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>
                        {order.isPaid ? 'Soldée' : paidAmount > 0 ? 'Acompte reçu' : 'Non payée'}
                      </span>
                      {canManagePayments && onOpenFinanceModal && (
                        <button type="button" onClick={() => onOpenFinanceModal(order, 'installments')} className="ml-1 rounded border border-slate-200 bg-white px-2 py-0.5 font-bold text-slate-700 hover:bg-slate-50">
                          Gérer les versements
                        </button>
                      )}

                      {/* Automated WhatsApp logs badge */}
                      {order.whatsappLogs && order.whatsappLogs.length > 0 && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                          <Zap className="w-3 h-3 text-emerald-600" />
                          <span>Historique WhatsApp ({order.whatsappLogs.length})</span>
                        </span>
                      )}
                    </div>

                    <div className="text-slate-800">
                      <strong className="text-sm font-bold">{getFacilityDisplayName(order.customer)}</strong> · Contact : {order.customer.contactName || 'Réception'} ({order.customer.phone})
                      {order.customer.secondaryPhone && <span className="text-slate-500"> · 2e tél. : {order.customer.secondaryPhone}</span>}
                    </div>
                    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                      <div className="flex items-start gap-2">
                        <MapPin className={`mt-0.5 h-4 w-4 shrink-0 ${hasConfirmedOrderGps(order) ? 'text-emerald-600' : 'text-amber-600'}`} />
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold leading-relaxed text-slate-800">{order.customer.deliveryMode === 'retrait' ? 'Retrait au dépôt' : order.customer.deliveryAddress || 'Adresse non renseignée'}</div>
                          {order.customer.deliveryFeePending && <p className="mt-1 text-[10px] font-bold text-amber-800">À confirmer avant validation : frais et délai de livraison.</p>}
                          {order.customer.deliveryMode !== 'retrait' && (
                            <div className={`mt-1 text-[10px] font-extrabold ${hasConfirmedOrderGps(order) ? 'text-emerald-800' : hasValidOrderCoordinates(order) ? 'text-amber-800' : 'text-slate-500'}`}>
                              {hasConfirmedOrderGps(order) ? 'GPS relevé pour cette commande' : hasValidOrderCoordinates(order) ? 'Ancien point GPS — à confirmer' : 'GPS précis non relevé · adresse écrite uniquement'}
                            </div>
                          )}
                          {hasValidOrderCoordinates(order) && (
                            <div className="mt-0.5 font-mono text-[10px] tabular-nums text-slate-600">
                              {order.customer.coordinates!.lat.toFixed(6)}, {order.customer.coordinates!.lng.toFixed(6)}
                              {Number.isFinite(order.customer.coordinates!.accuracy) && ` · ±${Math.round(order.customer.coordinates!.accuracy!)} m`}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="mt-2 border-t border-slate-200 pt-2 text-[10px] text-slate-500">
                        {order.items.length} article(s) {canViewOrderFinance && <>· <strong className="text-slate-900">{order.estimatedTotal.toLocaleString('fr-FR')} FCFA</strong></>}
                      </div>
                      {canViewOrderFinance && order.status !== 'Annulée' && (
                        <div className={`mt-2 rounded-lg border px-2.5 py-2 text-[10px] ${collectionOverdue ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-slate-200 bg-white text-slate-600'}`}>
                          <span>Encaissé : <strong>{paidAmount.toLocaleString('fr-FR')} FCFA</strong></span>
                          <span aria-hidden="true"> · </span>
                          <span>Reste dû : <strong className={remainingBalance > 0 ? collectionOverdue ? 'text-rose-800' : 'text-amber-800' : 'text-emerald-700'}>{remainingBalance.toLocaleString('fr-FR')} FCFA</strong></span>
                          {order.collectionDueDate && remainingBalance > 0 && (
                            <span className="block mt-0.5 font-semibold">
                              {collectionOverdue ? 'Échéance dépassée : ' : 'À recouvrer avant le '}{formatCollectionDueDate(order.collectionDueDate)}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    {order.customer.deliveryFeePending && userHasPermission(currentUser, 'logistics_manage') && (
                      <PendingDeliveryFeeConfirmation order={order} onSaved={onRefresh} />
                    )}

                    {deferredLines.length > 0 && (
                      <section className="rounded-xl border border-amber-200 bg-amber-50/70 p-3" aria-label={`Articles à confirmer pour ${order.reference}`}>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <strong className="text-[11px] font-black text-amber-950">Suivi des quantités de la commande</strong>
                          <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-amber-900">{totalRestockNeed > 0 ? `${totalRestockNeed} à recevoir` : 'Aucun manque à recevoir'}</span>
                        </div>
                        <ul className="mt-2 space-y-1.5">
                          {deferredLines.map(({ productId, productName, variants, availableAtOrder, requested, shortfall, remaining, allocatedReady, restockNeed, delivered, isQuote }, index) => (
                            <li key={`${order.id}-deferred-${index}`} className="rounded-lg border border-amber-200/80 bg-white/80 p-2.5 text-[11px] text-amber-950">
                              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                                <strong className="min-w-0">{productName}</strong>
                                <strong className="shrink-0 tabular-nums">{isQuote ? 'À chiffrer' : remaining <= 0 ? 'Tout livré' : allocatedReady >= remaining ? `${allocatedReady} prêt(s) à livrer` : allocatedReady > 0 ? `${allocatedReady} prêt(s) · ${restockNeed} à réapprovisionner` : `${remaining} à fournir`}</strong>
                              </div>
                              <div className="mt-2 space-y-1.5">
                                {variants.map((variantLine, variantIndex) => (
                                  <div key={`${order.id}-deferred-${index}-variant-${variantIndex}`} className="rounded-lg border border-slate-200 bg-slate-50/70 px-2.5 py-2">
                                    <strong className="block text-[10px] text-slate-800">Conditionnement : {variantLine.variant}</strong>
                                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px]">
                                      <span className="rounded-md bg-white px-2 py-1 text-slate-700">Demandées <strong className="tabular-nums">{variantLine.requested}</strong></span>
                                      <span className="rounded-md bg-emerald-50 px-2 py-1 text-emerald-800">Prêtes <strong className="tabular-nums">{variantLine.allocatedReady}</strong></span>
                                      <span className={`rounded-md px-2 py-1 ${variantLine.restockNeed > 0 ? 'bg-amber-100 text-amber-950' : 'bg-slate-100 text-slate-600'}`}>À recevoir <strong className="tabular-nums">{variantLine.restockNeed}</strong></span>
                                      {variantLine.delivered > 0 && <span className="rounded-md bg-blue-50 px-2 py-1 text-blue-800">Déjà livré <strong className="tabular-nums">{variantLine.delivered}</strong></span>}
                                    </div>
                                  </div>
                                ))}
                              </div>
                              {!isQuote && remaining <= 0 ? (
                                <p className="mt-1 rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800">Tous les articles de cette ligne ont été remis.</p>
                              ) : !isQuote && allocatedReady > 0 && restockNeed === 0 ? (
                                <p className="mt-1 rounded-md bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-800"><strong>Réapprovisionnement effectué.</strong> {allocatedReady} unité(s) sont affectées à cette commande et prêtes à livrer.</p>
                              ) : !isQuote && allocatedReady > 0 ? (
                                <p className="mt-1 rounded-md bg-amber-50 px-2 py-1 text-[10px] leading-relaxed text-amber-900"><strong>Réapprovisionnement partiel.</strong> {allocatedReady} unité(s) affectées et prêtes à livrer ; {restockNeed} restent à réapprovisionner.</p>
                              ) : availableAtOrder === undefined ? (
                                <p className="mt-1 text-[10px] leading-relaxed text-amber-900">Stock au moment de la commande non enregistré. Relever le stock actuel avant de confirmer une quantité ou une date.</p>
                              ) : availableAtOrder === 0 ? (
                                <p className="mt-1 text-[10px] leading-relaxed text-rose-800"><strong>Rupture totale à la commande.</strong> Demandé : {requested} · stock constaté : 0 · manque initial : {shortfall}.</p>
                              ) : (
                                <p className="mt-1 text-[10px] leading-relaxed text-amber-900"><strong>Stock insuffisant à la commande.</strong> Demandé : {requested} · stock constaté : {availableAtOrder} · manque initial : {shortfall}.</p>
                              )}
                              {delivered > 0 && <span className="mt-1 block text-[10px] text-slate-600">Déjà livré : {delivered}</span>}
                              {canReceiveStock && restockNeed > 0 && !isQuote && products.some(product => product.id === productId) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const product = products.find(candidate => candidate.id === productId);
                                    if (!product) return;
                                    setOrderStatusError(null);
                                    setReceivingStockOrder({ id: order.id, reference: order.reference, neededQuantity: restockNeed });
                                    setReceivingStockProduct(product);
                                  }}
                                  className="mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#0d44e8] px-3 py-2 text-[10px] font-black text-white shadow-sm hover:bg-[#0b3ac7] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
                                >
                                  <Package className="h-3.5 w-3.5" /> Réapprovisionner pour cette commande · {restockNeed}
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                        {latestRemainderRequest && <p className="mt-2 border-t border-amber-200 pt-2 text-[10px] text-amber-950">{latestRemainderRequest.source === 'telephone' ? 'Accord téléphonique :' : 'Choix client :'} <strong>{latestRemainderRequest.choice === 'continue_partial' ? 'préparer les quantités affectées et garder le reste en reliquat' : latestRemainderRequest.choice === 'wait_for_restock' ? 'attendre le réapprovisionnement' : latestRemainderRequest.choice === 'cancel_remaining' ? 'demander l’annulation du reliquat' : 'demander un équivalent'}</strong> · {latestRemainderRequest.status === 'pending' ? 'à traiter' : 'traité'}{latestRemainderRequest.note ? ` · ${latestRemainderRequest.note}` : ''}</p>}
                        <p className="mt-1.5 text-[10px] leading-relaxed text-amber-900">La réception liée affecte les unités à cette commande. Avec l’accord du client, préparez les quantités prêtes et conservez le reste au suivi comme reliquat. Une clôture du reliquat réduit la commande seulement si le client accepte de ne plus recevoir le reste.</p>
                        {partialReadyQuantity > 0 && totalRestockNeed > 0 && !canPrepareAcceptedPartial && (hasPerm('logistics_manage') || hasPerm('orders_manage')) && (
                          <button type="button" disabled={processingOrderId === order.id} onClick={() => void handleRecordPhonePartialAgreement(order)} className="mt-2 min-h-10 w-full rounded-lg bg-emerald-800 px-3 py-2 text-left text-[11px] font-bold text-white hover:bg-emerald-900 disabled:cursor-wait disabled:opacity-60 sm:w-auto sm:text-center">
                            {processingOrderId === order.id ? 'Enregistrement…' : `Accord téléphonique confirmé · préparer les ${partialReadyQuantity} prêts`}
                          </button>
                        )}
                        {hasPerm('logistics_manage') && onOpenFinanceModal && (
                          <button type="button" onClick={() => onOpenFinanceModal(order, 'partial')} className="mt-2 min-h-10 w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-left text-[11px] font-bold text-amber-950 hover:bg-amber-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 focus-visible:ring-offset-2 sm:w-auto sm:text-center">
                            Ajuster après accord du client →
                          </button>
                        )}
                      </section>
                    )}

                    {/* Mobile Payment details banner if present */}
                    {(order.mobilePayment || order.customer.paymentMethod === 'airtel_money' || order.customer.paymentMethod === 'moov_money') && (
                      <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md flex items-center gap-1 border ${
                          (order.mobilePayment?.provider || order.customer.paymentMethod) === 'airtel_money'
                            ? 'bg-red-50 text-red-800 border-red-200'
                            : 'bg-blue-50 text-blue-800 border-blue-200'
                        }`}>
                          <Smartphone className="w-3 h-3" />
                          <span>{(order.mobilePayment?.provider || order.customer.paymentMethod) === 'airtel_money' ? 'Airtel Money' : 'Moov Money'}</span>
                        </span>
                        {order.mobilePayment?.transactionReference ? (
                          <span className="text-[10px] font-mono font-bold text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200">
                            Réf: {order.mobilePayment.transactionReference}
                          </span>
                        ) : (
                          <span className="text-[10px] text-amber-700 font-semibold bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                            ⏳ En attente Réf SMS
                          </span>
                        )}
                        {order.mobilePayment?.amount !== undefined && (
                          <span className="text-[10px] font-bold text-slate-700 bg-white px-2 py-0.5 rounded border border-slate-200">
                            {order.mobilePayment.paymentType === 'partial' ? 'Partiel' : 'Total'} · {order.mobilePayment.amount.toLocaleString('fr-FR')} FCFA
                          </span>
                        )}
                        {order.mobilePayment?.paymentType === 'partial' && order.mobilePayment.plannedRemainderDueDate && (
                          <span className="text-[10px] font-semibold text-amber-800 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                            Solde proposé : {formatCollectionDueDate(order.mobilePayment.plannedRemainderDueDate)}
                          </span>
                        )}
                        {order.mobilePayment?.status === 'submitted' && canVerifyMobilePayments && (
                          <span className="inline-flex items-center gap-1">
                            <button type="button" onClick={() => void reviewMobilePayment(order, false)} className="rounded-lg border border-rose-200 bg-white px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-50">Refuser</button>
                            <button type="button" onClick={() => void reviewMobilePayment(order, true)} className="rounded-lg bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white hover:bg-emerald-800">Confirmer le versement</button>
                          </span>
                        )}
                      </div>
                    )}

                    {order.clientOrderChangeRequests?.length ? (
                      <OrderChangeRequestsPanel
                        order={order}
                        canReviewModification={canConfirmOrders}
                        canReviewCancellation={canCancelOrders}
                        onDecide={(request, decision, responseNote) => onDecideClientOrderChangeRequest(order.id, request, decision, responseNote)}
                      />
                    ) : null}
                  </div>

                  {/* Operational & Logistic Action Controls */}
                  <div className="flex flex-wrap items-center gap-1.5 xl:sticky xl:top-4 xl:justify-end">
                    {canOpenOrderFinanceModal && (
                      <button
                        type="button"
                        onClick={() => onOpenFinanceModal(order)}
                        className="py-1.5 px-3 rounded-xl bg-emerald-50 text-emerald-800 hover:bg-emerald-100 font-bold border border-emerald-200 flex items-center gap-1 cursor-pointer transition-colors"
                        title="Ouvrir les rubriques de commande autorisées pour votre compte"
                      >
                        <Receipt className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Facture / Avoir</span>
                      </button>
                    )}
                    {onViewOrderPdf && canViewOrderDocuments && (
                      <button
                        type="button"
                        onClick={() => onViewOrderPdf(order)}
                        className="py-1.5 px-3 rounded-xl bg-slate-100 text-slate-800 hover:bg-slate-200 font-bold border border-slate-300 flex items-center gap-1 cursor-pointer transition-colors"
                        title="Visualiser et télécharger la proforma PDF A4"
                      >
                        <FileText className="w-3.5 h-3.5 text-[#0d44e8]" />
                        <span>Bon PDF</span>
                      </button>
                    )}
                    {canManageOrderDiscount && order.status !== 'Annulée' && (
                      <button
                        type="button"
                        onClick={() => setDiscountModalOrder(order)}
                        className="py-1.5 px-3 rounded-xl bg-amber-50 text-amber-800 hover:bg-amber-100 font-bold border border-amber-200 flex items-center gap-1 cursor-pointer transition-colors"
                        title="Appliquer ou modifier la remise de la commande"
                      >
                        <span>Remise</span>
                      </button>
                    )}

                    {/* Delivery Modal Opener */}
                    {onOpenDeliveryModal && canViewDelivery && (
                      <button
                        type="button"
                        onClick={() => onOpenDeliveryModal(order)}
                        className="py-1.5 px-3 rounded-xl bg-purple-50 text-purple-800 hover:bg-purple-100 font-bold border border-purple-200 flex items-center gap-1 cursor-pointer transition-colors"
                        title={hasPerm('logistics_manage') ? 'Gérer les étapes de livraison et affecter le coursier' : 'Consulter les étapes et la position de livraison'}
                      >
                        <Truck className="w-3.5 h-3.5 text-purple-600" />
                        <span>{hasConfirmedOrderGps(order) ? 'Voir carte GPS' : order.deliveryStage ? `Étape : ${order.deliveryStage}` : 'Localisation & livraison'}</span>
                      </button>
                    )}

                    {/* Status Transitions */}
                    {order.status === 'À confirmer' && canConfirmOrders && totalRestockNeed > 0 && !canPrepareAcceptedPartial && (
                      <p className="w-full rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[10px] font-semibold leading-relaxed text-amber-950" role="status">
                        Traitez d’abord les {totalRestockNeed} unité(s) manquante(s) ci-dessus : réception liée ou ajustement convenu avec le client.
                      </p>
                    )}

                    {order.status === 'À confirmer' && canConfirmOrders && hasPendingClientRequest && (
                      <p className="w-full rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-[10px] font-semibold leading-relaxed text-blue-950" role="status">
                        Une demande de modification ou d’annulation attend une décision. Traitez-la avant de confirmer la commande.
                      </p>
                    )}

                    {order.status === 'À confirmer' && canConfirmOrders && canConfirmAndPrepareDirectly && (
                      <button
                        type="button"
                        disabled={Boolean(processingOrderId)}
                        onClick={() => void handleConfirmAndPrepare(order)}
                        className="btn-shine inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-[#0d44e8] px-3 py-2 font-bold text-white hover:bg-[#0b3ac7] disabled:cursor-wait disabled:opacity-60"
                      >
                        {processingOrderId === order.id ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                        {processingOrderId === order.id ? 'Confirmation…' : canPrepareAcceptedPartial ? 'Confirmer et préparer le disponible' : 'Confirmer et préparer'}
                      </button>
                    )}

                    {order.status === 'À confirmer' && canConfirmOrders && totalRestockNeed === 0 && !canConfirmAndPrepareDirectly && !hasPendingClientRequest && (
                      <button
                        type="button"
                        onClick={() => onUpdateStatus(order.id, 'Confirmée')}
                        className="btn-shine py-1.5 px-3 rounded-xl bg-[#0d44e8] hover:bg-[#0b3ac7] text-white font-bold cursor-pointer"
                      >
                        Confirmer la commande
                      </button>
                    )}

                    {orderStatusError?.orderId === order.id && (
                      <p className="w-full rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[10px] font-semibold leading-relaxed text-rose-800" role="alert">
                        {orderStatusError.message}
                      </p>
                    )}

                    {order.status === 'Confirmée' && canConfirmOrders && (
                      <button
                        type="button"
                        onClick={() => {
                          setOrderStatusError(null);
                          void onUpdateStatus(order.id, 'En préparation').catch(() => {
                            setOrderStatusError({ orderId: order.id, message: 'La préparation n’a pas démarré. Vérifiez la connexion puis réessayez.' });
                          });
                        }}
                        className="btn-shine py-1.5 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
                      >
                        Démarrer la préparation
                      </button>
                    )}

                    {/* WhatsApp Client Manual Backup */}
                    {hasPerm('messages_send') && <a
                      href={generateWhatsAppMessageForStage(
                        order, 
                        order.deliveryStage || (order.status === 'Livrée' ? 'delivered' : order.status === 'En préparation' ? 'preparation' : 'confirmed')
                      ).directUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="py-1.5 px-3 rounded-xl bg-emerald-50 text-emerald-800 hover:bg-emerald-100 font-bold border border-emerald-300 items-center gap-1 transition-colors cursor-pointer flex"
                      title="Envoyer la notification WhatsApp personnalisée au client"
                    >
                      <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                      <span>WhatsApp Client</span>
                    </a>}

                    {order.status !== 'Livrée' && order.status !== 'Annulée' &&
                      canCancelOrders && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelModalOrder(order);
                          setCancellationReason('');
                          setCancelOrderError(null);
                        }}
                        className="py-1.5 px-2.5 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 font-bold cursor-pointer"
                      >
                        Annuler
                      </button>
                    )}
                  </div>
                </div>
                );
              })
            )}
          </div>
          </>}
          {isCreateOrderModalOpen && hasPerm('orders_create_for_client') && (
            <AdminCreateOrderModal
              clients={clients}
              products={products}
              canManageInvoices={canManageFinance}
              canOfferDiscount
              initialDocumentChoice={createOrderInitialDocument}
              onClose={() => setIsCreateOrderModalOpen(false)}
              onOrderCreated={(order) => {
                // New staff-created orders start as "À confirmer". Clear any
                // existing search/financial filters so the saved order is visible
                // as soon as the confirmation dialog is closed.
                setSearchQuery('');
                setOrderStatusFilter('to_confirm');
                setFinancialFilter('all');
                onOrderCreated(order);
              }}
              onViewOrderPdf={onViewOrderPdf}
            />
          )}
          {discountModalOrder && (
            <OrderDiscountModal
              order={discountModalOrder}
              onClose={() => setDiscountModalOrder(null)}
              onSaved={() => onRefresh()}
            />
          )}
        </div>
      )}

      {activeTab === 'packs' && canManagePacks && (
        <div key="tab-packs" className="dashboard-tab-enter space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4">
            <div>
              <h2 className="font-black text-slate-900 text-sm">Packs médicaux & campagnes clients</h2>
              <p className="mt-1 text-xs text-slate-600">Gérez les packs du catalogue ou créez une annonce visible dans l’application client.</p>
            </div>
            {canManageCampaigns && (
              <button
                type="button"
                onClick={() => setIsAnnouncementModalOpen(true)}
                className="shrink-0 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400 flex items-center justify-center gap-2"
              >
                <Megaphone className="w-4 h-4" />
                Créer une campagne
              </button>
            )}
          </div>
          <AdminPacksModule
            packs={packs}
            products={products}
            currentUser={currentUser}
            onCreatePack={onCreatePack}
            onUpdatePack={onUpdatePack}
            onDeletePack={onDeletePack}
          />
        </div>
      )}

      {/* 5. TAB 3: CATALOG, STOCKS & VOLUME DISCOUNTS */}
      {activeTab === 'stock' && isGestionnaire && (
        <div key="tab-stock" className="dashboard-tab-enter space-y-5">
          {/* Volume Discount Configuration Panel */}
          {canManageSettings && <details className="rounded-2xl border border-slate-200 bg-white shadow-2xs">
            <summary className="cursor-pointer px-4 py-3 text-xs font-bold text-slate-700">Réductions sur volume · réglages avancés</summary>
            <form onSubmit={handleSaveVolumeDiscounts} className="space-y-4 border-t border-slate-100 p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-black text-slate-900 text-sm sm:text-base flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#0d44e8]" />
                  Configuration des Réductions sur Volume (5%, 10%, 15%...)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Définissez vous-même à partir de quelle quantité commandée la remise s’applique automatiquement côté client.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-800 bg-slate-100 px-3 py-1.5 rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  checked={discountSettings.enabled}
                  onChange={(e) => setDiscountSettings(prev => ({ ...prev, enabled: e.target.checked }))}
                  className="rounded text-[#0d44e8]"
                />
                <span>Activer les remises volume</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <span className="font-black text-[#0d44e8] uppercase text-[10px] block">Palier 1 (Clinique)</span>
                <div className="grid grid-cols-2 gap-2">
                  <label className="font-bold text-slate-700">
                    À partir de (qté)
                    <input
                      type="number"
                      min={1}
                      required
                      value={discountSettings.tier1Qty || ''}
                      onChange={(e) => setDiscountSettings(prev => ({ ...prev, tier1Qty: Number(e.target.value) }))}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-slate-900"
                    />
                  </label>
                  <label className="font-bold text-slate-700">
                    Réduction (%)
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={discountSettings.tier1Percent || ''}
                      onChange={(e) => setDiscountSettings(prev => ({ ...prev, tier1Percent: Math.max(0, Number(e.target.value)) }))}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-emerald-700"
                    />
                  </label>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <span className="font-black text-[#0d44e8] uppercase text-[10px] block">Palier 2 (Hôpital)</span>
                <div className="grid grid-cols-2 gap-2">
                  <label className="font-bold text-slate-700">
                    À partir de (qté)
                    <input
                      type="number"
                      min={2}
                      required
                      value={discountSettings.tier2Qty || ''}
                      onChange={(e) => setDiscountSettings(prev => ({ ...prev, tier2Qty: Number(e.target.value) }))}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-slate-900"
                    />
                  </label>
                  <label className="font-bold text-slate-700">
                    Réduction (%)
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={discountSettings.tier2Percent || ''}
                      onChange={(e) => setDiscountSettings(prev => ({ ...prev, tier2Percent: Math.max(0, Number(e.target.value)) }))}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-emerald-700"
                    />
                  </label>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <span className="font-black text-[#0d44e8] uppercase text-[10px] block">Palier 3 (Centrale)</span>
                <div className="grid grid-cols-2 gap-2">
                  <label className="font-bold text-slate-700">
                    À partir de (qté)
                    <input
                      type="number"
                      min={3}
                      required
                      value={discountSettings.tier3Qty || ''}
                      onChange={(e) => setDiscountSettings(prev => ({ ...prev, tier3Qty: Number(e.target.value) }))}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-slate-900"
                    />
                  </label>
                  <label className="font-bold text-slate-700">
                    Réduction (%)
                    <input
                      type="number"
                      min={0}
                      max={80}
                      value={discountSettings.tier3Percent || ''}
                      onChange={(e) => setDiscountSettings(prev => ({ ...prev, tier3Percent: Math.max(0, Number(e.target.value)) }))}
                      className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 font-bold text-emerald-700"
                    />
                  </label>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-slate-500">
                Aperçu client actuel :{' '}
                {discountSettings.enabled ? (
                  <strong className="text-slate-800">
                    -{discountSettings.tier1Percent}% dès {discountSettings.tier1Qty} u. · -{discountSettings.tier2Percent}% dès {discountSettings.tier2Qty} u. · -{discountSettings.tier3Percent}% dès {discountSettings.tier3Qty} u.
                  </strong>
                ) : (
                  <strong className="text-rose-700">Remises volume désactivées</strong>
                )}
              </p>
              <div className="flex items-center gap-2">
                {discountSavedMsg && (
                  <span className="text-xs font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-xl border border-emerald-200">
                    {discountSavedMsg}
                  </span>
                )}
                <button
                  type="submit"
                  disabled={savingDiscounts}
                  className="px-4 py-2 rounded-xl bg-[#0d44e8] hover:bg-[#0b3ac7] text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                >
                  {savingDiscounts ? 'Enregistrement…' : 'Enregistrer les paliers de remise'}
                </button>
              </div>
            </div>
            </form>
          </details>}

          {/* Products & Real-Time Stock Sync Table */}
          <div className="overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-2xs">
            <div className="space-y-4 border-b border-slate-100 p-4 sm:p-5">
              <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h3 className="font-black text-slate-900 text-sm sm:text-base">
                    Produits & stock · {displayedProducts.length} produit(s)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Une fiche par produit ; les conditionnements, références et quantités restent regroupés. Le stock zéro n’empêche pas le client d’envoyer sa demande : l’équipe confirme la disponibilité.
                  </p>
                  <p className="mt-1 text-[10px] font-semibold text-emerald-800">
                    Réception + ajoute les unités reçues au stock. Correction applique le solde compté et crée une trace.
                  </p>
                </div>
                {canManageCatalog && <button type="button" onClick={() => { setEditingProduct(null); setIsProductModalOpen(true); }} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700 focus-visible:ring-offset-2">
                  <Plus className="h-4 w-4" aria-hidden="true" /> Nouveau produit
                </button>}
              </div>
              <div className="flex min-w-0 flex-col gap-2.5 xl:flex-row xl:items-center">
                <div className="relative min-w-0 flex-1">
                  <Search aria-hidden="true" className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <label htmlFor="admin-product-search" className="sr-only">Rechercher un produit</label>
                  <input
                    id="admin-product-search"
                    type="text"
                    placeholder="Nom, référence ou marque…"
                    value={stockSearchQuery}
                    onChange={(e) => setStockSearchQuery(e.target.value)}
                    className="min-h-11 w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-10 pr-3 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-700/20"
                  />
                </div>
                <div className="flex min-w-0 flex-wrap gap-2 xl:shrink-0 xl:justify-end">
                  {canManageCatalog && canAdjustStock && <label className="inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-800 hover:bg-emerald-100">
                    <Upload className="h-3.5 w-3.5" /> Importer Excel / CSV
                    <input type="file" accept=".xlsx,.xls,.csv" className="hidden" onChange={handleExcelFileSelected} />
                  </label>}
                  {canExportStock && <button type="button" onClick={() => void handleProductExport('xlsx')} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50">
                    <FileSpreadsheet className="h-3.5 w-3.5" /> Exporter Excel
                  </button>}
                  {canExportStock && <button type="button" onClick={() => void handleProductExport('csv')} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50">
                    <Download className="h-3.5 w-3.5" /> Exporter CSV
                  </button>}
                </div>
              </div>
            </div>
            {excelImportFeedback && <p className="mx-4 mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800" role="status">{excelImportFeedback}</p>}

            <ProductStockWorkspace
              products={displayedProducts}
              canManageCatalog={canManageCatalog}
              canDeleteProduct={hasPerm('catalog_manage')}
              canAdjustStock={canAdjustStock}
              canManageStockAvailability={canManageStockAvailability}
              canReceiveStock={canReceiveStock}
              canViewStock={canViewStock}
              canViewStockCosts={canViewStockCosts}
              canManagePurchasePrice={canManagePurchasePrice}
              stockDrafts={stockDrafts}
              setStockDrafts={setStockDrafts}
              savingStockId={savingStockId}
              lastSavedStockId={lastSavedStockId}
              stockSaveError={stockSaveError}
              onSaveStock={(product, quantity, metadata) => { void handleInlineStockSave(product, quantity, metadata); }}
              onReceiveStock={(product) => { setReceivingStockOrder(null); setReceivingStockProduct(product); }}
              onToggleStock={onToggleProductStock}
              onEditProduct={(product) => { setEditingProduct(product); setIsProductModalOpen(true); }}
              onDeleteProduct={onDeleteProduct}
            />
          </div>
        </div>
      )}

      {activeTab === 'packing' && (canViewOrders || hasPerm('logistics_view')) && (
        <React.Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Ouverture de la file de colisage…</div>}>
          <OrderPackingModule
            orders={orders}
            canManage={hasPerm('orders_confirm') || hasPerm('logistics_manage')}
            canManageDelivery={hasPerm('logistics_manage')}
            onUpdateStatus={onUpdateStatus}
            onOpenDelivery={onOpenFinanceModal ? (order) => onOpenFinanceModal(order, 'partial') : undefined}
            onViewOrderPdf={onViewOrderPdf}
          />
        </React.Suspense>
      )}

      {/* 5B. TAB: STOCK LOTS & RESTOCK AVAILABILITY */}
      {activeTab === 'lots' && canViewStock && (
        <StockLotsModule
          products={products}
          orders={orders}
          onProductStockChanged={onProductSaved}
          onToggleProductStock={onToggleProductStock}
          actorName={currentUser.contactName || currentUser.facilityName}
          actorRole={role}
          canToggleStock={canManageStockAvailability}
          canExportStock={canExportStock}
          canViewStockCosts={canViewStockCosts}
          canManageBatches={canManageStockBatches}
        />
      )}
      {activeTab === 'movements' && canViewStock && (
        <StockLotsModule
          products={products}
          orders={orders}
          onProductStockChanged={onProductSaved}
          onToggleProductStock={onToggleProductStock}
          actorName={currentUser.contactName || currentUser.facilityName}
          actorRole={role}
          canToggleStock={canManageStockAvailability}
          canExportStock={canExportStock}
          canViewStockCosts={canViewStockCosts}
          canManageBatches={canManageStockBatches}
          initialSection="movements"
        />
      )}

      {/* 6. TAB 4: CLIENT PURCHASES STATS */}
      {activeTab === 'stats-achats' && hasPerm('stats_view') && (
        <ClientPurchasesStatsModule
          orders={orders}
          clients={clients}
          products={products}
          initialSelectedClientId={selectedHistoryClientId}
          onClearSelectedClient={() => setSelectedHistoryClientId(null)}
        />
      )}

      {activeTab === 'finance' && canViewFinance && (
        <React.Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Ouverture des finances…</div>}>
          <FinanceModule orders={orders} products={products} canManageExpenses={canManageExpenses} />
        </React.Suspense>
      )}

      {activeTab === 'receivables' && canManageReceivables && (
        <React.Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Ouverture du suivi des créances…</div>}>
          <ReceivablesModule
            orders={orders}
            clients={clients}
            canRecordPayments={canManagePayments}
            canRecordReminders={hasPerm('receivables_reminders_manage')}
            canViewPaymentHistory={hasPerm('receivables_view') || hasPerm('receivables_payments_manage') || hasPerm('payments_manage')}
            onOpenFinanceModal={onOpenFinanceModal}
          />
        </React.Suspense>
      )}

      {activeTab === 'invoices' && canViewInvoiceArchive && (
        <React.Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Ouverture du registre des factures…</div>}>
          <InvoiceArchiveModule
            orders={orders}
            onOpenFinanceModal={canOpenOrderFinanceModal && onOpenFinanceModal ? (order) => onOpenFinanceModal(order, 'invoices') : undefined}
          />
        </React.Suspense>
      )}

      {activeTab === 'messages' && hasPerm('messages_view') && (
        <React.Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Chargement des messages…</div>}>
          <StaffMessagesModule
            clients={clients}
            orders={orders}
            canSend={hasPerm('messages_send')}
            canReviewModification={hasPerm('orders_confirm')}
            canReviewCancellation={hasPerm('orders_cancel')}
            initialConversationId={focusedMessageConversationId}
            onOpenRelatedOrder={canViewOrders ? (reference) => {
              setSearchQuery(reference);
              selectAdminTab('orders');
            } : undefined}
            onOpenRelatedInvoices={onOpenFinanceModal ? (order) => onOpenFinanceModal(order, 'invoices') : undefined}
            onDecideChangeRequest={onDecideClientOrderChangeRequest}
          />
        </React.Suspense>
      )}

      {activeTab === 'quotes' && canViewQuotes && (
        <React.Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Chargement des devis…</div>}>
          <CommercialQuotesModule
            quotes={quotes}
            assignedClients={clients}
            products={products}
            currentCommercial={currentUser}
            onRefreshQuotes={onRefreshQuotes}
            initialProspect={quoteProspect}
            onInitialProspectConsumed={() => setQuoteProspect(null)}
          />
        </React.Suspense>
      )}

      {activeTab === 'prospecting' && canUseProspecting && (
        <React.Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Chargement de la prospection…</div>}>
          <ProspectingModule
            currentUser={currentUser}
            initialSelectedProspectId={initialProspectId}
            onInitialProspectConsumed={onInitialProspectConsumed}
            onCreateQuote={canViewQuotes ? (prospect) => {
              setQuoteProspect(prospect);
              selectAdminTab('quotes');
            } : undefined}
          />
        </React.Suspense>
      )}

      {/* 7. TAB 5: CLIENTS & CONTACTS */}
      {activeTab === 'clients' && canViewClients && (
        <div key="tab-clients" className="dashboard-tab-enter bg-white rounded-3xl border border-slate-200/90 shadow-2xs overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-base text-slate-900">
                Répertoire des clients
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Consultez les coordonnées, le volume d'affaires et l'historique complet des achats de chaque client.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex bg-slate-100 p-1 rounded-xl text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setClientsModuleView('directory')}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                    clientsModuleView === 'directory' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-3.5 h-3.5 text-[#0d44e8]" />
                  <span>Répertoire ({clients.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setClientsModuleView('purchase-history')}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                    clientsModuleView === 'purchase-history' ? 'bg-[#0d44e8] text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  <span>Historique des achats</span>
                </button>
              </div>
              {canManageCampaigns && <button
                type="button"
                onClick={() => setIsAnnouncementModalOpen(true)}
                className="py-2 px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white font-bold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Megaphone className="w-4 h-4" />
                <span>Informer tous les clients</span>
              </button>}
              {canViewClients && <button
                type="button"
                onClick={() => void handleClientDirectoryExport()}
                disabled={!clients.length}
                className="py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50"
              >
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <span>Exporter Excel</span>
              </button>}
              {canManageClients && <button
                type="button"
                onClick={() => { setIsClientDirectoryExcelOpen(true); setClientDirectoryFeedback(''); }}
                className="py-2 px-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-bold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Importer Excel</span>
              </button>}
              {canManageClients && <button
                type="button"
                onClick={() => { setEditingClientRecord(null); setIsClientRecordModalOpen(true); }}
                className="py-2 px-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs flex items-center gap-2 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>Ajouter un client</span>
              </button>}
            </div>
          </div>
          {clientDirectoryFeedback && <p role="status" className="border-b border-emerald-100 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-900">{clientDirectoryFeedback}</p>}
          {clientsModuleView === 'purchase-history' ? (
            <ClientPurchaseHistoryView
              clients={clients}
              orders={orders}
              selectedClientId={selectedHistoryClientId}
              onSelectClientId={setSelectedHistoryClientId}
              onBackToDirectory={() => setClientsModuleView('directory')}
              onViewOrderPdf={canViewOrderDocuments ? onViewOrderPdf : undefined}
              onOpenDeliveryModal={canViewDelivery ? onOpenDeliveryModal : undefined}
              onOpenFinanceModal={canManagePayments ? onOpenFinanceModal : undefined}
              onOpenMessageModal={hasPerm('messages_send') ? (client) => {
                setTargetMessageClient(client);
                setIsMessageModalOpen(true);
              } : undefined}
            />
          ) : (
          <>
          <div className="p-3.5 px-4 bg-slate-50/70 border-b border-slate-100 flex items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={clientDirectorySearch}
                onChange={(e) => setClientDirectorySearch(e.target.value)}
                placeholder="Rechercher un nom/type de structure, un contact ou un téléphone…"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-[#0d44e8]"
              />
            </div>
            <span className="text-[11px] text-slate-500 hidden sm:inline">Filtrez le répertoire client</span>
          </div>
          <div className="divide-y divide-slate-100">
            {clients.filter((client) => {
              const query = clientDirectorySearch.trim().toLowerCase();
              if (!query) return true;
              return [getFacilitySearchText(client), client.contactName, client.phone, client.secondaryPhone, client.deliveryAddress]
                .some((value) => String(value || '').toLowerCase().includes(query));
            }).map((c) => {
              const clientOrdersCount = typeof c.totalOrdersCount === 'number'
                ? c.totalOrdersCount
                : orders.filter(o => o.customer.phone === c.phone && o.status !== 'Annulée').length;
              const clientTotalSpent = typeof c.totalSpent === 'number'
                ? c.totalSpent
                : orders.filter(o => o.customer.phone === c.phone && o.status !== 'Annulée').reduce((sum, o) => sum + o.estimatedTotal, 0);
              const clientUnpaid = typeof c.unpaidAmount === 'number'
                ? c.unpaidAmount
                : orders.filter(o => o.customer.phone === c.phone && o.status !== 'Annulée').reduce((sum, o) => sum + getOrderRemainingBalance(o), 0);

              return (
                <div key={c.id} className="dashboard-row-interactive p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h4 className="font-bold text-slate-900 text-sm">{getFacilityDisplayName(c)}</h4>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[11px] tabular-nums">
                    {clientOrdersCount} commande{clientOrdersCount > 1 ? 's' : ''}
                      </span>
                      {canViewOrderFinance && <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200/80 font-extrabold text-[11px] tabular-nums">
                        {clientTotalSpent.toLocaleString('fr-FR')} FCFA
                      </span>}
                      {canViewOrderFinance && clientUnpaid > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-700 border border-amber-200/80 font-bold text-[11px] tabular-nums">
                          Reste à régler : {clientUnpaid.toLocaleString('fr-FR')} FCFA
                        </span>
                      )}
                      {canViewReceivables && Number(c.creditLimit) > 0 && (
                        <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/80 font-bold text-[11px] tabular-nums">
                          Plafond : {Number(c.creditLimit).toLocaleString('fr-FR')} FCFA
                        </span>
                      )}
                    </div>
                    <div className="text-slate-500 mt-1">
                      {c.contactName || 'Réception'} · Entreprise : <span className="font-mono">{c.companyPhone || c.phone || '—'}</span>
                      {c.loginPhone && <> · Connexion : <span className="font-mono">{c.loginPhone}</span></>}
                      {c.directorName && <> · Direction : {c.directorName}</>}
                      {c.secondaryPhone && <> · 2e tél. <span className="font-mono">{c.secondaryPhone}</span></>}
                      {c.deliveryAddress && <> · {c.deliveryAddress}</>}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {canManageClients && c.hasDirectoryRecord && <button
                      type="button"
                      onClick={() => {
                        setEditingClientRecord(c as ClientRecord & { linkedUserId?: string });
                        setIsClientRecordModalOpen(true);
                      }}
                      className="py-1.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>Modifier la fiche</span>
                    </button>}
                    {c.hasAccount && canManageClientCredit && (
                      <button
                        type="button"
                        onClick={() => openCreditTerms({ ...c, id: c.linkedUserId || c.id } as User)}
                        className="py-1.5 px-3 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>Conditions de paiement</span>
                      </button>
                    )}
                    {hasPerm('stats_view') && <button
                      type="button"
                      onClick={() => {
                        setSelectedHistoryClientId(c.id || c.phone);
                        setClientsModuleView('purchase-history');
                      }}
                      className="py-1.5 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
                    >
                      <FileText className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Historique des achats</span>
                    </button>}
                    {hasPerm('messages_send') && <button
                      type="button"
                      onClick={() => { setTargetMessageClient(c); setIsMessageModalOpen(true); }}
                      className="py-1.5 px-3 rounded-xl bg-[#0d44e8] hover:bg-[#0b3ac7] text-white font-bold flex items-center gap-1 cursor-pointer shadow-xs transition-colors"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>Message Direct</span>
                    </button>}
                  </div>
                </div>
              );
            })}
          </div>
          </>
          )}
        </div>
      )}

      {/* 7A. TAB: REAL-TIME COLLABORATOR LOGS (SUPER-ADMIN) */}
      {activeTab === 'logs' && canViewAudit && (
        <StaffLogsRealtimeModule canClearLogs={isSuperAdmin} />
      )}

      {/* 7B. TAB: AUDIT LOGS */}
      {activeTab === 'audit' && canViewAudit && (
        <AuditLogModule orders={orders} />
      )}

      {/* 7C. TAB: SYSTEM SETTINGS */}
      {activeTab === 'settings' && canManageSettings && (
        <SystemSettingsModule
          actorName={currentUser.contactName || currentUser.facilityName}
          actorRole={role}
        />
      )}

      {activeTab === 'staff' && isSuperAdmin && <StaffAccountsModule />}

      {/* 8. TAB 6: EXPORT & CLOUD BACKUP */}
      {activeTab === 'export-deploy' && isSuperAdmin && (
        <React.Suspense fallback={<div className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Chargement des outils d’export…</div>}>
          <DataExportModule orders={orders} products={products} packs={packs} clients={clients} notifications={notifications} />
        </React.Suspense>
      )}

      {/* MODALS */}
      {creditTermsClient && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm" role="presentation">
          <form onSubmit={handleSaveCreditTerms} className="w-full max-w-lg space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:p-6" role="dialog" aria-modal="true" aria-labelledby="credit-terms-title">
            <header className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-indigo-700">Compte client B2B</p>
                <h2 id="credit-terms-title" className="mt-1 text-lg font-black text-slate-900">Conditions de paiement</h2>
                <p className="mt-1 text-xs text-slate-500">{creditTermsClient.facilityName} · {creditTermsClient.phone}</p>
              </div>
              <button type="button" onClick={() => setCreditTermsClient(null)} className="rounded-xl p-2 text-slate-500 hover:bg-slate-100" aria-label="Fermer">
                <XCircle className="h-5 w-5" />
              </button>
            </header>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs font-bold text-slate-700">
                Plafond d’encours (FCFA)
                <input type="number" min={0} max={1_000_000_000} step={50000} required value={creditLimitDraft} onChange={(event) => setCreditLimitDraft(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-sm" />
              </label>
              <label className="text-xs font-bold text-slate-700">
                Minimum par commande à terme (FCFA)
                <input type="number" min={0} max={1_000_000_000} step={5000} required value={creditMinimumDraft} onChange={(event) => setCreditMinimumDraft(event.target.value)} className="mt-1.5 w-full rounded-xl border border-slate-300 px-3 py-2.5 font-mono text-sm" />
                <span className="mt-1 block text-[10px] font-medium text-slate-500">Le panier client indique le montant restant pour atteindre ce seuil.</span>
              </label>
              <label className="text-xs font-bold text-slate-700">
                Délai de règlement
                <select value={creditPaymentTermsDraft} onChange={(event) => setCreditPaymentTermsDraft(event.target.value as PaymentTerms)} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm">
                  <option value="comptant">Comptant</option>
                  <option value="15_jours">À 15 jours</option>
                  <option value="30_jours">À 30 jours</option>
                  <option value="60_jours">À 60 jours</option>
                  <option value="acompte_solde">Acompte puis solde (à suivre manuellement)</option>
                </select>
              </label>
              <label className="text-xs font-bold text-slate-700">
                Autorisation du compte
                <select value={creditAccountStatusDraft} onChange={(event) => setCreditAccountStatusDraft(event.target.value as ClientAccountStatus)} className="mt-1.5 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm">
                  <option value="actif">Actif</option>
                  <option value="en_attente">En attente</option>
                  <option value="suspendu">Suspendu</option>
                  <option value="bloque">Bloqué</option>
                </select>
              </label>
            </div>

            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
              Encours actuel : <strong>{Math.max(0, Number(creditTermsClient.outstandingBalance) || 0).toLocaleString('fr-FR')} FCFA</strong> · le serveur revérifie le plafond avant chaque commande à terme.
            </div>
            {creditTermsError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">{creditTermsError}</p>}

            <footer className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" onClick={() => setCreditTermsClient(null)} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-50">Annuler</button>
              <button type="submit" disabled={savingCreditTerms || (Number(creditLimitDraft) > 0 && Number(creditMinimumDraft) > Number(creditLimitDraft))} className="rounded-xl bg-indigo-700 px-4 py-2.5 text-xs font-bold text-white transition hover:bg-indigo-800 disabled:cursor-not-allowed disabled:opacity-50">
                {savingCreditTerms ? 'Enregistrement…' : 'Enregistrer les conditions'}
              </button>
            </footer>
          </form>
        </div>
      )}

      {excelImportPreview && (
        <CatalogExcelImportModal
          preview={excelImportPreview}
          onClose={() => setExcelImportPreview(null)}
          onSuccess={(_catalog, message) => {
            setExcelImportPreview(null);
            setExcelImportFeedback(message);
            onRefresh();
          }}
        />
      )}
      {isProductModalOpen && (
        <ProductFormModal
          isOpen={true}
          onClose={() => { setIsProductModalOpen(false); setEditingProduct(null); }}
          onSuccess={(prod: Product) => { onProductSaved(prod); setIsProductModalOpen(false); }}
          initialProduct={editingProduct || undefined}
          supplierOptions={products.map((product) => product.supplier).filter((supplier): supplier is string => Boolean(supplier?.trim()))}
          canManageStock={canAdjustStock}
          canManagePurchasePrice={canManagePurchasePrice}
        />
      )}
      {receivingStockProduct && (
        <StockReceiptModal
          product={receivingStockProduct}
          linkedOrder={receivingStockOrder || undefined}
          onClose={() => { setReceivingStockProduct(null); setReceivingStockOrder(null); }}
          canManagePurchasePrice={canManagePurchasePrice}
          onProductUpdated={(updatedProduct, updatedOrder) => {
            onProductSaved(updatedProduct);
            setReceivingStockProduct(updatedProduct);
            if (updatedOrder) onRefresh();
          }}
        />
      )}

      {isMessageModalOpen && targetMessageClient && (
        <DirectMessagingModal
          isOpen={true}
          onClose={() => { setIsMessageModalOpen(false); setTargetMessageClient(null); }}
          targetClient={targetMessageClient}
          onSuccess={() => { setIsMessageModalOpen(false); setTargetMessageClient(null); }}
        />
      )}

      {isAnnouncementModalOpen && (
        <ClientAnnouncementModal
          isOpen={true}
          onClose={() => setIsAnnouncementModalOpen(false)}
        />
      )}

      {isClientRecordModalOpen && canManageClients && (
        <AdminClientRecordModal
          record={editingClientRecord}
          clients={clients}
          canAssignCommercial={isSuperAdmin}
          onClose={() => { setIsClientRecordModalOpen(false); setEditingClientRecord(null); }}
          onSaved={() => { setIsClientRecordModalOpen(false); setEditingClientRecord(null); onRefresh(); }}
        />
      )}

      {isClientDirectoryExcelOpen && canManageClients && (
        <ClientDirectoryExcelModal
          clients={clients}
          onClose={() => setIsClientDirectoryExcelOpen(false)}
          onImported={(message) => {
            setClientDirectoryFeedback(message);
            setIsClientDirectoryExcelOpen(false);
            onRefresh();
          }}
        />
      )}

      {mobilePaymentReview && (
        <MobilePaymentReviewModal
          order={mobilePaymentReview.order}
          approved={mobilePaymentReview.approved}
          onClose={() => setMobilePaymentReview(null)}
          onSubmit={(decision) => onVerifyMobilePayment(mobilePaymentReview.order.id, decision)}
        />
      )}

      {/* CANCEL ORDER MODAL */}
      {cancelModalOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl p-5 max-w-sm w-full space-y-3 shadow-xl">
            <h4 className="font-bold text-slate-900 text-sm">
              Annuler la commande {cancelModalOrder.reference}
            </h4>
            <textarea
              placeholder="Motif de l'annulation (ex: Rupture imprévue, demande client...)"
              value={cancellationReason}
              onChange={(e) => {
                setCancellationReason(e.target.value);
                setCancelOrderError(null);
              }}
              disabled={isCancellingOrder}
              className="w-full p-2.5 rounded-xl border border-slate-300 text-xs h-24 focus:ring-2 focus:ring-rose-500 disabled:bg-slate-50"
            />
            {cancelOrderError && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                {cancelOrderError}
              </p>
            )}
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setCancelModalOrder(null)}
                disabled={isCancellingOrder}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-slate-600 font-semibold cursor-pointer disabled:opacity-50"
              >
                Retour
              </button>
              <button
                type="button"
                onClick={handleConfirmCancel}
                disabled={!cancellationReason.trim() || isCancellingOrder}
                className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold disabled:opacity-50 cursor-pointer"
              >
                {isCancellingOrder ? 'Annulation…' : 'Confirmer l’annulation'}
              </button>
            </div>
          </div>
        </div>
      )}

      </main>
      </div>
    </div>
  );
};
