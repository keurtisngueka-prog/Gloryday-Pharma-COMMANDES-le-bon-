import React, { useState, useEffect, useMemo, useRef } from 'react';
import './clientTheme.css';
import { 
  Search, 
  X, 
  Sparkles, 
  ShoppingBag, 
  Check, 
  ArrowUpDown,
  AlertCircle,
  Filter,
  CheckCircle2,
  FileText,
  Stethoscope
} from 'lucide-react';
import { 
  Product, 
  ProductVariant, 
  Pack, 
  CartItem, 
  CustomerInfo, 
  Order, 
  OrderDraft,
  User, 
  StaffPermission,
  AppNotification, 
  AdminStats, 
  OrderStatus,
  CommercialQuote,
  AppRole,
  DeliveryStage,
  CourierInfo,
  DeliveryProof,
  ClientOrderChangeRequest,
  MobilePaymentVerificationDecision,
  StockAdjustmentMetadata
} from './types';
import { api } from './api';
import { matchesProductSearch, scoreProductSearch } from './utils/search';
import { createPushSubscription, getExistingPushSubscription, getPushSupportStatus } from './utils/pushNotifications';
import type { PushNotificationStatus } from './utils/pushNotifications';
import { generateOrderPdf } from './utils/pdfGenerator';
import { getAppSoundsEnabled, playAppSound, setAppSoundsEnabled, unlockAppSounds } from './utils/appSound';
import { getStoredDrafts, replaceStoredDrafts, deleteDraft } from './utils/draftsStorage';
import { CATEGORIES, CONSUMABLE_SUBCATEGORIES, MEDICAL_SPECIALTIES } from './data/initialProducts';
import { getProductSpecialty } from './utils/specialties';
import { setActiveVolumeDiscountSettings } from './utils/volumeDiscount';
import { getEffectiveProductPrice, isProductPromoted } from './utils/productPromotions';
import { userHasPermission } from './permissions';

const PUBLIC_CATALOG_CACHE_KEY = 'gloryday_public_catalog_cache_v1';
const PUBLIC_PACKS_CACHE_KEY = 'gloryday_public_packs_cache_v1';

function safePublicCatalog(products: Product[]): Product[] {
  return products.map(product => {
    const cachedProduct: Product = {
      ...product,
      status: 'disponible',
      variants: product.variants.map(variant => ({ ...variant }))
    };
    delete cachedProduct.supplier;
    delete cachedProduct.imageSourceUrl;
    delete cachedProduct.stockCountStatus;
    delete cachedProduct.inventoryStockEntries;
    delete cachedProduct.stockQuantity;
    delete cachedProduct.quantityAvailable;
    delete cachedProduct.alertThreshold;
    delete cachedProduct.lowStockAlertThreshold;
    delete cachedProduct.purchasePrice;
    delete cachedProduct.purchasePriceVerified;
    delete cachedProduct.hasPhysicalStock;
    delete cachedProduct.availabilityToConfirm;
    cachedProduct.variants.forEach(variant => {
      delete variant.inventoryProductName;
      delete variant.inventoryProductReference;
      delete variant.availabilityToConfirm;
    });
    return cachedProduct;
  });
}

function readCachedPublicCatalog(): Product[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(PUBLIC_CATALOG_CACHE_KEY) || 'null');
    return Array.isArray(parsed) ? parsed as Product[] : [];
  } catch {
    return [];
  }
}

function writeCachedPublicCatalog(products: Product[]): void {
  try {
    const safeCatalog = safePublicCatalog(products);
    const serialized = JSON.stringify(safeCatalog);
    // Keep below the common browser storage quota; the live API remains the source of truth.
    if (serialized.length <= 3_500_000) localStorage.setItem(PUBLIC_CATALOG_CACHE_KEY, serialized);
  } catch {
    // A blocked or full browser cache must never prevent normal catalogue use.
  }
}

function readCachedPacks(): Pack[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(PUBLIC_PACKS_CACHE_KEY) || 'null');
    return Array.isArray(parsed) ? parsed as Pack[] : [];
  } catch {
    return [];
  }
}

function writeCachedPacks(packs: Pack[]): void {
  try {
    const serialized = JSON.stringify(packs);
    if (serialized.length <= 1_000_000) localStorage.setItem(PUBLIC_PACKS_CACHE_KEY, serialized);
  } catch {
    // Cached packs are only a resilience aid; storage failures are harmless.
  }
}

// Components
import { Navbar } from './components/Navbar';
import { MobileBottomNav } from './components/MobileBottomNav';
import type { AdminMobileTabOption } from './components/MobileBottomNav';
import { AppSidebar } from './components/AppSidebar';
import { ProductCard } from './components/ProductCard';
import { PWAInstallBanner, OfflineIndicator } from './components/PWAInstallBanner';
import { RestrictedAccessView } from './components/RestrictedAccessView';
import { HelpCenterModal } from './components/HelpCenterModal';

const AuthModal = React.lazy(() => import('./components/AuthModal').then(module => ({ default: module.AuthModal })));
const DeliveryTrackingModal = React.lazy(() => import('./components/DeliveryTrackingModal').then(module => ({ default: module.DeliveryTrackingModal })));
const OrderFinanceModal = React.lazy(() => import('./components/OrderFinanceModal').then(module => ({ default: module.OrderFinanceModal })));
const OrderPreviewModal = React.lazy(() => import('./components/OrderPreviewModal').then(module => ({ default: module.OrderPreviewModal })));
const OrderConfirmationView = React.lazy(() => import('./components/OrderConfirmationView').then(module => ({ default: module.OrderConfirmationView })));
const OrderPdfDocumentModal = React.lazy(() => import('./components/OrderPdfDocumentModal').then(module => ({ default: module.OrderPdfDocumentModal })));
const NotificationModal = React.lazy(() => import('./components/NotificationModal').then(module => ({ default: module.NotificationModal })));
const ProductFormModal = React.lazy(() => import('./components/ProductFormModal').then(module => ({ default: module.ProductFormModal })));
const DraftsManagerModal = React.lazy(() => import('./components/DraftsManagerModal').then(module => ({ default: module.DraftsManagerModal })));

const PacksSection = React.lazy(() => import('./components/PacksSection').then(module => ({ default: module.PacksSection })));
const CartView = React.lazy(() => import('./components/CartView').then(module => ({ default: module.CartView })));
const BulkOrderView = React.lazy(() => import('./components/BulkOrderView').then(module => ({ default: module.BulkOrderView })));
const ClientDashboard = React.lazy(() => import('./components/ClientDashboard').then(module => ({ default: module.ClientDashboard })));
const AdminDashboard = React.lazy(() => import('./components/AdminDashboard').then(module => ({ default: module.AdminDashboard })));

function warmFirstCatalogImages(products: Product[]): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  const imageUrls = [...new Set(products.slice(0, 6).map(product => product.thumbnailUrl || product.image).filter((url): url is string => Boolean(url)))];
  if (imageUrls.length === 0) return Promise.resolve();

  return new Promise(resolve => {
    let settled = 0;
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      window.clearTimeout(timeoutId);
      resolve();
    };
    const timeoutId = window.setTimeout(finish, 500);

    for (const url of imageUrls) {
      const image = new Image();
      const onSettled = () => {
        settled += 1;
        if (settled >= imageUrls.length) finish();
      };
      image.onload = onSettled;
      image.onerror = onSettled;
      image.src = url;
      if (image.complete) onSettled();
    }
  });
}

export type AppTab = 
  | 'catalog' 
  | 'bulk-order'
  | 'packs' 
  | 'cart' 
  | 'dashboard' 
  | 'admin' 
  | 'commercial-quotes' 
  | 'clients-list' 
  | 'admin-catalog' 
  | 'admin-orders'
  | 'admin-packing'
  | 'admin-staff'
  | 'admin-deploy'
  | 'admin-messages'
  | 'admin-packs'
  | 'admin-lots'
  | 'admin-movements'
  | 'admin-clients'
  | 'admin-stats-achats'
  | 'admin-sales-evolution'
  | 'admin-commercial-performance'
  | 'admin-receivables'
  | 'admin-invoices'
  | 'admin-finance'
  | 'admin-logs'
  | 'admin-audit'
  | 'admin-settings';

const ADMIN_SUBTAB_ROUTES = {
  kpi: 'admin',
  orders: 'admin-orders',
  quotes: 'commercial-quotes',
  prospecting: 'clients-list',
  messages: 'admin-messages',
  stock: 'admin-catalog',
  packing: 'admin-packing',
  packs: 'admin-packs',
  lots: 'admin-lots',
  movements: 'admin-movements',
  clients: 'admin-clients',
  'stats-achats': 'admin-stats-achats',
  'sales-evolution': 'admin-sales-evolution',
  'commercial-performance': 'admin-commercial-performance',
  receivables: 'admin-receivables',
  invoices: 'admin-invoices',
  finance: 'admin-finance',
  logs: 'admin-logs',
  audit: 'admin-audit',
  settings: 'admin-settings',
  staff: 'admin-staff',
  'export-deploy': 'admin-deploy',
} as const;

const ADMIN_ROUTE_SUBTABS = Object.fromEntries(
  Object.entries(ADMIN_SUBTAB_ROUTES).map(([subtab, route]) => [route, subtab]),
) as Partial<Record<AppTab, keyof typeof ADMIN_SUBTAB_ROUTES>>;

export const ADMIN_TABS: AppTab[] = Object.values(ADMIN_SUBTAB_ROUTES) as AppTab[];

const canReadStaffOrders = (user: User) => user.role === 'client' || [
  'orders_view', 'orders_confirm', 'orders_cancel', 'orders_status_manage', 'orders_finance_view', 'orders_finance_manage',
  'orders_create_for_client', 'orders_invoice_correct', 'payments_manage', 'logistics_view', 'logistics_manage', 'receivables_view',
  'receivables_payments_manage', 'receivables_reminders_manage', 'finance_view',
].some(permission => userHasPermission(user, permission as StaffPermission));

const canReadStaffClients = (user: User) => ['clients_view', 'clients_manage', 'clients_credit_manage']
  .some(permission => userHasPermission(user, permission as StaffPermission));

const getStaffLandingTab = (user: User): AppTab => {
  if (user.role === 'Super-Admin') return 'admin';
  if (user.role === 'client') return 'dashboard';
  if (['catalog_view', 'catalog_manage', 'packs_manage', 'stock_view', 'stock_receive', 'stock_adjust', 'stock_availability_manage', 'stock_costs_view', 'stock_costs_manage']
    .some(permission => userHasPermission(user, permission as StaffPermission))) return 'admin-catalog';
  if (userHasPermission(user, 'quotes_view') || userHasPermission(user, 'quotes_manage')) return 'commercial-quotes';
  if (userHasPermission(user, 'campaigns_manage')) return 'admin';
  if (['stats_view', 'finance_view', 'expenses_manage', 'settings_manage', 'audit_view', 'receivables_view']
    .some(permission => userHasPermission(user, permission as StaffPermission))) return 'admin';
  if (canReadStaffClients(user)) return 'clients-list';
  if (canReadStaffOrders(user)) return 'admin-orders';
  return 'catalog';
};

const getStaffMobileTabs = (user: User): AdminMobileTabOption[] => {
  const has = (permission: StaffPermission) => user.role === 'Super-Admin' || userHasPermission(user, permission);
  const canUseCatalog = ['catalog_view', 'catalog_manage', 'stock_view', 'stock_receive', 'stock_adjust', 'stock_availability_manage', 'stock_costs_view', 'stock_costs_manage']
    .some(permission => has(permission as StaffPermission));
  const canViewClients = canReadStaffClients(user);
  const candidates: Array<AdminMobileTabOption & { available: boolean }> = [
    { route: 'admin', label: 'Accueil', icon: 'home', available: has('stats_view') || has('campaigns_manage') },
    { route: 'admin-orders', label: 'Commandes', icon: 'orders', available: canReadStaffOrders(user) },
    { route: 'admin-messages', label: 'Messages', icon: 'messages', available: has('messages_view') },
    { route: 'admin-catalog', label: 'Produits', icon: 'products', available: canUseCatalog },
  ];
  // The bottom bar is deliberately limited to the four destinations shown in
  // the approved team layout. Less frequent tools stay in the top menu.
  return candidates
    .filter(({ available: isAvailable }) => isAvailable)
    .map(({ available: _available, ...tab }) => tab);
};

const getTabFromHash = (): AppTab => {
  if (typeof window === 'undefined') return 'catalog';
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  const validTabs: AppTab[] = [
    'catalog', 
    'bulk-order', 
    'packs', 
    'cart', 
    'dashboard', 
    'admin', 
    'commercial-quotes', 
    'clients-list', 
    'admin-catalog', 
    'admin-orders', 
    'admin-staff',
  'admin-deploy',
  'admin-messages'
  ];
  if (validTabs.includes(raw as AppTab) || ADMIN_TABS.includes(raw as AppTab)) {
    return raw as AppTab;
  }
  return 'catalog';
};

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>(() => getTabFromHash());
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [isHelpCenterOpen, setIsHelpCenterOpen] = useState(false);

  // Core Data
  const [products, setProducts] = useState<Product[]>(() => readCachedPublicCatalog());
  const [isCatalogLoading, setIsCatalogLoading] = useState(true);
  const [catalogLoadError, setCatalogLoadError] = useState<string | null>(null);
  const [packs, setPacks] = useState<Pack[]>(() => readCachedPacks());
  const [orders, setOrders] = useState<Order[]>([]);
  const [clients, setClients] = useState<any[]>([]);
  const [quotes, setQuotes] = useState<CommercialQuote[]>([]);
  const [adminStats, setAdminStats] = useState<AdminStats | null>(null);
  const [focusedProspectId, setFocusedProspectId] = useState<string | null>(null);

  // Current User
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const authGeneration = useRef(0);
  const [isClientProfileModalOpen, setIsClientProfileModalOpen] = useState(false);
  const [clientProfileInitialSection, setClientProfileInitialSection] = useState<'overview' | 'facility' | 'contacts' | 'address' | 'security'>('overview');
  const [clientNotificationTarget, setClientNotificationTarget] = useState<{ sequence: number; orderKey?: string; view: 'messages' | 'orders' | 'payments' | 'invoices'; openConversation?: boolean } | null>(null);
  const clientNotificationSequence = useRef(0);
  const [clientHomeRequestVersion, setClientHomeRequestVersion] = useState(0);
  const [areAppSoundsEnabled, setAreAppSoundsEnabled] = useState(() => getAppSoundsEnabled());
  const [isDarkTheme, setIsDarkTheme] = useState(() => {
    try { return localStorage.getItem('gloryday_theme_preference') === 'dark'; }
    catch { return false; }
  });
  const [isBrandIntroVisible, setIsBrandIntroVisible] = useState(() => {
    try { return !sessionStorage.getItem('gloryday_brand_intro_seen'); }
    catch { return false; }
  });
  const brandIntroStartedAt = useRef<number | null>(null);

  useEffect(() => {
    document.documentElement.dataset.glorydayTheme = isDarkTheme ? 'dark' : 'light';
    try { localStorage.setItem('gloryday_theme_preference', isDarkTheme ? 'dark' : 'light'); }
    catch { /* Theme remains available for this session if storage is blocked. */ }
  }, [isDarkTheme]);

  useEffect(() => {
    if (products.length > 0) writeCachedPublicCatalog(products);
  }, [products]);

  useEffect(() => {
    if (packs.length > 0) writeCachedPacks(packs);
  }, [packs]);

  useEffect(() => {
    const unlock = () => {
      unlockAppSounds();
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  useEffect(() => {
    if (!isBrandIntroVisible) return;
    const startedAt = brandIntroStartedAt.current ?? Date.now();
    brandIntroStartedAt.current = startedAt;
    try { sessionStorage.setItem('gloryday_brand_intro_seen', '1'); }
    catch { /* The intro remains brief even when session storage is unavailable. */ }
    const elapsed = Date.now() - startedAt;
    const minimumIntroMs = 4200;
    const maximumIntroMs = 5000;
    const waitMs = isCatalogLoading
      ? Math.max(0, maximumIntroMs - elapsed)
      : Math.max(0, minimumIntroMs - elapsed);
    const timeoutId = window.setTimeout(() => setIsBrandIntroVisible(false), waitMs);
    return () => window.clearTimeout(timeoutId);
  }, [isBrandIntroVisible, isCatalogLoading]);

  // Global Product Creation Modal State
  const [isGlobalProductModalOpen, setIsGlobalProductModalOpen] = useState(false);

  // Cart Storage Partitioning Helpers (Strict Account Isolation)
  const getCartStorageKey = (user: User | null): string => {
    if (user) {
      const key = (user.phone || user.id || 'user').replace(/[\s\-\.\(\)]/g, '');
      return `gloryday_cart_user_${key}`;
    }
    return 'gloryday_cart_guest';
  };

  const loadCartForUser = (user: User | null): CartItem[] => {
    try {
      const key = getCartStorageKey(user);
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  };

  // Cart State (Strictly isolated per user / guest session)
  const [cartItems, setCartItems] = useState<CartItem[]>(() => {
    return loadCartForUser(currentUser);
  });
  const [clientWorkspaceReadyUserId, setClientWorkspaceReadyUserId] = useState<string | null>(null);
  const [workspaceSyncStatus, setWorkspaceSyncStatus] = useState<'loading' | 'syncing' | 'synced' | 'local'>('local');
  const [draftsRevision, setDraftsRevision] = useState(0);
  const workspaceSyncQueueRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    try {
      const key = getCartStorageKey(currentUser);
      localStorage.setItem(key, JSON.stringify(cartItems));
    } catch (e) {
      console.error('Error saving cart', e);
    }
  }, [cartItems, currentUser]);

  // URL Hash synchronization & Route Guard listener
  useEffect(() => {
    const handleHashChange = () => {
      const tabFromHash = getTabFromHash();
      setActiveTab(tabFromHash);
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    try {
      const currentHash = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
      const targetHash = activeTab === 'catalog' ? '' : activeTab;
      if (currentHash !== targetHash) {
        if (targetHash) {
          window.location.hash = targetHash;
        } else if (window.location.hash) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
      }
    } catch {
      // Safe fallback
    }
  }, [activeTab]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeTab]);

  // Modals & Flows
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<'guest_choice' | 'login' | 'register' | 'admin' | 'google_complete'>('login');
  const [isPreviewModalOpen, setIsPreviewModalOpen] = useState(false);
  const [isDraftsModalOpen, setIsDraftsModalOpen] = useState(false);
  const [draftsCount, setDraftsCount] = useState<number>(() => {
    return getStoredDrafts(currentUser?.phone).length;
  });
  const [initialDraftCustomerInfo, setInitialDraftCustomerInfo] = useState<Partial<CustomerInfo> | undefined>(undefined);
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState(false);
  const [confirmedOrder, setConfirmedOrder] = useState<Order | null>(null);
  const [confirmedPdfDataUrl, setConfirmedPdfDataUrl] = useState<string | undefined>(undefined);
  const [confirmedPdfFailed, setConfirmedPdfFailed] = useState(false);
  const [isPreparingConfirmedPdf, setIsPreparingConfirmedPdf] = useState(false);
  const [activeDeliveryOrder, setActiveDeliveryOrder] = useState<Order | null>(null);
  const [isDeliveryModalOpen, setIsDeliveryModalOpen] = useState(false);
  const [activeFinanceOrder, setActiveFinanceOrder] = useState<Order | null>(null);
  const [activeFinanceInitialTab, setActiveFinanceInitialTab] = useState<'installments' | 'invoices' | 'delivery' | 'partial' | undefined>();
  const [pendingCustomerInfo, setPendingCustomerInfo] = useState<CustomerInfo | null>(null);
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
  const orderSubmissionInFlightRef = useRef(false);
  const orderSubmissionKeyRef = useRef<{ fingerprint: string; key: string } | null>(null);
  const [previewPdfOrder, setPreviewPdfOrder] = useState<{ order: Order; dataUrl?: string } | null>(null);
  const [toastBanner, setToastBanner] = useState<{ message: string; type: 'error' | 'success' | 'info' } | null>(null);

  const showToast = (message: string, type: 'error' | 'success' | 'info' = 'info') => {
    setToastBanner({ message, type });
    setTimeout(() => {
      setToastBanner(current => (current?.message === message ? null : current));
    }, 4500);
  };

  const getOrderSubmissionKey = async (items: CartItem[]): Promise<string> => {
    const fingerprintSource = JSON.stringify({
      userId: currentUser?.id,
      items: items.map(({ productId, variant, quantity, isQuote }) => ({ productId, variant, quantity, isQuote }))
    });
    let fingerprint: string;
    try {
      const digest = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprintSource));
      fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    } catch {
      let hash = 2166136261;
      for (let index = 0; index < fingerprintSource.length; index += 1) {
        hash = Math.imul(hash ^ fingerprintSource.charCodeAt(index), 16777619);
      }
      fingerprint = (hash >>> 0).toString(36);
    }

    const activeSubmission = orderSubmissionKeyRef.current;
    if (activeSubmission?.fingerprint === fingerprint) return activeSubmission.key;

    const storageKey = `gloryday_order_submission_${currentUser?.id || 'guest'}`;
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || 'null') as { fingerprint?: unknown; key?: unknown } | null;
      if (saved?.fingerprint === fingerprint && typeof saved.key === 'string' && /^[A-Za-z0-9_-]{8,128}$/.test(saved.key)) {
        orderSubmissionKeyRef.current = { fingerprint, key: saved.key };
        return saved.key;
      }
    } catch {
      // Session storage may be unavailable in private browsing.
    }

    const key = `order-${Date.now()}-${Math.random().toString(36).slice(2, 14)}`;
    orderSubmissionKeyRef.current = { fingerprint, key };
    try {
      sessionStorage.setItem(storageKey, JSON.stringify({ fingerprint, key }));
    } catch {
      // Keep the in-memory protection if session storage is unavailable.
    }
    return key;
  };

  const clearOrderSubmissionKey = (clearInMemory = true) => {
    try {
      sessionStorage.removeItem(`gloryday_order_submission_${currentUser?.id || 'guest'}`);
    } catch {
      // Session storage may be unavailable in private browsing.
    }
    if (clearInMemory) orderSubmissionKeyRef.current = null;
  };

  // Sync drafts count on mount, user change, or storage / custom events
  useEffect(() => {
    const updateCount = () => {
      setDraftsCount(getStoredDrafts(currentUser?.phone).length);
      setDraftsRevision(revision => revision + 1);
    };
    updateCount();
    window.addEventListener('storage', updateCount);
    window.addEventListener('gloryday_drafts_updated', updateCount);
    return () => {
      window.removeEventListener('storage', updateCount);
      window.removeEventListener('gloryday_drafts_updated', updateCount);
    };
  }, [currentUser]);

  // Load the signed-in client's cloud workspace, while preserving changes made
  // locally during the request and keeping the local cache available offline.
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'client') {
      setClientWorkspaceReadyUserId(null);
      setWorkspaceSyncStatus('local');
      return;
    }

    let cancelled = false;
    const user = currentUser;
    const localCartAtStart = loadCartForUser(user);
    const localDraftsAtStart = getStoredDrafts(user.phone);
    setClientWorkspaceReadyUserId(null);
    setWorkspaceSyncStatus('loading');

    void api.getClientWorkspace().then(remote => {
      if (cancelled) return;
      const latestLocalCart = loadCartForUser(user);
      const localCartChangedDuringLoad = JSON.stringify(latestLocalCart) !== JSON.stringify(localCartAtStart);
      const cartToRestore = localCartChangedDuringLoad
        ? latestLocalCart
        : (Array.isArray(remote.cartItems) && remote.cartItems.length > 0 ? remote.cartItems : latestLocalCart);

      const latestLocalDrafts = getStoredDrafts(user.phone);
      const localDraftsChangedDuringLoad = JSON.stringify(latestLocalDrafts) !== JSON.stringify(localDraftsAtStart);
      const localDrafts = localDraftsChangedDuringLoad ? latestLocalDrafts : localDraftsAtStart;
      const draftsById = new Map<string, OrderDraft>();
      for (const draft of [...(Array.isArray(remote.drafts) ? remote.drafts : []), ...localDrafts]) {
        const previous = draftsById.get(draft.id);
        if (!previous || Date.parse(draft.updatedAt) >= Date.parse(previous.updatedAt)) {
          draftsById.set(draft.id, draft);
        }
      }
      const draftsToRestore = [...draftsById.values()]
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
        .slice(0, 50);

      setCartItems(cartToRestore);
      replaceStoredDrafts(draftsToRestore, user.phone);
      setDraftsCount(draftsToRestore.length);
      setClientWorkspaceReadyUserId(user.id);
      setWorkspaceSyncStatus('synced');
    }).catch(error => {
      console.warn('Synchronisation de l’espace client indisponible ; le cache local reste actif.', error);
      if (!cancelled) {
        setClientWorkspaceReadyUserId(user.id);
        setWorkspaceSyncStatus('local');
      }
    });

    return () => { cancelled = true; };
  }, [currentUser?.id, currentUser?.phone, currentUser?.role]);

  // Debounced snapshots avoid a network request for every keystroke or tap.
  // Writes are serialized so an older request cannot finish after a newer one.
  useEffect(() => {
    if (!currentUser || currentUser.role !== 'client' || clientWorkspaceReadyUserId !== currentUser.id) return;
    const user = currentUser;
    setWorkspaceSyncStatus('syncing');
    const timer = window.setTimeout(() => {
      const drafts = getStoredDrafts(user.phone);
      workspaceSyncQueueRef.current = workspaceSyncQueueRef.current
        .catch(() => undefined)
        .then(() => api.saveClientWorkspace(cartItems, drafts))
        .then(() => {
          if (currentUser?.id === user.id) setWorkspaceSyncStatus('synced');
        })
        .catch(error => {
          console.warn('Enregistrement cloud du panier et des brouillons impossible.', error);
          if (currentUser?.id === user.id) setWorkspaceSyncStatus('local');
        });
    }, 800);
    return () => window.clearTimeout(timer);
  }, [cartItems, draftsRevision, currentUser?.id, currentUser?.phone, currentUser?.role, clientWorkspaceReadyUserId]);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSpecialty, setSelectedSpecialty] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('Tous les articles');
  const [selectedSubcategory, setSelectedSubcategory] = useState<string>('Toutes les sous-catégories');
  const [onlySelected, setOnlySelected] = useState(false);
  const [onlyPromotions, setOnlyPromotions] = useState(false);
  const [sortBy, setSortBy] = useState<'default' | 'price-asc' | 'price-desc' | 'name-asc'>('default');
  const [priceRange, setPriceRange] = useState<'all' | 'promotions' | 'under10k' | '10k-50k' | 'over50k' | 'quote'>('all');
  const [inspectedProduct, setInspectedProduct] = useState<Product | null>(null);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notificationToast, setNotificationToast] = useState<AppNotification | null>(null);
  const [pushStatus, setPushStatus] = useState<PushNotificationStatus>('unconfigured');
  const [pushError, setPushError] = useState<string | null>(null);
  const lastEventTimestamp = useRef<number>(0);
  const notificationCursorInitialized = useRef(false);
  const observedNotificationIds = useRef(new Set<string>());
  const notificationPollInFlight = useRef(false);

  useEffect(() => {
    let cancelled = false;
    if (!currentUser) {
      setPushStatus('signed-out');
      setPushError(null);
      return () => { cancelled = true; };
    }

    const capability = getPushSupportStatus();
    if (capability !== 'available') {
      setPushStatus(capability);
      setPushError(null);
      return () => { cancelled = true; };
    }

    setPushStatus('loading');
    void getExistingPushSubscription().then(async subscription => {
      if (subscription) {
        await api.registerPushSubscription({
          endpoint: subscription.endpoint,
          expirationTime: subscription.expirationTime,
          keys: {
            p256dh: subscription.toJSON().keys?.p256dh || '',
            auth: subscription.toJSON().keys?.auth || ''
          }
        });
      }
      if (!cancelled) setPushStatus(subscription ? 'enabled' : capability);
    }).catch(error => {
      if (cancelled) return;
      setPushStatus('error');
      setPushError(error instanceof Error ? error.message : 'Impossible de vérifier cet abonnement push.');
    });
    return () => { cancelled = true; };
  }, [currentUser?.id]);

  // Initial Data Load
  const refreshProductCatalog = async (expectedGeneration = authGeneration.current) => {
    setIsCatalogLoading(true);
    setCatalogLoadError(null);
    try {
      const catalog = await api.getProducts();
      if (expectedGeneration !== authGeneration.current) return;
      setProducts(catalog);
      writeCachedPublicCatalog(catalog);
      // Product cards render behind the intro as soon as the list arrives.
      // Warm only the first visible thumbnails and cap the wait so a slow image
      // host cannot hold the customer on the brand screen.
      if (isBrandIntroVisible) await warmFirstCatalogImages(catalog);
    } catch (error) {
      if (expectedGeneration !== authGeneration.current) return;
      console.error('Chargement du catalogue impossible', error);
      setCatalogLoadError('Le catalogue ne peut pas être chargé pour le moment. Vérifiez votre connexion puis réessayez.');
    } finally {
      if (expectedGeneration === authGeneration.current) setIsCatalogLoading(false);
    }
  };

  const loadInitialData = async () => {
    const generation = authGeneration.current;
    // Load the public catalogue independently so a slow session, pack, or
    // discount request cannot leave the customer looking at an empty catalogue.
    void refreshProductCatalog(generation);

    const [packsResult, authResult, discountResult] = await Promise.allSettled([
      api.getPacks(),
      api.getCurrentUser(),
      api.getVolumeDiscountSettings()
    ]);
    if (generation !== authGeneration.current) return;

    // A failure in packs, auth, or settings must never prevent the catalogue
    // from rendering. Keep each initial request independent.
    if (packsResult.status === 'fulfilled') {
      setPacks(packsResult.value);
      writeCachedPacks(packsResult.value);
    } else {
      console.warn('Chargement des packs impossible', packsResult.reason);
    }
    if (discountResult.status === 'fulfilled') {
      setActiveVolumeDiscountSettings(discountResult.value);
    }
    if (authResult.status === 'rejected') {
      console.warn('Vérification de session impossible', authResult.reason);
      setOrders([]);
      return;
    }

    const authData = authResult.value;
    if (!authData) {
      setOrders([]);
      return;
    }

    setCurrentUser(authData.user);
    setCartItems(loadCartForUser(authData.user));
    if (canReadStaffOrders(authData.user)) {
      try {
        const userOrders = await api.getOrders(authData.role === 'client' ? authData.user.phone : undefined);
        if (generation !== authGeneration.current) return;
        setOrders(userOrders);
      } catch (error) {
        console.warn('Chargement des commandes impossible', error);
      }
    }
    if (userHasPermission(authData.user, 'stats_view')) {
      api.getAdminStats().then(setAdminStats).catch(() => {});
    }
    if (canReadStaffClients(authData.user)) {
      api.getClients().then(setClients).catch(() => {});
    }
    if (userHasPermission(authData.user, 'quotes_view') || userHasPermission(authData.user, 'quotes_manage')) {
      api.getQuotes().then(setQuotes).catch(() => {});
    }
  };

  useEffect(() => {
    loadInitialData();
  }, []);

  // Notifications 20s Polling
  useEffect(() => {
    if (!currentUser) {
      setNotifications([]);
      lastEventTimestamp.current = 0;
      notificationCursorInitialized.current = false;
      observedNotificationIds.current.clear();
      setNotificationToast(null);
      return;
    }

    let cancelled = false;
    const pollNotifications = async () => {
      if (notificationPollInFlight.current) return;
      notificationPollInFlight.current = true;
      const generation = authGeneration.current;
      try {
        const cursor = lastEventTimestamp.current;
        const hadCursor = notificationCursorInitialized.current;
        const events = await api.getEvents(cursor);
        if (cancelled || generation !== authGeneration.current) return;
        if (events && events.length > 0) {
          const newEvents = events.filter(event => !observedNotificationIds.current.has(event.id));
          events.forEach(event => observedNotificationIds.current.add(event.id));
          if (observedNotificationIds.current.size > 300) {
            const retainedIds = new Set(events.map(event => event.id));
            observedNotificationIds.current = retainedIds;
          }
          if (hadCursor) {
            const latestNewEvent = [...newEvents]
              .filter(event => Number.isFinite(Date.parse(event.timestamp)))
              .sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp))[0];
            if (latestNewEvent) {
              setNotificationToast(latestNewEvent);
              if (latestNewEvent.type === 'admin_message') playAppSound('message');
            }
          }
          const latestTimestamp = Math.max(...events.map(event => Date.parse(event.timestamp)).filter(Number.isFinite));
          if (Number.isFinite(latestTimestamp)) {
            lastEventTimestamp.current = Math.max(lastEventTimestamp.current, latestTimestamp);
          }
          setNotifications(prev => {
            const byId = new Map(prev.map(notification => [notification.id, notification]));
            events.forEach(event => byId.set(event.id, event));
            return Array.from(byId.values())
              .sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp))
              .slice(0, 30);
          });
          // The timestamp cursor is millisecond precision while Supabase can
          // return the last event again for an inclusive `gte` query. Refresh
          // the larger admin datasets only when the poll contains a new event.
          if (newEvents.length > 0 && currentUser && userHasPermission(currentUser, 'stats_view')) {
            api.getAdminStats().then(setAdminStats).catch(() => {});
          }
          if (newEvents.length > 0 && currentUser && canReadStaffOrders(currentUser)) {
            api.getOrders(currentUser.role === 'client' ? currentUser.phone : undefined)
              .then(data => { if (generation === authGeneration.current) setOrders(data); })
              .catch(() => {});
          }
        }
        notificationCursorInitialized.current = true;
      } catch (e) {
        // quiet polling failure
      } finally {
        notificationPollInFlight.current = false;
      }
    };

    void pollNotifications();
    const interval = setInterval(pollNotifications, 10000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [currentUser]);

  // Auth Handlers
  const openNotificationTarget = (notification: AppNotification) => {
    setNotificationToast(null);
    setIsNotificationModalOpen(false);
    if (!notification.read && currentUser) {
      void api.markNotificationsRead([notification.id])
        .then(() => setNotifications(previous => previous.map(item => item.id === notification.id ? { ...item, read: true } : item)))
        .catch(() => {});
    }
    if (notification.type === 'promotion') {
      setActiveTab('catalog');
      setOnlyPromotions(true);
    } else if (notification.type === 'account_terms_updated' && currentUser?.role === 'client') {
      setActiveTab('cart');
    } else if (notification.type === 'admin_message') {
      if (currentUser?.role === 'client') {
        clientNotificationSequence.current += 1;
        setClientNotificationTarget({ sequence: clientNotificationSequence.current, orderKey: notification.orderId || notification.orderReference, view: notification.orderId || notification.orderReference ? 'orders' : 'messages', openConversation: Boolean(notification.orderId || notification.orderReference) });
        setActiveTab('dashboard');
      } else setActiveTab('admin-messages');
    } else if (notification.type === 'order_created' || notification.type === 'status_changed' || notification.type === 'payment_updated') {
      if (currentUser?.role === 'client') {
        clientNotificationSequence.current += 1;
        setClientNotificationTarget({ sequence: clientNotificationSequence.current, orderKey: notification.orderId || notification.orderReference, view: notification.type === 'payment_updated' ? 'payments' : 'orders' });
        setActiveTab('dashboard');
      }
      else if (currentUser && canReadStaffOrders(currentUser)) setActiveTab('admin-orders');
      else setActiveTab(currentUser ? getStaffLandingTab(currentUser) : 'catalog');
    } else if (notification.type === 'quote_created') {
      setActiveTab(currentUser?.role === 'client' ? 'dashboard' : 'commercial-quotes');
      if (currentUser?.role === 'client') {
        clientNotificationSequence.current += 1;
        setClientNotificationTarget({ sequence: clientNotificationSequence.current, view: 'invoices' });
      }
    } else if (notification.type === 'inactivity_reminder') {
      setActiveTab(currentUser?.role === 'client' ? 'catalog' : 'clients-list');
    } else if (notification.type === 'password_recovery' && currentUser?.role === 'Super-Admin') {
      setActiveTab('clients-list');
    } else if (notification.type === 'prospect_followup' && currentUser && currentUser.role !== 'client') {
      setFocusedProspectId(notification.prospectId || null);
      setActiveTab('clients-list');
    } else if (notification.actionUrl) {
      const target = notification.actionUrl.toLowerCase();
      if (target.includes('#cart') || target.endsWith('/cart')) setActiveTab('cart');
      else if (target.includes('#dashboard') || target.endsWith('/dashboard')) setActiveTab('dashboard');
      else if (target.includes('#catalog') || target.endsWith('/catalog')) setActiveTab(currentUser?.role === 'client' ? 'catalog' : 'admin-catalog');
      else if (target.includes('#admin-messages') || target.endsWith('/messages')) setActiveTab(currentUser?.role === 'client' ? 'dashboard' : 'admin-messages');
      else if (target.includes('#orders') || target.endsWith('/orders')) setActiveTab(currentUser?.role === 'client' ? 'dashboard' : 'admin-orders');
      else if (target.includes('#admin')) setActiveTab(currentUser && currentUser.role !== 'client' ? 'admin' : 'dashboard');
      else setIsNotificationModalOpen(true);
    } else {
      setIsNotificationModalOpen(true);
    }
  };

  const handleAuthSuccess = (user: User) => {
    const firstName = (user.contactName || '').trim().split(/\s+/)[0];
    const welcomeMessage = user.role === 'client'
      ? `Bonjour${firstName ? ` ${firstName}` : ''} ! Gloryday Pharma vous souhaite une belle journée.`
      : `Bonjour${firstName ? ` ${firstName}` : ''} ! Toute l’équipe Gloryday vous souhaite une belle journée de travail.`;
    showToast(welcomeMessage, 'success');
    const generation = ++authGeneration.current;
    lastEventTimestamp.current = 0;
    notificationCursorInitialized.current = false;
    observedNotificationIds.current.clear();
    setNotifications([]);
    setCurrentUser(user);
    if (userHasPermission(user, 'stock_view')) {
      // Refresh the masked public catalogue with the authenticated stock view.
      void refreshProductCatalog(generation);
    }
    // Load isolated cart belonging strictly to this user
    const userCart = loadCartForUser(user);
    setCartItems(userCart);

    setActiveTab(getStaffLandingTab(user));
    if (userHasPermission(user, 'stats_view')) api.getAdminStats().then(setAdminStats).catch(() => {});
    if (canReadStaffOrders(user)) {
      api.getOrders(user.role === 'client' ? user.phone : undefined)
        .then(data => { if (generation === authGeneration.current) setOrders(data); })
        .catch(() => {});
    }
    if (canReadStaffClients(user)) api.getClients().then(setClients).catch(() => {});
    if (userHasPermission(user, 'quotes_view') || userHasPermission(user, 'quotes_manage')) {
      api.getQuotes().then(setQuotes).catch(() => {});
    }
  };

  const handleLogout = () => {
    authGeneration.current += 1;
    // Persist current cart for this user before logging out
    if (currentUser) {
      try {
        localStorage.setItem(getCartStorageKey(currentUser), JSON.stringify(cartItems));
      } catch {}
    }
    void api.logout().catch(() => {});
    setProducts(current => current.map(product => {
      const publicProduct = { ...product, status: 'disponible' as const };
      delete publicProduct.availabilityToConfirm;
      delete publicProduct.quantityAvailable;
      delete publicProduct.stockQuantity;
      delete publicProduct.alertThreshold;
      delete publicProduct.lowStockAlertThreshold;
      delete publicProduct.hasPhysicalStock;
      delete publicProduct.stockCountStatus;
      delete publicProduct.inventoryStockEntries;
      delete publicProduct.packagingNeedsReview;
      delete publicProduct.supplier;
      return publicProduct;
    }));
    localStorage.removeItem('gloryday_current_user');
    localStorage.removeItem('gloryday_customer_info');
    localStorage.removeItem('gloryday_drafts_guest');
    localStorage.removeItem('gloryday_autodraft_guest');
    setCurrentUser(null);
    lastEventTimestamp.current = 0;
    observedNotificationIds.current.clear();
    setNotifications([]);
    setOrders([]);
    setClients([]);
    setQuotes([]);
    setAdminStats(null);
    // Reset active cart for the next guest visitor as confirmed by user
    setCartItems([]);
    try {
      localStorage.removeItem('gloryday_cart_guest');
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    } catch {}
    setActiveTab('catalog');
  };

  // Cart Operations
  const handleAddToCart = (product: Product, variant: ProductVariant, quantity: number) => {
    const inventoryProductId = variant.inventoryProductId || product.id;
    setCartItems(prev => {
      const existingIndex = prev.findIndex(
        it => it.productId === inventoryProductId && it.variant === variant.label
      );
      if (existingIndex > -1) {
        const copy = [...prev];
        copy[existingIndex].quantity = Math.min(9999, copy[existingIndex].quantity + quantity);
        return copy;
      } else {
        const cleanQty = Math.min(9999, Math.max(1, quantity));
        const newItem: CartItem = {
          productId: inventoryProductId,
          productReference: variant.inventoryProductReference || product.reference,
          productName: product.name,
          category: product.category,
          variant: variant.label,
          price: variant.price,
          quantity: cleanQty,
          isQuote: variant.price === 0 || Boolean(product.isQuote && product.variants.length === 1),
          availabilityToConfirm: variant.availabilityToConfirm ?? product.availabilityToConfirm,
          otherPackagingAvailable: variant.otherPackagingAvailable
        };
        return [...prev, newItem];
      }
    });
  };

  const handleAddPackToCart = (pack: Pack) => {
    const resolvedItems = pack.items.map(item => {
      const foundProduct = products.find(product => item.productId && product.id === item.productId)
        || products.find(product => item.productId && product.variants.some(variant => variant.inventoryProductId === item.productId))
        || products.find(product => product.name === item.productName || product.variants.some(variant => variant.inventoryProductName === item.productName));
      const foundVariant = item.productId
        ? foundProduct?.variants.find(variant => variant.inventoryProductId === item.productId)
        : undefined;
      const selectedVariant = foundVariant || (item.variant
        ? foundProduct?.variants.find(variant => variant.label === item.variant)
        : foundProduct?.variants[0]);
      return foundProduct && selectedVariant && Number.isSafeInteger(item.quantity) && item.quantity > 0
        ? { product: foundProduct, variant: selectedVariant, quantity: item.quantity }
        : null;
    });

    if (resolvedItems.some(item => !item)) {
      const missingNames = pack.items
        .filter((_, index) => !resolvedItems[index])
        .map(item => item.productName)
        .filter(Boolean);
      showToast(`Le pack « ${pack.title} » contient un article absent ou une variante invalide${missingNames.length ? ` : ${missingNames.join(', ')}` : ''}. L’équipe doit corriger sa composition.`, 'error');
      return;
    }

    resolvedItems.forEach(item => {
      if (item) handleAddToCart(item.product, item.variant, item.quantity);
    });
  };

  const handleUpdateCartQuantity = (index: number, quantity: number) => {
    if (quantity <= 0) {
      handleRemoveCartItem(index);
      return;
    }
    setCartItems(prev => {
      const copy = [...prev];
      const item = copy[index];
      const nextQty = Math.min(9999, quantity);
      copy[index] = {
        ...item,
        quantity: nextQty
      };
      return copy;
    });
  };

  const handleRemoveCartItem = (index: number) => {
    setCartItems(prev => prev.filter((_, i) => i !== index));
  };

  const handleClearCart = () => {
    setCartItems([]);
  };

  const handleAddMultipleToCart = (itemsToAdd: { product: Product; variant: ProductVariant; quantity: number }[]) => {
    setCartItems(prev => {
      let copy = [...prev];
      itemsToAdd.forEach(({ product, variant, quantity }) => {
        const inventoryProductId = variant.inventoryProductId || product.id;
        const existingIndex = copy.findIndex(
          it => it.productId === inventoryProductId && it.variant === variant.label
        );
        if (existingIndex > -1) {
          copy[existingIndex].quantity = Math.min(9999, copy[existingIndex].quantity + quantity);
        } else {
          const cleanQty = Math.min(9999, Math.max(1, quantity));
          copy.push({
            productId: inventoryProductId,
            productReference: variant.inventoryProductReference || product.reference,
            productName: product.name,
            category: product.category,
            variant: variant.label,
            price: variant.price,
            quantity: cleanQty,
            isQuote: variant.price === 0 || Boolean(product.isQuote && product.variants.length === 1),
            availabilityToConfirm: variant.availabilityToConfirm ?? product.availabilityToConfirm,
            otherPackagingAvailable: variant.otherPackagingAvailable
          });
        }
      });
      return copy;
    });
  };

  const handleUpdateDeliveryStage = async (
    orderId: string,
    stage: DeliveryStage,
    options?: { courier?: CourierInfo; deliveryProof?: DeliveryProof }
  ) => {
    const updated = await api.updateOrderDeliveryStage(orderId, stage, options);
    setOrders(prev => prev.map(o => o.id === orderId ? updated : o));
    if (activeDeliveryOrder?.id === orderId) {
      setActiveDeliveryOrder(updated);
    }
  };

  const handleReorder = (order: Order) => {
    const newCartItems: CartItem[] = [];
    order.items.forEach(it => {
      const currentProd = products.find(p => p.id === it.productId || p.variants.some(variant => variant.inventoryProductId === it.productId))
        || products.find(p => p.name === it.productName || p.variants.some(variant => variant.inventoryProductName === it.productName));
      if (currentProd) {
        const currentVariant = currentProd.variants.find(v => v.inventoryProductId === it.productId)
          || currentProd.variants.find(v => v.label === it.variant)
          || currentProd.variants[0];
        newCartItems.push({
          productId: currentVariant?.inventoryProductId || currentProd.id,
          productReference: currentVariant?.inventoryProductReference || currentProd.reference,
          productName: currentProd.name,
          category: currentProd.category,
          variant: currentVariant ? currentVariant.label : it.variant,
          price: currentVariant ? currentVariant.price : it.price,
          quantity: it.quantity,
          isQuote: currentVariant ? currentVariant.price === 0 : it.isQuote,
          availabilityToConfirm: currentVariant?.availabilityToConfirm ?? currentProd.availabilityToConfirm,
          otherPackagingAvailable: currentVariant?.otherPackagingAvailable
        });
      }
    });
    if (newCartItems.length > 0) {
      setCartItems(newCartItems);
      setActiveTab('cart');
    }
  };

  // Order Submission
  const handleProceedToPreview = (customerInfo: CustomerInfo) => {
    setPendingCustomerInfo(customerInfo);
    setIsPreviewModalOpen(true);
  };

  const prepareConfirmedOrderPdf = async (order: Order) => {
    setIsPreparingConfirmedPdf(true);
    setConfirmedPdfFailed(false);
    try {
      const { dataUrl } = await generateOrderPdf(order);
      setConfirmedPdfDataUrl(dataUrl);
    } catch (pdfError) {
      console.error('La commande est enregistrée, mais le PDF n’a pas pu être préparé.', pdfError);
      setConfirmedPdfDataUrl(undefined);
      setConfirmedPdfFailed(true);
    } finally {
      setIsPreparingConfirmedPdf(false);
    }
  };

  const handleConfirmAndSubmitOrder = async (proformaCssApplied = true, applyVolumeDiscount = false) => {
    if (!pendingCustomerInfo || cartItems.length === 0) return;
    if (!currentUser || currentUser.role !== 'client') {
      setIsAuthModalOpen(true);
      return;
    }
    if (orderSubmissionInFlightRef.current) return;
    orderSubmissionInFlightRef.current = true;
    try {
      setIsSubmittingOrder(true);
      // createOrder resolves only after the API has returned its saved order; PDF work starts after that confirmation.
      const idempotencyKey = await getOrderSubmissionKey(currentCartItems);
      const newOrder = await api.createOrder(pendingCustomerInfo, currentCartItems, idempotencyKey, proformaCssApplied, applyVolumeDiscount);
      playAppSound('success');
      showToast(`Commande ${newOrder.reference} envoyée à l’équipe Gloryday.`, 'success');
      try {
        localStorage.setItem(getCartStorageKey(currentUser), JSON.stringify([]));
      } catch {
        // The server accepted the order; local storage must not block the success screen.
      }
      clearOrderSubmissionKey();
      setCartItems([]);
      setIsPreviewModalOpen(false);
      setConfirmedOrder(newOrder);
      setConfirmedPdfDataUrl(undefined);
      setConfirmedPdfFailed(false);

      // The order is already committed at this point. Show its confirmation
      // immediately and prepare the downloadable PDF in the background.
      void prepareConfirmedOrderPdf(newOrder);
      api.getOrders(currentUser.phone).then(setOrders).catch(() => {});
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erreur réseau ou serveur lors de la confirmation. Vérifiez « Mes commandes » avant de réessayer.', 'error');
    } finally {
      orderSubmissionInFlightRef.current = false;
      setIsSubmittingOrder(false);
    }
  };

  // Drafts Management Handlers
  const handleLoadDraftToCart = (draft: OrderDraft) => {
    setCartItems(draft.items);
    setInitialDraftCustomerInfo(draft.customerInfo);
    setIsDraftsModalOpen(false);
    setActiveTab('cart');

    const restoreNotif: AppNotification = {
      id: `notif-${Date.now()}-draft-loaded`,
      timestamp: new Date().toISOString(),
      type: 'order_created',
      orderId: draft.id,
      orderReference: draft.name,
      message: `Brouillon « ${draft.name} » chargé dans votre panier avec succès (${draft.itemsCount} article(s)).`,
      targetRole: 'client',
      read: false
    };
    setNotifications(prev => [restoreNotif, ...prev]);
  };

  const handleDirectSubmitDraft = async (draft: OrderDraft) => {
    if (!currentUser || currentUser.role !== 'client') {
      setIsAuthModalOpen(true);
      return;
    }
    if (!draft.customerInfo?.facilityName || !draft.customerInfo?.phone) {
      handleLoadDraftToCart(draft);
      return;
    }
    const completeCustomerInfo: CustomerInfo = {
      facilityName: draft.customerInfo.facilityName || 'Établissement de Santé',
      contactName: draft.customerInfo.contactName || 'Responsable Pharmacie',
      phone: draft.customerInfo.phone,
      deliveryAddress: draft.customerInfo.deliveryAddress || 'Libreville, Gabon',
      neighborhoodId: draft.customerInfo.neighborhoodId,
      neighborhoodName: draft.customerInfo.neighborhoodName,
      deliveryMode: draft.customerInfo.deliveryMode || 'livraison',
      paymentMethod: draft.customerInfo.paymentMethod || 'especes',
      mobilePayment: draft.customerInfo.mobilePayment,
      notes: draft.notes || ''
    };

    if (orderSubmissionInFlightRef.current) return;
    orderSubmissionInFlightRef.current = true;
    setIsSubmittingOrder(true);
    try {
      // Keep the draft until the API confirms persistence, then prepare its PDF.
      const idempotencyKey = await getOrderSubmissionKey(draft.items);
      const newOrder = await api.createOrder(completeCustomerInfo, draft.items, idempotencyKey);
      playAppSound('success');
      deleteDraft(draft.id, currentUser?.phone);
      clearOrderSubmissionKey();
      setDraftsCount(getStoredDrafts(currentUser?.phone).length);
      setIsDraftsModalOpen(false);
      setConfirmedOrder(newOrder);
      setConfirmedPdfDataUrl(undefined);
      setConfirmedPdfFailed(false);

      await prepareConfirmedOrderPdf(newOrder);
      api.getOrders(currentUser.phone).then(setOrders).catch(() => {});
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Erreur réseau ou serveur. Le brouillon est conservé; vérifiez « Mes commandes » avant de réessayer.', 'error');
    } finally {
      orderSubmissionInFlightRef.current = false;
      setIsSubmittingOrder(false);
    }
  };

  const handleViewOrderPdf = async (order: Order) => {
    setPreviewPdfOrder({ order, dataUrl: order.pdfUrl });
    try {
      const { dataUrl } = await generateOrderPdf(order);
      setPreviewPdfOrder(curr => curr && curr.order.id === order.id ? { order, dataUrl } : curr);
    } catch (e) {
      console.error('Erreur génération PDF:', e);
      showToast('Le bon PDF n’a pas pu être préparé. Réessayez dans un instant.', 'error');
    }
  };

  // Admin Actions
  const handleAdminUpdateStatus = async (orderId: string, status: OrderStatus, reason?: string) => {
    const updatedOrder = await api.updateOrderStatus(orderId, status, reason);
    setOrders(prev => prev.map(order =>
      order.id === updatedOrder.id || order.reference === updatedOrder.reference
        ? updatedOrder
        : order
    ));

    const canViewAdminStats = userHasPermission(currentUser, 'stats_view');
    if (canViewAdminStats) {
      void api.getAdminStats().then(setAdminStats).catch((error) => {
        console.warn('Actualisation des statistiques après changement de commande impossible :', error);
      });
    }
    if (status === 'Annulée') {
      void api.getProducts().then(setProducts).catch((error) => {
        console.warn('Actualisation du stock après annulation impossible :', error);
      });
    }
  };

  const handleAdminRecordPhonePartialAgreement = async (orderId: string) => {
    const updatedOrder = await api.recordPhonePartialAgreement(orderId);
    setOrders(previous => previous.map(order => order.id === updatedOrder.id ? updatedOrder : order));
    return updatedOrder;
  };

  const handleAdminDecideClientOrderChangeRequest = async (
    orderId: string,
    changeRequest: ClientOrderChangeRequest,
    decision: 'accepted' | 'rejected' | 'needs_info' | 'completed',
    responseNote: string
  ) => {
    const updatedOrder = changeRequest.type === 'annulation' && decision === 'accepted'
      ? await api.updateOrderStatus(orderId, 'Annulée', changeRequest.message, changeRequest.id, responseNote)
      : await api.decideClientOrderChangeRequest(orderId, changeRequest.id, decision, responseNote);
    setOrders(previous => previous.map(order => order.id === updatedOrder.id ? updatedOrder : order));
    if (changeRequest.type === 'annulation' && decision === 'accepted') {
      void api.getProducts().then(setProducts).catch((error) => {
        console.warn('Actualisation du stock après acceptation de la demande d’annulation impossible :', error);
      });
    }
  };

  const handleAdminVerifyMobilePayment = async (orderId: string, decision: MobilePaymentVerificationDecision) => {
    const updatedOrder = await api.verifyOrderMobilePayment(orderId, decision);
    if (decision.approved && decision.verificationConfirmed) playAppSound('payment');
    setOrders(previous => previous.map(order =>
      order.id === updatedOrder.id ? updatedOrder : order
    ));
  };

  const handleAdminOrderCreated = (order: Order) => {
    setOrders(previous => [order, ...previous.filter(existing => existing.id !== order.id)]);
    void api.getProducts().then(setProducts).catch(() => {});
  };

  const handleAdminUpdateFinance = async (updatedOrder: Order) => {
    const previousOrder = activeFinanceOrder?.id === updatedOrder.id
      ? activeFinanceOrder
      : orders.find(order => order.id === updatedOrder.id);
    const sameValue = (left: unknown, right: unknown) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
    const patch: Parameters<typeof api.updateOrderFinance>[1] = {};
    if (!previousOrder || !sameValue(previousOrder.invoices || [], updatedOrder.invoices || [])) patch.invoices = updatedOrder.invoices || [];
    if (!previousOrder || !sameValue(previousOrder.installments || [], updatedOrder.installments || [])) patch.installments = updatedOrder.installments || [];
    if (!previousOrder || !sameValue(previousOrder.collectionDueDate, updatedOrder.collectionDueDate)) patch.collectionDueDate = updatedOrder.collectionDueDate || null;
    if (!previousOrder || !sameValue(previousOrder.courier, updatedOrder.courier)) patch.courier = updatedOrder.courier || null;
    if (!previousOrder || !sameValue(previousOrder.deliveryProof, updatedOrder.deliveryProof)) patch.deliveryProof = updatedOrder.deliveryProof || null;
    if (!previousOrder || !sameValue(previousOrder.customerOrderNumber, updatedOrder.customerOrderNumber)) patch.customerOrderNumber = updatedOrder.customerOrderNumber || '';
    if (!previousOrder || !sameValue(previousOrder.isPartialDelivery, updatedOrder.isPartialDelivery)) patch.isPartialDelivery = updatedOrder.isPartialDelivery;
    if (!previousOrder || !sameValue(previousOrder.partialDeliveryNotes, updatedOrder.partialDeliveryNotes)) patch.partialDeliveryNotes = updatedOrder.partialDeliveryNotes || '';
    if (!previousOrder || !sameValue(previousOrder.deliveryFulfillments || [], updatedOrder.deliveryFulfillments || [])) patch.deliveryFulfillments = updatedOrder.deliveryFulfillments || [];
    if (!previousOrder || !sameValue(previousOrder.clientRemainderRequests || [], updatedOrder.clientRemainderRequests || [])) patch.clientRemainderRequests = updatedOrder.clientRemainderRequests || [];
    if (!previousOrder || !sameValue(previousOrder.remainderClosures || [], updatedOrder.remainderClosures || [])) patch.remainderClosures = updatedOrder.remainderClosures || [];
    if (Object.keys(patch).length === 0) return updatedOrder;
    const savedOrder = await api.updateOrderFinance(updatedOrder.id, patch);
    setOrders(prev => prev.map(order => order.id === savedOrder.id ? savedOrder : order));
    setActiveFinanceOrder(current => current?.id === savedOrder.id ? savedOrder : current);
    return savedOrder;
  };

  const handleAdminCreatePack = async (packData: Omit<Pack, 'id'>) => {
    const savedPack = await api.createPack(packData);
    setPacks(prev => [savedPack, ...prev.filter(pack => pack.id !== savedPack.id)]);
  };

  const handleAdminUpdatePack = async (id: string, packData: Partial<Pack>) => {
    const savedPack = await api.updatePack(id, packData);
    setPacks(prev => prev.map(pack => pack.id === id ? savedPack : pack));
  };

  const handleAdminDeletePack = async (id: string) => {
    await api.deletePack(id);
    setPacks(prev => prev.filter(pack => pack.id !== id));
  };

  const handleAdminToggleStock = async (productId: string, currentStatus: 'disponible' | 'rupture') => {
    const newStatus = currentStatus === 'disponible' ? 'rupture' : 'disponible';
    const updatedProduct = await api.updateProductStatus(productId, newStatus);
    setProducts(prev => prev.map(p => p.id === productId ? updatedProduct : p));
  };

  const handleAdminUpdateProductStock = async (productId: string, quantityAvailable: number, status?: 'disponible' | 'rupture', metadata?: StockAdjustmentMetadata) => {
    const updatedProduct = await api.updateProductStock(productId, quantityAvailable, status, metadata);
    setProducts(prev => prev.map(p => p.id === productId ? updatedProduct : p));
  };

  const handleAdminDeleteProduct = async (productId: string) => {
    await api.deleteProduct(productId);
    setProducts(prev => prev.filter(p => p.id !== productId));
  };

  const handleAdminProductSaved = (savedProduct: Product) => {
    setProducts(prev => {
      const idx = prev.findIndex(p => p.id === savedProduct.id);
      if (idx > -1) {
        const copy = [...prev];
        copy[idx] = savedProduct;
        return copy;
      } else {
        return [savedProduct, ...prev];
      }
    });
  };

  // Cart counts
  const currentCartItems = useMemo(() => cartItems.map(item => {
    const product = products.find(candidate => candidate.id === item.productId || candidate.variants.some(variant => variant.inventoryProductId === item.productId))
      || products.find(candidate => candidate.name === item.productName || candidate.variants.some(variant => variant.inventoryProductName === item.productName));
    const variant = product?.variants.find(candidate => candidate.inventoryProductId === item.productId)
      || product?.variants.find(candidate => candidate.label === item.variant)
      || product?.variants[0];
    if (!product || !variant) return item;

    const price = getEffectiveProductPrice(product, variant);
    return {
      ...item,
      productReference: variant.inventoryProductReference || product.reference || item.productReference,
      productName: product.name,
      category: product.category,
      price,
      isQuote: price === 0 || Boolean(product.isQuote && product.variants.length === 1),
      availabilityToConfirm: variant.availabilityToConfirm ?? product.availabilityToConfirm,
      otherPackagingAvailable: variant.otherPackagingAvailable
    };
  }), [cartItems, products]);

  const cartCount = currentCartItems.reduce((sum, it) => sum + it.quantity, 0);
  const cartFixedTotal = currentCartItems
    .filter(it => !it.isQuote)
    .reduce((sum, it) => sum + it.price * it.quantity, 0);

  // Total promo products count
  const promoProductsCount = useMemo(() => {
    return products.filter(isProductPromoted).length;
  }, [products]);

  // Filtered Products
  const filteredProducts = useMemo(() => {
    let result = products;
    if (searchQuery.trim()) {
      result = result.filter(p => matchesProductSearch(p, searchQuery));
    }
    if (selectedSpecialty !== 'all') {
      result = result.filter(p => getProductSpecialty(p) === selectedSpecialty);
    }
    if (selectedCategory !== 'Tous les articles') {
      result = result.filter(p => p.category === selectedCategory);
    }
    if (selectedCategory === 'Consommables médicaux' && selectedSubcategory !== 'Toutes les sous-catégories') {
      result = result.filter(p => p.subcategory === selectedSubcategory);
    }
    if (onlySelected) {
      const selectedIds = new Set(cartItems.map(it => it.productId));
      result = result.filter(p => selectedIds.has(p.id) || p.variants.some(variant => variant.inventoryProductId && selectedIds.has(variant.inventoryProductId)));
    }
    if (onlyPromotions || priceRange === 'promotions') {
      result = result.filter(isProductPromoted);
    }
    if (priceRange === 'under10k') {
      result = result.filter(p => p.variants.some(v => v.price > 0 && v.price < 10000));
    } else if (priceRange === '10k-50k') {
      result = result.filter(p => p.variants.some(v => v.price >= 10000 && v.price <= 50000));
    } else if (priceRange === 'over50k') {
      result = result.filter(p => p.variants.some(v => v.price > 50000));
    } else if (priceRange === 'quote') {
      result = result.filter(p => p.variants.some(v => v.price === 0));
    }
    if (sortBy === 'default' && searchQuery.trim()) {
      result = [...result].sort((a, b) => scoreProductSearch(b, searchQuery) - scoreProductSearch(a, searchQuery));
    } else if (sortBy === 'price-asc') {
      result = [...result].sort((a, b) => (a.variants[0]?.price || 0) - (b.variants[0]?.price || 0));
    } else if (sortBy === 'price-desc') {
      result = [...result].sort((a, b) => (b.variants[0]?.price || 0) - (a.variants[0]?.price || 0));
    } else if (sortBy === 'name-asc') {
      result = [...result].sort((a, b) => a.name.localeCompare(b.name, 'fr'));
    }
    return result;
  }, [products, searchQuery, selectedSpecialty, selectedCategory, selectedSubcategory, onlySelected, onlyPromotions, priceRange, sortBy, cartItems]);

  const hasActiveCatalogFilters = Boolean(
    searchQuery.trim() || selectedSpecialty !== 'all' || selectedCategory !== 'Tous les articles' ||
    selectedSubcategory !== 'Toutes les sous-catégories' || onlySelected || onlyPromotions ||
    priceRange !== 'all' || sortBy !== 'default'
  );
  const resetCatalogFilters = () => {
    setSearchQuery('');
    setSelectedSpecialty('all');
    setSelectedCategory('Tous les articles');
    setSelectedSubcategory('Toutes les sous-catégories');
    setOnlySelected(false);
    setOnlyPromotions(false);
    setPriceRange('all');
    setSortBy('default');
  };

  const isAdminWorkspace = Boolean(currentUser && currentUser.role !== 'client' && ADMIN_TABS.includes(activeTab));
  const mobileAdminTabs = currentUser && currentUser.role !== 'client' ? getStaffMobileTabs(currentUser) : [];

  return (
    <div className={`gloryday-app min-h-screen flex flex-col bg-white text-slate-900 font-['Plus_Jakarta_Sans',sans-serif] ${isAdminWorkspace ? 'admin-workspace-app' : ''}`}>
      {/* Lateral Menu / Drawer */}
      <AppSidebar
        isOpen={isSidebarOpen}
        onClose={() => setIsSidebarOpen(false)}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        currentUser={currentUser}
        cartCount={cartCount}
        onLogout={handleLogout}
        onOpenAuth={() => setIsAuthModalOpen(true)}
        onOpenHelpCenter={() => setIsHelpCenterOpen(true)}
        onOpenCreateProduct={() => setIsGlobalProductModalOpen(true)}
        onOpenDraftsModal={() => setIsDraftsModalOpen(true)}
        onOpenClientProfile={(section = 'overview') => {
          setClientProfileInitialSection(section);
          setActiveTab('dashboard');
          setIsClientProfileModalOpen(true);
          setIsSidebarOpen(false);
        }}
        onOpenClientDestination={(view) => {
          clientNotificationSequence.current += 1;
          setClientNotificationTarget({ sequence: clientNotificationSequence.current, view });
          setActiveTab('dashboard');
          setIsSidebarOpen(false);
        }}
        onOpenNotifications={() => {
          setIsNotificationModalOpen(true);
          setIsSidebarOpen(false);
        }}
        onToggleTheme={() => setIsDarkTheme(theme => !theme)}
        onToggleSounds={() => setAreAppSoundsEnabled((enabled) => {
          const next = !enabled;
          setAppSoundsEnabled(next);
          return next;
        })}
        isDarkTheme={isDarkTheme}
        areSoundsEnabled={areAppSoundsEnabled}
        draftsCount={draftsCount}
      />

      {isBrandIntroVisible && (
        <div className="gloryday-brand-intro fixed inset-0 z-[300] grid place-items-center bg-white" role="status" aria-live="polite" aria-label="Ouverture de Gloryday Pharma">
          <div className="gloryday-brand-intro-content flex flex-col items-center px-6 text-center">
            <img src="/gloryday-logo-transparent.png" alt="Logo Gloryday" className="gloryday-brand-intro-logo h-52 w-52 object-contain" />
            <p className="mt-1 text-[11px] font-bold uppercase tracking-[0.22em] text-slate-700">Pharma</p>
            <p className="mt-1 text-sm text-slate-600">Votre fournisseur de matériel médical au Gabon.</p>
            {isCatalogLoading && <p className="mt-6 inline-flex items-center gap-2 text-xs font-semibold text-emerald-800"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-700" />Préparation du catalogue…</p>}
          </div>
        </div>
      )}

      {/* PWA In-App Install Prompt Banner */}
      <PWAInstallBanner />

      {/* Top Navbar */}
      {!isAdminWorkspace && <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        cartCount={cartCount}
        cartTotal={cartFixedTotal}
        currentUser={currentUser}
        onOpenAuth={() => setIsAuthModalOpen(true)}
        onLogout={handleLogout}
        onOpenNotifications={() => setIsNotificationModalOpen(true)}
        unreadNotificationCount={notifications.filter(notification => !notification.read).length}
        onToggleSidebar={() => setIsSidebarOpen(prev => !prev)}
        onOpenDraftsModal={() => setIsDraftsModalOpen(true)}
        draftsCount={draftsCount}
      />}

      {/* Main Content Area */}
      <React.Suspense fallback={<div className="mx-auto w-full max-w-7xl px-3 py-12 text-center text-sm font-bold text-slate-500">Chargement de la page…</div>}>
      <main className={`flex-1 ${isAdminWorkspace ? 'w-full max-w-none px-0 pt-0 pb-0' : `max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 ${activeTab === 'cart' ? 'pb-40 md:pb-12' : 'pb-24 md:pb-12'}`}`}>
        {/* VIEW 1: ORDER CONFIRMATION VIEW */}
        {confirmedOrder ? (
          <OrderConfirmationView
            order={confirmedOrder}
            pdfDataUrl={confirmedPdfDataUrl}
            pdfPreparing={isPreparingConfirmedPdf}
            pdfGenerationFailed={confirmedPdfFailed}
            onRetryPdf={() => { void prepareConfirmedOrderPdf(confirmedOrder); }}
            onNewOrder={() => {
              clearOrderSubmissionKey();
              setConfirmedOrder(null);
              setConfirmedPdfDataUrl(undefined);
              setConfirmedPdfFailed(false);
              setActiveTab('catalog');
            }}
            onViewDashboard={() => {
              clearOrderSubmissionKey();
              setConfirmedOrder(null);
              setActiveTab('dashboard');
            }}
          />
        ) : (
          <>
            {/* VIEW: BULK ORDER (SAISIE RAPIDE TAB) */}
            {activeTab === 'bulk-order' && (
              <BulkOrderView
                products={products}
                onAddMultipleToCart={handleAddMultipleToCart}
                onGoToCart={() => setActiveTab('cart')}
              />
            )}

            {/* VIEW 2: PACKS PROMOS TAB */}
            {activeTab === 'packs' && (
              <div className="space-y-4">
                <div className="px-1">
                  <h1 className="text-xl sm:text-2xl font-black text-[#161618] tracking-tight">
                    Packs Médicaux & Campagnes
                  </h1>
                  <p className="text-xs text-[#6a6a6b] mt-0.5">
                    Kits complets d'urgence et de bloc opératoire avec remise immédiate
                  </p>
                </div>
                <PacksSection
                  packs={packs}
                  products={products}
                  onAddPackToCart={handleAddPackToCart}
                />
              </div>
            )}

            {/* VIEW 3: CART VIEW */}
            {activeTab === 'cart' && (
              <CartView
                items={currentCartItems}
                products={products}
                currentUser={currentUser}
                clientOrders={orders}
                workspaceSyncStatus={workspaceSyncStatus}
                onOpenAuth={() => setIsAuthModalOpen(true)}
                onUpdateQuantity={handleUpdateCartQuantity}
                onRemoveItem={handleRemoveCartItem}
                onClearCart={handleClearCart}
                onProceedToPreview={handleProceedToPreview}
                onContinueShopping={() => setActiveTab('catalog')}
                onOpenDraftsModal={() => setIsDraftsModalOpen(true)}
                draftsCount={draftsCount}
                initialCustomerInfo={initialDraftCustomerInfo}
              />
            )}

            {/* VIEW 4: CLIENT DASHBOARD */}
            {activeTab === 'dashboard' && (
              <ClientDashboard
                orders={orders}
                currentUser={currentUser}
                onOpenHelp={() => setIsHelpCenterOpen(true)}
                onOpenNotifications={() => setIsNotificationModalOpen(true)}
                onOpenClientMenu={() => setIsSidebarOpen(true)}
                profileModalOpen={isClientProfileModalOpen}
                profileInitialSection={clientProfileInitialSection}
                notificationTarget={clientNotificationTarget}
                onNotificationTargetHandled={(sequence) => setClientNotificationTarget(current => current?.sequence === sequence ? null : current)}
                onProfileModalOpenChange={(isOpen) => {
                  setIsClientProfileModalOpen(isOpen);
          if (!isOpen) setClientProfileInitialSection('overview');
                }}
                homeRequestVersion={clientHomeRequestVersion}
                onReorder={handleReorder}
                onOpenAuth={() => setIsAuthModalOpen(true)}
                onRefreshOrders={async () => {
                  const freshOrders = await api.getOrders(currentUser?.phone);
                  setOrders(freshOrders);
                }}
                onViewOrderPdf={handleViewOrderPdf}
                onTrackDelivery={(order: Order) => {
                  setActiveDeliveryOrder(order);
                  setIsDeliveryModalOpen(true);
                }}
                onProfileUpdated={setCurrentUser}
              />
            )}

            {/* VIEW 7: ADMIN DASHBOARD (GUARDED BY ROLE OR GRANULAR PERMISSIONS) */}
            {ADMIN_TABS.includes(activeTab) && (
              currentUser && currentUser.role !== 'client' ? (
                <React.Suspense fallback={<div className="rounded-3xl border border-slate-200 bg-white p-8 text-center text-sm font-bold text-slate-500">Chargement du tableau de bord…</div>}>
                  <AdminDashboard
                    stats={adminStats}
                    orders={orders}
                    packs={packs}
                    products={products}
                    clients={clients}
                    quotes={quotes}
                    currentUser={currentUser}
                    onUpdateStatus={handleAdminUpdateStatus}
                    onRecordPhonePartialAgreement={handleAdminRecordPhonePartialAgreement}
                    onDecideClientOrderChangeRequest={handleAdminDecideClientOrderChangeRequest}
                    onVerifyMobilePayment={handleAdminVerifyMobilePayment}
                    onOrderCreated={handleAdminOrderCreated}
                    onOpenNotifications={() => setIsNotificationModalOpen(true)}
                    onOpenHelpCenter={() => setIsHelpCenterOpen(true)}
                    onOpenAccountMenu={() => setIsSidebarOpen(true)}
                    onToggleTheme={() => setIsDarkTheme(theme => !theme)}
                    isDarkTheme={isDarkTheme}
                    onActiveSectionChange={(section) => setActiveTab(ADMIN_SUBTAB_ROUTES[section])}
                    onCreatePack={handleAdminCreatePack}
                    onUpdatePack={handleAdminUpdatePack}
                    onDeletePack={handleAdminDeletePack}
                    onDeleteProduct={handleAdminDeleteProduct}
                    onProductSaved={handleAdminProductSaved}
                    onToggleProductStock={handleAdminToggleStock}
                    onUpdateProductStock={handleAdminUpdateProductStock}
                    onRefresh={() => {
                      api.getProducts().then(setProducts).catch(() => {});
                      if (userHasPermission(currentUser, 'stats_view')) {
                        api.getAdminStats().then(setAdminStats).catch(() => {});
                      }
                      if (canReadStaffClients(currentUser)) {
                        api.getClients().then(setClients).catch(() => {});
                      }
                      if (canReadStaffOrders(currentUser)) api.getOrders().then(setOrders).catch(() => {});
                    }}
                    onRefreshQuotes={() => { api.getQuotes().then(setQuotes).catch(() => {}); }}
                    defaultSubTab={ADMIN_ROUTE_SUBTABS[activeTab] || 'kpi'}
                    initialProspectId={focusedProspectId || undefined}
                    onInitialProspectConsumed={() => setFocusedProspectId(null)}
                    notifications={notifications}
                    onViewOrderPdf={handleViewOrderPdf}
                    onOpenFinanceModal={(order: Order, initialTab) => {
                      setActiveFinanceInitialTab(initialTab);
                      setActiveFinanceOrder(order);
                    }}
                    onOpenDeliveryModal={(order: Order) => {
                      setActiveDeliveryOrder(order);
                      setIsDeliveryModalOpen(true);
                    }}
                  />
                </React.Suspense>
              ) : (
                <RestrictedAccessView
                  requestedTab={activeTab}
                  currentUser={currentUser}
                  onOpenAuth={() => {
                    setAuthInitialMode('admin');
                    setIsAuthModalOpen(true);
                  }}
                  onReturnToCatalog={() => {
                    setActiveTab('catalog');
                    try {
                      window.history.replaceState(null, '', window.location.pathname + window.location.search);
                    } catch {}
                  }}
                />
              )
            )}

            {/* VIEW 8: CATALOGUE VIEW (DEFAULT) */}
            {activeTab === 'catalog' && (
              <div className="space-y-6">
                {/* Hero Banner (CleanShot X Minimalist Editorial) */}
                <div className="py-2 sm:py-6 px-1">
                  <div className="max-w-2xl">
                    <span className="text-xs sm:text-sm font-bold text-emerald-800 uppercase tracking-wider block mb-1.5">
                      Fournisseur de matériel médical · Libreville
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-extrabold text-[#000000] tracking-tight leading-tight">
                      Le matériel médical, <br className="hidden sm:inline" />
                      commandé <span className="text-[#176645]">simplement.</span>
                    </h1>
                    <p className="text-sm sm:text-base text-[#6a6a6b] mt-2.5 leading-relaxed">
                      Consommables, équipements et réactifs pour cliniques, pharmacies et laboratoires. Proforma PDF et message WhatsApp préparés pour envoi.
                    </p>
                  </div>
                </div>

                {/* Recherche, catégories et filtres du catalogue */}
                <div id="catalogue" className="scroll-mt-28 space-y-3 pt-2">
                  <div className="flex flex-wrap items-start justify-between gap-2 px-1">
                    <div>
                      <h2 aria-live="polite" className="text-base sm:text-lg font-bold text-[#161618]">
                        Catalogue ({filteredProducts.length} articles)
                      </h2>
                      <p className="mt-1 max-w-2xl text-[11px] leading-relaxed text-slate-600">Vous pouvez commander un article même si sa disponibilité reste à confirmer. L’équipe Gloryday vous précise le stock avant validation.</p>
                    </div>
                    {hasActiveCatalogFilters && (
                      <button
                        type="button"
                        onClick={resetCatalogFilters}
                        className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-emerald-800 transition hover:bg-emerald-50"
                      >
                        Réinitialiser les filtres
                      </button>
                    )}
                  </div>

                  {/* Search Input (Clean 14px border radius) */}
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      placeholder="Rechercher : seringue, gants, test paludisme..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full pl-10 pr-9 py-2.5 rounded-[14px] border border-slate-200 bg-slate-50/60 focus:bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 transition-all"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Medical Specialty Selector for Clinics and Hospitals */}
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between text-[11px] text-slate-500 font-semibold px-0.5">
                      <span className="flex items-center gap-1.5 text-slate-700">
                        <Stethoscope className="w-3.5 h-3.5 text-emerald-800" />
                        Spécialités & Services Hospitaliers :
                      </span>
                      {selectedSpecialty !== 'all' && (
                        <button
                          type="button"
                          onClick={() => setSelectedSpecialty('all')}
                          className="text-emerald-800 font-bold hover:underline cursor-pointer"
                        >
                          Toutes les spécialités
                        </button>
                      )}
                    </div>
                    <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                      {MEDICAL_SPECIALTIES.map((spec) => (
                        <button
                          key={spec.id}
                          type="button"
                          onClick={() => setSelectedSpecialty(spec.id)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                            selectedSpecialty === spec.id
                              ? 'bg-emerald-800 text-white shadow-xs font-bold'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {spec.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Keep the catalogue rubriques reachable while the product list scrolls. */}
                  <div className="sticky top-14 z-20 -mx-3 space-y-1.5 border-b border-slate-100 bg-white/95 px-3 py-2 shadow-sm backdrop-blur-md sm:top-16 sm:mx-0 sm:rounded-xl sm:border sm:px-2">
                  <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                    {CATEGORIES.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setSelectedCategory(cat);
                          setSelectedSubcategory('Toutes les sous-catégories');
                        }}
                        className={`px-3 py-1.5 rounded-[14px] text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                          selectedCategory === cat
                            ? 'bg-[#0f0f12] text-white shadow-2xs font-bold'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  {/* Subcategories (if Consommables) */}
                  {selectedCategory === 'Consommables médicaux' && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none text-[11px]">
                      <span className="text-slate-400 font-bold uppercase shrink-0">Sous-catégorie :</span>
                      {CONSUMABLE_SUBCATEGORIES.map((sub) => (
                        <button
                          key={sub}
                          type="button"
                          onClick={() => setSelectedSubcategory(sub)}
                          className={`px-2.5 py-1 rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                            selectedSubcategory === sub
                              ? 'bg-emerald-50 text-emerald-900 font-bold border border-emerald-200'
                              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {sub}
                        </button>
                      ))}
                    </div>
                  )}
                  </div>

                  {/* Secondary Filters Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-600">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setOnlySelected(!onlySelected)}
                        className={`px-2.5 py-1 rounded-lg font-semibold flex items-center gap-1 transition-all cursor-pointer ${
                          onlySelected
                            ? 'bg-[#176645] text-white font-bold'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        <Check className="w-3 h-3" />
                        <span>Ma sélection ({cartItems.length})</span>
                      </button>

                      {/* PROMOTIONS FAST ACCESS BUTTON (Positioned right next to Ma sélection as requested) */}
                      <button
                        type="button"
                        onClick={() => {
                          const nextOnlyPromotions = !onlyPromotions;
                          setOnlyPromotions(nextOnlyPromotions);
                          if (!nextOnlyPromotions && priceRange === 'promotions') setPriceRange('all');
                        }}
                        className={`px-2.5 py-1 rounded-lg font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-2xs ${
                          onlyPromotions
                            ? 'bg-gradient-to-r from-rose-600 to-red-500 text-white ring-2 ring-rose-300'
                            : 'bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 hover:border-rose-300'
                        }`}
                      >
                        <Sparkles className="w-3 h-3 text-amber-400 fill-amber-400" />
                        <span>Promotions ({promoProductsCount})</span>
                      </button>

                      <select
                        value={priceRange}
                        onChange={(e: any) => {
                          const val = e.target.value;
                          setPriceRange(val);
                          setOnlyPromotions(val === 'promotions');
                        }}
                        className="py-1 px-2 rounded-lg border border-slate-200 bg-white text-xs text-slate-700"
                      >
                        <option value="all">Tous les prix</option>
                        <option value="promotions">🔥 Promotions uniquement</option>
                        <option value="under10k">&lt; 10 000 FCFA</option>
                        <option value="10k-50k">10 000 - 50 000 FCFA</option>
                        <option value="over50k">&gt; 50 000 FCFA</option>
                        <option value="quote">Sur devis</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-1">
                      <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" />
                      <select
                        value={sortBy}
                        onChange={(e: any) => setSortBy(e.target.value)}
                        className="py-1 px-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700"
                      >
                        <option value="default">Tri par défaut</option>
                        <option value="price-asc">Prix croissant</option>
                        <option value="price-desc">Prix décroissant</option>
                        <option value="name-asc">Nom (A-Z)</option>
                      </select>
                    </div>
                  </div>
                </div>

                {!searchQuery.trim() && (
                  <div id="packs-promotionnels" className="scroll-mt-28">
                    <PacksSection
                      packs={packs}
                      products={products}
                      onAddPackToCart={handleAddPackToCart}
                    />
                  </div>
                )}

                {/* Produits : 2 colonnes sur téléphone, 3 sur ordinateur, 4 sur grand écran */}
                {catalogLoadError && products.length > 0 && (
                  <div role="alert" className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                    <span>La dernière actualisation a échoué. Les produits déjà chargés restent visibles.</span>
                    <button type="button" onClick={() => void refreshProductCatalog()} disabled={isCatalogLoading} className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-bold disabled:opacity-60">
                      Réessayer
                    </button>
                  </div>
                )}
                {isCatalogLoading && products.length === 0 ? (
                  <div role="status" aria-live="polite" className="rounded-2xl border border-slate-200 bg-slate-50 p-10 text-center text-sm font-semibold text-slate-600">
                    <span className="mx-auto mb-3 block h-6 w-6 animate-spin rounded-full border-2 border-emerald-200 border-t-emerald-700" />
                    Chargement des produits…
                  </div>
                ) : catalogLoadError && products.length === 0 ? (
                  <div role="alert" className="mx-auto max-w-md rounded-2xl border border-rose-200 bg-rose-50 p-6 text-center">
                    <AlertCircle className="mx-auto mb-2 h-8 w-8 text-rose-600" />
                    <h3 className="text-sm font-bold text-rose-900">Le catalogue est momentanément indisponible</h3>
                    <p className="mt-1 text-xs text-rose-800">{catalogLoadError}</p>
                    <button type="button" onClick={() => void refreshProductCatalog()} disabled={isCatalogLoading} className="mt-3 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white disabled:opacity-60">
                      {isCatalogLoading ? 'Chargement…' : 'Réessayer'}
                    </button>
                  </div>
                ) : filteredProducts.length === 0 ? (
                  <div className="bg-slate-50 rounded-2xl border border-slate-200 p-8 text-center max-w-sm mx-auto">
                    <AlertCircle className="w-8 h-8 text-slate-400 mx-auto mb-2" />
                    <h3 className="font-bold text-slate-800 text-xs sm:text-sm">Aucun article trouvé</h3>
                    <p className="text-[11px] text-slate-500 mt-1">
                      Modifiez votre recherche ou sélectionnez une autre catégorie.
                    </p>
                    <button
                      type="button"
                      onClick={resetCatalogFilters}
                      className="mt-3 px-3 py-1.5 bg-white border border-slate-300 text-slate-800 text-xs font-bold rounded-xl hover:bg-slate-50"
                    >
                      Réinitialiser
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-3 2xl:grid-cols-4 gap-2.5 sm:gap-4">
                    {filteredProducts.map((prod) => {
                      const cartItemsForProduct = cartItems.filter(it => it.productId === prod.id || prod.variants.some(variant => variant.inventoryProductId === it.productId));
                      const cartQuantityForProduct = cartItemsForProduct.reduce((total, item) => total + item.quantity, 0);
                      const promoted = !prod.isQuote
                        && prod.variants.some(variant => variant.price > 0)
                        && isProductPromoted(prod);
                      return (
                        <div
                          key={prod.id}
                          className={promoted
                            ? 'rounded-[20px] bg-rose-50/70 p-1 ring-1 ring-rose-200 shadow-[0_8px_24px_rgba(190,18,60,0.10)]'
                            : undefined}
                        >
                          <ProductCard
                            product={prod}
                            onAddToCart={handleAddToCart}
                            isInCart={cartItemsForProduct.length > 0}
                            cartQuantity={cartQuantityForProduct}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </main>
      </React.Suspense>

      {/* Client storefront keeps its four fixed destinations. In the team workspace, the
          Rubriques control is the single mobile navigation entry, as in the approved mockup. */}
      {!isAdminWorkspace && <MobileBottomNav
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        cartCount={cartCount}
        onOpenSidebar={() => setIsSidebarOpen(true)}
        isClientSpace={!currentUser || currentUser.role === 'client'}
        isAdminSpace={Boolean(currentUser && currentUser.role !== 'client')}
        adminTabs={mobileAdminTabs}
        onSelectClientSpace={() => {
          setActiveTab('dashboard');
          setClientHomeRequestVersion(version => version + 1);
        }}
        draftsCount={draftsCount}
      />}

      {/* MODALS */}
      <React.Suspense fallback={<div className="fixed inset-x-0 top-3 z-[100] flex justify-center"><div className="rounded-full bg-slate-900 px-4 py-2 text-xs font-semibold text-white shadow-lg">Chargement…</div></div>}>
      {isAuthModalOpen && <AuthModal
        isOpen={isAuthModalOpen}
        initialMode={authInitialMode}
        onClose={() => {
          setIsAuthModalOpen(false);
          setAuthInitialMode('login');
        }}
        onSuccess={handleAuthSuccess}
      />}

      {isPreviewModalOpen && pendingCustomerInfo && (
        <OrderPreviewModal
          items={currentCartItems}
          customer={pendingCustomerInfo}
          onConfirm={(proformaCssApplied, applyVolumeDiscount) => void handleConfirmAndSubmitOrder(proformaCssApplied, applyVolumeDiscount)}
          onBackToEdit={() => setIsPreviewModalOpen(false)}
          isSubmitting={isSubmittingOrder}
        />
      )}

      {/* Offline Order Drafts Manager Modal */}
      {isDraftsModalOpen && <DraftsManagerModal
        isOpen={isDraftsModalOpen}
        onClose={() => {
          setIsDraftsModalOpen(false);
          setDraftsCount(getStoredDrafts(currentUser?.phone).length);
        }}
        currentUser={currentUser}
        currentCartItems={cartItems}
        currentCustomerInfo={initialDraftCustomerInfo || (currentUser ? {
          facilityName: currentUser.facilityName,
          contactName: currentUser.contactName,
          phone: currentUser.phone,
          deliveryAddress: currentUser.deliveryAddress
        } : undefined)}
        onLoadDraftToCart={handleLoadDraftToCart}
        onDirectSubmitDraft={handleDirectSubmitDraft}
      />}

      {isNotificationModalOpen && <NotificationModal
        isOpen={isNotificationModalOpen}
        onClose={() => setIsNotificationModalOpen(false)}
        notifications={notifications}
        pushStatus={currentUser ? pushStatus : 'signed-out'}
        pushError={pushError}
        onEnablePush={async () => {
          if (!currentUser) return;
          setPushStatus('loading');
          setPushError(null);
          try {
            const subscription = await createPushSubscription();
            await api.registerPushSubscription(subscription);
            setPushStatus('enabled');
          } catch (error) {
            const capability = getPushSupportStatus();
            setPushStatus(capability === 'permission-denied' ? capability : 'error');
            setPushError(error instanceof Error ? error.message : 'Impossible d’activer les notifications push.');
          }
        }}
        onDisablePush={async () => {
          setPushStatus('loading');
          setPushError(null);
          try {
            const subscription = await getExistingPushSubscription();
            if (subscription) {
              try {
                await api.removePushSubscription(subscription.endpoint);
              } finally {
                await subscription.unsubscribe();
              }
            }
            setPushStatus(getPushSupportStatus());
          } catch (error) {
            setPushStatus('error');
            setPushError(error instanceof Error ? error.message : 'Impossible de désactiver les notifications push.');
          }
        }}
        onMarkAllAsRead={() => {
          const unreadIds = notifications.filter(notification => !notification.read).map(notification => notification.id);
          if (unreadIds.length === 0 || !currentUser) return;
          void api.markNotificationsRead(unreadIds)
            .then(() => setNotifications(prev => prev.map(notification => ({ ...notification, read: true }))))
            .catch(() => {});
        }}
        onSelectNotificationAction={(n) => {
          openNotificationTarget(n);
        }}
      />}

      {isGlobalProductModalOpen && <ProductFormModal
        isOpen={isGlobalProductModalOpen}
        onClose={() => setIsGlobalProductModalOpen(false)}
        onSuccess={handleAdminProductSaved}
        canManageStock={userHasPermission(currentUser, 'stock_adjust')}
        canManagePurchasePrice={userHasPermission(currentUser, 'stock_costs_manage')}
      />}

      {/* Interactive Delivery Tracking Modal */}
      {isDeliveryModalOpen && activeDeliveryOrder && (
        <DeliveryTrackingModal
          isOpen={isDeliveryModalOpen}
          order={activeDeliveryOrder}
          onClose={() => {
            setIsDeliveryModalOpen(false);
            setActiveDeliveryOrder(null);
          }}
          onUpdateStage={handleUpdateDeliveryStage}
          isAdmin={userHasPermission(currentUser, 'logistics_manage')}
          canSendMessages={userHasPermission(currentUser, 'messages_send')}
        />
      )}

      {activeFinanceOrder && currentUser && (
        <OrderFinanceModal
          key={activeFinanceOrder.id}
          order={activeFinanceOrder}
          initialTab={activeFinanceInitialTab}
          currentUser={currentUser}
          products={products}
          canViewInvoices={userHasPermission(currentUser, 'orders_finance_view') || userHasPermission(currentUser, 'orders_finance_manage') || userHasPermission(currentUser, 'orders_invoice_correct')}
          canManageInvoices={userHasPermission(currentUser, 'orders_finance_manage')}
          canManageInvoiceCorrections={userHasPermission(currentUser, 'orders_invoice_correct') || userHasPermission(currentUser, 'orders_finance_manage')}
          canViewPayments={[
            'orders_finance_view', 'payments_manage', 'receivables_view',
            'receivables_payments_manage',
          ].some(permission => userHasPermission(currentUser, permission as StaffPermission))}
          canManagePayments={userHasPermission(currentUser, 'payments_manage') || userHasPermission(currentUser, 'receivables_payments_manage')}
          canManageCollectionDate={userHasPermission(currentUser, 'receivables_reminders_manage')}
          canManageLogistics={userHasPermission(currentUser, 'logistics_manage')}
          onClose={() => {
            setActiveFinanceOrder(null);
            setActiveFinanceInitialTab(undefined);
          }}
          onUpdateOrder={handleAdminUpdateFinance}
          onOrderUpdated={(updatedOrder) => {
            setOrders(previous => previous.map(order => order.id === updatedOrder.id ? updatedOrder : order));
            setActiveFinanceOrder(current => current?.id === updatedOrder.id ? updatedOrder : current);
          }}
        />
      )}

      {/* Offline Connectivity Status Indicator */}
      <OfflineIndicator />

      {/* In-App Order PDF Viewer Modal */}
      {previewPdfOrder && (
        <OrderPdfDocumentModal
          order={previewPdfOrder.order}
          pdfDataUrl={previewPdfOrder.dataUrl}
          isClientView={currentUser?.role === 'client'}
          onClose={() => setPreviewPdfOrder(null)}
        />
      )}
      </React.Suspense>

      <HelpCenterModal
        isOpen={isHelpCenterOpen}
        role={currentUser?.role ?? 'client'}
        onClose={() => setIsHelpCenterOpen(false)}
        onNavigate={(destination) => {
          setIsHelpCenterOpen(false);
          if (destination === 'client-orders' || destination === 'client-invoices') {
            clientNotificationSequence.current += 1;
            setClientNotificationTarget({ sequence: clientNotificationSequence.current, view: destination === 'client-orders' ? 'orders' : 'invoices' });
            setActiveTab('dashboard');
          } else if (destination === 'client-profile') {
            setIsSidebarOpen(true);
          } else {
            setActiveTab(destination as AppTab);
          }
        }}
      />

      {/* Toast Notification Banner */}
      {notificationToast && (
        <div role="status" aria-live="polite" className="fixed left-1/2 top-[calc(env(safe-area-inset-top)+5rem)] z-[60] w-[min(92vw,28rem)] -translate-x-1/2 animate-in fade-in slide-in-from-top-2">
          <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-white p-3.5 shadow-xl">
            <span aria-hidden="true" className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-700" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-black text-slate-900">{notificationToast.title || 'Nouvelle notification'}</p>
              <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-slate-600">{notificationToast.message}</p>
            </div>
            <button type="button" onClick={() => openNotificationTarget(notificationToast)} className="min-h-9 shrink-0 rounded-lg bg-emerald-800 px-3 text-[11px] font-bold text-white hover:bg-emerald-900">Ouvrir</button>
            <button type="button" onClick={() => setNotificationToast(null)} aria-label="Fermer la notification" className="-mr-1 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100">×</button>
          </div>
        </div>
      )}
      {toastBanner && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 max-w-md w-[92%] pointer-events-auto transition-all animate-in fade-in slide-in-from-top-2">
          <div className={`p-3.5 rounded-2xl shadow-xl flex items-center justify-between gap-3 text-xs font-semibold backdrop-blur-md border ${
            toastBanner.type === 'error'
              ? 'bg-rose-900/95 text-white border-rose-700/50'
              : toastBanner.type === 'success'
              ? 'bg-emerald-900/95 text-white border-emerald-700/50'
              : 'bg-slate-900/95 text-white border-slate-700/50'
          }`}>
            <span className="flex-1">{toastBanner.message}</span>
            <button
              onClick={() => setToastBanner(null)}
              className="text-white/80 hover:text-white px-2 py-1 rounded-md text-xs font-bold cursor-pointer"
              aria-label="Fermer"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
