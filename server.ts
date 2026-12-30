import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createHash, randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'crypto';
import { promisify } from 'util';
import { createRequire } from 'module';
import { waitUntil } from '@vercel/functions';
import { INITIAL_PRODUCTS, INITIAL_PACKS, LEGACY_BASE_CATALOG_PRODUCT_IDS, LEGACY_DEMO_PRODUCT_IDS, LEGACY_DEMO_PACK_IDS } from './src/data/initialProducts.js';
import { buildNeighborhoodDeliveryAddress, getEstimatedDeliveryText, getNeighborhoodById, resolveOrderDestinationCoordinates } from './src/data/librevilleZones.js';
import { isGrandLibrevilleLocality } from './src/data/gabonLocations.js';
import {
  calculateItemVolumePrice,
  DEFAULT_VOLUME_DISCOUNT_SETTINGS,
  sanitizeVolumeDiscountSettings,
  setActiveVolumeDiscountSettings
} from './src/utils/volumeDiscount.js';
import { FREE_DELIVERY_THRESHOLD_FCFA, getOrderPaidAmount, getOrderRemainingBalance } from './src/utils/orderFinance.js';
import { getInvoiceReadyLineItems, getOrderAllocatedStockRemaining, getOrderBillingTotal, getInvoiceReadyTotal, getOrderStockAllocatedDeliveredQuantity, getOrderSoldWithoutStockReservationQuantity, getOrderClosableShortage, getOrderDeliveredQuantity } from './src/utils/orderFulfillment.js';
import { inferProductBrand, inferProductManufacturer } from './src/utils/productBrandMetadata.js';
import { getEffectiveProductPrice } from './src/utils/productPromotions.js';
import { groupInventoryPackagingProducts } from './src/utils/catalogPackaging.js';
import { calculateInvoiceTaxAmounts, INVOICE_CSS_RATE, INVOICE_TVA_RATE } from './src/utils/invoiceTax.js';
import { ALL_CONFIGURABLE_PERMISSIONS, getDefaultStaffPermissions, normalizeStaffPermissions } from './src/permissions.js';
import {
  createSupabaseStorePersistence,
  type ClientWorkspace,
  type ManagedStaffAccount,
  type PersistentServerStore,
  type StaffRole,
  type StoredUserAccount,
  type SupabaseStorePersistence
} from './src/lib/supabaseStorePersistence.js';
import type {
  Product,
  Pack,
  Order,
  OrderItem,
  CartItem,
  User,
  FacilityType,
  AppNotification,
  AdminStats,
  CommercialQuote,
  DirectMessage,
  AppRole,
  DeliveryStage,
  OrderStatus,
  PaymentInstallment,
  InvoiceRecord,
  InvoiceLineItem,
  ClientRemainderRequest,
  ClientOrderChangeRequest,
  CourierInfo,
  DeliveryProof,
  OrderTimelineEvent,
  DeliveryLocationPoint,
  StaffPermission,
  VolumeDiscountSettings,
  StaffActivityStats,
  StaffActivityLog,
  StaffLogCategory,
  StaffLogSeverity,
  StockBatch,
  StockMovement,
  OperatingExpense,
  OperatingExpenseCategory,
  CollectionReminder,
  Courier,
  OrderDraft,
  CollectionReminderChannel,
  CollectionReminderOutcome,
  ClientRecord,
  SalesProspect,
  ProspectActivity,
  ProspectContactChannel,
  ProspectSource,
  ProspectStage,
  Coordinates
} from './src/types.js';

function appendOrderTimelineEvent(
  order: Order,
  event: Omit<OrderTimelineEvent, 'id'> & { id?: string },
): void {
  const events = Array.isArray(order.timelineEvents) ? [...order.timelineEvents] : [];
  if (!events.some((saved) => saved.type === 'order_received')) {
    events.unshift({
      id: `received-${order.id}`,
      type: 'order_received',
      label: 'Commande reçue',
      timestamp: order.createdAt,
    });
  }
  const id = event.id || randomUUID();
  if (events.some((saved) => saved.id === id)) return;
  events.push({ ...event, id });
  order.timelineEvents = events.slice(-100);
}

function isHttpProductUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DATA_DIR = process.env.DATA_DIR || (process.env.NODE_ENV === 'production' ? '/tmp/gloryday-pharma' : path.join(__dirname, 'data'));
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const scrypt = promisify(scryptCallback);
const requireFromProject = createRequire(import.meta.url);
const scheduleBackgroundTask = (task: Promise<unknown>, label: string): void => {
  const handledTask = task.catch((error) => {
    console.warn(`${label} :`, error instanceof Error ? error.message : error);
  });
  if (process.env.VERCEL) {
    try {
      waitUntil(handledTask);
      return;
    } catch (error) {
      console.warn(`Background task ${label} could not be scheduled:`, error instanceof Error ? error.message : error);
    }
  }
  void handledTask;
};
const SESSION_COOKIE = 'gloryday_session';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const STAFF_ROLES: StaffRole[] = ['Admin simple', 'Commercial', 'Gestionnaire Catalogue', 'Logistique', 'Secrétaire'];
const OPERATING_EXPENSE_CATEGORIES: OperatingExpenseCategory[] = [
  'transport', 'loyer', 'salaires', 'communication', 'fournitures', 'frais_bancaires', 'autre'
];
const COLLECTION_REMINDER_CHANNELS: CollectionReminderChannel[] = [
  'telephone', 'whatsapp', 'sms', 'email', 'site', 'visite', 'autre'
];
const COLLECTION_REMINDER_OUTCOMES: CollectionReminderOutcome[] = [
  'client_joint', 'message_envoye', 'message_prepare', 'sans_reponse', 'promesse_paiement', 'contestation', 'autre'
];
type SessionEntry = { user: User; expiresAt: number };
type StoredDeliveryTrackingSession = { token?: string; tokenHash: string; expiresAt: string; createdAt: string; revokedAt?: string };
type ServerStore = PersistentServerStore & {
  expenses: OperatingExpense[];
  collectionReminders: CollectionReminder[];
  couriers: Courier[];
  stockMovements: StockMovement[];
  stockBatches: StockBatch[];
  clientRecords: ClientRecord[];
  clientWorkspaces?: Record<string, ClientWorkspace>;
  deliveryLocations?: Record<string, DeliveryLocationPoint[]>;
  deliveryTrackingSessions?: Record<string, StoredDeliveryTrackingSession>;
};
type AuthenticatedRequest = express.Request & { authenticatedUser?: User };
const asyncHandler = (handler: (req: express.Request, res: express.Response, next: express.NextFunction) => Promise<void>): express.RequestHandler =>
  (req, res, next) => { void handler(req, res, next).catch(next); };

function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString('hex');
  return scrypt(password, salt, 64).then((derived) => `scrypt$${salt}$${(derived as Buffer).toString('hex')}`);
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  try {
    const derived = await scrypt(password, parts[1], 64) as Buffer;
    const expected = Buffer.from(parts[2], 'hex');
    return expected.length === derived.length && timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function cleanUser(user: User): User {
  return { ...user };
}

function normalizePhone(p: string): string {
  return (p || '').replace(/[\s\-\.\(\)]/g, '').toLowerCase();
}

function normalizeClientName(value: string): string {
  return (value || '').trim().toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
}

function normalizeClientPhone(value: string): string {
  return normalizePhone(value).replace(/\D/g, '');
}

function isFutureLibrevilleDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T12:00:00+01:00`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return false;
  const todayParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Libreville',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const today = `${todayParts.find((part) => part.type === 'year')?.value}-${todayParts.find((part) => part.type === 'month')?.value}-${todayParts.find((part) => part.type === 'day')?.value}`;
  return value > today;
}

function isValidDateOnly(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isTodayOrFutureLibrevilleDate(value: unknown): value is string {
  if (!isValidDateOnly(value)) return false;
  const todayParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const today = `${todayParts.find((part) => part.type === 'year')?.value}-${todayParts.find((part) => part.type === 'month')?.value}-${todayParts.find((part) => part.type === 'day')?.value}`;
  return value >= today;
}

type ReservedProductReferences = Map<string, string>;

function normalizeProductReference(reference: string | undefined): string {
  return (reference || '').trim().toLocaleLowerCase('fr');
}

function nextProductReference(
  products: Product[],
  excludedProductId?: string,
  reservedReferences: ReservedProductReferences = new Map(),
): string {
  const references = new Set(products
    .filter((product) => product.id !== excludedProductId)
    .map((product) => normalizeProductReference(product.reference))
    .filter((reference): reference is string => Boolean(reference)));
  for (let sequence = 1; sequence <= 999_999; sequence++) {
    const candidate = `GP ${String(sequence).padStart(3, '0')}`;
    const normalizedCandidate = normalizeProductReference(candidate);
    if (!references.has(normalizedCandidate) && !reservedReferences.has(normalizedCandidate)) return candidate;
  }
  throw new Error('Impossible de générer une référence produit disponible.');
}

function ensureProductReferences(
  products: Product[],
  reservedReferences: ReservedProductReferences = new Map(),
): void {
  const references = new Set<string>();
  const initialProductOrder = new Map(INITIAL_PRODUCTS.map((product, index) => [product.id, index]));
  const orderedProducts = [...products].sort((left, right) => {
    const leftOrder = initialProductOrder.get(left.id) ?? Number.MAX_SAFE_INTEGER;
    const rightOrder = initialProductOrder.get(right.id) ?? Number.MAX_SAFE_INTEGER;
    return leftOrder - rightOrder || left.id.localeCompare(right.id);
  });
  for (const product of orderedProducts) {
    let normalizedReference = normalizeProductReference(product.reference);
    const reservedOwner = normalizedReference ? reservedReferences.get(normalizedReference) : undefined;
    if (normalizedReference && !references.has(normalizedReference) && (!reservedOwner || reservedOwner === product.id)) {
      references.add(normalizedReference);
      continue;
    }
    product.reference = nextProductReference(products, product.id, reservedReferences);
    normalizedReference = normalizeProductReference(product.reference);
    references.add(normalizedReference);
  }
}

function isProductReferenceUnavailable(
  reference: string,
  products: Product[],
  allowedProductId: string | undefined,
  reservedReferences: ReservedProductReferences,
): boolean {
  const normalizedReference = normalizeProductReference(reference);
  if (!normalizedReference) return false;
  const reservedOwner = reservedReferences.get(normalizedReference);
  return (reservedOwner !== undefined && reservedOwner !== allowedProductId)
    || products.some((product) => product.id !== allowedProductId
      && normalizeProductReference(product.reference) === normalizedReference);
}

function upsertCourierDirectory(store: ServerStore, info: CourierInfo): CourierInfo {
  const phoneKey = info.phone.replace(/\D/g, '');
  const existing = (store.couriers || []).find(courier =>
    (info.courierId && courier.id === info.courierId) || courier.phone.replace(/\D/g, '') === phoneKey
  );
  const saved: Courier = {
    id: existing?.id || randomUUID(),
    name: info.name,
    phone: info.phone,
    vehicle: info.vehicle,
    matricule: info.matricule,
    currentZone: info.currentZone,
    estimatedTime: info.estimatedTime,
    active: existing?.active ?? true,
    assignedOrdersCount: existing?.assignedOrdersCount || 0,
  };
  store.couriers = [saved, ...(store.couriers || []).filter(courier => courier.id !== saved.id)];
  return { ...info, courierId: saved.id };
}

function normalizeStaffIdentifier(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

function isStaffRole(value: unknown): value is StaffRole {
  return STAFF_ROLES.includes(value as StaffRole);
}

function environmentStaffAccounts(): Array<{ identifier: string; name: string; role: StaffRole; password: string }> {
  let configured: Array<{ identifier?: string; password?: string; role?: AppRole; name?: string }> = [];
  try { configured = JSON.parse(process.env.STAFF_ACCOUNTS_JSON || '[]'); } catch { configured = []; }
  if (!Array.isArray(configured)) return [];
  return configured.flatMap((item) => {
    const identifier = normalizeStaffIdentifier(item?.identifier);
    if (!identifier || !item.password || item.password.length < 8 || item.password.length > 85 || !isStaffRole(item.role)) return [];
    return [{ identifier, name: String(item.name || item.role).slice(0, 100), role: item.role, password: item.password }];
  });
}

const ALL_STAFF_PERMISSIONS: StaffPermission[] = [...ALL_CONFIGURABLE_PERMISSIONS, 'catalog_stock', 'orders_manage', 'orders_status_manage'];

function getDefaultPermissionsForRole(role: StaffRole): StaffPermission[] {
  return getDefaultStaffPermissions(role);
}

function sanitizePermissions(input: unknown, fallbackRole: StaffRole): StaffPermission[] {
  const normalized = normalizeStaffPermissions(input, fallbackRole);
  return normalized.filter((permission) => ALL_STAFF_PERMISSIONS.includes(permission));
}

function hasStockPermission(user: User | null | undefined, permission: Extract<StaffPermission, 'stock_view' | 'stock_receive' | 'stock_adjust' | 'stock_batches_manage' | 'stock_availability_manage' | 'stock_costs_view' | 'stock_costs_manage' | 'stock_export'>): boolean {
  if (!user) return false;
  if (user.role === 'Super-Admin') return true;
  const permissions = user.permissions || [];
  if (permissions.includes('catalog_stock') || permissions.includes(permission)) return true;
  if (permission === 'stock_costs_view' && permissions.includes('stock_costs_manage')) return true;
  return permission === 'stock_view' && [
    'stock_receive', 'stock_adjust', 'stock_batches_manage', 'stock_availability_manage', 'stock_costs_manage', 'stock_export'
  ].some((implied) => permissions.includes(implied as StaffPermission));
}

function hasCatalogPermission(user: User | null | undefined, permission: 'catalog_view' | 'catalog_manage'): boolean {
  if (!user) return false;
  if (user.role === 'Super-Admin') return true;
  const permissions = user.permissions || [];
  return permissions.includes('catalog_stock') || permissions.includes(permission);
}

function computeStaffStats(accountId: string, accountName: string, store: ServerStore, lastLoginAt?: string): StaffActivityStats {
  const normName = (accountName || '').trim().toLowerCase();
  const ordersProcessed = store.orders.filter(o =>
    o.assignedCommercialId === accountId ||
    (normName && o.courier?.name?.trim().toLowerCase() === normName)
  ).length;
  const quotesManaged = store.quotes.filter(q =>
    q.commercialId === accountId ||
    (normName && q.commercialName?.trim().toLowerCase() === normName)
  ).length;
  const deliveriesHandled = store.orders.filter(o =>
    o.status === 'Livrée' && (
      o.assignedCommercialId === accountId ||
      (normName && o.courier?.name?.trim().toLowerCase() === normName)
    )
  ).length;
  return {
    ordersProcessed,
    quotesManaged,
    deliveriesHandled,
    lastLoginAt,
  };
}

function staffAccountSummary(account: ManagedStaffAccount, store?: ServerStore, activeUserIds?: Set<string>) {
  const permissions = sanitizePermissions(account.permissions, account.role);
  const lastSeenMs = account.lastSeenAt ? Date.parse(account.lastSeenAt) : 0;
  const isRecentlySeen = Number.isFinite(lastSeenMs) && (Date.now() - lastSeenMs) < 5 * 60 * 1000;
  const isOnline = Boolean(account.active && ((activeUserIds && activeUserIds.has(account.id)) || isRecentlySeen));
  return {
    id: account.id,
    identifier: account.identifier,
    name: account.name,
    role: account.role,
    active: account.active,
    permissions,
    isOnline,
    lastSeenAt: account.lastSeenAt || account.lastLoginAt || account.updatedAt,
    lastLoginAt: account.lastLoginAt,
    stats: store ? computeStaffStats(account.id, account.name, store, account.lastLoginAt) : undefined,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    source: 'managed' as const,
  };
}

function isStaffAccountsMigrationError(error: unknown): boolean {
  return /app_staff_accounts|PGRST205|42P01|schema cache/i.test(error instanceof Error ? error.message : String(error));
}

function isDeliveryLocationsMigrationError(error: unknown): boolean {
  return /delivery_location_points|delivery_tracking_sessions|app_record_delivery_location|PGRST205|42P01|schema cache/i.test(error instanceof Error ? error.message : String(error));
}

function isStockLedgerMigrationError(error: unknown): boolean {
  return /stock_movements|stock_batches|stock_batch_movements|app_receive_product_stock_with_batch|app_set_stock_batch_status|app_cancel_order_and_restore_stock|app_create_order_atomic_(?:pre|without)_stock_ledger|PGRST202|PGRST205|42P01|schema cache/i.test(error instanceof Error ? error.message : String(error));
}

function isOperatingExpensesMigrationError(error: unknown): boolean {
  return /operating_expenses|PGRST205|42P01|schema cache/i.test(error instanceof Error ? error.message : String(error));
}

function isCollectionRemindersMigrationError(error: unknown): boolean {
  return /collection_reminders|PGRST205|42P01|schema cache/i.test(error instanceof Error ? error.message : String(error));
}

function loadStore(): ServerStore {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(STORE_PATH)) {
      const raw = fs.readFileSync(STORE_PATH, 'utf-8');
      const parsed = JSON.parse(raw);
      const rawProducts: Product[] = Array.isArray(parsed.products) ? parsed.products : [];
      const rawPacks: Pack[] = Array.isArray(parsed.packs) ? parsed.packs : [];
      const cleanedProducts = rawProducts.filter(p => p && typeof p.id === 'string' && !LEGACY_DEMO_PRODUCT_IDS.has(p.id) && !LEGACY_BASE_CATALOG_PRODUCT_IDS.has(p.id));
      const cleanedPacks = rawPacks.filter(pk => pk && typeof pk.id === 'string' && !LEGACY_DEMO_PACK_IDS.has(pk.id));

      // Merge official catalog products while preserving any existing stock/price overrides
      const existingProductMap = new Map<string, Product>();
      for (const p of cleanedProducts) {
        if (p && p.id) existingProductMap.set(p.id, p);
      }
      for (const initialProduct of INITIAL_PRODUCTS) {
        if (!existingProductMap.has(initialProduct.id)) {
          existingProductMap.set(initialProduct.id, { ...initialProduct });
        }
      }
      const syncedProducts = Array.from(existingProductMap.values());

      const loadedStore: ServerStore = {
        products: syncedProducts,
        packs: cleanedPacks,
        orders: Array.isArray(parsed.orders) ? parsed.orders : [],
        accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
        clientRecords: Array.isArray(parsed.clientRecords) ? parsed.clientRecords : [],
        prospects: Array.isArray(parsed.prospects) ? parsed.prospects : [],
        staffAccounts: Array.isArray(parsed.staffAccounts) ? parsed.staffAccounts : [],
        quotes: Array.isArray(parsed.quotes) ? parsed.quotes : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        expenses: Array.isArray(parsed.expenses) ? parsed.expenses : [],
        collectionReminders: Array.isArray(parsed.collectionReminders) ? parsed.collectionReminders : [],
        couriers: Array.isArray(parsed.couriers) ? parsed.couriers : [],
        stockMovements: Array.isArray(parsed.stockMovements) ? parsed.stockMovements : [],
        stockBatches: Array.isArray(parsed.stockBatches) ? parsed.stockBatches : [],
        clientWorkspaces: parsed.clientWorkspaces && typeof parsed.clientWorkspaces === 'object' && !Array.isArray(parsed.clientWorkspaces)
          ? parsed.clientWorkspaces
          : {},
        volumeDiscounts: sanitizeVolumeDiscountSettings(parsed.volumeDiscounts),
        staffLogs: Array.isArray(parsed.staffLogs) ? parsed.staffLogs.slice(0, 500) : [],
        deliveryLocations: parsed.deliveryLocations && typeof parsed.deliveryLocations === 'object' && !Array.isArray(parsed.deliveryLocations)
          ? parsed.deliveryLocations
          : {},
        deliveryTrackingSessions: parsed.deliveryTrackingSessions && typeof parsed.deliveryTrackingSessions === 'object' && !Array.isArray(parsed.deliveryTrackingSessions)
          ? parsed.deliveryTrackingSessions
          : {}
      };
      setActiveVolumeDiscountSettings(loadedStore.volumeDiscounts);
      if (syncedProducts.length !== rawProducts.length || cleanedPacks.length !== rawPacks.length) {
        saveStoreLocal(loadedStore);
      }
      return loadedStore;
    }
  } catch (err) {
    console.error('Error loading store.json, initializing fresh store:', err);
    if (fs.existsSync(STORE_PATH)) {
      throw new Error('Persistent data store is unreadable; startup stopped to prevent overwriting it.');
    }
  }

  const initialStore: ServerStore = {
    products: INITIAL_PRODUCTS,
    packs: INITIAL_PACKS,
    orders: [],
    accounts: [],
    clientRecords: [],
    prospects: [],
    staffAccounts: [],
    quotes: [],
    messages: [],
    notifications: [],
    expenses: [],
    collectionReminders: [],
    couriers: [],
    stockMovements: [],
    stockBatches: [],
    clientWorkspaces: {},
    volumeDiscounts: { ...DEFAULT_VOLUME_DISCOUNT_SETTINGS },
    staffLogs: [],
    deliveryLocations: {},
    deliveryTrackingSessions: {}
  };
  setActiveVolumeDiscountSettings(initialStore.volumeDiscounts);
  saveStoreLocal(initialStore);
  return initialStore;
}

function getTrackedProductStock(product: Product): number | undefined {
  const stock = typeof product.quantityAvailable === 'number'
    ? product.quantityAvailable
    : product.stockQuantity;
  return Number.isSafeInteger(stock) && (stock as number) >= 0 ? stock as number : undefined;
}

function getEffectiveProductStatus(product: Product): Product['status'] {
  return product.status === 'rupture' ? 'rupture' : 'disponible';
}

function enrichProductWithStockState(product: Product): Product {
  const stock = getTrackedProductStock(product) ?? 0;
  const status = getEffectiveProductStatus(product);
  return {
    ...product,
    quantityAvailable: stock,
    stockQuantity: stock,
    hasPhysicalStock: stock > 0 && product.status !== 'rupture',
    status
  };
}

function setTrackedProductStock(product: Product, quantity: number): void {
  product.quantityAvailable = quantity;
  product.stockQuantity = quantity;
  product.hasPhysicalStock = quantity > 0 && product.status !== 'rupture';
}

function saveStoreLocal(store: ServerStore): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), { encoding: 'utf-8', mode: 0o600 });
    if (process.platform !== 'win32') fs.chmodSync(STORE_PATH, 0o600);
  } catch (err) {
    console.error('Error saving store.json:', err);
    throw err;
  }
}

async function saveStore(store: ServerStore, persistence: SupabaseStorePersistence | null): Promise<void> {
  if (persistence) await persistence.persist(store);
  // In production on Vercel, Supabase is the durable source of truth. Writing
  // and JSON-stringifying the complete in-memory store to the ephemeral
  // function filesystem after every mutation only adds synchronous latency.
  if (persistence && process.env.VERCEL) return;
  try {
    saveStoreLocal(store);
  } catch (err) {
    if (!persistence) throw err;
    console.error('Supabase accepted the update, but the local cache could not be refreshed:', err);
  }
}

async function saveDirectMessage(
  store: ServerStore,
  persistence: SupabaseStorePersistence | null,
  message: DirectMessage,
  notification: AppNotification | AppNotification[] | null
): Promise<void> {
  if (persistence) await persistence.persistDirectMessage(message, notification, store);
  if (persistence && process.env.VERCEL) return;
  try {
    saveStoreLocal(store);
  } catch (err) {
    if (!persistence) throw err;
    console.error('Supabase a accepté le message, mais le cache local n’a pas pu être actualisé:', err);
  }
}

async function saveNotificationBatch(
  store: ServerStore,
  persistence: SupabaseStorePersistence | null,
  notifications: AppNotification[]
): Promise<void> {
  if (persistence) await persistence.persistNotificationBatch(notifications, store);
  if (persistence && process.env.VERCEL) return;
  try {
    saveStoreLocal(store);
  } catch (err) {
    if (!persistence) throw err;
    console.error('Supabase a accepté les notifications, mais le cache local n’a pas pu être actualisé:', err);
  }
}

async function saveOperatingExpense(
  store: ServerStore,
  persistence: SupabaseStorePersistence | null,
  expense: OperatingExpense,
  log?: StaffActivityLog
): Promise<void> {
  if (persistence) await persistence.persistOperatingExpense(expense, log);
  if (persistence && process.env.VERCEL) return;
  try {
    saveStoreLocal(store);
  } catch (err) {
    if (!persistence) throw err;
    console.error('Supabase a accepté la dépense, mais le cache local n’a pas pu être actualisé:', err);
  }
}

async function saveCollectionReminder(
  store: ServerStore,
  persistence: SupabaseStorePersistence | null,
  reminder: CollectionReminder,
  log?: StaffActivityLog
): Promise<void> {
  if (persistence) await persistence.persistCollectionReminder(reminder, log);
  if (persistence && process.env.VERCEL) return;
  try {
    saveStoreLocal(store);
  } catch (err) {
    if (!persistence) throw err;
    console.error('Supabase a accepté la relance, mais le cache local n’a pas pu être actualisé:', err);
  }
}

async function migrateLegacyPasswords(store: ServerStore): Promise<void> {
  for (const account of store.accounts) {
    if (account.passwordHash && !account.passwordHash.startsWith('scrypt$')) {
      account.passwordHash = await hashPassword(account.passwordHash);
    }
  }
  for (const order of store.orders) {
    const legacyPayment = order.mobilePayment || order.customer?.mobilePayment;
    if (legacyPayment) {
      if (legacyPayment.isPrePaid || legacyPayment.status === 'verified' || order.isPaid) {
        legacyPayment.isPrePaid = false;
        legacyPayment.status = 'pending';
        legacyPayment.validatedAt = undefined;
        order.isPaid = false;
      }
      order.mobilePayment = legacyPayment;
      if (order.customer) order.customer.mobilePayment = legacyPayment;
    }
    if (order.whatsappLogs?.length) {
      order.whatsappLogs = [];
      order.lastWhatsAppNotifiedStage = undefined;
    }
    if (order.courier?.name?.includes('Alexandre Moundounga')) {
      order.courier = undefined;
    }
  }
  // Also strips the old hard-coded adminPassword property when rewriting older stores.
  saveStoreLocal(store);
}

export async function createServerApp(options: { serveFrontend?: boolean } = {}) {
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 8 || process.env.ADMIN_PASSWORD.length > 85) {
      console.error('ADMIN_PASSWORD non configuré ou invalide. La connexion Super-Admin restera désactivée.');
    }
    if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      throw new Error('Supabase doit être configuré en production. Le stockage local temporaire de Vercel ne peut pas conserver le catalogue et les commandes.');
    }
    process.env.DATA_DIR ||= '/tmp/gloryday-pharma';
  }
  const app = express();
  // Vercel is the trusted reverse proxy in production; use its forwarded client IP for rate limiting.
  app.set('trust proxy', process.env.VERCEL ? 1 : false);
  let store = loadStore();
  ensureProductReferences(store.products);
  const persistence = createSupabaseStorePersistence();
  let reservedProductReferences: ReservedProductReferences = new Map();
  if (persistence) {
    try {
      const hydratedStore = await persistence.hydrate(store);
      reservedProductReferences = persistence.getReservedProductReferences();
      store = {
        ...hydratedStore,
        clientRecords: hydratedStore.clientRecords || [],
        expenses: hydratedStore.expenses || [],
        collectionReminders: hydratedStore.collectionReminders || [],
        couriers: hydratedStore.couriers || [],
        stockMovements: hydratedStore.stockMovements || [],
        stockBatches: hydratedStore.stockBatches || []
      };
      ensureProductReferences(store.products, reservedProductReferences);
      await saveStore(store, persistence);
    } catch (error) {
      console.warn('Hydratation Supabase échouée; le démarrage sera interrompu en production :', error instanceof Error ? error.message : error);
      if (process.env.NODE_ENV === 'production') throw error;
    }
  }
  const existingIds = new Set(store.products.map(p => p.id));
  let addedAny = false;
  for (const initProd of INITIAL_PRODUCTS) {
    if (!existingIds.has(initProd.id)) {
      store.products.push({ ...initProd });
      addedAny = true;
    }
  }
  if (addedAny) {
    await saveStore(store, persistence);
  }
  await migrateLegacyPasswords(store);
  store.deliveryLocations ||= {};
  store.deliveryTrackingSessions ||= {};
  store.clientRecords ||= [];
  // Hydration above already fetched the catalogue. Avoid immediately querying
  // the same product and variant tables again on the first screen load.
  let productsLastRefreshAt = Date.now();
  let productsRefreshPromise: Promise<Product[]> | null = null;
  const productRefreshIntervalMs = 10_000;
  const clearDeliveryLocations = async (orderId: string) => {
    if (persistence) {
      try {
        await persistence.clearDeliveryLocationHistory(orderId);
        await persistence.revokeDeliveryTrackingSession(orderId);
      } catch (error) {
        if (!isDeliveryLocationsMigrationError(error)) throw error;
        console.warn('GPS history cleanup skipped because the delivery location migration is not applied yet.');
      }
    }
    delete store.deliveryLocations?.[orderId];
    const trackingSession = store.deliveryTrackingSessions?.[orderId];
    if (trackingSession) trackingSession.revokedAt = new Date().toISOString();
    const order = store.orders.find(item => item.id === orderId);
    if (order) {
      order.courierTrackingToken = undefined;
      order.courierTrackingExpiresAt = undefined;
    }
    // Supabase is the durable store in production. Serializing the whole
    // catalogue, orders and messages to Vercel's ephemeral filesystem here
    // adds synchronous work to every cancellation without persisting it.
    if (!process.env.VERCEL) saveStoreLocal(store);
  };
  const issueCourierTrackingSession = async (order: Order, actorId = 'system'): Promise<{ token: string; expiresAt: string }> => {
    const token = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const createdAt = new Date();
    const expiresAt = new Date(createdAt.getTime() + 24 * 60 * 60 * 1000).toISOString();
    if (persistence) {
      try {
        await persistence.createDeliveryTrackingSession(order.id, tokenHash, expiresAt, actorId);
      } catch (error) {
        if (!isDeliveryLocationsMigrationError(error)) {
          console.warn('Session GPS livreur conservée localement :', error instanceof Error ? error.message : error);
        }
      }
    }
    store.deliveryTrackingSessions ||= {};
    store.deliveryTrackingSessions[order.id] = { token, tokenHash, expiresAt, createdAt: createdAt.toISOString() };
    order.courierTrackingToken = token;
    order.courierTrackingExpiresAt = expiresAt;
    saveStoreLocal(store);
    return { token, expiresAt };
  };
  const resolveCourierTrackingToken = async (token: string) => {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const localEntry = Object.entries(store.deliveryTrackingSessions || {}).find(([, item]) => item.tokenHash === tokenHash);
    const localSession = localEntry ? { ...localEntry[1], orderId: localEntry[0] } : null;
    let session: { orderId: string; expiresAt: string; revokedAt?: string } | null = localSession;
    if (!session && persistence) {
      try {
        session = await persistence.getDeliveryTrackingSession(tokenHash);
      } catch (error) {
        if (!isDeliveryLocationsMigrationError(error)) throw error;
      }
    }
    if (!session || session.revokedAt || Date.parse(session.expiresAt) <= Date.now()) {
      const orderWithToken = store.orders.find(item => item.courierTrackingToken === token);
      if (orderWithToken && orderWithToken.courierTrackingExpiresAt && Date.parse(orderWithToken.courierTrackingExpiresAt) > Date.now()) {
        session = {
          orderId: orderWithToken.id,
          expiresAt: orderWithToken.courierTrackingExpiresAt,
        };
      } else {
        return null;
      }
    }
    const order = store.orders.find(item => item.id === session!.orderId);
    if (!order || order.status === 'Livrée' || order.status === 'Annulée' || !['preparation', 'picked_up', 'in_transit'].includes(order.deliveryStage || 'preparation')) return null;
    return { session, order };
  };

  const sessions = new Map<string, SessionEntry>();
  const sessionReadCache = new Map<string, { user: User; cacheUntil: number; sessionExpiresAt: number }>();
  const sessionReadPromises = new Map<string, Promise<User | null>>();
  const SESSION_READ_CACHE_MS = 10_000;

  const cacheSessionRead = (sessionId: string, user: User, sessionExpiresAt: number) => {
    const now = Date.now();
    for (const [cachedSessionId, cached] of sessionReadCache) {
      if (cached.cacheUntil <= now || cached.sessionExpiresAt <= now) sessionReadCache.delete(cachedSessionId);
    }
    if (sessionReadCache.size >= 1_000) sessionReadCache.delete(sessionReadCache.keys().next().value!);
    sessionReadCache.set(sessionId, {
      user: cleanUser(user),
      cacheUntil: Math.min(now + SESSION_READ_CACHE_MS, sessionExpiresAt),
      sessionExpiresAt,
    });
  };
  const loginAttempts = new Map<string, { count: number; resetAt: number }>();
  const deliveryTrackingLastPost = new Map<string, number>();
  const localLoginBlocked = (key: string) => {
    const entry = loginAttempts.get(key);
    return Boolean(entry && entry.resetAt > Date.now() && entry.count >= 8);
  };
  const localRecordLoginFailure = (key: string) => {
    const entry = loginAttempts.get(key);
    if (!entry || entry.resetAt <= Date.now()) loginAttempts.set(key, { count: 1, resetAt: Date.now() + 15 * 60 * 1000 });
    else entry.count += 1;
  };
  const authRateLimitHash = (key: string) => createHash('sha256').update(key).digest('hex');
  const loginBlocked = async (key: string): Promise<boolean> => {
    if (persistence) {
      try {
        return await persistence.isLoginRateLimited(authRateLimitHash(key));
      } catch (error) {
        if (process.env.NODE_ENV === 'production') throw error;
        console.warn('Limitation de connexion Supabase indisponible en développement :', error instanceof Error ? error.message : error);
      }
    }
    return localLoginBlocked(key);
  };
  const recordLoginFailure = async (key: string): Promise<void> => {
    if (persistence) {
      try {
        await persistence.recordLoginFailure(authRateLimitHash(key));
        return;
      } catch (error) {
        if (process.env.NODE_ENV === 'production') throw error;
        console.warn('Enregistrement de la tentative dans Supabase indisponible en développement :', error instanceof Error ? error.message : error);
      }
    }
    localRecordLoginFailure(key);
  };
  const clearLoginFailures = async (key: string): Promise<void> => {
    if (persistence) {
      try {
        await persistence.clearLoginFailures(authRateLimitHash(key));
        return;
      } catch (error) {
        if (process.env.NODE_ENV === 'production') throw error;
        console.warn('Réinitialisation des tentatives Supabase indisponible en développement :', error instanceof Error ? error.message : error);
      }
    }
    loginAttempts.delete(key);
  };
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // Allow iFrame embedding in AI Studio / preview environment
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=(self)');
    next();
  });
  app.use(express.json({ limit: '2mb' }));

  const issueSession = async (res: express.Response, user: User): Promise<void> => {
    for (const [id, entry] of sessions) if (entry.expiresAt <= Date.now()) sessions.delete(id);
    const sessionId = randomBytes(32).toString('base64url');
    const expiresAt = Date.now() + SESSION_TTL_MS;
    // Keep a local copy for development; production authentication also requires its persistent DB record.
    sessions.set(sessionId, { user: cleanUser(user), expiresAt });
    if (persistence) {
      try {
        const tokenHash = createHash('sha256').update(sessionId).digest('hex');
        await persistence.createAppSession(tokenHash, cleanUser(user), new Date(expiresAt).toISOString());
      } catch (error) {
        sessions.delete(sessionId);
        if (process.env.NODE_ENV === 'production') {
          throw new Error('Impossible de créer la session sécurisée dans Supabase. Vérifiez la migration app_sessions.');
        }
        console.warn('Session conservée en mémoire (table public.app_sessions non disponible) :', error instanceof Error ? error.message : error);
      }
    }
    cacheSessionRead(sessionId, user, expiresAt);
    // The app and its API share one origin, so Lax blocks cross-site form submissions.
    res.cookie(SESSION_COOKIE, sessionId, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_TTL_MS
    });
  };

  const getSessionId = (req: express.Request): string | null => {
    const cookieHeader = req.headers.cookie || '';
    const raw = cookieHeader.split(';').map(part => part.trim()).find(part => part.startsWith(`${SESSION_COOKIE}=`));
    if (!raw) return null;
    try {
      return decodeURIComponent(raw.slice(SESSION_COOKIE.length + 1));
    } catch {
      return null;
    }
  };

  const readSession = async (req: express.Request): Promise<User | null> => {
    const sessionId = getSessionId(req);
    if (!sessionId) return null;
    const now = Date.now();
    const cached = sessionReadCache.get(sessionId);
    if (cached) {
      if (cached.cacheUntil > now && cached.sessionExpiresAt > now) return cleanUser(cached.user);
      sessionReadCache.delete(sessionId);
    }
    const inFlightLookup = sessionReadPromises.get(sessionId);
    if (inFlightLookup) return inFlightLookup;

    const lookup = (async (): Promise<User | null> => {
      if (persistence) {
        try {
          const tokenHash = createHash('sha256').update(sessionId).digest('hex');
          const remoteSession = await persistence.getAppSession(tokenHash);
          if (remoteSession) {
            const expiresAt = Date.parse(remoteSession.expiresAt);
            if (expiresAt > Date.now()) {
              cacheSessionRead(sessionId, remoteSession.user, expiresAt);
              return cleanUser(remoteSession.user);
            }
            return null;
          }
          if (process.env.NODE_ENV === 'production') return null;
        } catch (error) {
          if (process.env.NODE_ENV === 'production') return null;
          console.warn('Lecture de session Supabase ignorée, basculement sur la session en mémoire :', error instanceof Error ? error.message : error);
        }
      }
      const session = sessions.get(sessionId);
      if (!session || session.expiresAt <= Date.now()) {
        sessions.delete(sessionId);
        return null;
      }
      cacheSessionRead(sessionId, session.user, session.expiresAt);
      return cleanUser(session.user);
    })();
    sessionReadPromises.set(sessionId, lookup);
    try {
      return await lookup;
    } finally {
      if (sessionReadPromises.get(sessionId) === lookup) sessionReadPromises.delete(sessionId);
    }
  };

  const isPublicApi = (req: express.Request) =>
    (['GET', 'HEAD'].includes(req.method) && ['/products', '/packs', '/auth/session', '/download-project-zip', '/settings/volume-discounts'].includes(req.path)) ||
    (req.method === 'GET' && req.path === '/cron/collection-due-reminders') ||
    (req.method === 'POST' && ['/auth/register', '/auth/login', '/auth/admin', '/auth/google', '/auth/google/complete', '/auth/recovery-request', '/auth/logout'].includes(req.path)) ||
    (['GET', 'POST'].includes(req.method) && /^\/courier-tracking\/[A-Za-z0-9_-]{32,64}$/.test(req.path));

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    const origin = req.headers.origin;
    if (origin) {
      try {
        const originHost = new URL(origin).host;
        const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
        const directHost = String(req.headers.host || '').trim();
        const isAllowedProxyOrigin =
          originHost === directHost ||
          (forwardedHost && originHost === forwardedHost) ||
          originHost.endsWith('.run.app') ||
          originHost.endsWith('.google.com') ||
          originHost.startsWith('localhost:');
        if (!isAllowedProxyOrigin) {
          res.status(403).json({ error: 'Origine de requête refusée.' });
          return;
        }
      } catch {
        res.status(403).json({ error: 'Origine de requête invalide.' });
        return;
      }
    }
    if (isPublicApi(req)) {
      next();
      return;
    }

    void readSession(req).then((user) => {
      if (!user) {
        res.status(401).json({ error: 'Connexion requise.' });
        return;
      }

      // Update staff online heartbeat and sync latest granular permissions
      const managedStaff = store.staffAccounts.find(s => s.id === user.id);
      if (managedStaff) {
        managedStaff.lastSeenAt = new Date().toISOString();
        user.permissions = sanitizePermissions(managedStaff.permissions, managedStaff.role);
      } else if (user.role !== 'client' && user.role !== 'Super-Admin') {
        user.permissions = sanitizePermissions(user.permissions, user.role as StaffRole);
      }

      (req as AuthenticatedRequest).authenticatedUser = user;

    const role = user.role;
    const method = req.method;
    const route = req.path;
    const isSuperAdmin = role === 'Super-Admin';
    const effectivePermissions = sanitizePermissions(user.permissions, user.role as StaffRole);
    user.permissions = effectivePermissions;
    const hasPerm = (perm: StaffPermission) => isSuperAdmin || effectivePermissions.includes(perm);
    let allowed = false;

    if (/^\/products(?:\/|$)/.test(route)) {
      if (route.endsWith('/status')) allowed = hasStockPermission(user, 'stock_availability_manage');
      else if (route.endsWith('/media-upload-url') || route === '/products/bulk') allowed = hasCatalogPermission(user, 'catalog_manage');
      else if (/^\/products\/[^/]+$/.test(route)) allowed = method === 'GET' || hasCatalogPermission(user, 'catalog_manage');
      else allowed = method === 'GET' || hasCatalogPermission(user, 'catalog_manage');
    } else if (/^\/packs(?:\/|$)/.test(route)) {
      allowed = method === 'GET' || hasPerm('packs_manage');
    } else if (route === '/clients' || route.startsWith('/clients/')) {
      if (route.endsWith('/credit-terms')) allowed = method === 'PATCH' && hasPerm('clients_credit_manage');
      else if (route.endsWith('/assign')) allowed = method === 'PATCH' && hasPerm('clients_manage');
      else allowed = method === 'GET' ? hasPerm('clients_view') || hasPerm('clients_manage') || hasPerm('clients_credit_manage') : hasPerm('clients_manage');
    } else if (route === '/prospects' || route.startsWith('/prospects/')) {
      allowed = role !== 'client';
    } else if (route.startsWith('/quotes')) {
      allowed = method === 'GET' ? hasPerm('quotes_view') || hasPerm('quotes_manage') : hasPerm('quotes_manage');
    } else if (route.startsWith('/messages')) {
      allowed = method === 'GET'
        ? role === 'client' || hasPerm('messages_view')
        : role === 'client' || hasPerm('messages_send');
    } else if (route.startsWith('/orders')) {
      if (route.endsWith('/upload-pdf')) allowed = role === 'client' || hasPerm('orders_view') || hasPerm('orders_finance_view') || hasPerm('orders_finance_manage');
      else if (route.endsWith('/delivery-stage')) allowed = hasPerm('logistics_manage');
      else if (route.endsWith('/collection-reminders')) allowed = hasPerm('receivables_reminders_manage');
      else if (route.endsWith('/live-location')) {
        allowed = method === 'GET'
          ? role === 'client' || hasPerm('logistics_view') || hasPerm('logistics_manage')
          : hasPerm('logistics_manage');
      }
      else if (route.endsWith('/tracking-link')) allowed = hasPerm('logistics_manage');
      else if (route.endsWith('/finance')) allowed = [
        'orders_finance_manage', 'orders_invoice_correct', 'payments_manage', 'receivables_payments_manage',
        'receivables_reminders_manage', 'logistics_manage',
      ].some(permission => hasPerm(permission as StaffPermission));
      else if (route.endsWith('/phone-partial-agreement')) allowed = method === 'POST' && role !== 'client' && (hasPerm('logistics_manage') || hasPerm('orders_manage'));
      else if (/\/remainder-requests\/[^/]+\/respond$/.test(route)) allowed = method === 'POST' && role !== 'client' && (hasPerm('logistics_manage') || hasPerm('orders_manage'));
      else if (route.endsWith('/discount')) allowed = role !== 'client' && ['GET', 'PATCH'].includes(method);
      else if (route.endsWith('/payment')) allowed = hasPerm('payments_manage') || hasPerm('receivables_payments_manage');
      else if (route.includes('/mobile-payment')) allowed = role === 'client' || hasPerm('payments_manage');
      else if (route.endsWith('/expected-delivery')) allowed = role === 'client' || hasPerm('logistics_manage');
      else if (route.includes('/change-requests')) {
        allowed = method === 'POST'
          ? role === 'client'
          : method === 'PATCH' && (hasPerm('orders_confirm') || hasPerm('orders_cancel'));
      }
      else if (route.endsWith('/status')) allowed = role === 'client' || hasPerm('orders_confirm') || hasPerm('orders_cancel') || hasPerm('logistics_manage');
      else if (method === 'GET') allowed = role === 'client' || hasPerm('orders_view') || hasPerm('orders_create_for_client') || hasPerm('orders_confirm') || hasPerm('orders_cancel') || hasPerm('orders_finance_view') || hasPerm('orders_finance_manage') || hasPerm('orders_invoice_correct') || hasPerm('payments_manage') || hasPerm('logistics_view') || hasPerm('logistics_manage') || hasPerm('receivables_view') || hasPerm('receivables_payments_manage') || hasPerm('receivables_reminders_manage') || hasPerm('finance_view');
      else if (method === 'POST') allowed = role === 'client' || hasPerm('orders_create_for_client');
    } else if (route === '/events') {
      allowed = method === 'GET';
    } else if (route === '/auth/profile') {
      allowed = method === 'PATCH' && role === 'client';
    } else if (route === '/client/workspace') {
      allowed = role === 'client' && ['GET', 'PUT'].includes(method);
    } else if (route === '/events/announcement') {
      allowed = method === 'POST' && hasPerm('campaigns_manage');
    } else if (route === '/push/subscriptions' || route === '/push/unsubscribe') {
      allowed = method === 'POST';
    } else if (route === '/events/read') {
      allowed = method === 'POST';
    } else if (route === '/admin/stats') {
      allowed = hasPerm('stats_view');
    } else if (route === '/admin/commercial-accounts') {
      allowed = method === 'GET' && (hasPerm('stats_view') || role === 'Commercial');
    } else if (route === '/admin/settings/volume-discounts') {
      allowed = hasPerm('settings_manage');
    } else if (route === '/admin/stock/movements') {
      allowed = method === 'GET' && hasStockPermission(user, 'stock_view');
    } else if (route === '/admin/stock/batches') {
      allowed = method === 'GET' && hasStockPermission(user, 'stock_view');
    } else if (/^\/admin\/stock\/batches\/[^/]+\/status$/.test(route)) {
      allowed = method === 'PATCH' && hasStockPermission(user, 'stock_batches_manage');
    } else if (route === '/admin/stock/receive') {
      allowed = method === 'POST' && hasStockPermission(user, 'stock_receive');
    } else if (route === '/admin/couriers') {
      allowed = method === 'GET'
        ? hasPerm('logistics_view') || hasPerm('logistics_manage')
        : method === 'PUT' && hasPerm('logistics_manage');
    } else if (route === '/admin/collection-reminders') {
      allowed = method === 'GET'
        ? hasPerm('receivables_view') || hasPerm('receivables_payments_manage') || hasPerm('receivables_reminders_manage')
        : hasPerm('receivables_reminders_manage');
    } else if (route === '/admin/expenses' || route.startsWith('/admin/expenses/')) {
      allowed = method === 'GET' ? hasPerm('finance_view') || hasPerm('expenses_manage') : hasPerm('expenses_manage');
    } else if (route.startsWith('/admin/clients/')) {
      allowed = hasPerm('clients_view') || hasPerm('clients_manage') || hasPerm('stats_view');
    } else if (route === '/admin/logs' || route === '/admin/activity-logs') {
      allowed = method === 'GET' ? hasPerm('audit_view') : isSuperAdmin;
    } else if (route.startsWith('/admin/staff') || route === '/supabase/migration-sql' || route === '/auth/admin-password' || route === '/download-project-zip') {
      allowed = isSuperAdmin;
    }

      if (!allowed) {
        res.status(403).json({ error: 'Votre rôle ne permet pas cette action.' });
        return;
      }
      next();
    }).catch(next);
  });

  const sendPushNotifications = async (
    userIds: string[],
    title: string,
    message: string,
    url = '/#dashboard'
  ): Promise<{ configured: boolean; sentCount: number }> => {
    const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
    const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';
    const subject = process.env.VAPID_SUBJECT?.trim() || '';
    if (!persistence || !publicKey || !privateKey || !subject || userIds.length === 0) {
      return { configured: false, sentCount: 0 };
    }

    type PushSubscription = {
      endpoint: string;
      expirationTime?: number | null;
      keys: { p256dh: string; auth: string };
    };
    type WebPushClient = {
      sendNotification: (
        subscription: PushSubscription,
        payload: string,
        options: {
          TTL: number;
          urgency: 'normal';
          timeout: number;
          vapidDetails: { subject: string; publicKey: string; privateKey: string };
        }
      ) => Promise<unknown>;
    };

    let subscriptions: Awaited<ReturnType<SupabaseStorePersistence['listPushSubscriptions']>>;
    let webPush: WebPushClient;
    try {
      subscriptions = await persistence.listPushSubscriptions(userIds);
      webPush = requireFromProject('web-push') as WebPushClient;
    } catch (error) {
      console.warn('Push notifications unavailable:', error instanceof Error ? error.message : 'configuration missing');
      return { configured: false, sentCount: 0 };
    }

    if (subscriptions.length === 0) return { configured: true, sentCount: 0 };
    const payload = JSON.stringify({
      title: title.slice(0, 120),
      body: message.slice(0, 700),
      url,
      tag: `gloryday-${randomUUID().slice(0, 16)}`
    });
    let sentCount = 0;
    for (let offset = 0; offset < subscriptions.length; offset += 100) {
      const batch = subscriptions.slice(offset, offset + 100);
      const results = await Promise.allSettled(batch.map(async row => {
        try {
          await webPush.sendNotification(row.subscription, payload, {
            TTL: 60 * 60,
            urgency: 'normal',
            timeout: 5000,
            vapidDetails: { subject, publicKey, privateKey }
          });
          return true;
        } catch (error) {
          const statusCode = error && typeof error === 'object' && 'statusCode' in error
            ? Number((error as { statusCode?: unknown }).statusCode)
            : 0;
          if ((statusCode === 404 || statusCode === 410) && persistence) {
            await persistence.deletePushSubscriptionByEndpoint(row.endpoint).catch(() => {});
          }
          return false;
        }
      }));
      sentCount += results.filter(result => result.status === 'fulfilled' && result.value).length;
    }
    return { configured: true, sentCount };
  };

  const sendPushForNotification = async (notification: AppNotification, url = '/#dashboard') => {
    if (!notification.userId) return { configured: false, sentCount: 0 };
    return sendPushNotifications(
      [notification.userId],
      notification.title || 'Nouvelle information Gloryday Pharma',
      notification.message,
      url
    );
  };

  await migrateLegacyPasswords(store);
  if (persistence) await persistence.persist(store);
  saveStoreLocal(store);

  const normalizeActivityLogEntry = (raw: Partial<StaffActivityLog>): StaffActivityLog => {
    const id = raw.id || `log-${randomUUID()}`;
    const timestamp = raw.timestamp || new Date().toISOString();
    const userId = raw.userId || raw.actorId || 'system';
    const actionType = raw.actionType || raw.actionLabel || 'ACTION';
    const entityType = raw.entityType || raw.targetType || 'settings';
    const entityId = raw.entityId || raw.targetId || raw.targetLabel || 'global';
    const details = raw.details || '';
    const targetType = (['product', 'order', 'staff', 'settings', 'quote'].includes(String(raw.targetType || entityType))
      ? (raw.targetType || entityType)
      : 'settings') as StaffActivityLog['targetType'];
    return {
      id,
      userId,
      actionType,
      entityType,
      entityId,
      details,
      timestamp,
      actorId: raw.actorId || userId,
      actorName: raw.actorName || 'Collaborateur',
      actorRole: raw.actorRole || 'Super-Admin',
      category: raw.category || 'system',
      severity: raw.severity || 'info',
      actionLabel: raw.actionLabel || actionType,
      targetType,
      targetId: raw.targetId || entityId,
      targetLabel: raw.targetLabel || entityId,
      previousValue: raw.previousValue,
      newValue: raw.newValue,
    };
  };

  store.staffLogs = (store.staffLogs || []).map(normalizeActivityLogEntry);
  if (store.staffLogs.length === 0) {
    const nowIso = new Date().toISOString();
    const vd = sanitizeVolumeDiscountSettings(store.volumeDiscounts);
    store.staffLogs = [
      normalizeActivityLogEntry({
        id: `log-${randomUUID()}`,
        userId: 'staff-super-admin',
        actionType: 'VOLUME_DISCOUNT_INIT',
        entityType: 'settings',
        entityId: 'volume_discounts',
        timestamp: nowIso,
        actorId: 'staff-super-admin',
        actorName: 'Super-Admin',
        actorRole: 'Super-Admin',
        category: 'stock_price',
        severity: 'info',
        actionLabel: 'Initialisation paliers remise volume',
        targetType: 'settings',
        targetId: 'volume_discounts',
        targetLabel: 'Remises B2B sur volume',
        details: `Configuration active : Palier 1 (-${vd.tier1Percent}% dès ${vd.tier1Qty} u.), Palier 2 (-${vd.tier2Percent}% dès ${vd.tier2Qty} u.), Palier 3 (-${vd.tier3Percent}% dès ${vd.tier3Qty} u.).`,
        newValue: `${vd.tier1Qty}u (-${vd.tier1Percent}%) / ${vd.tier2Qty}u (-${vd.tier2Percent}%)`
      }),
      normalizeActivityLogEntry({
        id: `log-${randomUUID()}`,
        userId: 'staff-super-admin',
        actionType: 'CATALOG_STOCK_SYNC',
        entityType: 'product',
        entityId: 'catalog-all',
        timestamp: new Date(Date.now() - 120000).toISOString(),
        actorId: 'staff-super-admin',
        actorName: 'Super-Admin',
        actorRole: 'Super-Admin',
        category: 'stock_price',
        severity: 'info',
        actionLabel: 'Synchronisation catalogue médical',
        targetType: 'product',
        targetId: 'catalog-all',
        targetLabel: `Catalogue complet (${store.products.length} réf.)`,
        details: `Vérification des stocks initiaux et activation de la conversion automatique en demande de devis pour les articles à stock 0.`,
        newValue: `${store.products.length} produits actifs`
      })
    ];
    saveStoreLocal(store);
  }

  const appendStaffLog = (
    actor: User | { id: string; contactName?: string; facilityName?: string; role: AppRole } | undefined,
    entry: {
      actionType?: string;
      category: StaffLogCategory;
      severity?: StaffLogSeverity;
      actionLabel: string;
      targetType: StaffActivityLog['targetType'];
      targetId?: string;
      targetLabel: string;
      details: string;
      previousValue?: string;
      newValue?: string;
    }
  ): StaffActivityLog => {
    store.staffLogs ||= [];
    const nowIso = new Date().toISOString();
    const userId = actor?.id || 'system';
    const actionType = entry.actionType || entry.actionLabel;
    const entityType = entry.targetType;
    const entityId = entry.targetId || entry.targetLabel;
    const logEntry: StaffActivityLog = normalizeActivityLogEntry({
      id: `log-${randomUUID()}`,
      userId,
      actionType,
      entityType,
      entityId,
      details: entry.details,
      timestamp: nowIso,
      actorId: userId,
      actorName: actor?.contactName || actor?.facilityName || 'Collaborateur',
      actorRole: actor?.role || 'Super-Admin',
      category: entry.category,
      severity: entry.severity || 'info',
      actionLabel: entry.actionLabel,
      targetType: entry.targetType,
      targetId: entry.targetId || entityId,
      targetLabel: entry.targetLabel,
      previousValue: entry.previousValue,
      newValue: entry.newValue,
    });
    store.staffLogs.unshift(logEntry);
    if (store.staffLogs.length > 500) {
      store.staffLogs.length = 500;
    }
    return logEntry;
  };

  // ==========================================
  // 1. PRODUCTS & STOCKS ROUTES
  // ==========================================
  app.get('/api/settings/volume-discounts', (_req, res) => {
    const settings = sanitizeVolumeDiscountSettings(store.volumeDiscounts);
    store.volumeDiscounts = settings;
    setActiveVolumeDiscountSettings(settings);
    res.json(settings);
  });

  app.put('/api/admin/settings/volume-discounts', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser;
    const prev = sanitizeVolumeDiscountSettings(store.volumeDiscounts);
    const updated = sanitizeVolumeDiscountSettings(req.body);
    store.volumeDiscounts = updated;
    setActiveVolumeDiscountSettings(updated);
    appendStaffLog(user, {
      category: 'stock_price',
      severity: 'warning',
      actionLabel: 'Modification paliers remise volume',
      targetType: 'settings',
      targetLabel: 'Remises B2B sur volume',
      details: updated.enabled
        ? `Paliers mis à jour : -${updated.tier1Percent}% dès ${updated.tier1Qty} u., -${updated.tier2Percent}% dès ${updated.tier2Qty} u., -${updated.tier3Percent}% dès ${updated.tier3Qty} u.`
        : 'Remises automatiques sur volume désactivées.',
      previousValue: prev.enabled ? `${prev.tier1Qty}u (-${prev.tier1Percent}%) / ${prev.tier2Qty}u (-${prev.tier2Percent}%)` : 'Désactivé',
      newValue: updated.enabled ? `${updated.tier1Qty}u (-${updated.tier1Percent}%) / ${updated.tier2Qty}u (-${updated.tier2Percent}%)` : 'Désactivé'
    });
    await saveStore(store, persistence);
    res.json(updated);
  }));

  app.get('/api/products', asyncHandler(async (_req, res) => {
    if (persistence && Date.now() - productsLastRefreshAt >= productRefreshIntervalMs && !productsRefreshPromise) {
      const pendingRefresh = persistence.loadProducts()
        .then((products) => {
          store.products = products;
          productsLastRefreshAt = Date.now();
          return products;
        })
        .catch((error) => {
          productsLastRefreshAt = Date.now();
          console.warn('Lecture du catalogue Supabase impossible, conservation du dernier catalogue chargé :', error instanceof Error ? error.message : error);
          return store.products;
        });
      productsRefreshPromise = pendingRefresh;
      void pendingRefresh.finally(() => {
        if (productsRefreshPromise === pendingRefresh) productsRefreshPromise = null;
      });
      scheduleBackgroundTask(pendingRefresh, 'rafraîchissement du catalogue');
    }
    const user = await readSession(_req);
    const canViewStock = hasStockPermission(user, 'stock_view');
    const canViewStockCosts = hasStockPermission(user, 'stock_costs_view') || hasStockPermission(user, 'stock_costs_manage');
    const stockAwareProducts = store.products.map(enrichProductWithStockState);
    const customerCatalog = user?.role === 'client' || !user
      ? groupInventoryPackagingProducts(stockAwareProducts)
      : stockAwareProducts;
    const visibleProducts = customerCatalog.map((product) => {
      const enriched = product;
      const visibleProduct: Product = { ...enriched };
      if (!canViewStock) {
        // Expose only the customer-facing availability decision, never a stock count.
        const isGroupedFamily = enriched.variants.some((variant) => Boolean(variant.inventoryProductId));
        visibleProduct.availabilityToConfirm = isGroupedFamily
          ? Boolean(enriched.availabilityToConfirm)
          : (getTrackedProductStock(enriched) ?? 0) === 0;
        visibleProduct.status = 'disponible';
        delete visibleProduct.alertThreshold;
        delete visibleProduct.lowStockAlertThreshold;
        delete visibleProduct.quantityAvailable;
        delete visibleProduct.stockQuantity;
        delete visibleProduct.hasPhysicalStock;
      }
      if (!canViewStockCosts) {
        delete visibleProduct.purchasePrice;
        delete visibleProduct.purchasePriceVerified;
      }
      return visibleProduct;
    });
    res.json(visibleProducts);
  }));

  app.post('/api/products/media-upload-url', asyncHandler(async (req, res) => {
    if (!persistence) {
      res.status(503).json({ error: 'L’import de photos et de notices nécessite la connexion à Supabase Storage.' });
      return;
    }

    const kind = req.body?.kind;
    const contentType = String(req.body?.contentType || '').trim().toLowerCase();
    const fileSize = Number(req.body?.fileSize);
    const maxFileSize = 6 * 1024 * 1024;
    const allowedImageTypes = ['image/webp', 'image/jpeg', 'image/png'];
    const validType = kind === 'pdf'
      ? contentType === 'application/pdf'
      : kind === 'image' && allowedImageTypes.includes(contentType);

    if (!validType) {
      res.status(400).json({ error: 'Format de fichier non accepté. Utilisez une image WebP, JPEG, PNG ou un document PDF.' });
      return;
    }
    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > maxFileSize) {
      res.status(400).json({ error: 'Le fichier doit peser au maximum 6 Mo.' });
      return;
    }

    const upload = await persistence.createProductMediaUploadUrl(kind, contentType);
    res.status(201).json(upload);
  }));

  app.post('/api/packs/media-upload-url', asyncHandler(async (req, res) => {
    if (!persistence) {
      res.status(503).json({ error: 'L’import de photos de packs nécessite la connexion à Supabase Storage.' });
      return;
    }
    const contentType = String(req.body?.contentType || '').trim().toLowerCase();
    const fileSize = Number(req.body?.fileSize);
    const validType = ['image/webp', 'image/jpeg', 'image/png'].includes(contentType);
    if (!validType) {
      res.status(400).json({ error: 'Format non accepté. Utilisez une image WebP, JPEG ou PNG.' });
      return;
    }
    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 6 * 1024 * 1024) {
      res.status(400).json({ error: 'La photo optimisée doit peser au maximum 6 Mo.' });
      return;
    }
    const upload = await persistence.createProductMediaUploadUrl('image', contentType, 'pack');
    res.status(201).json(upload);
  }));

  app.post('/api/products', asyncHandler(async (req, res) => {
    const productData = req.body || {};
    if (productData.isPromotion && productData.promotionEndDate && !isValidDateOnly(productData.promotionEndDate)) {
      res.status(400).json({ error: 'La date de fin de la promotion est invalide.' });
      return;
    }
    const actor = (req as AuthenticatedRequest).authenticatedUser;
    const canAdjustStock = hasStockPermission(actor, 'stock_adjust');
    const canEditCost = hasStockPermission(actor, 'stock_costs_manage');
    const purchasePrice = Number(productData.purchasePrice ?? 0);
    if (canEditCost && (!Number.isFinite(purchasePrice) || purchasePrice < 0 || purchasePrice > 1_000_000_000)) {
      res.status(400).json({ error: 'Le prix d’achat doit être un montant valide et positif.' });
      return;
    }
    // New inventory is always recorded through the receipt workflow so it
    // receives an operator, timestamp, reason, lot and expiry trace.
    const initialStock = 0;
    const productReference = typeof productData.reference === 'string' && productData.reference.trim()
      ? productData.reference.trim().slice(0, 40)
      : nextProductReference(store.products, undefined, reservedProductReferences);
    if (productReference && isProductReferenceUnavailable(productReference, store.products, undefined, reservedProductReferences)) {
      res.status(409).json({ error: 'Cette référence catalogue est déjà utilisée.' });
      return;
    }
    const imageUrl = typeof productData.image === 'string' ? productData.image.trim() : '';
    const imageSourceUrl = typeof productData.imageSourceUrl === 'string' ? productData.imageSourceUrl.trim() : '';
    if ((imageUrl && !isHttpProductUrl(imageUrl)) || (imageSourceUrl && !isHttpProductUrl(imageSourceUrl))) {
      res.status(400).json({ error: 'La photo et sa source doivent être des liens web valides.' });
      return;
    }
    const productName = typeof productData.name === 'string' && productData.name.trim()
      ? productData.name.trim().slice(0, 255)
      : 'Nouveau Produit Médical';
    const brand = typeof productData.brand === 'string'
      ? productData.brand.trim().slice(0, 80) || undefined
      : inferProductBrand(productName);
    const newProduct: Product = {
      id: productData.id || `prod-${Date.now()}`,
      reference: productReference,
      name: productName,
      brand,
      manufacturer: typeof productData.manufacturer === 'string'
        ? productData.manufacturer.trim().slice(0, 160) || undefined
        : inferProductManufacturer(productName, brand),
      supplier: typeof productData.supplier === 'string' ? productData.supplier.trim().slice(0, 160) || undefined : undefined,
      imageSourceUrl: imageSourceUrl.slice(0, 500) || undefined,
      category: productData.category || 'Consommables médicaux',
      subcategory: productData.subcategory,
      specialty: productData.specialty,
      specifications: productData.specifications,
      variants: Array.isArray(productData.variants) && productData.variants.length > 0
        ? productData.variants
        : [{ label: 'Boîte standard', price: 7500 }],
      status: canAdjustStock && productData.status === 'rupture' ? 'rupture' : 'disponible',
      image: imageUrl || undefined,
      thumbnailUrl: productData.thumbnailUrl || imageUrl || undefined,
      pdfNoticeUrl: productData.pdfNoticeUrl,
      pdfNoticeName: productData.pdfNoticeName,
      description: productData.description,
      modeOfOperation: typeof productData.modeOfOperation === 'string' ? productData.modeOfOperation.trim().slice(0, 4000) || undefined : undefined,
      packagingNeedsReview: productData.packagingNeedsReview === true,
      isPromotion: productData.isPromotion,
      promotionEndDate: productData.isPromotion && isValidDateOnly(productData.promotionEndDate) ? productData.promotionEndDate : undefined,
      promotionTerms: productData.isPromotion && typeof productData.promotionTerms === 'string'
        ? productData.promotionTerms.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 250) || undefined
        : undefined,
      originalPrice: productData.originalPrice,
      discountPercentage: productData.discountPercentage,
      quantityAvailable: initialStock,
      stockQuantity: initialStock,
      hasPhysicalStock: initialStock > 0,
      alertThreshold: canAdjustStock ? (productData.alertThreshold ?? 15) : 15,
      lowStockAlertThreshold: canAdjustStock ? (productData.lowStockAlertThreshold ?? 15) : 15,
      purchasePrice: canEditCost ? Math.round(purchasePrice) : 0,
      purchasePriceVerified: canEditCost && productData.purchasePriceVerified === true && purchasePrice > 0
    };
    store.products.unshift(newProduct);
    const mainPrice = newProduct.variants[0]?.price ?? 0;
    const productLog = appendStaffLog(actor, {
      category: 'stock_price',
      severity: 'info',
      actionLabel: 'Création nouveau produit',
      targetType: 'product',
      targetId: newProduct.id,
      targetLabel: newProduct.name,
      details: `Ajout au catalogue (${newProduct.category}) · Prix : ${mainPrice > 0 ? `${mainPrice.toLocaleString('fr-FR')} FCFA` : 'Sur devis'} · Stock initial : ${initialStock} u.`,
      newValue: `${mainPrice.toLocaleString('fr-FR')} FCFA · Stock ${initialStock} u.`
    });
    if (persistence) {
      await persistence.persistProductMutation(newProduct, productLog);
      if (!process.env.VERCEL) saveStoreLocal(store);
    } else {
      saveStoreLocal(store);
    }
    res.status(201).json(enrichProductWithStockState(newProduct));
  }));

  app.post('/api/products/bulk', asyncHandler(async (req, res) => {
    const incoming = req.body?.products;
    if (!Array.isArray(incoming) || incoming.length === 0 || incoming.length > 500) {
      res.status(400).json({ error: 'Import invalide : sélectionnez entre 1 et 500 articles.' });
      return;
    }
    const actor = (req as AuthenticatedRequest).authenticatedUser;
    const hasStockFields = incoming.some((item: any) => item && typeof item === 'object' &&
      (item.quantityAvailable !== undefined || item.stockQuantity !== undefined || item.status !== undefined || item.alertThreshold !== undefined));
    if (hasStockFields && !hasStockPermission(actor, 'stock_adjust')) {
      res.status(403).json({ error: 'Le droit « Corriger le stock » est requis pour importer des quantités, seuils ou états de stock.' });
      return;
    }

    const normalizedItems: Array<{
      id?: string;
      reference?: string;
      name: string;
      brand?: string;
      manufacturer?: string;
      supplier?: string;
      image?: string;
      imageSourceUrl?: string;
      pdfNoticeUrl?: string;
      pdfNoticeName?: string;
      category?: string;
      subcategory?: string;
      description?: string;
      modeOfOperation?: string;
      packagingNeedsReview?: boolean;
      status?: 'disponible' | 'rupture';
      stock?: number;
      alertThreshold?: number;
      isPromotion?: boolean;
      originalPrice?: number;
      discountPercentage?: number;
      variants?: Product['variants'];
    }> = [];
    const seenKeys = new Set<string>();

    for (const [index, raw] of incoming.entries()) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        res.status(400).json({ error: `La ligne ${index + 1} du fichier n’est pas valide.` });
        return;
      }
      const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, 255) : '';
      const id = typeof raw.id === 'string' ? raw.id.trim().slice(0, 64) : '';
      const reference = typeof raw.reference === 'string' ? raw.reference.trim() : '';
      const brand = typeof raw.brand === 'string' ? raw.brand.trim() : undefined;
      const manufacturer = typeof raw.manufacturer === 'string' ? raw.manufacturer.trim() : undefined;
      const supplier = typeof raw.supplier === 'string' ? raw.supplier.trim() : undefined;
      const image = typeof raw.image === 'string' ? raw.image.trim() : undefined;
      const imageSourceUrl = typeof raw.imageSourceUrl === 'string' ? raw.imageSourceUrl.trim() : undefined;
      const pdfNoticeUrl = typeof raw.pdfNoticeUrl === 'string' ? raw.pdfNoticeUrl.trim() : undefined;
      const pdfNoticeName = typeof raw.pdfNoticeName === 'string' ? raw.pdfNoticeName.trim() : undefined;
      const modeOfOperation = typeof raw.modeOfOperation === 'string' ? raw.modeOfOperation.trim() : undefined;
      if (!name || (id && !/^[A-Za-z0-9_:-]+$/.test(id)) || reference.length > 40 || (brand && brand.length > 80) ||
          (manufacturer && manufacturer.length > 160) || (supplier && supplier.length > 160) || (image && image.length > 2000) || (imageSourceUrl && imageSourceUrl.length > 500) ||
          (pdfNoticeUrl && pdfNoticeUrl.length > 2000) || (pdfNoticeName && pdfNoticeName.length > 255) ||
          (modeOfOperation && modeOfOperation.length > 4000)) {
        res.status(400).json({ error: `Nom, identifiant ou référence invalide à la ligne ${index + 1}.` });
        return;
      }
      for (const [label, url] of [['image', image], ['source', imageSourceUrl], ['notice', pdfNoticeUrl]] as const) {
        if (!url) continue;
        try {
          const parsedSource = new URL(url);
          if (parsedSource.protocol !== 'https:' && parsedSource.protocol !== 'http:') throw new Error('URL invalide');
        } catch {
          const prefix = label === 'image' ? 'L’image' : label === 'notice' ? 'La notice PDF' : 'La source de la photo';
          res.status(400).json({ error: `${prefix} n’est pas une URL valide à la ligne ${index + 1}.` });
          return;
        }
      }
      const key = id ? `id:${id.toLowerCase()}` : `name:${name.toLocaleLowerCase('fr')}`;
      if (seenKeys.has(key)) {
        res.status(400).json({ error: `L’article « ${name} » apparaît plusieurs fois dans le fichier.` });
        return;
      }
      seenKeys.add(key);

      const rawStock = raw.quantityAvailable ?? raw.stockQuantity;
      const stock = rawStock === undefined ? undefined : Number(rawStock);
      if (stock !== undefined && (!Number.isFinite(stock) || stock < 0 || stock > 1_000_000)) {
        res.status(400).json({ error: `Quantité invalide à la ligne ${index + 1}.` });
        return;
      }

      let variants: Product['variants'] | undefined;
      if (raw.variants !== undefined) {
        if (!Array.isArray(raw.variants) || raw.variants.length > 25) {
          res.status(400).json({ error: `Les conditionnements sont invalides à la ligne ${index + 1}.` });
          return;
        }
        variants = [];
        for (const variant of raw.variants) {
          const label = typeof variant?.label === 'string' ? variant.label.trim().slice(0, 120) : '';
          const price = Number(variant?.price);
          if (!label || !Number.isFinite(price) || price < 0 || price > 1_000_000_000) {
            res.status(400).json({ error: `Prix ou conditionnement invalide à la ligne ${index + 1}.` });
            return;
          }
          variants.push({
            label,
            price: Math.round(price),
            ...(Number.isFinite(Number(variant.originalPrice)) && Number(variant.originalPrice) > 0
              ? { originalPrice: Math.round(Number(variant.originalPrice)) }
              : {}),
            ...(Number.isFinite(Number(variant.discountPercentage)) && Number(variant.discountPercentage) > 0
              ? { discountPercentage: Math.min(100, Math.round(Number(variant.discountPercentage))) }
              : {})
          });
        }
      }

      const discount = raw.discountPercentage === undefined ? undefined : Number(raw.discountPercentage);
      const originalPrice = raw.originalPrice === undefined ? undefined : Number(raw.originalPrice);
      const alertThreshold = raw.alertThreshold === undefined ? undefined : Number(raw.alertThreshold);
      if ((discount !== undefined && (!Number.isFinite(discount) || discount < 0 || discount > 100)) ||
          (originalPrice !== undefined && (!Number.isFinite(originalPrice) || originalPrice < 0 || originalPrice > 1_000_000_000)) ||
          (alertThreshold !== undefined && (!Number.isFinite(alertThreshold) || alertThreshold < 0 || alertThreshold > 1_000_000))) {
        res.status(400).json({ error: `Remise, prix ou seuil de stock invalide à la ligne ${index + 1}.` });
        return;
      }

      normalizedItems.push({
        ...(id ? { id } : {}),
        ...(reference ? { reference } : {}),
        name,
        ...(brand !== undefined ? { brand: brand || undefined } : {}),
        ...(manufacturer !== undefined ? { manufacturer: manufacturer || undefined } : {}),
        ...(supplier !== undefined ? { supplier: supplier || undefined } : {}),
        ...(image !== undefined ? { image: image || undefined } : {}),
        ...(imageSourceUrl !== undefined ? { imageSourceUrl: imageSourceUrl || undefined } : {}),
        ...(pdfNoticeUrl !== undefined ? { pdfNoticeUrl: pdfNoticeUrl || undefined } : {}),
        ...(pdfNoticeName !== undefined ? { pdfNoticeName: pdfNoticeName || undefined } : {}),
        ...(typeof raw.category === 'string' && raw.category.trim() ? { category: raw.category.trim().slice(0, 128) } : {}),
        ...(typeof raw.subcategory === 'string' ? { subcategory: raw.subcategory.trim().slice(0, 128) } : {}),
        ...(typeof raw.description === 'string' ? { description: raw.description.slice(0, 4_000) } : {}),
        ...(modeOfOperation !== undefined ? { modeOfOperation } : {}),
        ...(typeof raw.packagingNeedsReview === 'boolean' ? { packagingNeedsReview: raw.packagingNeedsReview } : {}),
        ...(raw.status === 'disponible' || raw.status === 'rupture' ? { status: raw.status } : {}),
        ...(stock !== undefined ? { stock: Math.round(stock) } : {}),
        ...(alertThreshold !== undefined ? { alertThreshold: Math.round(alertThreshold) } : {}),
        ...(typeof raw.isPromotion === 'boolean' ? { isPromotion: raw.isPromotion } : {}),
        ...(originalPrice !== undefined ? { originalPrice: Math.round(originalPrice) } : {}),
        ...(discount !== undefined ? { discountPercentage: Math.round(discount) } : {}),
        ...(variants ? { variants } : {})
      });
    }

    const nextProducts = [...store.products];
    let updatedCount = 0;
    let createdCount = 0;
    const importedProducts: Product[] = [];
    for (const item of normalizedItems) {
      const idMatch = item.id
        ? nextProducts.findIndex(product => product.id.toLowerCase() === item.id?.toLowerCase())
        : -1;
      const referenceMatch = item.reference
        ? nextProducts.findIndex(product => product.reference?.trim().toLocaleLowerCase('fr') === item.reference?.toLocaleLowerCase('fr'))
        : -1;
      const nameMatch = nextProducts.findIndex(product => product.name.trim().toLocaleLowerCase('fr') === item.name.toLocaleLowerCase('fr'));
      const matchedIndexes = [idMatch, referenceMatch, nameMatch].filter(index => index >= 0);
      if (new Set(matchedIndexes).size > 1) {
        res.status(409).json({ error: `L’identifiant, la référence et le nom de « ${item.name} » désignent des produits différents.` });
        return;
      }
      const existingIndex = idMatch >= 0 ? idMatch : referenceMatch >= 0 ? referenceMatch : nameMatch;
      const existing = existingIndex >= 0 ? nextProducts[existingIndex] : undefined;
      const duplicateReference = item.reference
        ? nextProducts.find(product => product.id !== existing?.id && normalizeProductReference(product.reference) === normalizeProductReference(item.reference))
        : undefined;
      if (duplicateReference || (item.reference && isProductReferenceUnavailable(item.reference, nextProducts, existing?.id, reservedProductReferences))) {
        const conflictingProduct = duplicateReference || nextProducts.find((product) =>
          product.id !== existing?.id && normalizeProductReference(product.reference) === normalizeProductReference(item.reference));
        const conflictName = conflictingProduct?.name || 'un ancien produit conservé pour l’historique';
        res.status(409).json({ error: `La référence « ${item.reference} » est déjà attribuée au produit « ${conflictName} ».` });
        return;
      }
      const resolvedReference = item.reference || existing?.reference || nextProductReference(nextProducts, undefined, reservedProductReferences);
      const stock = item.stock ?? (existing ? (getTrackedProductStock(existing) ?? 0) : 0);
      const product: Product = enrichProductWithStockState({
        ...(existing || {} as Product),
        id: existing?.id || item.id || `prod-${randomUUID()}`,
        reference: resolvedReference,
        name: item.name,
        ...(item.brand !== undefined ? { brand: item.brand || undefined } : existing?.brand ? { brand: existing.brand } : { brand: inferProductBrand(item.name) }),
        ...(item.manufacturer !== undefined ? { manufacturer: item.manufacturer || undefined } : existing?.manufacturer ? { manufacturer: existing.manufacturer } : { manufacturer: inferProductManufacturer(item.name, item.brand || existing?.brand) }),
        ...(item.supplier !== undefined ? { supplier: item.supplier || undefined } : existing?.supplier ? { supplier: existing.supplier } : {}),
        ...(item.image !== undefined ? { image: item.image || undefined, thumbnailUrl: item.image || undefined } : existing?.image ? { image: existing.image } : {}),
        ...(item.imageSourceUrl !== undefined ? { imageSourceUrl: item.imageSourceUrl || undefined } : existing?.imageSourceUrl ? { imageSourceUrl: existing.imageSourceUrl } : {}),
        ...(item.pdfNoticeUrl !== undefined ? { pdfNoticeUrl: item.pdfNoticeUrl || undefined } : existing?.pdfNoticeUrl ? { pdfNoticeUrl: existing.pdfNoticeUrl } : {}),
        ...(item.pdfNoticeName !== undefined ? { pdfNoticeName: item.pdfNoticeName || undefined } : existing?.pdfNoticeName ? { pdfNoticeName: existing.pdfNoticeName } : {}),
        category: item.category || existing?.category || 'Consommables médicaux',
        ...(item.subcategory !== undefined ? { subcategory: item.subcategory || undefined } : {}),
        ...(item.description !== undefined ? { description: item.description || undefined } : {}),
        ...(item.modeOfOperation !== undefined ? { modeOfOperation: item.modeOfOperation || undefined } : {}),
        packagingNeedsReview: item.packagingNeedsReview ?? existing?.packagingNeedsReview ?? true,
        variants: item.variants?.length ? item.variants : existing?.variants?.length ? existing.variants : [{ label: 'Boîte standard', price: 0 }],
        status: item.status || existing?.status || 'disponible',
        ...(item.isPromotion !== undefined ? { isPromotion: item.isPromotion } : {}),
        ...(item.originalPrice !== undefined ? { originalPrice: item.originalPrice } : {}),
        ...(item.discountPercentage !== undefined ? { discountPercentage: item.discountPercentage } : {}),
        ...(item.alertThreshold !== undefined ? { alertThreshold: item.alertThreshold } : {}),
        quantityAvailable: stock,
        stockQuantity: stock,
        hasPhysicalStock: stock > 0 && (item.status || existing?.status) !== 'rupture'
      });
      if (existingIndex >= 0) {
        nextProducts[existingIndex] = product;
        updatedCount += 1;
      } else {
        nextProducts.unshift(product);
        createdCount += 1;
      }
      importedProducts.push(product);
    }

    const originalProducts = store.products;
    store.products = nextProducts;
    appendStaffLog(actor, {
      actionType: 'CATALOG_EXCEL_IMPORT',
      category: 'stock_price',
      severity: 'info',
      actionLabel: 'Import Excel Catalogue & Stocks',
      targetType: 'product',
      targetId: 'catalog-excel-bulk',
      targetLabel: `${updatedCount + createdCount} article(s) synchronisé(s)`,
      details: `Import catalogue validé : ${updatedCount} article(s) mis à jour et ${createdCount} créé(s).`,
      newValue: `${updatedCount} mis à jour · ${createdCount} créés`
    });
    try {
      await saveStore(store, persistence);
    } catch (error) {
      store.products = originalProducts;
      throw error;
    }

    res.json({
      success: true,
      updatedCount,
      createdCount,
      products: store.products.map(product => {
        const visibleProduct = enrichProductWithStockState(product);
        if (!hasStockPermission(actor, 'stock_costs_view') && !hasStockPermission(actor, 'stock_costs_manage')) {
          delete visibleProduct.purchasePrice;
          delete visibleProduct.purchasePriceVerified;
        }
        return visibleProduct;
      })
    });
  }));

  app.put('/api/products/:id', asyncHandler(async (req, res) => {
    const { id } = req.params;
    // Vercel may reuse a warm instance whose in-memory catalogue is older than
    // another admin's edit. Refresh this one row before merging the request so
    // an unrelated edit cannot restore stale variants or product details.
    if (persistence) {
      const latestProducts = await persistence.loadProductsByIds([id]);
      const latestProduct = latestProducts.find(product => product.id === id);
      const localIndex = store.products.findIndex(product => product.id === id);
      if (latestProduct && localIndex >= 0) store.products[localIndex] = latestProduct;
      else if (!latestProduct && localIndex >= 0) {
        res.status(404).json({ error: 'Ce produit a été supprimé. Actualisez le catalogue.' });
        return;
      }
    }
    const idx = store.products.findIndex(p => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Produit introuvable' });
      return;
    }
    const previousProduct = store.products[idx];
    let nextProductName = previousProduct.name;
    if (req.body?.name !== undefined) {
      if (typeof req.body.name !== 'string') {
        res.status(400).json({ error: 'Le nom du produit doit être un texte.' });
        return;
      }
      const cleanedName = req.body.name
        .normalize('NFC')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      nextProductName = Array.from(cleanedName).slice(0, 255).join('');
      if (!nextProductName) {
        res.status(400).json({ error: 'Le nom du produit ne peut pas être vide.' });
        return;
      }
    }
    if (req.body?.isPromotion !== false && req.body?.promotionEndDate !== undefined
        && req.body.promotionEndDate !== '' && !isValidDateOnly(req.body.promotionEndDate)) {
      res.status(400).json({ error: 'La date de fin de la promotion est invalide.' });
      return;
    }
    const previousStaffLogs = [...(store.staffLogs || [])];
    const actor = (req as AuthenticatedRequest).authenticatedUser;
    const canEditCost = hasStockPermission(actor, 'stock_costs_manage');
    const canAdjustStock = hasStockPermission(actor, 'stock_adjust');
    const requestedPurchasePrice = req.body?.purchasePrice;
    if (canEditCost && requestedPurchasePrice !== undefined &&
        (!Number.isFinite(Number(requestedPurchasePrice)) || Number(requestedPurchasePrice) < 0 || Number(requestedPurchasePrice) > 1_000_000_000)) {
      res.status(400).json({ error: 'Le prix d’achat doit être un montant valide et positif.' });
      return;
    }
    const prevPrice = previousProduct.variants?.[0]?.price ?? 0;
    const prevStock = getTrackedProductStock(previousProduct) ?? 0;
    const {
      quantityAvailable: _ignoredQuantity,
      stockQuantity: _ignoredStockQuantity,
      stockAdjustment: _ignoredStockAdjustment,
      purchasePrice: _ignoredPurchasePrice,
      purchasePriceVerified: _ignoredPurchasePriceVerified,
      status: _ignoredStatus,
      alertThreshold: _ignoredAlertThreshold,
      lowStockAlertThreshold: _ignoredLowStockAlertThreshold,
      ...productFields
    } = req.body || {};
    const requestedReference = typeof req.body?.reference === 'string' ? req.body.reference.trim().slice(0, 40) : '';
    const productReference = requestedReference || previousProduct.reference || nextProductReference(store.products, id, reservedProductReferences);
    if (isProductReferenceUnavailable(productReference, store.products, id, reservedProductReferences)) {
      res.status(409).json({ error: 'Cette référence catalogue est déjà utilisée.' });
      return;
    }
    for (const [label, value] of [['photo', req.body?.image], ['source de la photo', req.body?.imageSourceUrl]] as const) {
      const existingValue = label === 'photo' ? previousProduct.image : previousProduct.imageSourceUrl;
      if (typeof value === 'string' && value.trim() && !isHttpProductUrl(value.trim()) && value.trim() !== existingValue?.trim()) {
        res.status(400).json({ error: `Le lien de la ${label} doit être une URL web valide.` });
        return;
      }
    }
    const merged: Product = {
      ...previousProduct,
      ...productFields,
      // Keep edits to the name deterministic for every caller, including
      // imports or API clients that do not use the product form.
      name: nextProductName,
      reference: productReference,
      brand: typeof req.body?.brand === 'string' ? req.body.brand.trim().slice(0, 80) || undefined : previousProduct.brand,
      manufacturer: typeof req.body?.manufacturer === 'string' ? req.body.manufacturer.trim().slice(0, 160) || undefined : previousProduct.manufacturer,
      supplier: typeof req.body?.supplier === 'string' ? req.body.supplier.trim().slice(0, 160) || undefined : previousProduct.supplier,
      imageSourceUrl: typeof req.body?.imageSourceUrl === 'string' ? req.body.imageSourceUrl.trim().slice(0, 500) || undefined : previousProduct.imageSourceUrl,
      promotionEndDate: req.body?.isPromotion === false
        ? undefined
        : req.body?.promotionEndDate !== undefined
          ? (isValidDateOnly(req.body.promotionEndDate) ? req.body.promotionEndDate : undefined)
          : previousProduct.promotionEndDate,
      promotionTerms: req.body?.isPromotion === false
        ? undefined
        : typeof req.body?.promotionTerms === 'string'
          ? req.body.promotionTerms.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 250) || undefined
          : previousProduct.promotionTerms,
      ...(canAdjustStock && req.body?.status !== undefined ? { status: req.body.status } : {}),
      ...(canAdjustStock && req.body?.alertThreshold !== undefined ? { alertThreshold: req.body.alertThreshold } : {}),
      ...(canAdjustStock && req.body?.lowStockAlertThreshold !== undefined ? { lowStockAlertThreshold: req.body.lowStockAlertThreshold } : {}),
      ...(canEditCost && Number.isFinite(Number(req.body?.purchasePrice)) ? { purchasePrice: Math.max(0, Math.round(Number(req.body.purchasePrice))) } : {}),
      ...(canEditCost && (req.body?.purchasePrice !== undefined || typeof req.body?.purchasePriceVerified === 'boolean') ? {
        purchasePriceVerified: req.body?.purchasePriceVerified === true
          && Number(req.body?.purchasePrice ?? previousProduct.purchasePrice) > 0
      } : {}),
      id
    };
    // Product metadata edits never change inventory. Dedicated stock routes
    // record every intentional stock change in the movement ledger.
    setTrackedProductStock(merged, prevStock);
    store.products[idx] = enrichProductWithStockState(merged);
    const updatedProduct = store.products[idx];
    const newPrice = updatedProduct.variants?.[0]?.price ?? 0;
    const newStock = getTrackedProductStock(updatedProduct) ?? 0;
    const priceChanged = prevPrice !== newPrice;
    const nameChanged = previousProduct.name !== updatedProduct.name;
    const stockChanged = prevStock !== newStock;
    const productLog = appendStaffLog(actor, {
      category: 'stock_price',
      severity: priceChanged ? 'warning' : 'info',
      actionLabel: priceChanged ? 'Modification prix produit' : nameChanged ? 'Renommage du produit' : stockChanged ? 'Modification stock produit' : 'Modification fiche produit',
      targetType: 'product',
      targetId: updatedProduct.id,
      targetLabel: updatedProduct.name,
      details: `${nameChanged ? `Nom « ${previousProduct.name} » -> « ${updatedProduct.name} » · ` : ''}Mise à jour de la fiche produit (${updatedProduct.category}) : Prix ${prevPrice.toLocaleString('fr-FR')} -> ${newPrice.toLocaleString('fr-FR')} FCFA · Stock ${prevStock} -> ${newStock} u.`,
      previousValue: `${prevPrice.toLocaleString('fr-FR')} FCFA · ${prevStock} u.`,
      newValue: `${newPrice.toLocaleString('fr-FR')} FCFA · ${newStock} u.`
    });
    try {
      if (persistence) {
        await persistence.persistProductMutation(updatedProduct, productLog);
        // Confirm the saved variant rows from Supabase before returning success;
        // the UI must not close on an unverified or stale in-memory value.
        const persistedProducts = await persistence.loadProductsByIds([id]);
        const persistedProduct = persistedProducts.find(product => product.id === id);
        if (!persistedProduct) throw new Error('Supabase n’a pas renvoyé la fiche produit après sa sauvegarde.');
        store.products[idx] = enrichProductWithStockState(persistedProduct);
        if (!process.env.VERCEL) saveStoreLocal(store);
      } else {
        saveStoreLocal(store);
      }
    } catch (error) {
      store.products[idx] = previousProduct;
      store.staffLogs = previousStaffLogs;
      throw error;
    }
    const canViewCosts = hasStockPermission(actor, 'stock_costs_view') || canEditCost;
    const visibleUpdatedProduct = { ...store.products[idx] };
    if (!canViewCosts) {
      delete visibleUpdatedProduct.purchasePrice;
      delete visibleUpdatedProduct.purchasePriceVerified;
    }
    res.json(visibleUpdatedProduct);
  }));

  app.get('/api/admin/stock/movements', asyncHandler(async (req, res) => {
    const rawProductId = req.query.productId;
    const productId = typeof rawProductId === 'string' ? rawProductId.trim() : undefined;
    const offset = Math.max(0, Math.trunc(Number(req.query.offset) || 0));
    const limit = Math.min(500, Math.max(1, Math.trunc(Number(req.query.limit) || 200)));
    try {
      if (persistence) {
        res.json(await persistence.listStockMovements(productId, offset, limit));
      } else {
        const filtered = (store.stockMovements || [])
          .filter(movement => !productId || movement.productId === productId)
          .sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
        res.json({ movements: filtered.slice(offset, offset + limit), hasMore: filtered.length > offset + limit });
      }
    } catch (error) {
      if (isStockLedgerMigrationError(error)) {
        res.status(503).json({ error: 'Le journal de stock n’est pas encore créé dans Supabase. Appliquez les migrations 20261102000001_stock_movement_ledger.sql et 20261102000002_order_stock_movements.sql.' });
        return;
      }
      throw error;
    }
  }));

  app.get('/api/admin/stock/batches', asyncHandler(async (req, res) => {
    const rawProductId = req.query.productId;
    const productId = typeof rawProductId === 'string' ? rawProductId.trim() : undefined;
    try {
      const batches = persistence
        ? await persistence.listStockBatches(productId)
        : [...(store.stockBatches || [])]
            .filter(batch => !productId || batch.productId === productId)
            .sort((left, right) => right.receivedDate.localeCompare(left.receivedDate))
            .slice(0, 2000);
      const user = (req as AuthenticatedRequest).authenticatedUser!;
      const canViewCosts = hasStockPermission(user, 'stock_costs_view') || hasStockPermission(user, 'stock_costs_manage');
      res.json({ batches: batches.map(batch => {
        if (canViewCosts) return batch;
        const { purchasePrice: _restrictedCost, ...visibleBatch } = batch;
        return visibleBatch;
      }) });
    } catch (error) {
      if (isStockLedgerMigrationError(error)) {
        res.status(503).json({ error: 'Le registre des lots n’est pas encore créé dans Supabase. Appliquez la migration 20261103000001_stock_batch_receipts.sql.' });
        return;
      }
      throw error;
    }
  }));

  app.patch('/api/admin/stock/batches/:batchId/status', asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId || '').trim();
    const movementId = typeof req.body?.movementId === 'string' ? req.body.movementId.trim() : '';
    const targetStatus = req.body?.targetStatus;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(batchId) ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(movementId) ||
        !['disponible', 'quarantaine', 'detruit'].includes(targetStatus) || reason.length < 3) {
      res.status(400).json({ error: 'Choisissez un état valide et indiquez un motif de 3 à 500 caractères.' });
      return;
    }

    const actor = (req as AuthenticatedRequest).authenticatedUser!;
    const batchIndex = (store.stockBatches || []).findIndex(batch => batch.id === batchId);
    if (batchIndex < 0) {
      res.status(404).json({ error: 'Lot introuvable.' });
      return;
    }
    const batch = store.stockBatches[batchIndex];
    const productIndex = store.products.findIndex(product => product.id === batch.productId);
    if (productIndex < 0) {
      res.status(404).json({ error: 'Produit associé au lot introuvable.' });
      return;
    }
    if (batch.quantityRemaining === undefined) {
      res.status(409).json({ error: 'Ce lot historique doit être rapproché par inventaire physique avant de changer son état.' });
      return;
    }
    if (batch.status === 'detruit' && targetStatus !== 'detruit') {
      res.status(409).json({ error: 'Un lot détruit ne peut pas être réactivé.' });
      return;
    }
    if (targetStatus === 'disponible' && (batch.status !== 'quarantaine' || (batch.expiryDate && batch.expiryDate < new Date().toISOString().slice(0, 10)))) {
      res.status(409).json({ error: 'Seul un lot non périmé en quarantaine peut être remis en disponibilité.' });
      return;
    }
    if (batch.status === targetStatus) {
      res.json({ success: true, batch, product: store.products[productIndex], movement: null });
      return;
    }

    const product = store.products[productIndex];
    const previousBatchSnapshot = { ...batch };
    const previousProductSnapshot = { ...product };
    const previousMovementsSnapshot = [...(store.stockMovements || [])];
    const previousStaffLogsSnapshot = [...(store.staffLogs || [])];
    const previousQuantity = Math.max(0, Number(product.quantityAvailable ?? product.stockQuantity ?? 0));
    let delta = 0;
    if (targetStatus === 'disponible') delta = batch.quantityRemaining;
    else if (batch.status === 'disponible') delta = -batch.quantityRemaining;
    const nextQuantity = previousQuantity + delta;
    if (!Number.isSafeInteger(nextQuantity) || nextQuantity < 0 || nextQuantity > 2147483647) {
      res.status(409).json({ error: 'Le stock disponible ne permet pas ce changement. Faites un inventaire par lot.' });
      return;
    }

    const savedStatus = targetStatus as 'disponible' | 'quarantaine' | 'detruit';
    let movement: StockMovement | null = null;
    const now = new Date().toISOString();
    if (delta !== 0) {
      movement = {
        id: movementId,
        productId: product.id,
        productName: product.name,
        type: 'ajustement',
        quantity: Math.abs(delta),
        previousQuantity,
        newQuantity: nextQuantity,
        reason,
        lotNumber: batch.lotNumber || undefined,
        date: now,
        performedBy: actor.contactName || actor.facilityName || actor.phone || 'Collaborateur',
        performedById: actor.id,
        performedByRole: actor.role,
      };
    }

    try {
      if (persistence) {
        const result = await persistence.updateStockBatchStatus({
          batchId,
          targetStatus: savedStatus,
          reason,
          movementId,
          performedById: actor.id,
          performedBy: actor.contactName || actor.facilityName || actor.phone || 'Collaborateur',
          performedByRole: actor.role,
        });
        store.stockBatches[batchIndex] = result.batch;
        store.products[productIndex] = enrichProductWithStockState({
          ...product,
          quantityAvailable: result.quantity,
          stockQuantity: result.quantity,
          status: result.quantity > 0 ? (savedStatus === 'disponible' ? 'disponible' : product.status) : 'rupture',
        });
        if (result.movement) store.stockMovements = [result.movement, ...(store.stockMovements || []).filter(item => item.id !== result.movement!.id)].slice(0, 2000);
        movement = result.movement;
      } else {
        const priorMovement = (store.stockMovements || []).find(item => item.id === movementId);
        if (priorMovement) {
          if (priorMovement.productId !== product.id || priorMovement.type !== 'ajustement' || priorMovement.lotNumber !== batch.lotNumber) {
            res.status(409).json({ error: 'Cet identifiant de mouvement a déjà été utilisé pour une autre opération.' });
            return;
          }
          movement = priorMovement;
        }
        store.stockBatches[batchIndex] = {
          ...batch,
          status: savedStatus,
          statusReason: reason,
          statusUpdatedAt: now,
          statusUpdatedBy: actor.contactName || actor.facilityName || 'Collaborateur',
          ...(savedStatus === 'detruit' ? {
            quantityDestroyed: Number(batch.quantityDestroyed || 0) + batch.quantityRemaining,
            quantityRemaining: 0,
          } : {}),
        };
        store.products[productIndex] = enrichProductWithStockState({
          ...product,
          quantityAvailable: nextQuantity,
          stockQuantity: nextQuantity,
          status: nextQuantity > 0 ? (savedStatus === 'disponible' ? 'disponible' : product.status) : 'rupture',
        });
        if (movement) store.stockMovements = [movement, ...(store.stockMovements || []).filter(item => item.id !== movement!.id)].slice(0, 2000);
      }

      appendStaffLog(actor, {
        category: 'stock_price',
        severity: savedStatus === 'detruit' ? 'critical' : savedStatus === 'quarantaine' ? 'warning' : 'info',
        actionLabel: savedStatus === 'disponible' ? 'Réactivation d’un lot' : savedStatus === 'detruit' ? 'Destruction d’un lot' : 'Mise en quarantaine d’un lot',
        targetType: 'product',
        targetId: product.id,
        targetLabel: `${product.name} · lot ${batch.lotNumber || batch.id}`,
        details: `État du lot : ${batch.status || 'disponible'} → ${savedStatus}. Motif : ${reason}. Stock vendable : ${previousQuantity} → ${persistence ? store.products[productIndex].quantityAvailable : nextQuantity} unité(s).`,
        previousValue: `${batch.status || 'disponible'} · ${batch.quantityRemaining} unité(s) restantes`,
        newValue: `${savedStatus} · ${store.products[productIndex].quantityAvailable ?? 0} unité(s) vendables`,
      });
      if (persistence) {
        try { await saveStore(store, persistence); }
        catch (error) { console.error('État du lot enregistré, mais le journal général n’a pas pu être synchronisé :', error); }
      } else {
        await saveStore(store, persistence);
      }
      res.json({ success: true, batch: store.stockBatches[batchIndex], product: store.products[productIndex], movement });
    } catch (error) {
      // The local JSON store is not transactional. Restore in-memory state if
      // its write failed, so the UI cannot observe an operation we reported
      // as failed.
      if (!persistence) {
        store.stockBatches[batchIndex] = previousBatchSnapshot;
        store.products[productIndex] = previousProductSnapshot;
        store.stockMovements = previousMovementsSnapshot;
        store.staffLogs = previousStaffLogsSnapshot;
      }
      if (isStockLedgerMigrationError(error)) {
        res.status(503).json({ error: 'Le suivi des quantités par lot n’est pas encore installé dans Supabase. Appliquez la migration 20261103000002_stock_batch_remaining_fefo.sql.' });
        return;
      }
      throw error;
    }
  }));

  app.post('/api/admin/stock/receive', asyncHandler(async (req, res) => {
    const productId = typeof req.body?.productId === 'string' ? req.body.productId.trim() : '';
    const linkedOrderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim() : '';
    const movementId = typeof req.body?.movementId === 'string' ? req.body.movementId.trim() : '';
    const quantity = req.body?.quantity;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
    const lotNumber = typeof req.body?.lotNumber === 'string' ? req.body.lotNumber.trim().slice(0, 100) : '';
    const expiryDate = typeof req.body?.expiryDate === 'string' ? req.body.expiryDate.trim() : '';
    const expiryNotApplicable = req.body?.expiryNotApplicable === true;
    const supplierName = typeof req.body?.supplierName === 'string' ? req.body.supplierName.trim().slice(0, 160) : '';
    const supplierReference = typeof req.body?.supplierReference === 'string' ? req.body.supplierReference.trim().slice(0, 160) : '';
    const purchasePrice = req.body?.purchasePrice;
    const expiryTimestamp = expiryDate ? Date.parse(`${expiryDate}T00:00:00.000Z`) : 0;
    const validExpiryDate = !expiryDate || (
      /^\d{4}-\d{2}-\d{2}$/.test(expiryDate) && Number.isFinite(expiryTimestamp) &&
      new Date(expiryTimestamp).toISOString().slice(0, 10) === expiryDate
    );
    if (!productId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(movementId) ||
        !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000000 || reason.length < 3 ||
        !validExpiryDate ||
        (req.body?.expiryNotApplicable !== undefined && typeof req.body.expiryNotApplicable !== 'boolean') ||
        (!expiryDate && !expiryNotApplicable) ||
        (expiryDate && expiryNotApplicable) ||
        (expiryDate && expiryDate < new Date().toISOString().slice(0, 10)) ||
        (purchasePrice !== undefined && (!Number.isSafeInteger(purchasePrice) || purchasePrice < 0))) {
      res.status(400).json({ error: 'Vérifiez la quantité, la date de péremption, le coût et le motif de réception.' });
      return;
    }
    const actor = (req as AuthenticatedRequest).authenticatedUser!;
    const linkedOrderIndex = linkedOrderId ? store.orders.findIndex(order => order.id === linkedOrderId) : -1;
    if (linkedOrderId && linkedOrderIndex === -1) {
      res.status(404).json({ error: 'La commande à réapprovisionner est introuvable. Actualisez la liste puis réessayez.' });
      return;
    }
    const linkedOrder = linkedOrderIndex >= 0 ? store.orders[linkedOrderIndex] : undefined;
    if (linkedOrder && linkedOrder.isDemoOrder) {
      res.status(409).json({ error: 'Une commande de démonstration ne peut pas réserver le stock réel.' });
      return;
    }
    if (linkedOrder && linkedOrder.status === 'Annulée') {
      res.status(409).json({ error: 'Cette commande est annulée. Enregistrez la réception en stock général.' });
      return;
    }
    if (linkedOrder && !linkedOrder.items.some(item => item.productId === productId && item.isDeferredStock && !item.isQuote && Number(item.price) > 0)) {
      res.status(409).json({ error: 'Cette commande ne comporte plus de reliquat réapprovisionnable pour ce produit. Actualisez les commandes.' });
      return;
    }
    const canManageBatchCost = hasStockPermission(actor, 'stock_costs_manage');
    if (purchasePrice !== undefined && !canManageBatchCost) {
      res.status(403).json({ error: 'Vous n’avez pas le droit de saisir un coût d’achat pour ce lot.' });
      return;
    }
    const idx = store.products.findIndex(product => product.id === productId);
    if (idx === -1) {
      res.status(404).json({ error: 'Produit introuvable.' });
      return;
    }
    const product = store.products[idx];
    const previousQuantity = getTrackedProductStock(product) ?? 0;
    const movement: StockMovement = {
      id: movementId,
      productId,
      productName: product.name,
      type: 'entree',
      quantity,
      previousQuantity,
      newQuantity: previousQuantity + quantity,
      reason,
      lotNumber: lotNumber || undefined,
      date: new Date().toISOString(),
      performedBy: actor.contactName || actor.facilityName || 'Collaborateur',
      performedById: actor.id,
      performedByRole: actor.role,
    };
    const batch: StockBatch = {
      id: movementId,
      productId,
      productName: product.name,
      lotNumber,
      expiryDate: expiryDate || '',
      expiryNotApplicable,
      quantity,
      initialQuantity: quantity,
      purchasePrice: purchasePrice === undefined ? undefined : purchasePrice,
      supplierName: supplierName || undefined,
      supplierReference: supplierReference || undefined,
      receivedDate: movement.date,
      receivedBy: movement.performedBy,
      receivedById: actor.id,
      status: 'disponible',
    };
    const previousLogs = [...(store.staffLogs || [])];
    const previousMovements = [...(store.stockMovements || [])];
    const previousBatches = [...(store.stockBatches || [])];
    let receipt: { movement: StockMovement; batch: StockBatch; allocationMovement?: StockMovement | null; quantity: number; status: 'disponible' | 'rupture'; order?: Order; allocatedQuantity?: number; remainingQuantity?: number; alreadyApplied?: boolean };
    try {
      receipt = persistence
        ? await persistence.receiveProductStock({ product, movement, batch, ...(linkedOrder ? { order: linkedOrder } : {}) })
        : (() => {
          const priorMovement = (store.stockMovements || []).find(item => item.id === movementId);
          const priorBatch = (store.stockBatches || []).find(item => item.id === movementId);
          if (priorMovement) {
            if (priorMovement.productId !== productId || priorMovement.type !== 'entree' || priorMovement.quantity !== quantity || !priorBatch) {
              throw new Error('Cet identifiant de réception existe déjà avec des données différentes.');
            }
            return { movement: priorMovement, batch: priorBatch, quantity: getTrackedProductStock(product) ?? 0, status: product.status };
          }
          return { movement, batch, quantity: movement.newQuantity, status: 'disponible' as const };
        })();
    } catch (error) {
      if (isStockLedgerMigrationError(error)) {
        res.status(503).json({ error: 'La réception avec lots n’est pas encore disponible dans Supabase. Appliquez les migrations de registre de stock puis réessayez.' });
        return;
      }
      throw error;
    }
    const savedMovement = receipt.movement;
    let allocationMovement = receipt.allocationMovement || null;
    let allocatedQuantity = Math.max(0, Number(receipt.allocatedQuantity) || 0);
    let remainingQuantity = Math.max(0, Number(receipt.remainingQuantity) || 0);
    let finalQuantity = receipt.quantity;
    let updatedBatch = receipt.batch;
    let updatedOrder = receipt.order;
    if (linkedOrder && !persistence) {
      const alreadyLinked = (linkedOrder.stockReplenishmentReceiptIds || []).includes(movementId);
      let availableForAllocation = alreadyLinked ? 0 : Math.min(quantity, receipt.quantity);
      for (let itemIndex = 0; itemIndex < linkedOrder.items.length && availableForAllocation > 0; itemIndex += 1) {
        const item = linkedOrder.items[itemIndex];
        if (item.productId !== productId || !item.isDeferredStock || item.isQuote || Number(item.price) <= 0) continue;
        const alreadyAllocated = Math.max(0, Math.trunc(Number(item.stockAllocatedQuantity) || 0));
        const soldWithoutStock = (linkedOrder.deliveryFulfillments || []).reduce((sum, fulfillment) => sum + fulfillment.lines
          .filter(line => line.itemIndex === itemIndex && line.soldWithoutStockReservation === true)
          .reduce((lineSum, line) => lineSum + Math.max(0, Math.trunc(Number(line.quantity) || 0)), 0), 0);
        const initiallyReserved = Math.max(0, Math.trunc(Number(item.stockReservedQuantity) || 0));
        const capacity = Math.max(0, item.quantity - initiallyReserved - alreadyAllocated - soldWithoutStock);
        const allocation = Math.min(availableForAllocation, capacity);
        item.stockAllocatedQuantity = alreadyAllocated + allocation;
        availableForAllocation -= allocation;
        allocatedQuantity += allocation;
        remainingQuantity += capacity - allocation;
      }
      finalQuantity = Math.max(0, receipt.quantity - allocatedQuantity);
      linkedOrder.stockReplenishmentReceiptIds = [...new Set([...(linkedOrder.stockReplenishmentReceiptIds || []), movementId])].slice(-2000);
      if (allocatedQuantity > 0) {
        linkedOrder.stockReserved = true;
        allocationMovement = {
          id: randomUUID(),
          productId,
          productName: product.name,
          type: 'sortie_commande',
          quantity: allocatedQuantity,
          previousQuantity: receipt.quantity,
          newQuantity: finalQuantity,
          reason: `Réapprovisionnement affecté à la commande ${linkedOrder.reference}`,
          reference: linkedOrder.reference,
          date: new Date().toISOString(),
          performedBy: actor.contactName || actor.facilityName || 'Collaborateur',
          performedById: actor.id,
          performedByRole: actor.role,
        };
        const batchIndex = store.stockBatches.findIndex(item => item.id === batch.id);
        if (batchIndex >= 0) {
          const currentBatch = store.stockBatches[batchIndex];
          updatedBatch = {
            ...currentBatch,
            quantityRemaining: Math.max(0, (currentBatch.quantityRemaining ?? currentBatch.quantity) - allocatedQuantity),
          };
          store.stockBatches[batchIndex] = updatedBatch;
        }
      }
      updatedOrder = linkedOrder;
    }
    const updatedProduct = enrichProductWithStockState({
      ...product,
      quantityAvailable: finalQuantity,
      stockQuantity: finalQuantity,
      status: finalQuantity > 0 ? 'disponible' : 'rupture',
    });
    store.products[idx] = updatedProduct;
    const newMovementIds = new Set([savedMovement.id, ...(allocationMovement ? [allocationMovement.id] : [])]);
    store.stockMovements = [savedMovement, ...(allocationMovement ? [allocationMovement] : []), ...previousMovements.filter(item => !newMovementIds.has(item.id))].slice(0, 2000);
    store.stockBatches = [updatedBatch, ...previousBatches.filter(item => item.id !== updatedBatch.id)].slice(0, 2000);
    let clientRestockNotification: AppNotification | undefined;
    let clientRestockMessage: DirectMessage | undefined;
    let restockLog: StaffActivityLog | undefined;
    if (linkedOrder && updatedOrder) {
      const eventTimestamp = new Date().toISOString();
      const actualRemaining = updatedOrder.items.reduce((sum, item, itemIndex) => {
        if (item.productId !== productId || !item.isDeferredStock || item.isQuote) return sum;
        const soldWithoutStock = (updatedOrder!.deliveryFulfillments || []).reduce((lineSum, fulfillment) => lineSum + fulfillment.lines
          .filter(line => line.itemIndex === itemIndex && line.soldWithoutStockReservation === true)
          .reduce((quantitySum, line) => quantitySum + Math.max(0, Math.trunc(Number(line.quantity) || 0)), 0), 0);
        const initiallyReserved = Math.max(0, Math.trunc(Number(item.stockReservedQuantity) || 0));
        return sum + Math.max(0, item.quantity - soldWithoutStock - initiallyReserved - Math.max(0, Math.trunc(Number(item.stockAllocatedQuantity) || 0)));
      }, 0);
      remainingQuantity = actualRemaining;
      appendOrderTimelineEvent(updatedOrder, {
        id: `restock-${movementId}`,
        type: 'status_changed',
        label: allocatedQuantity > 0 ? 'Réapprovisionnement affecté à la commande' : 'Réception de stock liée à la commande',
        timestamp: eventTimestamp,
        description: allocatedQuantity > 0
          ? `${allocatedQuantity} unité(s) de ${product.name} réservée(s) à ${updatedOrder.reference}.${remainingQuantity > 0 ? ` ${remainingQuantity} unité(s) restent en reliquat.` : ' Le reliquat de ce produit est couvert.'}`
          : `Réception de ${quantity} unité(s) de ${product.name} enregistrée. La commande doit être actualisée avant l’affectation.`,
      });
      store.orders[linkedOrderIndex] = updatedOrder;
      const clientMessageText = allocatedQuantity > 0
        ? `Mise à jour de votre commande ${updatedOrder.reference} : ${allocatedQuantity} unité(s) de ${product.name} sont maintenant prévues pour la préparation.${remainingQuantity > 0 ? ` Il reste ${remainingQuantity} unité(s) en reliquat; nous vous informerons de la suite.` : ' Le reliquat de ce produit est couvert.'}`
        : `Une réception a été enregistrée pour un article de votre commande ${updatedOrder.reference}. L’équipe met à jour sa préparation et vous confirmera la quantité disponible ici.`;
      if (updatedOrder.userId) {
        clientRestockNotification = store.notifications.find(item => item.id === `notif-restock-${movementId}`) || {
          id: `notif-restock-${movementId}`,
          timestamp: eventTimestamp,
          type: 'status_changed',
          title: `Commande mise à jour · ${updatedOrder.reference}`,
          orderId: updatedOrder.id,
          orderReference: updatedOrder.reference,
          message: clientMessageText,
          targetRole: 'client',
          userId: updatedOrder.userId,
          read: false,
          actionUrl: '/#dashboard',
        };
        if (!store.notifications.some(item => item.id === clientRestockNotification!.id)) store.notifications.unshift(clientRestockNotification);
        clientRestockMessage = store.messages.find(item => item.id === `msg-restock-${movementId}`) || {
          id: `msg-restock-${movementId}`,
          senderId: actor.id,
          senderName: 'Équipe Gloryday Pharma',
          senderRole: actor.role,
          recipientId: updatedOrder.userId,
          recipientFacilityName: updatedOrder.customer.facilityName,
          recipientPhone: updatedOrder.customer.phone,
          orderId: updatedOrder.id,
          orderReference: updatedOrder.reference,
          subject: `Mise à jour de la commande ${updatedOrder.reference}`,
          content: clientMessageText,
          channel: 'in_app',
          createdAt: eventTimestamp,
        };
        if (!store.messages.some(item => item.id === clientRestockMessage!.id)) store.messages.unshift(clientRestockMessage);
      }
      restockLog = appendStaffLog(actor, {
        category: 'orders',
        severity: remainingQuantity > 0 ? 'warning' : 'info',
        actionLabel: 'Réapprovisionnement affecté à une commande',
        targetType: 'order',
        targetId: updatedOrder.id,
        targetLabel: `${updatedOrder.reference} · ${updatedOrder.customer.facilityName}`,
        details: `${quantity} unité(s) reçue(s) de ${product.name}, ${allocatedQuantity} affectée(s) à la commande et ${remainingQuantity} en reliquat.`,
      });
    }
    const receiptLog = appendStaffLog(actor, {
      category: 'stock_price',
      severity: 'info',
      actionLabel: 'Réception de stock',
      targetType: 'product',
      targetId: product.id,
      targetLabel: product.name,
      details: `Réception de ${quantity} unité(s) : ${savedMovement.previousQuantity} -> ${savedMovement.newQuantity}.${linkedOrder ? ` Affectation à ${linkedOrder.reference} : ${allocatedQuantity} réservée(s), ${remainingQuantity} en reliquat.` : ''} Lot ${batch.lotNumber || 'sans numéro'}${batch.expiryDate ? ` · péremption ${batch.expiryDate}` : ''}${batch.supplierName ? ` · fournisseur ${batch.supplierName}` : ''}. Motif : ${reason}.`,
      previousValue: `${savedMovement.previousQuantity} u. · Lot ${batch.lotNumber || 'sans numéro'}`,
      newValue: `${finalQuantity} u. disponible(s)${batch.expiryDate ? ` · péremption ${batch.expiryDate}` : ''}`,
    });
    if (persistence && linkedOrder && updatedOrder) {
      await persistence.persistOrderFinance({
        order: updatedOrder,
        notifications: clientRestockNotification ? [clientRestockNotification] : [],
        staffLog: restockLog || receiptLog,
      });
      if (clientRestockMessage) await persistence.persistDirectMessage(clientRestockMessage, null, store);
    } else if (persistence) {
      try {
        await persistence.persistStaffActivityLog(receiptLog);
      } catch (error) {
        console.error('Stock reçu, mais le journal d’activité n’a pas pu être synchronisé :', error);
      }
    } else {
      try {
        await saveStore(store, persistence);
      } catch (error) {
        store.products[idx] = product;
        store.stockMovements = previousMovements;
        store.stockBatches = previousBatches;
        store.staffLogs = previousLogs;
        throw error;
      }
    }
    res.status(201).json({
      success: true,
      product: updatedProduct,
      movement: savedMovement,
      allocationMovement,
      batch: receipt.batch,
      ...(updatedOrder ? { order: updatedOrder } : {}),
      ...(linkedOrder ? { allocatedQuantity, remainingQuantity, alreadyApplied: Boolean(receipt.alreadyApplied) } : {}),
    });
  }));

  app.get('/api/admin/expenses', (_req, res) => {
    const expenses = [...(store.expenses || [])]
      .sort((left, right) => right.date.localeCompare(left.date) || right.createdAt.localeCompare(left.createdAt));
    res.json(expenses);
  });

  app.get('/api/admin/couriers', (_req, res) => {
    const couriers = (store.couriers || []).map(courier => ({
      ...courier,
      assignedOrdersCount: store.orders.filter(order =>
        order.status !== 'Livrée' && order.status !== 'Annulée' && (
          order.courier?.courierId === courier.id || (order.courier?.phone || '').replace(/\D/g, '') === courier.phone.replace(/\D/g, '')
        )
      ).length,
    }));
    res.json(couriers);
  });

  app.put('/api/admin/couriers', asyncHandler(async (req, res) => {
    const rawCouriers = req.body?.couriers;
    if (!Array.isArray(rawCouriers) || rawCouriers.length > 100) {
      res.status(400).json({ error: 'La liste des coursiers est invalide.' });
      return;
    }
    const normalizedCouriers: CourierInfo[] = [];
    for (const raw of rawCouriers) {
      const name = typeof raw?.name === 'string' ? raw.name.trim().slice(0, 120) : '';
      const phone = typeof raw?.phone === 'string' ? raw.phone.trim().slice(0, 40) : '';
      if (!name || !phone || !normalizePhone(phone).replace(/\D/g, '')) {
        res.status(400).json({ error: 'Chaque coursier doit avoir un nom et un numéro valides.' });
        return;
      }
      normalizedCouriers.push({
        courierId: typeof raw.id === 'string' ? raw.id.trim().slice(0, 120) : undefined,
        name,
        phone,
        vehicle: typeof raw.vehicle === 'string' ? raw.vehicle.trim().slice(0, 100) : '',
        matricule: typeof raw.matricule === 'string' ? raw.matricule.trim().slice(0, 50) : '',
        currentZone: typeof raw.currentZone === 'string' ? raw.currentZone.trim().slice(0, 100) : undefined,
        estimatedTime: typeof raw.estimatedTime === 'string' ? raw.estimatedTime.trim().slice(0, 100) : undefined,
      });
    }
    for (const courier of normalizedCouriers) upsertCourierDirectory(store, courier);
    const actor = (req as AuthenticatedRequest).authenticatedUser!;
    appendStaffLog(actor, {
      category: 'orders',
      severity: 'info',
      actionLabel: 'Mise à jour de l’annuaire des coursiers',
      targetType: 'settings',
      targetId: 'couriers-directory',
      targetLabel: `${store.couriers.length} coursier(s)`,
      details: `${normalizedCouriers.length} fiche(s) de coursier importée(s) ou actualisée(s).`,
    });
    await saveStore(store, persistence);
    res.json(store.couriers);
  }));

  app.get('/api/admin/collection-reminders', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    let reminders: CollectionReminder[];
    try {
      reminders = persistence
        ? await persistence.listCollectionReminders()
        : [...(store.collectionReminders || [])].sort((left, right) => right.occurredAt.localeCompare(left.occurredAt));
    } catch (error) {
      if (isCollectionRemindersMigrationError(error)) {
        res.status(503).json({ error: 'Le journal des relances n’est pas encore créé dans Supabase. Appliquez la migration 20261102000005_collection_reminders.sql.' });
        return;
      }
      throw error;
    }
    if (user.role === 'Commercial') {
      const assignedOrderIds = new Set(store.orders
        .filter((order) => order.assignedCommercialId === user.id || store.accounts.some(
          (account) => account.user.id === order.userId && account.user.assignedToCommercialId === user.id
        ))
        .map((order) => order.id));
      reminders = reminders.filter((reminder) => assignedOrderIds.has(reminder.orderId));
    }
    res.json(reminders);
  }));

  app.post('/api/admin/expenses', asyncHandler(async (req, res) => {
    const date = typeof req.body?.date === 'string' ? req.body.date.trim() : '';
    const category = req.body?.category;
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const amount = req.body?.amount;
    const supplier = typeof req.body?.supplier === 'string' ? req.body.supplier.trim().slice(0, 150) : '';
    const reference = typeof req.body?.reference === 'string' ? req.body.reference.trim().slice(0, 100) : '';
    const paymentMethod = typeof req.body?.paymentMethod === 'string' ? req.body.paymentMethod.trim() : '';
    const validPaymentMethods = ['especes', 'airtel_money', 'moov_money', 'virement', 'cheque', 'autre'];
    const parsedDate = /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T00:00:00.000Z`) : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date ||
        !OPERATING_EXPENSE_CATEGORIES.includes(category) || description.length < 3 || description.length > 500 ||
        !Number.isSafeInteger(amount) || amount < 1 || amount > 1000000000000 ||
        (paymentMethod && !validPaymentMethods.includes(paymentMethod))) {
      res.status(400).json({ error: 'Vérifiez la date, la catégorie, le libellé, le montant et le mode de paiement.' });
      return;
    }

    const actor = (req as AuthenticatedRequest).authenticatedUser!;
    const expense: OperatingExpense = {
      id: `expense-${randomUUID()}`,
      date,
      category,
      description,
      amount,
      paymentMethod: paymentMethod || undefined,
      supplier: supplier || undefined,
      reference: reference || undefined,
      status: 'active',
      recordedById: actor.id,
      recordedByName: actor.contactName || actor.facilityName || 'Super Admin',
      createdAt: new Date().toISOString(),
    };
    store.expenses ||= [];
    store.expenses.unshift(expense);
    const previousLogs = [...(store.staffLogs || [])];
    const log = appendStaffLog(actor, {
      category: 'finance',
      actionLabel: 'Dépense enregistrée',
      targetType: 'expense',
      targetId: expense.id,
      targetLabel: `${expense.description} · ${expense.amount.toLocaleString('fr-FR')} FCFA`,
      details: `${expense.date} · ${expense.category} · ${expense.amount.toLocaleString('fr-FR')} FCFA${expense.supplier ? ` · Bénéficiaire : ${expense.supplier}` : ''}.`,
      newValue: `${expense.amount.toLocaleString('fr-FR')} FCFA`,
    });
    try {
      await saveOperatingExpense(store, persistence, expense, log);
    } catch (error) {
      store.expenses = store.expenses.filter((item) => item.id !== expense.id);
      store.staffLogs = previousLogs;
      if (isOperatingExpensesMigrationError(error)) {
        res.status(503).json({ error: 'Le registre des dépenses n’est pas encore créé dans Supabase. Appliquez la migration 20261102000004_operating_expenses.sql.' });
        return;
      }
      throw error;
    }
    res.status(201).json(expense);
  }));

  app.patch('/api/admin/expenses/:id/void', asyncHandler(async (req, res) => {
    const index = (store.expenses || []).findIndex((item) => item.id === req.params.id);
    if (index < 0) {
      res.status(404).json({ error: 'Dépense introuvable.' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : '';
    if (reason.length < 3) {
      res.status(400).json({ error: 'Indiquez un motif d’annulation d’au moins 3 caractères.' });
      return;
    }
    const current = store.expenses[index];
    if (current.status === 'annulee') {
      res.status(409).json({ error: 'Cette dépense est déjà annulée.' });
      return;
    }
    const previous = { ...current };
    const previousLogs = [...(store.staffLogs || [])];
    const actor = (req as AuthenticatedRequest).authenticatedUser!;
    store.expenses[index] = {
      ...current,
      status: 'annulee',
      voidedAt: new Date().toISOString(),
      voidedById: actor.id,
      voidedByName: actor.contactName || actor.facilityName || 'Super Admin',
      voidReason: reason,
    };
    const log = appendStaffLog(actor, {
      category: 'finance',
      severity: 'warning',
      actionLabel: 'Annulation dépense',
      targetType: 'expense',
      targetId: current.id,
      targetLabel: `${current.description} · ${current.amount.toLocaleString('fr-FR')} FCFA`,
      details: `Dépense annulée. Motif : ${reason}`,
      previousValue: 'Active',
      newValue: `Annulée · ${reason}`,
    });
    try {
      await saveOperatingExpense(store, persistence, store.expenses[index], log);
    } catch (error) {
      store.expenses[index] = previous;
      store.staffLogs = previousLogs;
      if (isOperatingExpensesMigrationError(error)) {
        res.status(503).json({ error: 'Le registre des dépenses n’est pas encore créé dans Supabase. Appliquez la migration 20261102000004_operating_expenses.sql.' });
        return;
      }
      throw error;
    }
    res.json(store.expenses[index]);
  }));

  app.patch('/api/products/:id/status', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { status, quantityAvailable, lotNumber, expiryDate, expiryNotApplicable } = req.body || {};
    const idx = store.products.findIndex(p => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Produit introuvable' });
      return;
    }
    if (quantityAvailable !== undefined &&
        (!Number.isSafeInteger(quantityAvailable) || quantityAvailable < 0 || quantityAvailable > 2147483647)) {
      res.status(400).json({ error: 'La quantité de stock doit être un nombre entier positif valide.' });
      return;
    }
    if (status !== undefined && status !== 'disponible' && status !== 'rupture') {
      res.status(400).json({ error: 'Le statut de disponibilité est invalide.' });
      return;
    }
    const previousProduct = store.products[idx];
    const previousLogs = [...(store.staffLogs || [])];
    const previousMovements = [...(store.stockMovements || [])];
    const prevStock = getTrackedProductStock(previousProduct) ?? 0;
    const prevStatus = previousProduct.status;
    const actor = (req as AuthenticatedRequest).authenticatedUser!;
    const targetQuantity = quantityAvailable === undefined ? prevStock : quantityAvailable;
    const requestedStatus: Product['status'] = status || (quantityAvailable !== undefined
      ? targetQuantity === 0 ? 'rupture' : 'disponible'
      : prevStatus);
    const cleanLotNumber = typeof lotNumber === 'string' ? lotNumber.trim() : '';
    const cleanExpiryDate = typeof expiryDate === 'string' ? expiryDate.trim() : '';
    if ((lotNumber !== undefined && typeof lotNumber !== 'string') || cleanLotNumber.length > 100) {
      res.status(400).json({ error: 'Le numéro de lot doit contenir au maximum 100 caractères.' });
      return;
    }
    if (expiryNotApplicable !== undefined && typeof expiryNotApplicable !== 'boolean') {
      res.status(400).json({ error: 'La confirmation sans date de péremption est invalide.' });
      return;
    }
    if (cleanExpiryDate && !isValidDateOnly(cleanExpiryDate)) {
      res.status(400).json({ error: 'La date de péremption est invalide.' });
      return;
    }
    if (expiryNotApplicable === true && cleanExpiryDate) {
      res.status(400).json({ error: 'Choisissez une date de péremption ou confirmez son absence, pas les deux.' });
      return;
    }
    if (targetQuantity > prevStock && !cleanExpiryDate && expiryNotApplicable !== true) {
      res.status(400).json({ error: 'Pour ajouter du stock, indiquez sa date de péremption ou confirmez que le produit n’en a pas.' });
      return;
    }
    if (targetQuantity > prevStock && cleanExpiryDate && cleanExpiryDate < new Date().toISOString().slice(0, 10)) {
      res.status(400).json({ error: 'La date de péremption ne peut pas être passée pour un ajout de stock disponible.' });
      return;
    }
    let movement: StockMovement | null = null;
    let stockRpcCommitted = false;
    let updatedProduct: Product;

    if (targetQuantity !== prevStock) {
      const draftMovement: StockMovement = {
        id: randomUUID(),
        productId: previousProduct.id,
        productName: previousProduct.name,
        type: 'ajustement',
        quantity: Math.abs(targetQuantity - prevStock),
        previousQuantity: prevStock,
        newQuantity: targetQuantity,
        reason: typeof req.body?.reason === 'string' && req.body.reason.trim().length >= 3
          ? req.body.reason.trim().slice(0, 500)
          : 'Ajustement manuel depuis le tableau Catalogue & Stock',
        date: new Date().toISOString(),
        performedBy: actor.contactName || actor.facilityName || 'Collaborateur',
        performedById: actor.id,
        performedByRole: actor.role,
      };
      if (persistence) {
        const result = await persistence.adjustProductStock({
          product: previousProduct,
          movement: draftMovement,
          targetQuantity,
          status: requestedStatus,
          lotNumber: cleanLotNumber || undefined,
          expiryDate: cleanExpiryDate || undefined,
          expiryNotApplicable: expiryNotApplicable === true,
        });
        stockRpcCommitted = true;
        movement = result.movement;
        updatedProduct = enrichProductWithStockState({
          ...previousProduct,
          quantityAvailable: result.quantity,
          stockQuantity: result.quantity,
          status: result.status,
        });
      } else {
        movement = draftMovement;
        updatedProduct = enrichProductWithStockState({
          ...previousProduct,
          quantityAvailable: targetQuantity,
          stockQuantity: targetQuantity,
          status: targetQuantity === 0 ? 'rupture' : requestedStatus,
        });
      }
      if (movement) store.stockMovements = [movement, ...previousMovements].slice(0, 2000);
    } else {
      updatedProduct = enrichProductWithStockState({
        ...previousProduct,
        status: requestedStatus,
      });
    }
    store.products[idx] = updatedProduct;
    const auditedPreviousStock = movement?.previousQuantity ?? prevStock;
    const newStock = getTrackedProductStock(updatedProduct) ?? 0;
    const newStatus = updatedProduct.status;
    const stockChangeLog = appendStaffLog(actor, {
      category: 'stock_price',
      severity: newStatus === 'rupture' || newStock === 0 ? 'warning' : 'info',
      actionLabel: auditedPreviousStock !== newStock ? 'Ajustement quantité en stock' : 'Changement statut disponibilité',
      targetType: 'product',
      targetId: updatedProduct.id,
      targetLabel: updatedProduct.name,
      details: newStatus === 'disponible'
        ? `Disponibilité catalogue activée. Stock interne constaté : ${newStock} u.`
        : `Disponibilité catalogue désactivée. Stock interne constaté : ${newStock} u.`,
      previousValue: `${auditedPreviousStock} u. (${prevStatus})`,
      newValue: `${newStock} u. (${newStatus})`
    });
    if (persistence && stockRpcCommitted) {
      try {
        await persistence.persistStaffActivityLog(stockChangeLog);
      } catch (error) {
        console.error('Stock ajusté, mais le journal d’activité n’a pas pu être synchronisé :', error);
      }
    } else if (persistence) {
      try {
        await persistence.persistProductMutation(updatedProduct, stockChangeLog);
      } catch (error) {
        store.products[idx] = previousProduct;
        store.stockMovements = previousMovements;
        store.staffLogs = previousLogs;
        throw error;
      }
    } else {
      try {
        await saveStore(store, persistence);
      } catch (error) {
        store.products[idx] = previousProduct;
        store.stockMovements = previousMovements;
        store.staffLogs = previousLogs;
        throw error;
      }
    }
    res.json({ success: true, product: store.products[idx] });
  }));

  app.delete('/api/products/:id', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const target = store.products.find(p => p.id === id);
    if (!target) {
      res.status(404).json({ error: 'Le produit est introuvable ou a déjà été supprimé.' });
      return;
    }
    const previousProducts = store.products;
    const previousStaffLogs = [...(store.staffLogs || [])];
    const actor = (req as AuthenticatedRequest).authenticatedUser;
    const productLog = appendStaffLog(actor, {
      category: 'stock_price',
      severity: 'critical',
      actionLabel: 'Suppression produit du catalogue',
      targetType: 'product',
      targetId: target.id,
      targetLabel: target.name,
      details: `Le produit « ${target.name} » (${target.category}) a été retiré du catalogue.`
    });
    try {
      if (persistence) {
        // A product delete must not wait for a full-store save (orders, users,
        // messages, quotes, etc.); that can exceed the Vercel request timeout.
        await persistence.persistProductDeletion(target.id, productLog);
        store.products = store.products.filter(product => product.id !== id);
        if (!process.env.VERCEL) {
          try { saveStoreLocal(store); }
          catch (cacheError) { console.warn('Produit supprimé dans Supabase, mais le cache local n’a pas été rafraîchi :', cacheError); }
        }
      } else {
        store.products = store.products.filter(product => product.id !== id);
        saveStoreLocal(store);
      }
    } catch (error) {
      store.products = previousProducts;
      store.staffLogs = previousStaffLogs;
      throw error;
    }
    res.json({ success: true });
  }));

  // ==========================================
  // 2. PACKS ROUTES
  // ==========================================
  app.get('/api/packs', (_req, res) => {
    res.json(store.packs);
  });

  app.post('/api/packs', asyncHandler(async (req, res) => {
    const rawEndDate = req.body?.endDate;
    const posterLayout = [1, 2, 4].includes(Number(req.body?.posterLayout)) ? Number(req.body.posterLayout) as 1 | 2 | 4 : 4;
    if (rawEndDate !== undefined && rawEndDate !== null && rawEndDate !== '' && !isValidDateOnly(rawEndDate)) {
      res.status(400).json({ error: 'La date de fin du pack est invalide.' });
      return;
    }
    const newPack: Pack = {
      ...req.body,
      posterLayout,
      endDate: isValidDateOnly(rawEndDate) ? rawEndDate : undefined,
      id: `pack-${Date.now()}`
    };
    store.packs.unshift(newPack);
    await saveStore(store, persistence);
    res.status(201).json(newPack);
  }));

  app.put('/api/packs/:id', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const idx = store.packs.findIndex(p => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Pack introuvable' });
      return;
    }
    if (req.body?.endDate !== undefined && req.body.endDate !== '' && !isValidDateOnly(req.body.endDate)) {
      res.status(400).json({ error: 'La date de fin du pack est invalide.' });
      return;
    }
    if (req.body?.posterLayout !== undefined && ![1, 2, 4].includes(Number(req.body.posterLayout))) {
      res.status(400).json({ error: 'Choisissez une présentation avec 1, 2 ou 4 photos.' });
      return;
    }
    store.packs[idx] = {
      ...store.packs[idx],
      ...req.body,
      ...(req.body?.endDate === '' ? { endDate: undefined } : {}),
      id,
    };
    await saveStore(store, persistence);
    res.json(store.packs[idx]);
  }));

  app.delete('/api/packs/:id', asyncHandler(async (req, res) => {
    const { id } = req.params;
    store.packs = store.packs.filter(p => p.id !== id);
    await saveStore(store, persistence);
    res.json({ success: true });
  }));

  // ==========================================
  // 3. AUTHENTICATION & USERS ROUTES
  // ==========================================
  app.get('/api/auth/session', asyncHandler(async (req, res) => {
    const user = await readSession(req);
    if (user && user.role !== 'client' && user.role !== 'Super-Admin') {
      user.permissions = sanitizePermissions(user.permissions, user.role as StaffRole);
    }
    res.json(user ? { user } : { user: null });
  }));

  app.get('/api/client/workspace', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role !== 'client') {
      res.status(403).json({ error: 'Cet espace est réservé aux comptes clients.' });
      return;
    }
    const workspace = persistence
      ? await persistence.getClientWorkspace(user.id)
      : store.clientWorkspaces?.[user.id] || null;
    res.json(workspace || { cartItems: [], drafts: [], updatedAt: new Date(0).toISOString() });
  }));

  app.put('/api/client/workspace', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role !== 'client') {
      res.status(403).json({ error: 'Cet espace est réservé aux comptes clients.' });
      return;
    }
    const cartItems = req.body?.cartItems;
    const drafts = req.body?.drafts;
    const isValidCartItem = (item: any) => Boolean(
      item && typeof item.productId === 'string' && item.productId.length <= 160 &&
      typeof item.productName === 'string' && item.productName.length <= 240 &&
      typeof item.category === 'string' && item.category.length <= 120 &&
      typeof item.variant === 'string' && item.variant.length <= 160 &&
      Number.isSafeInteger(item.quantity) && item.quantity >= 1 && item.quantity <= 10000 &&
      Number.isFinite(item.price) && item.price >= 0 && item.price <= 1_000_000_000 &&
      typeof item.isQuote === 'boolean'
    );
    const isValidDraft = (draft: any) => Boolean(
      draft && typeof draft.id === 'string' && draft.id.length <= 180 &&
      typeof draft.name === 'string' && draft.name.length <= 240 &&
      typeof draft.createdAt === 'string' && Number.isFinite(Date.parse(draft.createdAt)) &&
      typeof draft.updatedAt === 'string' && Number.isFinite(Date.parse(draft.updatedAt)) &&
      Array.isArray(draft.items) && draft.items.length <= 100 && draft.items.every(isValidCartItem) &&
      draft.customerInfo && typeof draft.customerInfo === 'object' && !Array.isArray(draft.customerInfo) &&
      (draft.notes === undefined || (typeof draft.notes === 'string' && draft.notes.length <= 5000)) &&
      ['offline_saved', 'ready_to_sync', 'synced'].includes(draft.status) &&
      Number.isFinite(draft.totalAmount) && draft.totalAmount >= 0 &&
      Number.isSafeInteger(draft.itemsCount) && draft.itemsCount >= 0
    );
    if (!Array.isArray(cartItems) || cartItems.length > 150 || !cartItems.every(isValidCartItem) ||
        !Array.isArray(drafts) || drafts.length > 50 || !drafts.every(isValidDraft)) {
      res.status(400).json({ error: 'Le panier ou les brouillons sont invalides ou trop volumineux.' });
      return;
    }
    const workspace = persistence
      ? await persistence.saveClientWorkspace(user.id, cartItems as CartItem[], drafts as OrderDraft[])
      : {
          cartItems: cartItems as CartItem[],
          drafts: drafts as OrderDraft[],
          updatedAt: new Date().toISOString(),
        };
    if (!persistence) {
      store.clientWorkspaces ||= {};
      store.clientWorkspaces[user.id] = workspace;
      await saveStore(store, persistence);
    }
    res.json(workspace);
  }));

  app.post('/api/auth/logout', asyncHandler(async (req, res) => {
    const sessionId = getSessionId(req);
    if (sessionId) {
      sessions.delete(sessionId);
      sessionReadCache.delete(sessionId);
      if (persistence) {
        try {
          await persistence.revokeAppSession(createHash('sha256').update(sessionId).digest('hex'));
        } catch {
          // ignore if app_sessions table is not yet created
        }
      }
    }
    res.clearCookie(SESSION_COOKIE, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/'
    });
    res.json({ success: true });
  }));

  app.post('/api/auth/register', asyncHandler(async (req, res) => {
    const registrationKey = `${req.ip}:register`;
    if (await loginBlocked(registrationKey)) {
      res.status(429).json({ error: 'Trop de tentatives. Réessayez dans 15 minutes.' });
      return;
    }
    await recordLoginFailure(registrationKey);
    const { phone, email, companyPhone, invoiceName, directorName, contactName, jobTitle, facilityName, facilityType, facilityTypeOther, password, city, neighborhoodId, neighborhoodName, deliveryInstructions, deliveryAddress, coordinates, avatarUrl: rawAvatarUrl } = req.body || {};
    const cleanPhone = normalizePhone(String(phone || ''));
    const cleanCompanyPhone = normalizePhone(String(companyPhone || ''));
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanFacilityName = typeof facilityName === 'string'
      ? facilityName.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120)
      : '';
    const cleanCity = typeof city === 'string' ? city.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100) : '';
    const cleanNeighborhoodId = typeof neighborhoodId === 'string' ? neighborhoodId.trim().slice(0, 64) : '';
    const selectedNeighborhood = cleanNeighborhoodId ? getNeighborhoodById(cleanNeighborhoodId) : undefined;
    const cleanNeighborhoodName = typeof neighborhoodName === 'string'
      ? neighborhoodName.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100)
      : selectedNeighborhood?.name || '';
    const cleanDeliveryInstructions = typeof deliveryInstructions === 'string'
      ? deliveryInstructions.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 250)
      : '';
    const cleanPass = String(password || '');
    if (!cleanPhone || !cleanFacilityName || !/^\+?\d{8,15}$/.test(cleanPhone)) {
      res.status(400).json({ error: 'Numéro de téléphone valide et nom de l’établissement obligatoires.' });
      return;
    }
    if (!cleanCity || (isGrandLibrevilleLocality(cleanCity)
      ? !selectedNeighborhood
      : !cleanNeighborhoodName)) {
      res.status(400).json({ error: 'Choisissez une ville et un quartier valides.' });
      return;
    }
    if (companyPhone && (!/^\+?\d{8,15}$/.test(cleanCompanyPhone) || cleanCompanyPhone.length < 8)) {
      res.status(400).json({ error: 'Saisissez un numéro d’entreprise valide ou laissez le champ vide.' });
      return;
    }
    if (cleanEmail && (cleanEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail))) {
      res.status(400).json({ error: 'Saisissez une adresse e-mail valide ou laissez le champ vide.' });
      return;
    }
    if (cleanPass.length < 8 || cleanPass.length > 85) {
      res.status(400).json({ error: 'Choisissez un mot de passe de 8 à 85 caractères.' });
      return;
    }
    let avatarUrl: string | undefined;
    try {
      avatarUrl = sanitizeAvatarUrl(rawAvatarUrl);
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Photo de profil invalide.' });
      return;
    }
    if (store.accounts.some((account) => account.user.role === 'client' && normalizePhone(account.user.phone) === cleanPhone)) {
      res.status(409).json({ error: 'Ce numéro de connexion est déjà utilisé. Connectez-vous avec ce numéro ou utilisez-en un autre.' });
      return;
    }
    if (cleanEmail && store.accounts.some((account) => account.user.role === 'client' && account.user.email?.trim().toLowerCase() === cleanEmail)) {
      res.status(409).json({ error: 'Cette adresse e-mail est déjà utilisée par un compte client.' });
      return;
    }

    const clientRecords = store.clientRecords || [];
    const facilityNameKey = normalizeClientName(cleanFacilityName);
    const phoneKey = cleanCompanyPhone ? normalizeClientPhone(cleanCompanyPhone) : '';
    const phoneMatches = phoneKey
      ? clientRecords.filter((record) => normalizeClientPhone(record.companyPhone) === phoneKey)
      : [];
    const nameMatches = clientRecords.filter((record) => normalizeClientName(record.facilityName) === facilityNameKey);
    if (phoneMatches.length > 1 || (!phoneMatches.length && !cleanCompanyPhone && nameMatches.length > 1)) {
      res.status(409).json({ error: 'Plusieurs fiches correspondent à ces informations. Demandez à l’équipe de vérifier le répertoire avant de créer le compte.' });
      return;
    }
    if (phoneMatches.length && nameMatches.some((record) => record.id !== phoneMatches[0].id)) {
      res.status(409).json({ error: 'Le téléphone et le nom renvoient à deux fiches différentes. Demandez à l’équipe de corriger la fiche client.' });
      return;
    }
    if (!phoneMatches.length && cleanCompanyPhone && nameMatches.length) {
      res.status(409).json({ error: 'Cette structure existe déjà avec un autre téléphone d’entreprise. Demandez à l’équipe de mettre sa fiche à jour avant de créer le compte.' });
      return;
    }
    const matchedClientRecord = phoneMatches[0] || (!cleanCompanyPhone ? nameMatches[0] : undefined);
    if (matchedClientRecord?.linkedUserId) {
      res.status(409).json({ error: 'Cette fiche client est déjà rattachée à un compte. Contactez l’équipe Gloryday Pharma pour vérifier l’accès.' });
      return;
    }

    const newUser: User = {
      id: `usr-${randomUUID()}`,
      phone: String(phone).trim(),
      email: cleanEmail || undefined,
      companyPhone: matchedClientRecord?.companyPhone || (companyPhone ? String(companyPhone).trim().slice(0, 32) : undefined),
      invoiceName: matchedClientRecord?.invoiceName || (typeof invoiceName === 'string' ? invoiceName.trim().slice(0, 120) || undefined : undefined),
      directorName: matchedClientRecord?.directorName || (typeof directorName === 'string' ? directorName.trim().slice(0, 120) || undefined : undefined),
      facilityName: matchedClientRecord?.facilityName || cleanFacilityName,
      contactName: matchedClientRecord?.contactName || (contactName ? String(contactName).trim().slice(0, 120) : 'Responsable Approvisionnement'),
      jobTitle: ['directeur', 'docteur', 'charge_commandes', 'pharmacien', 'autre'].includes(String(jobTitle)) ? jobTitle : undefined,
      facilityType: matchedClientRecord?.facilityType || facilityType || 'Clinique',
      facilityTypeOther: matchedClientRecord?.facilityTypeOther || (facilityTypeOther ? String(facilityTypeOther).slice(0, 120) : undefined),
      role: 'client',
      authProvider: 'credentials',
      avatarUrl,
      city: cleanCity,
      neighborhoodId: selectedNeighborhood && isGrandLibrevilleLocality(cleanCity) ? selectedNeighborhood.id : undefined,
      neighborhoodName: cleanNeighborhoodName || undefined,
      deliveryAddress: String(deliveryAddress || matchedClientRecord?.deliveryAddress || `${cleanCity}, Gabon`).slice(0, 300),
      deliveryInstructions: matchedClientRecord?.deliveryInstructions || cleanDeliveryInstructions || undefined,
      secondaryPhone: matchedClientRecord?.secondaryPhone,
      structureId: matchedClientRecord?.id,
      assignedToCommercialId: matchedClientRecord?.assignedToCommercialId,
      originType: matchedClientRecord?.originType,
      originatedByStaffId: matchedClientRecord?.originatedByStaffId,
      originatedByStaffName: matchedClientRecord?.originatedByStaffName,
      coordinates: coordinates &&
        typeof coordinates.lat === 'number' && Number.isFinite(coordinates.lat) && coordinates.lat >= -90 && coordinates.lat <= 90 &&
        typeof coordinates.lng === 'number' && Number.isFinite(coordinates.lng) && coordinates.lng >= -180 && coordinates.lng <= 180
        ? { lat: coordinates.lat, lng: coordinates.lng }
        : undefined,
      createdAt: new Date().toISOString()
    };
    const newAccount = { user: newUser, passwordHash: await hashPassword(cleanPass) };
    const priorRecordState = matchedClientRecord
      ? { linkedUserId: matchedClientRecord.linkedUserId, updatedAt: matchedClientRecord.updatedAt }
      : undefined;
    const priorOrderLinks = matchedClientRecord
      ? store.orders.filter((order) => !order.clientRecordId
          && normalizeClientPhone(order.customer?.phone || '') === normalizeClientPhone(matchedClientRecord.companyPhone)
          && normalizeClientName(order.customer?.facilityName || '') === normalizeClientName(matchedClientRecord.facilityName))
          .map((order) => ({ order, userId: order.userId, clientRecordId: order.clientRecordId }))
      : [];
    store.accounts.push(newAccount);
    if (matchedClientRecord) {
      matchedClientRecord.linkedUserId = newUser.id;
      matchedClientRecord.updatedAt = new Date().toISOString();
      for (const { order } of priorOrderLinks) {
        order.userId = newUser.id;
        order.clientRecordId = matchedClientRecord.id;
      }
    }
    try {
      if (persistence) {
        await persistence.registerAccount(newAccount, matchedClientRecord);
        if (priorOrderLinks.length > 0) {
          try {
            await persistence.persistLinkedOrders(priorOrderLinks.map(({ order }) => order), store);
          } catch (error) {
            // The account and client-directory link are already committed atomically.
            console.warn('The new account was saved, but older order links could not be synchronized.', error);
          }
        }
      } else {
        await saveStore(store, persistence);
      }
    } catch (error) {
      store.accounts = store.accounts.filter((account) => account.user.id !== newUser.id);
      if (matchedClientRecord && priorRecordState) {
        matchedClientRecord.linkedUserId = priorRecordState.linkedUserId;
        matchedClientRecord.updatedAt = priorRecordState.updatedAt;
        for (const previous of priorOrderLinks) {
          previous.order.userId = previous.userId;
          previous.order.clientRecordId = previous.clientRecordId;
        }
      }
      const errorCode = (error as { code?: string; message?: string })?.code;
      const errorMessage = String((error as { message?: string })?.message || '');
      if (errorCode === '23505' || /duplicate key|unique constraint/i.test(errorMessage)) {
        res.status(409).json({ error: cleanEmail && /email/i.test(errorMessage)
          ? 'Cette adresse e-mail est déjà utilisée par un compte client.'
          : 'Ce numéro de connexion est déjà utilisé. Connectez-vous avec ce numéro ou utilisez-en un autre.' });
        return;
      }
      throw error;
    }
    const welcomeNotification: AppNotification = {
      id: `notif-${randomUUID()}`,
      timestamp: new Date().toISOString(),
      type: 'admin_message',
      title: 'Bienvenue chez Gloryday Pharma',
      message: `Bonjour ${newUser.contactName || newUser.facilityName}, bienvenue chez Gloryday Pharma. Votre compte client est créé : vous pouvez consulter le catalogue et suivre vos commandes depuis votre espace.`,
      userId: newUser.id,
      targetRole: 'client',
      read: false,
    };
    store.notifications.unshift(welcomeNotification);
    const clearRateLimit = clearLoginFailures(registrationKey).catch((error) => {
      console.warn('Le compte a été créé, mais le compteur de tentatives n’a pas pu être réinitialisé.', error);
    });
    const persistWelcomeNotification = saveNotificationBatch(store, persistence, [welcomeNotification]).catch(() => {
      store.notifications = store.notifications.filter((notification) => notification.id !== welcomeNotification.id);
      console.warn('The new-client welcome notification could not be persisted.');
    });
    await Promise.all([clearRateLimit, persistWelcomeNotification, issueSession(res, newUser)]);
    res.status(201).json({ user: cleanUser(newUser) });
  }));

  function sanitizeAvatarUrl(raw: unknown): string | undefined {
    if (raw === undefined || raw === null || raw === '') return undefined;
    if (typeof raw !== 'string') throw new Error('Photo de profil invalide.');
    const value = raw.trim();
    if (!value) return undefined;
    if (value.length > 300_000) throw new Error('La photo compressée est trop volumineuse.');

    const dataUrlMatch = value.match(/^data:image\/(webp|jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/);
    if (dataUrlMatch) {
      const imageBytes = Buffer.from(dataUrlMatch[2], 'base64');
      if (!imageBytes.length || imageBytes.length > 220_000) {
        throw new Error('La photo compressée dépasse la taille autorisée.');
      }
      return value;
    }

    if (value.startsWith('/') && !value.startsWith('//') && !value.includes('\\')) return value;
    try {
      const parsed = new URL(value);
      if (parsed.protocol === 'https:') return value;
    } catch {
      // Reject malformed or non-HTTPS external URLs below.
    }
    throw new Error('La photo doit être une image HTTPS ou une image JPG, PNG ou WEBP compressée.');
  }

  app.patch('/api/auth/profile', asyncHandler(async (req, res) => {
    const currentUser = (req as AuthenticatedRequest).authenticatedUser;
    if (!currentUser || currentUser.role !== 'client') {
      res.status(401).json({ error: 'Connexion client requise.' });
      return;
    }

    const accountIndex = store.accounts.findIndex(account => account.user.id === currentUser.id);
    if (accountIndex < 0) {
      res.status(404).json({ error: 'Compte client introuvable.' });
      return;
    }

    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body)
      ? req.body as Record<string, unknown>
      : {};
    const has = (key: string) => Object.prototype.hasOwnProperty.call(body, key);
    const updatedUser: User = { ...store.accounts[accountIndex].user };
    const cleanProfileText = (value: unknown, maxLength: number) =>
      typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength) : '';

    if (has('facilityName')) {
      const facilityName = cleanProfileText(body.facilityName, 120);
      if (!facilityName) {
        res.status(400).json({ error: 'Le nom de votre établissement est obligatoire.' });
        return;
      }
      updatedUser.facilityName = facilityName;
    }
    if (has('contactName')) {
      updatedUser.contactName = cleanProfileText(body.contactName, 120) || undefined;
    }
    if (has('jobTitle')) {
      const allowedJobTitles: NonNullable<User['jobTitle']>[] = ['directeur', 'docteur', 'charge_commandes', 'pharmacien', 'autre'];
      if (!allowedJobTitles.includes(body.jobTitle as NonNullable<User['jobTitle']>)) {
        res.status(400).json({ error: 'Choisissez une fonction valide pour le responsable.' });
        return;
      }
      updatedUser.jobTitle = body.jobTitle as NonNullable<User['jobTitle']>;
    }
    if (has('directorName')) {
      updatedUser.directorName = cleanProfileText(body.directorName, 120) || undefined;
    }
    if (has('invoiceName')) {
      updatedUser.invoiceName = cleanProfileText(body.invoiceName, 120) || undefined;
    }
    if (has('companyPhone')) {
      const companyPhone = cleanProfileText(body.companyPhone, 32);
      const normalizedCompanyPhone = normalizePhone(companyPhone);
      if (companyPhone && (!/^\+?\d{8,15}$/.test(normalizedCompanyPhone) || normalizedCompanyPhone.length < 8)) {
        res.status(400).json({ error: 'Saisissez un numéro d’entreprise valide.' });
        return;
      }
      updatedUser.companyPhone = companyPhone || undefined;
    }
    if (has('secondaryPhone')) {
      const secondaryPhone = cleanProfileText(body.secondaryPhone, 32);
      const digitCount = secondaryPhone.replace(/\D/g, '').length;
      if (secondaryPhone && (!/^\+?[0-9][0-9\s().-]{5,30}$/.test(secondaryPhone) || digitCount < 6 || digitCount > 15)) {
        res.status(400).json({ error: 'Saisissez un deuxième numéro de téléphone valide.' });
        return;
      }
      updatedUser.secondaryPhone = secondaryPhone || undefined;
    }
    if (has('facilityType')) {
      const allowedFacilityTypes: FacilityType[] = ['CHU', 'Clinique', 'Clinique médicale', 'Polyclinique', 'Hôpital', 'Centre de santé', 'PMI', 'Laboratoire', 'Pharmacie', 'Cabinet médical', 'Autre'];
      if (!allowedFacilityTypes.includes(body.facilityType as FacilityType)) {
        res.status(400).json({ error: 'Le type d’établissement sélectionné est invalide.' });
        return;
      }
      updatedUser.facilityType = body.facilityType as FacilityType;
    }
    if (has('facilityTypeOther')) {
      updatedUser.facilityTypeOther = cleanProfileText(body.facilityTypeOther, 120) || undefined;
    }
    if (has('city')) {
      const city = cleanProfileText(body.city, 100);
      if (!city) {
        res.status(400).json({ error: 'Choisissez une ville ou une commune.' });
        return;
      }
      updatedUser.city = city;
    }
    if (has('neighborhoodId')) {
      const neighborhoodId = cleanProfileText(body.neighborhoodId, 64);
      if (neighborhoodId && !getNeighborhoodById(neighborhoodId)) {
        res.status(400).json({ error: 'Choisissez un quartier de livraison valide.' });
        return;
      }
      updatedUser.neighborhoodId = neighborhoodId || undefined;
    }
    if (has('neighborhoodName')) {
      const neighborhoodName = cleanProfileText(body.neighborhoodName, 100);
      updatedUser.neighborhoodName = neighborhoodName || undefined;
    }
    if (has('deliveryInstructions')) {
      if (typeof body.deliveryInstructions !== 'string' || body.deliveryInstructions.length > 250) {
        res.status(400).json({ error: 'La précision d’adresse doit rester sous 250 caractères.' });
        return;
      }
      updatedUser.deliveryInstructions = cleanProfileText(body.deliveryInstructions, 250) || undefined;
    }
    if (has('city') || has('neighborhoodId') || has('neighborhoodName') || has('deliveryInstructions')) {
      const city = updatedUser.city || 'Libreville';
      const isMetroLocality = isGrandLibrevilleLocality(city);
      const neighborhood = updatedUser.neighborhoodId ? getNeighborhoodById(updatedUser.neighborhoodId) : undefined;
      if (isMetroLocality && !neighborhood) {
        res.status(400).json({ error: 'Choisissez un quartier de Libreville, Akanda ou Owendo.' });
        return;
      }
      if (!isMetroLocality && !updatedUser.neighborhoodName) {
        res.status(400).json({ error: 'Choisissez un quartier pour cette ville.' });
        return;
      }
      updatedUser.deliveryAddress = isMetroLocality && neighborhood
        ? buildNeighborhoodDeliveryAddress(neighborhood.id, updatedUser.deliveryInstructions || '')
        : [updatedUser.neighborhoodName, city, updatedUser.deliveryInstructions ? `Repère : ${updatedUser.deliveryInstructions}` : '', 'Gabon'].filter(Boolean).join(' · ');
    }
    if (has('avatarUrl')) {
      try {
        updatedUser.avatarUrl = sanitizeAvatarUrl(body.avatarUrl);
      } catch (error) {
        res.status(400).json({ error: error instanceof Error ? error.message : 'Photo de profil invalide.' });
        return;
      }
    }
    store.accounts[accountIndex] = { ...store.accounts[accountIndex], user: updatedUser };
    // A client account and its directory record are two views of the same
    // establishment. Keep the directory in sync so staff pages do not prefer
    // stale record fields over the profile the client just saved.
    const linkedClientRecord = (store.clientRecords || []).find(record => record.linkedUserId === updatedUser.id);
    if (linkedClientRecord) {
      linkedClientRecord.facilityName = updatedUser.facilityName;
      linkedClientRecord.invoiceName = updatedUser.invoiceName;
      linkedClientRecord.facilityType = updatedUser.facilityType;
      linkedClientRecord.facilityTypeOther = updatedUser.facilityTypeOther;
      linkedClientRecord.contactName = updatedUser.contactName || 'Contact achats';
      linkedClientRecord.directorName = updatedUser.directorName;
      linkedClientRecord.companyPhone = updatedUser.companyPhone || '';
      linkedClientRecord.secondaryPhone = updatedUser.secondaryPhone;
      linkedClientRecord.city = updatedUser.city;
      linkedClientRecord.deliveryAddress = updatedUser.deliveryAddress;
      linkedClientRecord.deliveryInstructions = updatedUser.deliveryInstructions;
      linkedClientRecord.updatedAt = new Date().toISOString();
    }
    for (const [sessionId, session] of sessions) {
      if (session.user.id === updatedUser.id) {
        sessions.set(sessionId, { ...session, user: cleanUser(updatedUser) });
      }
    }

    await saveStore(store, persistence);
    await issueSession(res, updatedUser);
    res.json({ user: cleanUser(updatedUser) });
  }));

  app.patch('/api/auth/password', asyncHandler(async (req, res) => {
    const currentUser = (req as AuthenticatedRequest).authenticatedUser;
    if (!currentUser || currentUser.role !== 'client') {
      res.status(401).json({ error: 'Connexion client requise.' });
      return;
    }
    const account = store.accounts.find(item => item.user.id === currentUser.id);
    if (!account) {
      res.status(404).json({ error: 'Compte client introuvable.' });
      return;
    }

    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (currentPassword.length < 8 || currentPassword.length > 85 || newPassword.length < 8 || newPassword.length > 85) {
      res.status(400).json({ error: 'Les mots de passe doivent contenir entre 8 et 85 caractères.' });
      return;
    }
    if (!await verifyPassword(currentPassword, account.passwordHash || 'scrypt$00112233445566778899aabbccddeeff$00')) {
      res.status(400).json({ error: 'Le mot de passe actuel est incorrect.' });
      return;
    }
    if (currentPassword === newPassword) {
      res.status(400).json({ error: 'Choisissez un nouveau mot de passe différent de l’actuel.' });
      return;
    }

    account.passwordHash = await hashPassword(newPassword);
    await saveStore(store, persistence);
    res.json({ success: true });
  }));

  app.post('/api/auth/login', asyncHandler(async (req, res) => {
    const cleanPhone = normalizePhone(String(req.body?.phone || ''));
    const cleanPass = String(req.body?.password || '');
    if (cleanPhone.length > 32 || cleanPass.length < 8 || cleanPass.length > 85) {
      res.status(400).json({ error: 'Saisissez un mot de passe de 8 à 85 caractères.' });
      return;
    }
    const key = `${req.ip}:client:${cleanPhone}`;
    if (await loginBlocked(key)) {
      res.status(429).json({ error: 'Trop de tentatives. Réessayez dans 15 minutes.' });
      return;
    }
    const found = store.accounts.find(a => normalizePhone(a.user.phone) === cleanPhone);
    const valid = await verifyPassword(cleanPass, found?.passwordHash || 'scrypt$00112233445566778899aabbccddeeff$00');
    if (!valid || !found) {
      await recordLoginFailure(key);
      res.status(401).json({ error: 'Numéro de téléphone ou mot de passe incorrect.' });
      return;
    }
    await clearLoginFailures(key);
    await issueSession(res, found.user);
    res.json({ user: cleanUser(found.user) });
  }));

  app.post('/api/auth/google', (_req, res) => {
    res.status(503).json({ error: 'La connexion Google sera disponible après configuration et vérification OAuth.' });
  });

  app.post('/api/auth/google/complete', (_req, res) => {
    res.status(503).json({ error: 'La création de compte Google est désactivée tant que la vérification OAuth réelle n’est pas configurée.' });
  });

  app.post('/api/auth/recovery-request', asyncHandler(async (req, res) => {
    const cleanPhone = normalizePhone(String(req.body?.phone || ''));
    if (!/^\+?\d{8,15}$/.test(cleanPhone)) {
      res.status(400).json({ error: 'Saisissez un numéro de téléphone valide.' });
      return;
    }

    const requestKey = `${req.ip}:recovery`;
    if (await loginBlocked(requestKey)) {
      res.status(429).json({ error: 'Trop de demandes. Réessayez dans 15 minutes.' });
      return;
    }
    await recordLoginFailure(requestKey);

    const account = store.accounts.find((entry) => normalizePhone(entry.user.phone) === cleanPhone);
    if (account) {
      const timestamp = new Date().toISOString();
      store.notifications.unshift({
        id: `notif-${randomUUID()}`,
        timestamp,
        type: 'password_recovery',
        title: 'Demande de récupération du mot de passe',
        message: `Demande reçue pour ${account.user.facilityName} (${account.user.phone}). Vérifiez l’identité du demandeur avant toute réinitialisation.`,
        targetRole: 'Super-Admin',
        read: false
      });
      await saveStore(store, persistence);
    }

    res.status(202).json({ success: true });
  }));

  app.post('/api/auth/admin', asyncHandler(async (req, res) => {
    const identifier = String(req.body?.identifier || '').trim().slice(0, 128);
    const password = String(req.body?.password || '');
    if (password.length < 8 || password.length > 85) {
      res.status(400).json({ error: 'Identifiants invalides.' });
      return;
    }
    const key = `${req.ip}:${identifier.toLowerCase()}`;
    if (await loginBlocked(key)) {
      res.status(429).json({ error: 'Trop de tentatives. Réessayez dans 15 minutes.' });
      return;
    }
    const fail = async () => {
      await recordLoginFailure(key);
      res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' });
    };
    const verifyCollaboratorAccessCode = async (): Promise<boolean> => {
      const configuredCode = process.env.STAFF_AREA_ACCESS_PIN?.trim() || '';
      if (!/^\d{4}$/.test(configuredCode)) {
        res.status(503).json({ error: 'Le code d’accès collaborateur n’est pas configuré. Contactez le Super-Admin.' });
        return false;
      }
      const submittedCode = String(req.body?.accessCode || '');
      if (!/^\d{4}$/.test(submittedCode) || !safeEqual(submittedCode, configuredCode)) {
        await fail();
        return false;
      }
      return true;
    };
    const adminUserName = process.env.ADMIN_USERNAME || 'admin';
    const adminPassword = process.env.ADMIN_PASSWORD;
    if (identifier.toLowerCase() === adminUserName.toLowerCase() && !adminPassword) {
      res.status(503).json({ error: 'La connexion Super-Admin n’est pas configurée. Contactez le responsable du site.' });
      return;
    }
    if (identifier.toLowerCase() === adminUserName.toLowerCase() && adminPassword && adminPassword.length >= 8 && adminPassword.length <= 85 && safeEqual(password, adminPassword)) {
      const user: User = { id: 'staff-super-admin', phone: '', facilityName: 'Direction Générale Gloryday', contactName: 'Super-Admin', role: 'Super-Admin', createdAt: new Date().toISOString() };
      await clearLoginFailures(key);
      await issueSession(res, user);
      appendStaffLog(user, {
        category: 'access',
        severity: 'info',
        actionLabel: 'Connexion Super-Admin',
        targetType: 'staff',
        targetId: user.id,
        targetLabel: 'Super-Admin (Direction Générale)',
        details: 'Session ouverte sur le Portail Direction & Logistique.'
      });
      saveStoreLocal(store);
      res.json({ user });
      return;
    }
    const normalizedIdentifier = normalizeStaffIdentifier(identifier);
    const staff = environmentStaffAccounts().find(item => item.identifier === normalizedIdentifier);
    if (staff && safeEqual(password, staff.password)) {
      if (!await verifyCollaboratorAccessCode()) return;
      const user: User = { id: `staff-${Buffer.from(normalizedIdentifier).toString('hex').slice(0, 24)}`, phone: '', facilityName: 'Direction Générale Gloryday', contactName: staff.name || staff.role, role: staff.role, createdAt: new Date().toISOString() };
      await clearLoginFailures(key);
      await issueSession(res, user);
      appendStaffLog(user, {
        category: 'access',
        severity: 'info',
        actionLabel: 'Connexion collaborateur',
        targetType: 'staff',
        targetId: user.id,
        targetLabel: `${user.contactName} (${user.role})`,
        details: `Connexion réussie avec l'identifiant « ${normalizedIdentifier} ».`
      });
      saveStoreLocal(store);
      res.json({ user });
      return;
    }
    const managedStaff = store.staffAccounts.find(item => item.identifier === normalizedIdentifier);
    const validManagedPassword = await verifyPassword(password, managedStaff?.passwordHash || 'scrypt$00112233445566778899aabbccddeeff$00');
    if (managedStaff?.active && validManagedPassword) {
      if (!await verifyCollaboratorAccessCode()) return;
      const now = new Date().toISOString();
      managedStaff.lastLoginAt = now;
      managedStaff.lastSeenAt = now;
      const permissions = sanitizePermissions(managedStaff.permissions, managedStaff.role);
      const user: User = {
        id: managedStaff.id,
        phone: '',
        facilityName: 'Direction Générale Gloryday',
        contactName: managedStaff.name,
        role: managedStaff.role,
        permissions,
        createdAt: managedStaff.createdAt
      };
      appendStaffLog(user, {
        category: 'access',
        severity: 'info',
        actionLabel: 'Connexion collaborateur',
        targetType: 'staff',
        targetId: managedStaff.id,
        targetLabel: `${managedStaff.name} (${managedStaff.role})`,
        details: `Session ouverte par « ${managedStaff.identifier} » (${permissions.length} droit(s) actif(s)).`
      });
      saveStoreLocal(store);
      await clearLoginFailures(key);
      await issueSession(res, user);
      res.json({ user });
      return;
    }
    await fail();
  }));

  app.get('/api/admin/staff', (_req, res) => {
    const activeUserIds = new Set<string>();
    const nowMs = Date.now();
    for (const [, session] of sessions) {
      if (session.expiresAt > nowMs && session.user?.id) {
        activeUserIds.add(session.user.id);
      }
    }
    const fromEnvironment = environmentStaffAccounts().map((account) => {
      const envId = `environment-${Buffer.from(account.identifier).toString('hex').slice(0, 24)}`;
      return {
        id: envId,
        identifier: account.identifier,
        name: account.name,
        role: account.role,
        active: true,
        permissions: getDefaultPermissionsForRole(account.role),
        isOnline: activeUserIds.has(envId),
        stats: computeStaffStats(envId, account.name, store),
        createdAt: '',
        updatedAt: '',
        source: 'environment' as const,
      };
    });
    const managed = store.staffAccounts.map(acc => staffAccountSummary(acc, store, activeUserIds));
    res.json([...fromEnvironment, ...managed].sort((a, b) => a.name.localeCompare(b.name, 'fr')));
  });

  app.get('/api/admin/commercial-accounts', (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const canSeeTeam = user.role === 'Super-Admin' || user.permissions?.includes('stats_view');
    const environmentAccounts = environmentStaffAccounts().map((account) => ({
        id: `environment-${Buffer.from(account.identifier).toString('hex').slice(0, 24)}`,
        name: account.name,
        role: account.role,
        active: true,
      }));
    // Keep inactive staff in performance reports so historical client origin and sales remain attributable.
    const managedAccounts = store.staffAccounts
      .map((account) => ({ id: account.id, name: account.name, role: account.role, active: account.active }));
    const accounts = [...environmentAccounts, ...managedAccounts]
      .filter((account) => canSeeTeam || account.id === user.id)
      .sort((left, right) => left.name.localeCompare(right.name, 'fr'));
    res.json(accounts);
  });

  app.post('/api/admin/staff', asyncHandler(async (req, res) => {
    const identifier = normalizeStaffIdentifier(req.body?.identifier);
    const name = String(req.body?.name || '').trim();
    const role = req.body?.role;
    const password = String(req.body?.password || '');
    if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(identifier)) {
      res.status(400).json({ error: 'Choisissez un identifiant de 3 à 64 caractères : lettres sans accent, chiffres, point, tiret ou souligné.' });
      return;
    }
    if (!name || name.length > 100 || !isStaffRole(role)) {
      res.status(400).json({ error: 'Saisissez un nom et choisissez un rôle valide.' });
      return;
    }
    if (password.length < 8 || password.length > 85) {
      res.status(400).json({ error: 'Le mot de passe doit contenir entre 8 et 85 caractères.' });
      return;
    }
    const identifierTaken = environmentStaffAccounts().some(item => item.identifier === identifier) ||
      store.staffAccounts.some(item => item.identifier === identifier);
    if (identifierTaken) {
      res.status(409).json({ error: 'Cet identifiant est déjà utilisé. Choisissez-en un autre.' });
      return;
    }
    const now = new Date().toISOString();
    const permissions = sanitizePermissions(req.body?.permissions, role);
    const account: ManagedStaffAccount = {
      id: `staff-${randomUUID()}`,
      identifier,
      name,
      role,
      permissions,
      passwordHash: await hashPassword(password),
      active: true,
      createdAt: now,
      updatedAt: now,
    };
    store.staffAccounts.push(account);
    const actor = (req as AuthenticatedRequest).authenticatedUser;
    appendStaffLog(actor, {
      category: 'access',
      severity: 'warning',
      actionLabel: 'Création compte collaborateur',
      targetType: 'staff',
      targetId: account.id,
      targetLabel: `${account.name} (${account.identifier})`,
      details: `Nouveau profil collaborateur créé avec le rôle « ${account.role} » et ${permissions.length} droit(s) d'accès.`,
      newValue: `${account.role} · [${permissions.join(', ')}]`
    });
    try {
      await saveStore(store, persistence);
    } catch (error) {
      store.staffAccounts = store.staffAccounts.filter(item => item.id !== account.id);
      if (isStaffAccountsMigrationError(error)) {
        res.status(503).json({ error: 'La mise à jour des comptes employés n’a pas encore été appliquée dans Supabase. Copie le SQL de mise à jour, exécute-le dans Supabase, puis redémarre le serveur.' });
        return;
      }
      throw error;
    }
    res.status(201).json(staffAccountSummary(account, store));
  }));

  app.patch('/api/admin/staff/:id', asyncHandler(async (req, res) => {
    const index = store.staffAccounts.findIndex(item => item.id === req.params.id);
    if (index < 0) {
      res.status(404).json({ error: 'Ce compte ne peut pas être modifié ici.' });
      return;
    }
    const current = store.staffAccounts[index];
    const identifier = req.body?.identifier === undefined ? current.identifier : normalizeStaffIdentifier(req.body.identifier);
    const name = req.body?.name === undefined ? current.name : String(req.body.name || '').trim();
    const role = req.body?.role === undefined ? current.role : req.body.role;
    const active = req.body?.active === undefined ? current.active : req.body.active;
    const password = req.body?.password === undefined ? '' : String(req.body.password);
    if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(identifier) || !name || name.length > 100 || !isStaffRole(role) || typeof active !== 'boolean') {
      res.status(400).json({ error: 'Vérifiez l’identifiant, le nom, le rôle et l’état du compte.' });
      return;
    }
    if (password && (password.length < 8 || password.length > 85)) {
      res.status(400).json({ error: 'Le mot de passe doit contenir entre 8 et 85 caractères.' });
      return;
    }
    const identifierTaken = environmentStaffAccounts().some(item => item.identifier === identifier) ||
      store.staffAccounts.some(item => item.id !== current.id && item.identifier === identifier);
    if (identifierTaken) {
      res.status(409).json({ error: 'Cet identifiant est déjà utilisé. Choisissez-en un autre.' });
      return;
    }
    const prevPermissions = sanitizePermissions(current.permissions, current.role);
    const permissions = req.body?.permissions !== undefined
      ? sanitizePermissions(req.body.permissions, role)
      : sanitizePermissions(current.permissions, role);
    const updated: ManagedStaffAccount = {
      ...current,
      identifier,
      name,
      role,
      permissions,
      active,
      passwordHash: password ? await hashPassword(password) : current.passwordHash,
      updatedAt: new Date().toISOString(),
    };
    store.staffAccounts[index] = updated;
    const actor = (req as AuthenticatedRequest).authenticatedUser;
    appendStaffLog(actor, {
      category: 'access',
      severity: !updated.active ? 'critical' : 'warning',
      actionLabel: current.active !== updated.active
        ? (updated.active ? 'Réactivation compte collaborateur' : 'Suspension compte collaborateur')
        : 'Modification droits / profil collaborateur',
      targetType: 'staff',
      targetId: updated.id,
      targetLabel: `${updated.name} (${updated.identifier})`,
      details: `Mise à jour du profil collaborateur : Rôle ${current.role} -> ${updated.role} · État ${updated.active ? 'Actif' : 'Désactivé'} · ${permissions.length} droit(s) accordé(s).`,
      previousValue: `${current.role} (${current.active ? 'Actif' : 'Inactif'}) · [${prevPermissions.join(', ')}]`,
      newValue: `${updated.role} (${updated.active ? 'Actif' : 'Inactif'}) · [${permissions.join(', ')}]`
    });
    try {
      await saveStore(store, persistence);
    } catch (error) {
      store.staffAccounts[index] = current;
      if (isStaffAccountsMigrationError(error)) {
        res.status(503).json({ error: 'La mise à jour des comptes employés n’a pas encore été appliquée dans Supabase. Copie le SQL de mise à jour, exécute-le dans Supabase, puis redémarre le serveur.' });
        return;
      }
      throw error;
    }
    for (const [sessionId, session] of sessions) {
      if (session.user.id === current.id) {
        if (!active || password) {
          sessions.delete(sessionId);
        } else {
          session.user = {
            ...session.user,
            contactName: updated.name,
            role: updated.role,
            permissions: updated.permissions,
          };
        }
      }
    }
    if (persistence && (!active || password)) await persistence.revokeAppSessionsForUser(current.id);
    res.json(staffAccountSummary(updated, store));
  }));

  app.put('/api/auth/admin-password', (_req, res) => {
    res.status(410).json({ error: 'Le mot de passe administrateur se modifie dans les variables sécurisées de l’hébergeur.' });
  });

  // ==========================================
  // 4. CLIENTS & QUOTES ROUTES
  // ==========================================
  const buildClientPurchaseSummary = (clientUser: Partial<User> & { id: string; phone: string; facilityName: string } & { clientRecordId?: string; linkedUserId?: string; city?: string; loginPhone?: string; companyPhone?: string }, allOrders: Order[]) => {
    const cleanTargetPhone = normalizePhone(clientUser.phone || '');
    const cleanTargetFacility = (clientUser.facilityName || '').trim().toLowerCase();
    const matchingOrders = allOrders
      .filter((o) => {
        if (clientUser.clientRecordId) {
          if (o.clientRecordId === clientUser.clientRecordId) return true;
          if (clientUser.linkedUserId && o.userId === clientUser.linkedUserId) return true;
          if (o.clientRecordId) return false;
        }
        if (clientUser.id && o.userId && o.userId === clientUser.id) return true;
        const orderPhone = normalizePhone(o.customer?.phone || '');
        if (cleanTargetPhone && orderPhone && cleanTargetPhone === orderPhone) return true;
        const orderFacility = (o.customer?.facilityName || '').trim().toLowerCase();
        if (!cleanTargetPhone && cleanTargetFacility && orderFacility === cleanTargetFacility) return true;
        return false;
      })
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const validOrders = matchingOrders.filter((o) => o.status !== 'Annulée');
    const totalSpent = validOrders.reduce((s, o) => s + (o.estimatedTotal || 0), 0);
    const paidAmount = validOrders.reduce((sum, order) => sum + getOrderPaidAmount(order), 0);
    const unpaidAmount = validOrders.reduce((sum, order) => sum + getOrderRemainingBalance(order), 0);
    const averageOrderValue = validOrders.length > 0 ? Math.round(totalSpent / validOrders.length) : 0;
    const lastOrder = validOrders[0] || matchingOrders[0];
    const firstOrder = validOrders[validOrders.length - 1] || matchingOrders[matchingOrders.length - 1];
    const daysSinceLastOrder = lastOrder
      ? Math.max(0, Math.floor((Date.now() - new Date(lastOrder.createdAt).getTime()) / (1000 * 60 * 60 * 24)))
      : 999;

    const productMap = new Map<string, {
      productId: string;
      productName: string;
      variant: string;
      totalQuantity: number;
      totalRevenue: number;
      ordersCount: number;
      lastPurchasedAt: string;
    }>();

    for (const ord of validOrders) {
      for (const item of ord.items || []) {
        const key = `${item.productId || item.productName}::${item.variant || ''}`;
        const existing = productMap.get(key) || {
          productId: item.productId || item.productName,
          productName: item.productName,
          variant: item.variant || 'Standard',
          totalQuantity: 0,
          totalRevenue: 0,
          ordersCount: 0,
          lastPurchasedAt: ord.createdAt,
        };
        existing.totalQuantity += item.quantity || 0;
        existing.totalRevenue += item.total || 0;
        existing.ordersCount += 1;
        if (Date.parse(ord.createdAt) > Date.parse(existing.lastPurchasedAt)) {
          existing.lastPurchasedAt = ord.createdAt;
        }
        productMap.set(key, existing);
      }
    }

    const purchasedProducts = Array.from(productMap.values()).sort((a, b) => b.totalRevenue - a.totalRevenue || b.totalQuantity - a.totalQuantity);

    return {
      ...clientUser,
      totalOrdersCount: validOrders.length,
      allOrdersCount: matchingOrders.length,
      totalSpent,
      paidAmount,
      unpaidAmount,
      outstandingBalance: unpaidAmount,
      averageOrderValue,
      firstOrderDate: firstOrder?.createdAt || null,
      lastOrderDate: lastOrder?.createdAt || null,
      daysSinceLastOrder,
      isInactive10Days: daysSinceLastOrder >= 10,
      orders: matchingOrders,
      purchasedProducts,
    };
  };

  const redactClientFinancialSummary = (summary: Record<string, any>) => ({
    ...summary,
    totalSpent: undefined,
    paidAmount: undefined,
    unpaidAmount: undefined,
    outstandingBalance: undefined,
    averageOrderValue: undefined,
    creditLimit: undefined,
    minimumCreditOrderAmount: undefined,
    paymentTerms: undefined,
    orders: undefined,
    purchasedProducts: Array.isArray(summary.purchasedProducts)
      ? summary.purchasedProducts.map(({ totalRevenue: _totalRevenue, ...product }: Record<string, any>) => product)
      : undefined,
  });

  const canViewOrderFinancials = (user: User) => user.role === 'Super-Admin' || Boolean(
    user.permissions?.some(permission => [
      'orders_finance_view', 'orders_finance_manage', 'orders_invoice_correct', 'payments_manage',
      'receivables_view', 'receivables_payments_manage', 'finance_view', 'stats_view',
    ].includes(permission))
  );

  const redactOrderFinancialFields = (order: Order, user: User): Order => {
    const hasCollectionAccess = user.role === 'Super-Admin' || Boolean(user.permissions?.some(permission => [
      'receivables_view', 'receivables_payments_manage', 'receivables_reminders_manage', 'payments_manage',
    ].includes(permission)));
    const hasLineAmountAccess = user.role === 'Super-Admin' || Boolean(user.permissions?.some(permission => [
      'orders_finance_view', 'orders_finance_manage', 'orders_invoice_correct', 'finance_view', 'stats_view',
    ].includes(permission)));
    const hasPaymentDetailsAccess = user.role === 'Super-Admin' || Boolean(user.permissions?.some(permission => [
      'orders_finance_view', 'orders_finance_manage', 'orders_invoice_correct', 'payments_manage', 'receivables_payments_manage',
    ].includes(permission)));
    const hasInvoiceAccess = user.role === 'Super-Admin' || Boolean(user.permissions?.some(permission => [
      'orders_finance_view', 'orders_finance_manage', 'orders_invoice_correct',
    ].includes(permission)));
    const hasStockDetailsAccess = hasStockPermission(user, 'stock_view');
    return {
      ...order,
      estimatedTotal: canViewOrderFinancials(user) || hasCollectionAccess ? order.estimatedTotal : undefined,
      isPaid: canViewOrderFinancials(user) || hasCollectionAccess ? order.isPaid : undefined,
      amountPaid: canViewOrderFinancials(user) || hasCollectionAccess ? order.amountPaid : undefined,
      installments: canViewOrderFinancials(user) || hasCollectionAccess ? order.installments : undefined,
      invoices: hasInvoiceAccess ? order.invoices : undefined,
      mobilePayment: hasPaymentDetailsAccess ? order.mobilePayment : undefined,
      deliveryFee: hasLineAmountAccess ? order.deliveryFee : undefined,
      orderDiscountAmount: hasLineAmountAccess ? order.orderDiscountAmount : undefined,
      orderDiscountType: hasLineAmountAccess ? order.orderDiscountType : undefined,
      orderDiscountValue: hasLineAmountAccess ? order.orderDiscountValue : undefined,
      orderDiscountUpdatedAt: hasLineAmountAccess ? order.orderDiscountUpdatedAt : undefined,
      orderDiscountUpdatedBy: hasLineAmountAccess ? order.orderDiscountUpdatedBy : undefined,
      collectionDueDate: hasCollectionAccess ? order.collectionDueDate : undefined,
      stockReplenishmentReceiptIds: hasStockDetailsAccess ? order.stockReplenishmentReceiptIds : undefined,
      items: order.items.map(({ price, total, discountPercent, savings, orderDiscountShare, stockAvailableAtOrder, stockRequestedAtOrder, stockShortfallAtOrder, stockReservedQuantity, stockAllocatedQuantity, ...item }) => ({
        ...item,
        price: hasLineAmountAccess ? price : 0,
        total: hasLineAmountAccess ? total : 0,
        ...(hasLineAmountAccess && discountPercent !== undefined ? { discountPercent } : {}),
        ...(hasLineAmountAccess && savings !== undefined ? { savings } : {}),
        ...(hasLineAmountAccess && orderDiscountShare !== undefined ? { orderDiscountShare } : {}),
        ...(hasStockDetailsAccess ? {
          ...(stockAvailableAtOrder !== undefined ? { stockAvailableAtOrder } : {}),
          ...(stockRequestedAtOrder !== undefined ? { stockRequestedAtOrder } : {}),
          ...(stockShortfallAtOrder !== undefined ? { stockShortfallAtOrder } : {}),
          ...(stockReservedQuantity !== undefined ? { stockReservedQuantity } : {}),
          ...(stockAllocatedQuantity !== undefined ? { stockAllocatedQuantity } : {}),
        } : {}),
      })),
    } as Order;
  };

  // Inventory snapshots are internal fulfillment data. Never expose them in
  // client order responses, even when the client can see their own quantities.
  const redactOrderForClient = (order: Order): Order => ({
    ...order,
    stockReplenishmentReceiptIds: undefined,
    items: order.items.map((item) => {
      const safeItem = { ...item };
      safeItem.quantityConfirmedForOrder = Math.min(
        Math.max(0, Math.trunc(Number(item.quantity) || 0)),
        Math.max(0, Math.trunc(Number(item.stockReservedQuantity) || 0))
          + Math.max(0, Math.trunc(Number(item.stockAllocatedQuantity) || 0)),
      );
      delete safeItem.stockAvailableAtOrder;
      delete safeItem.stockRequestedAtOrder;
      delete safeItem.stockShortfallAtOrder;
      delete safeItem.stockReservedQuantity;
      delete safeItem.stockAllocatedQuantity;
      return safeItem;
    }),
  });

  app.get('/api/prospects', asyncHandler(async (_req, res) => {
    const prospects = [...(store.prospects || [])].sort((left, right) => {
      const leftDate = left.nextContactAt || '9999-12-31';
      const rightDate = right.nextContactAt || '9999-12-31';
      return leftDate.localeCompare(rightDate) || right.updatedAt.localeCompare(left.updatedAt);
    });
    const withPhotoUrls = await Promise.all(prospects.map(async (prospect) => ({
      ...prospect,
      activities: await Promise.all((prospect.activities || []).map(async (activity) => {
        if (!activity.sitePhotoPath || !persistence) return activity;
        try {
          return { ...activity, sitePhotoUrl: await persistence.createProspectMediaSignedUrl(activity.sitePhotoPath) };
        } catch {
          return activity;
        }
      })),
    })));
    res.json(withPhotoUrls);
  }));

  app.post('/api/prospects/media-upload-url', asyncHandler(async (req, res) => {
    const prospectId = String(req.body?.prospectId || '').trim();
    const contentType = String(req.body?.contentType || '').toLowerCase();
    const fileSize = Number(req.body?.fileSize);
    if (!prospectId || !store.prospects?.some((prospect) => prospect.id === prospectId)) {
      res.status(404).json({ error: 'La fiche de prospection est introuvable.' });
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType) || !Number.isSafeInteger(fileSize) || fileSize < 1 || fileSize > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'Choisissez une photo JPG, PNG ou WebP de 5 Mo maximum.' });
      return;
    }
    if (!persistence) {
      res.status(503).json({ error: 'Le stockage sécurisé des photos de prospection est indisponible.' });
      return;
    }
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    res.json(await persistence.createProspectMediaUploadUrl(prospectId, user.id, contentType));
  }));

  app.post('/api/prospects', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const body = req.body || {};
    const facilityName = String(body.facilityName || '').trim().slice(0, 180);
    const contactName = String(body.contactName || '').trim().slice(0, 120);
    const phone = String(body.phone || '').trim().slice(0, 40);
    if (!facilityName || !contactName || !phone) {
      res.status(400).json({ error: 'Renseignez le nom de l’établissement, le contact et son téléphone.' });
      return;
    }
    const nextContactAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body.nextContactAt || '')) ? String(body.nextContactAt) : undefined;
    const nextAction = String(body.nextAction || '').trim().slice(0, 240) || undefined;
    if (nextContactAt && !nextAction) {
      res.status(400).json({ error: 'Précisez l’action à faire avant d’enregistrer une date de relance.' });
      return;
    }
    const allowedSources: ProspectSource[] = ['a_preciser', 'visite_terrain', 'appel_entrant', 'recommandation', 'reseaux', 'autre'];
    const now = new Date().toISOString();
    const prospect: SalesProspect = {
      id: randomUUID(),
      facilityName,
      facilityType: String(body.facilityType || '').trim().slice(0, 100) || undefined,
      contactName,
      contactRole: String(body.contactRole || '').trim().slice(0, 100) || undefined,
      phone,
      secondaryPhone: String(body.secondaryPhone || '').trim().slice(0, 40) || undefined,
      city: String(body.city || '').trim().slice(0, 100) || undefined,
      neighborhood: String(body.neighborhood || '').trim().slice(0, 120) || undefined,
      address: String(body.address || '').trim().slice(0, 240) || undefined,
      source: allowedSources.includes(body.source) ? body.source as ProspectSource : 'a_preciser',
      stage: 'a_contacter',
      interest: ['faible', 'moyen', 'fort'].includes(body.interest) ? body.interest : 'moyen',
      ownerId: user.id,
      ownerName: user.contactName || user.facilityName || 'Équipe Gloryday',
      nextContactAt,
      nextAction,
      notes: String(body.notes || '').trim().slice(0, 2000) || undefined,
      activities: [],
      createdAt: now,
      updatedAt: now,
    };
    store.prospects = [prospect, ...(store.prospects || [])];
    appendStaffLog(user, {
      category: 'system', severity: 'info', actionLabel: 'Nouvelle structure ajoutée en prospection',
      targetType: 'settings', targetId: prospect.id, targetLabel: prospect.facilityName,
      details: `Fiche de prospection créée pour ${prospect.facilityName}.`,
    });
    await saveStore(store, persistence);
    res.status(201).json(prospect);
  }));

  app.patch('/api/prospects/:id', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const prospect = (store.prospects || []).find((item) => item.id === req.params.id);
    if (!prospect) {
      res.status(404).json({ error: 'La fiche de prospection est introuvable.' });
      return;
    }
    const body = req.body || {};
    if (body.stage === 'client') {
      res.status(409).json({ error: 'Le statut client ne se modifie pas manuellement : utilisez la conversion après accord commercial.' });
      return;
    }
    if (body.stage === 'contacte' || body.stage === 'a_relancer') {
      res.status(409).json({ error: 'Les statuts « contacté » et « relance planifiée » proviennent d’un compte rendu enregistré.' });
      return;
    }
    if (body.stage === 'interesse' && !(prospect.activities || []).length) {
      res.status(409).json({ error: 'Consignez d’abord un échange réel avant de marquer le besoin comme confirmé.' });
      return;
    }
    const textFields = ['facilityName', 'facilityType', 'contactName', 'contactRole', 'phone', 'secondaryPhone', 'city', 'neighborhood', 'address', 'notes', 'nextAction'] as const;
    const limits: Record<(typeof textFields)[number], number> = { facilityName: 180, facilityType: 100, contactName: 120, contactRole: 100, phone: 40, secondaryPhone: 40, city: 100, neighborhood: 120, address: 240, notes: 2000, nextAction: 240 };
    for (const field of textFields) if (field in body) (prospect[field] as string | undefined) = String(body[field] || '').trim().slice(0, limits[field]) || undefined;
    if (typeof body.stage === 'string' && ['a_contacter', 'interesse', 'non_interesse'].includes(body.stage)) prospect.stage = body.stage as ProspectStage;
    if (typeof body.interest === 'string' && ['faible', 'moyen', 'fort'].includes(body.interest)) prospect.interest = body.interest as SalesProspect['interest'];
    if ('nextContactAt' in body) {
      prospect.nextContactAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body.nextContactAt || '')) ? String(body.nextContactAt) : undefined;
      if (!prospect.nextContactAt) prospect.nextAction = undefined;
      else if ('nextAction' in body) prospect.nextAction = String(body.nextAction || '').trim().slice(0, 240) || undefined;
      if (prospect.nextContactAt && !prospect.nextAction) {
        res.status(400).json({ error: 'Précisez l’action à faire avant d’enregistrer une date de relance.' });
        return;
      }
    }
    if (prospect.stage === 'non_interesse') {
      prospect.nextContactAt = undefined;
      prospect.nextAction = undefined;
    }
    prospect.updatedAt = new Date().toISOString();
    appendStaffLog(user, {
      category: 'system', severity: 'info', actionLabel: 'Fiche de prospection mise à jour',
      targetType: 'settings', targetId: prospect.id, targetLabel: prospect.facilityName,
      details: `Fiche de prospection modifiée par ${user.contactName || user.facilityName || 'un collaborateur'}.`,
    });
    await saveStore(store, persistence);
    res.json(prospect);
  }));

  app.delete('/api/prospects/:id/activities/:activityId', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role !== 'Super-Admin') {
      res.status(403).json({ error: 'La suppression d’un compte rendu est réservée au Super Admin.' });
      return;
    }
    const prospect = (store.prospects || []).find((item) => item.id === req.params.id);
    if (!prospect) {
      res.status(404).json({ error: 'La fiche de prospection est introuvable.' });
      return;
    }
    const removedActivity = (prospect.activities || []).find((activity) => activity.id === req.params.activityId);
    if (!removedActivity) {
      res.status(404).json({ error: 'Ce compte rendu est introuvable.' });
      return;
    }
    prospect.activities = (prospect.activities || []).filter((activity) => activity.id !== removedActivity.id);
    const latestActivity = [...prospect.activities].sort((left, right) => right.contactedAt.localeCompare(left.contactedAt))[0];
    prospect.lastContactAt = latestActivity?.contactedAt;
    prospect.nextContactAt = latestActivity?.nextContactAt;
    prospect.nextAction = latestActivity?.nextContactAt ? latestActivity.nextAction : undefined;
    if (prospect.stage !== 'client' && prospect.stage !== 'non_interesse' && prospect.stage !== 'interesse') {
      prospect.stage = !latestActivity ? 'a_contacter' : prospect.nextContactAt ? 'a_relancer' : 'contacte';
    }
    prospect.updatedAt = new Date().toISOString();
    appendStaffLog(user, {
      category: 'system', severity: 'warning', actionLabel: 'Compte rendu de prospection supprimé',
      targetType: 'settings', targetId: prospect.id, targetLabel: prospect.facilityName,
      details: `Le compte rendu du ${removedActivity.contactedAt} (${removedActivity.channel}) a été supprimé par le Super Admin. L’historique de relance a été recalculé.`,
    });
    await saveStore(store, persistence);
    res.json(prospect);
  }));

  app.delete('/api/prospects/:id', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role !== 'Super-Admin') {
      res.status(403).json({ error: 'La suppression d’une structure en prospection est réservée au Super Admin.' });
      return;
    }
    const prospect = (store.prospects || []).find((item) => item.id === req.params.id);
    if (!prospect) {
      res.status(404).json({ error: 'La fiche de prospection est introuvable.' });
      return;
    }
    const hasLinkedHistory = Boolean(prospect.clientRecordId || prospect.convertedAt)
      || (store.quotes || []).some((quote) => quote.prospectId === prospect.id);
    if (hasLinkedHistory) {
      res.status(409).json({ error: 'Cette structure est liée à une fiche client ou à une proforma. Son historique doit être conservé; classez-la « Sans suite » à la place.' });
      return;
    }
    const removedActivityCount = (prospect.activities || []).length;
    store.prospects = (store.prospects || []).filter((item) => item.id !== prospect.id);
    appendStaffLog(user, {
      category: 'system', severity: 'warning', actionLabel: 'Structure de prospection supprimée',
      targetType: 'settings', targetId: prospect.id, targetLabel: prospect.facilityName,
      details: `La fiche non convertie a été supprimée par le Super Admin avec ${removedActivityCount} compte(s) rendu(s) associé(s).`,
    });
    await saveStore(store, persistence);
    res.json({ success: true });
  }));

  app.post('/api/prospects/:id/convert', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (!['Super-Admin', 'Admin simple', 'Commercial'].includes(user.role) && !user.permissions?.includes('clients_manage')) {
      res.status(403).json({ error: 'La conversion en fiche client nécessite la permission de gérer les clients.' });
      return;
    }
    const prospect = (store.prospects || []).find((item) => item.id === req.params.id);
    if (!prospect) {
      res.status(404).json({ error: 'La fiche de prospection est introuvable.' });
      return;
    }
    if (user.role === 'Commercial' && prospect.ownerId !== user.id) {
      res.status(403).json({ error: 'Un commercial ne peut convertir que les structures de son propre portefeuille.' });
      return;
    }
    if (prospect.stage === 'non_interesse') {
      res.status(409).json({ error: 'Réactivez d’abord ce dossier avant de le convertir en client.' });
      return;
    }
    const linkedRecord = (store.clientRecords || []).find((record) => record.id === prospect.clientRecordId);
    if (linkedRecord) {
      res.json({ prospect, clientRecord: linkedRecord });
      return;
    }
    if (req.body?.confirmed !== true) {
      res.status(400).json({ error: 'Confirmez explicitement l’accord commercial de la structure avant sa conversion.' });
      return;
    }
    if (prospect.stage !== 'interesse' && prospect.stage !== 'client') {
      res.status(409).json({ error: 'Avant conversion, enregistrez le besoin confirmé puis vérifiez que la structure a accepté de devenir cliente.' });
      return;
    }

    const normalizedName = normalizeClientName(prospect.facilityName);
    const normalizedPhone = normalizeClientPhone(prospect.phone);
    const matchingRecords = (store.clientRecords || []).filter((record) =>
      normalizeClientName(record.facilityName) === normalizedName
      || normalizeClientPhone(record.companyPhone) === normalizedPhone
    );
    const exactRecord = matchingRecords.find((record) =>
      normalizeClientName(record.facilityName) === normalizedName
      && normalizeClientPhone(record.companyPhone) === normalizedPhone
    );
    if (matchingRecords.length > 0 && !exactRecord) {
      res.status(409).json({ error: 'Une fiche porte déjà le même nom ou numéro, avec des coordonnées différentes. Vérifiez-la dans Clients & structures avant conversion pour éviter un doublon.' });
      return;
    }

    const matchingAccounts = store.accounts.filter(({ user: account }) => account.role === 'client' && (
      normalizeClientName(account.facilityName) === normalizedName
      || normalizeClientPhone(account.companyPhone || account.phone || '') === normalizedPhone
    ));
    const exactAccount = matchingAccounts.find(({ user: account }) =>
      normalizeClientName(account.facilityName) === normalizedName
      && normalizeClientPhone(account.companyPhone || account.phone || '') === normalizedPhone
    );
    if (matchingAccounts.length > 0 && !exactAccount) {
      res.status(409).json({ error: 'Un compte porte déjà le même nom ou numéro, avec des coordonnées différentes. Vérifiez le compte avant conversion pour éviter un doublon.' });
      return;
    }

    const allowedFacilityTypes: FacilityType[] = ['CHU', 'Clinique', 'Clinique médicale', 'Polyclinique', 'Hôpital', 'Centre de santé', 'PMI', 'Laboratoire', 'Pharmacie', 'Cabinet médical', 'Autre'];
    const facilityType = allowedFacilityTypes.includes(prospect.facilityType as FacilityType)
      ? prospect.facilityType as FacilityType
      : 'Autre';
    const now = new Date().toISOString();
    const clientRecord: ClientRecord = exactRecord || {
      id: `client-${randomUUID()}`,
      facilityName: prospect.facilityName,
      facilityType,
      facilityTypeOther: facilityType === 'Autre' ? prospect.facilityType : undefined,
      contactName: prospect.contactName || 'Contact achats',
      directorName: /directeur|directrice|gérant|gérante|responsable/i.test(prospect.contactRole || '') ? prospect.contactName : undefined,
      companyPhone: prospect.phone,
      secondaryPhone: prospect.secondaryPhone,
      city: prospect.city,
      deliveryAddress: [prospect.address, prospect.neighborhood, prospect.city].filter(Boolean).join(', ') || undefined,
      linkedUserId: exactAccount?.user.id,
      originType: 'staff',
      originatedByStaffId: prospect.ownerId,
      originatedByStaffName: prospect.ownerName,
      assignedToCommercialId: store.staffAccounts.find((account) => account.id === prospect.ownerId && account.active && isStaffRole(account.role))
        || store.accounts.find((account) => account.user.id === prospect.ownerId && account.user.role !== 'client')
        || environmentStaffAccounts().some((account) => 'environment-' + Buffer.from(account.identifier).toString('hex').slice(0, 24) === prospect.ownerId)
        ? prospect.ownerId
        : user.role === 'Commercial' ? user.id : undefined,
      createdAt: now,
      updatedAt: now,
    };
    if (exactRecord && exactAccount && !clientRecord.linkedUserId) clientRecord.linkedUserId = exactAccount.user.id;
    if (!exactRecord) {
      store.clientRecords ||= [];
      store.clientRecords.unshift(clientRecord);
    }
    prospect.clientRecordId = clientRecord.id;
    prospect.stage = 'client';
    prospect.convertedAt = now;
    prospect.convertedByName = user.contactName || user.facilityName || 'Équipe Gloryday';
    prospect.updatedAt = now;
    appendStaffLog(user, {
      category: 'system', severity: 'info', actionLabel: 'Prospection convertie en fiche client',
      targetType: 'settings', targetId: prospect.id, targetLabel: prospect.facilityName,
      details: `Fiche client ${clientRecord.id} créée ou rattachée depuis la prospection. Aucun compte de connexion n’a été créé.`,
    });
    await saveStore(store, persistence);
    res.status(exactRecord ? 200 : 201).json({ prospect, clientRecord });
  }));

  app.post('/api/prospects/:id/activities', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const prospect = (store.prospects || []).find((item) => item.id === req.params.id);
    if (!prospect) {
      res.status(404).json({ error: 'La fiche de prospection est introuvable.' });
      return;
    }
    const body = req.body || {};
    const allowedChannels: ProspectContactChannel[] = ['telephone', 'visite', 'whatsapp', 'email', 'autre'];
    const channel = allowedChannels.includes(body.channel) ? body.channel as ProspectContactChannel : 'autre';
    const outcome = String(body.outcome || '').trim().slice(0, 180);
    if (!outcome) {
      res.status(400).json({ error: 'Indiquez le résultat de la prise de contact.' });
      return;
    }
    const path = String(body.sitePhotoPath || '');
    if (path && !path.startsWith(`prospects/${prospect.id}/`)) {
      res.status(400).json({ error: 'La photo ne correspond pas à cette fiche.' });
      return;
    }
    const rawCoordinates = body.coordinates;
    const coordinates: Coordinates | undefined = rawCoordinates && Number.isFinite(Number(rawCoordinates.lat)) && Number(rawCoordinates.lat) >= -90 && Number(rawCoordinates.lat) <= 90 && Number.isFinite(Number(rawCoordinates.lng)) && Number(rawCoordinates.lng) >= -180 && Number(rawCoordinates.lng) <= 180
      ? { lat: Number(rawCoordinates.lat), lng: Number(rawCoordinates.lng), accuracy: Number.isFinite(Number(rawCoordinates.accuracy)) ? Number(rawCoordinates.accuracy) : undefined, source: 'prospecting' }
      : undefined;
    const contactedAt = new Date().toISOString();
    const nextContactAt = /^\d{4}-\d{2}-\d{2}$/.test(String(body.nextContactAt || '')) ? String(body.nextContactAt) : undefined;
    const nextAction = String(body.nextAction || '').trim().slice(0, 240) || undefined;
    if (nextContactAt && !nextAction) {
      res.status(400).json({ error: 'Précisez la prochaine action avant d’enregistrer une date de relance.' });
      return;
    }
    const activity: ProspectActivity = {
      id: randomUUID(), contactedAt, channel,
      contactPerson: String(body.contactPerson || '').trim().slice(0, 120) || undefined,
      outcome,
      note: String(body.note || '').trim().slice(0, 2000) || undefined,
      nextContactAt,
      nextAction,
      sitePhotoPath: path || undefined,
      coordinates,
      createdById: user.id,
      createdByName: user.contactName || user.facilityName || 'Collaborateur',
    };
    prospect.activities = [...(prospect.activities || []), activity].slice(-100);
    prospect.lastContactAt = contactedAt;
    prospect.nextContactAt = nextContactAt;
    prospect.nextAction = nextContactAt ? nextAction : undefined;
    if (prospect.stage !== 'client') {
      prospect.stage = nextContactAt ? 'a_relancer' : prospect.stage === 'interesse' ? 'interesse' : 'contacte';
    }
    prospect.updatedAt = contactedAt;
    await saveStore(store, persistence);
    res.status(201).json(activity);
  }));

  app.get('/api/clients', (_req, res) => {
    const user = (_req as AuthenticatedRequest).authenticatedUser!;
    const visibleAccounts = user.role === 'Commercial'
      ? store.accounts.filter(acc => acc.user.assignedToCommercialId === user.id)
      : store.accounts;
    const visibleAccountIds = new Set(visibleAccounts.map((account) => account.user.id));
    const linkedRecordsByUser = new Map((store.clientRecords || [])
      .filter((record) => record.linkedUserId && visibleAccountIds.has(record.linkedUserId))
      .map((record) => [record.linkedUserId!, record]));
    const knownPhones = new Set<string>();
    const enrichedClients: Array<Record<string, any>> = visibleAccounts.map(acc => {
      const record = linkedRecordsByUser.get(acc.user.id);
      const companyPhone = record?.companyPhone || acc.user.companyPhone || acc.user.phone;
      if (companyPhone) knownPhones.add(normalizePhone(companyPhone));
      if (acc.user.phone) knownPhones.add(normalizePhone(acc.user.phone));
      const summary = record
        ? buildClientPurchaseSummary({
            ...acc.user,
            ...record,
            id: record.id,
            phone: companyPhone,
            companyPhone,
            loginPhone: acc.user.phone,
            clientRecordId: record.id,
            linkedUserId: acc.user.id,
            createdAt: record.createdAt,
          } as any, store.orders)
        : buildClientPurchaseSummary({ ...acc.user, phone: companyPhone, companyPhone, loginPhone: acc.user.phone, clientRecordId: acc.user.id, linkedUserId: acc.user.id } as any, store.orders);
      return { ...summary, hasAccount: true, hasDirectoryRecord: Boolean(record), clientRecordId: record?.id || acc.user.id, linkedUserId: acc.user.id, loginPhone: acc.user.phone, companyPhone };
    });

    const linkedRecordIds = new Set(Array.from(linkedRecordsByUser.values()).map((record) => record.id));
    const visibleRecords = (store.clientRecords || []).filter((record) =>
      user.role !== 'Commercial'
        ? true
        : record.assignedToCommercialId === user.id || Boolean(record.linkedUserId && visibleAccountIds.has(record.linkedUserId))
    );
    for (const record of visibleRecords) {
      if (linkedRecordIds.has(record.id)) continue;
      const summary = buildClientPurchaseSummary({
        id: record.id,
        clientRecordId: record.id,
        phone: record.companyPhone,
        companyPhone: record.companyPhone,
        facilityName: record.facilityName,
        invoiceName: record.invoiceName,
        contactName: record.contactName,
        directorName: record.directorName,
        facilityType: record.facilityType,
        deliveryAddress: record.deliveryAddress || '',
        deliveryInstructions: record.deliveryInstructions,
        city: record.city,
        linkedUserId: record.linkedUserId,
        role: 'client',
        createdAt: record.createdAt,
      }, store.orders);
      const linkedAccount = record.linkedUserId
        ? store.accounts.find((account) => account.user.id === record.linkedUserId)
        : undefined;
      if (record.companyPhone) knownPhones.add(normalizePhone(record.companyPhone));
      enrichedClients.push({
        ...summary,
        id: record.id,
        clientRecordId: record.id,
        hasDirectoryRecord: true,
        hasAccount: Boolean(linkedAccount),
        linkedUserId: linkedAccount?.user.id,
        loginPhone: linkedAccount?.user.phone,
        companyPhone: record.companyPhone,
      });
    }

    // Also include any facility/client from orders that does not yet have a registered account row
    if (user.role !== 'Commercial') {
      const guestByPhone = new Map<string, Order>();
      for (const ord of store.orders) {
        const normPhone = normalizePhone(ord.customer?.phone || '');
        const key = normPhone || (ord.customer?.facilityName || '').trim().toLowerCase();
        if (!key || (normPhone && knownPhones.has(normPhone))) continue;
        if (!guestByPhone.has(key)) {
          guestByPhone.set(key, ord);
        }
      }
      for (const [key, ord] of guestByPhone.entries()) {
        enrichedClients.push({ ...buildClientPurchaseSummary({
          id: ord.userId || `client-${Buffer.from(key).toString('hex').slice(0, 16)}`,
          phone: ord.customer.phone || '',
          facilityName: ord.customer.facilityName || 'Établissement Client',
          contactName: ord.customer.contactName || 'Responsable Achats',
          facilityType: ord.customer.facilityType || 'Clinique',
          deliveryAddress: ord.customer.deliveryAddress || 'Libreville, Gabon',
          role: 'client',
          createdAt: ord.createdAt,
        }, store.orders), hasAccount: false });
      }
    }

    const canSeeFinancials = canViewOrderFinancials(user);
    res.json(canSeeFinancials ? enrichedClients : enrichedClients.map(redactClientFinancialSummary));
  });

  app.post('/api/clients/import', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const rawRecords = req.body?.records;
    if (!Array.isArray(rawRecords) || rawRecords.length === 0) {
      res.status(400).json({ error: 'Le fichier ne contient aucun client prêt à importer.' });
      return;
    }
    if (rawRecords.length > 500) {
      res.status(400).json({ error: 'Un import est limité à 500 clients.' });
      return;
    }

    const clean = (value: unknown, maxLength: number) =>
      typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength) : '';
    const allowedFacilityTypes: FacilityType[] = ['CHU', 'Clinique', 'Clinique médicale', 'Polyclinique', 'Hôpital', 'Centre de santé', 'PMI', 'Laboratoire', 'Pharmacie', 'Cabinet médical', 'Autre'];
    const prepared: Array<Omit<ClientRecord, 'id' | 'createdAt' | 'updatedAt' | 'linkedUserId'>> = [];

    for (let index = 0; index < rawRecords.length; index++) {
      const body = rawRecords[index] && typeof rawRecords[index] === 'object' && !Array.isArray(rawRecords[index])
        ? rawRecords[index]
        : {};
      const facilityName = clean(body.facilityName, 120);
      const contactName = clean(body.contactName, 120);
      const companyPhone = clean(body.companyPhone, 32);
      if (!facilityName || !contactName || !companyPhone || !/^\+?\d{8,15}$/.test(normalizePhone(companyPhone))) {
        res.status(400).json({ error: `La ligne ${index + 1} doit contenir un nom, un contact et un téléphone d’entreprise valide.` });
        return;
      }
      const rawFacilityType = clean(body.facilityType, 60);
      if (rawFacilityType && !allowedFacilityTypes.includes(rawFacilityType as FacilityType)) {
        res.status(400).json({ error: `Le type de structure de la ligne ${index + 1} n’est pas reconnu.` });
        return;
      }
      prepared.push({
        facilityName,
        invoiceName: clean(body.invoiceName, 120) || undefined,
        facilityType: (rawFacilityType as FacilityType) || 'Clinique',
        facilityTypeOther: clean(body.facilityTypeOther, 120) || undefined,
        contactName,
        directorName: clean(body.directorName, 120) || undefined,
        companyPhone,
        secondaryPhone: clean(body.secondaryPhone, 32) || undefined,
        city: clean(body.city, 100) || undefined,
        deliveryAddress: clean(body.deliveryAddress, 300) || undefined,
        deliveryInstructions: clean(body.deliveryInstructions, 250) || undefined,
        assignedToCommercialId: user.role === 'Commercial' ? user.id : undefined,
      });
    }

    const existingRecords = store.clientRecords || [];
    const existingClientAccounts = store.accounts.filter((account) => account.user.role === 'client').map((account) => account.user);
    const normalizeClientName = (value: string) => value.trim().toLocaleLowerCase('fr').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
    const normalizeClientPhone = (value: string) => normalizePhone(value).replace(/\D/g, '');
    const knownNames = new Set([
      ...existingRecords.map((record) => normalizeClientName(record.facilityName)),
      ...existingClientAccounts.map((account) => normalizeClientName(account.facilityName)),
    ]);
    const knownPhones = new Set([
      ...existingRecords.map((record) => normalizeClientPhone(record.companyPhone)),
      ...existingClientAccounts.map((account) => normalizeClientPhone(account.companyPhone || account.phone)),
    ]);
    const now = new Date().toISOString();
    const importedRecords: ClientRecord[] = [];
    let duplicateCount = 0;
    for (const record of prepared) {
      const nameKey = normalizeClientName(record.facilityName);
      const phoneKey = normalizeClientPhone(record.companyPhone);
      if (knownNames.has(nameKey) || knownPhones.has(phoneKey)) {
        duplicateCount++;
        continue;
      }
      knownNames.add(nameKey);
      knownPhones.add(phoneKey);
      importedRecords.push({ ...record, id: `client-${randomUUID()}`, createdAt: now, updatedAt: now });
    }

    if (importedRecords.length > 0) {
      store.clientRecords = [...importedRecords, ...existingRecords];
      appendStaffLog(user, {
        category: 'system',
        severity: 'info',
        actionLabel: 'Import du répertoire clients',
        targetType: 'settings',
        targetId: 'client-directory',
        targetLabel: 'Répertoire clients',
        details: `${importedRecords.length} fiche(s) ajoutée(s), ${duplicateCount} doublon(s) ignoré(s).`,
      });
      await saveStore(store, persistence);
    }

    res.status(importedRecords.length > 0 ? 201 : 200).json({
      createdCount: importedRecords.length,
      duplicateCount,
    });
  }));

  app.post('/api/clients', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const clean = (value: unknown, maxLength: number) =>
      typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength) : '';
    const facilityName = clean(body.facilityName, 120);
    const companyPhone = clean(body.companyPhone, 32);
    const normalizedCompanyPhone = normalizePhone(companyPhone);
    const allowedFacilityTypes: FacilityType[] = ['CHU', 'Clinique', 'Clinique médicale', 'Polyclinique', 'Hôpital', 'Centre de santé', 'PMI', 'Laboratoire', 'Pharmacie', 'Cabinet médical', 'Autre'];
    const facilityType = allowedFacilityTypes.includes(body.facilityType as FacilityType)
      ? body.facilityType as FacilityType
      : 'Clinique';
    if (!facilityName || !companyPhone || !/^\+?\d{8,15}$/.test(normalizedCompanyPhone)) {
      res.status(400).json({ error: 'Le nom de l’établissement et un numéro de téléphone d’entreprise valide sont obligatoires.' });
      return;
    }
    const sameName = normalizeClientName(facilityName);
    const samePhone = normalizeClientPhone(companyPhone);
    const duplicateRecord = (store.clientRecords || []).some((item) =>
      normalizeClientName(item.facilityName) === sameName || normalizeClientPhone(item.companyPhone) === samePhone
    );
    const duplicateAccount = store.accounts.some(({ user: client }) => client.role === 'client' && (
      normalizeClientName(client.facilityName) === sameName
      || normalizeClientPhone(client.companyPhone || client.phone || '') === samePhone
    ));
    if (duplicateRecord || duplicateAccount) {
      res.status(409).json({ error: 'Une fiche ou un compte existe déjà avec ce nom ou ce téléphone. Vérifiez la fiche existante au lieu d’en créer une seconde.' });
      return;
    }
    const now = new Date().toISOString();
    const record: ClientRecord = {
      id: `client-${randomUUID()}`,
      facilityName,
      invoiceName: clean(body.invoiceName, 120) || undefined,
      facilityType,
      facilityTypeOther: clean(body.facilityTypeOther, 120) || undefined,
      contactName: clean(body.contactName, 120) || 'Contact achats',
      directorName: clean(body.directorName, 120) || undefined,
      companyPhone,
      secondaryPhone: clean(body.secondaryPhone, 32) || undefined,
      city: clean(body.city, 100) || undefined,
      deliveryAddress: clean(body.deliveryAddress, 300) || undefined,
      deliveryInstructions: clean(body.deliveryInstructions, 250) || undefined,
      assignedToCommercialId: user.role === 'Commercial' ? user.id : undefined,
      originType: user.role === 'Super-Admin' ? 'company' : 'staff',
      originatedByStaffId: user.role === 'Super-Admin' ? undefined : user.id,
      originatedByStaffName: user.role === 'Super-Admin' ? undefined : user.contactName || user.facilityName || undefined,
      createdAt: now,
      updatedAt: now,
    };
    store.clientRecords ||= [];
    store.clientRecords.unshift(record);
    await saveStore(store, persistence);
    res.status(201).json(record);
  }));

  app.patch('/api/clients/:id', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const record = (store.clientRecords || []).find((item) => item.id === req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Fiche client introuvable.' });
      return;
    }
    if (user.role === 'Commercial' && record.assignedToCommercialId !== user.id) {
      res.status(403).json({ error: 'Cette fiche client ne fait pas partie de votre portefeuille.' });
      return;
    }
    const body = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
    const clean = (value: unknown, maxLength: number) =>
      typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength) : '';
    const allowedFacilityTypes: FacilityType[] = ['CHU', 'Clinique', 'Clinique médicale', 'Polyclinique', 'Hôpital', 'Centre de santé', 'PMI', 'Laboratoire', 'Pharmacie', 'Cabinet médical', 'Autre'];
    if (Object.prototype.hasOwnProperty.call(body, 'facilityName')) {
      const facilityName = clean(body.facilityName, 120);
      if (!facilityName) {
        res.status(400).json({ error: 'Le nom de l’établissement est obligatoire.' });
        return;
      }
      record.facilityName = facilityName;
    }
    if (Object.prototype.hasOwnProperty.call(body, 'companyPhone')) {
      const companyPhone = clean(body.companyPhone, 32);
      if (!companyPhone || !/^\+?\d{8,15}$/.test(normalizePhone(companyPhone))) {
        res.status(400).json({ error: 'Saisissez un numéro d’entreprise valide.' });
        return;
      }
      record.companyPhone = companyPhone;
    }
    if (Object.prototype.hasOwnProperty.call(body, 'facilityType')) {
      if (!allowedFacilityTypes.includes(body.facilityType as FacilityType)) {
        res.status(400).json({ error: 'Le type d’établissement sélectionné est invalide.' });
        return;
      }
      record.facilityType = body.facilityType as FacilityType;
    }
    const optionalTextFields: Array<[keyof ClientRecord, number]> = [
      ['invoiceName', 120], ['facilityTypeOther', 120], ['contactName', 120], ['directorName', 120],
      ['secondaryPhone', 32], ['city', 100], ['deliveryAddress', 300], ['deliveryInstructions', 250],
    ];
    for (const [field, maxLength] of optionalTextFields) {
      if (Object.prototype.hasOwnProperty.call(body, field)) {
        (record as any)[field] = clean(body[field], maxLength) || undefined;
      }
    }
    record.updatedAt = new Date().toISOString();
    if (record.linkedUserId) {
      const account = store.accounts.find((item) => item.user.id === record.linkedUserId);
      if (account) {
        account.user = {
          ...account.user,
          facilityName: record.facilityName,
          invoiceName: record.invoiceName,
          facilityType: record.facilityType,
          facilityTypeOther: record.facilityTypeOther,
          contactName: record.contactName,
          directorName: record.directorName,
          companyPhone: record.companyPhone,
          secondaryPhone: record.secondaryPhone,
          deliveryAddress: record.deliveryAddress,
          deliveryInstructions: record.deliveryInstructions,
        };
        for (const [sessionId, session] of sessions) {
          if (session.user.id === account.user.id) sessions.set(sessionId, { ...session, user: cleanUser(account.user) });
        }
      }
    }
    await saveStore(store, persistence);
    res.json(record);
  }));

  app.post('/api/clients/:id/link-account', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const record = (store.clientRecords || []).find((item) => item.id === req.params.id);
    const linkedUserId = typeof req.body?.userId === 'string' ? req.body.userId.trim().slice(0, 120) : '';
    const account = store.accounts.find((item) => item.user.id === linkedUserId && item.user.role === 'client');
    if (!record || !account) {
      res.status(404).json({ error: 'Fiche client ou compte client introuvable.' });
      return;
    }
    if ((store.clientRecords || []).some((item) => item.id !== record.id && item.linkedUserId === account.user.id)) {
      res.status(409).json({ error: 'Ce compte est déjà rattaché à une autre fiche client.' });
      return;
    }
    if (record.linkedUserId && record.linkedUserId !== account.user.id) {
      res.status(409).json({ error: 'Cette fiche client est déjà rattachée à un autre compte.' });
      return;
    }

    record.linkedUserId = account.user.id;
    record.updatedAt = new Date().toISOString();
    account.user = {
      ...account.user,
      structureId: record.id,
      facilityName: record.facilityName,
      invoiceName: record.invoiceName,
      facilityType: record.facilityType,
      facilityTypeOther: record.facilityTypeOther,
      contactName: record.contactName || account.user.contactName,
      directorName: record.directorName,
      companyPhone: record.companyPhone,
      secondaryPhone: record.secondaryPhone,
      deliveryAddress: record.deliveryAddress || account.user.deliveryAddress,
      deliveryInstructions: record.deliveryInstructions || account.user.deliveryInstructions,
      originType: record.originType || account.user.originType,
      originatedByStaffId: record.originatedByStaffId || account.user.originatedByStaffId,
      originatedByStaffName: record.originatedByStaffName || account.user.originatedByStaffName,
    };
    for (const order of store.orders) {
      const legacyOrderMatchesRecord = !order.clientRecordId
        && normalizePhone(order.customer.phone || '') === normalizePhone(record.companyPhone)
        && (order.customer.facilityName || '').trim().toLocaleLowerCase('fr') === record.facilityName.trim().toLocaleLowerCase('fr');
      if (order.clientRecordId === record.id || order.userId === account.user.id || legacyOrderMatchesRecord) {
        order.clientRecordId = record.id;
        order.userId = account.user.id;
      }
    }
    for (const [sessionId, session] of sessions) {
      if (session.user.id === account.user.id) sessions.set(sessionId, { ...session, user: cleanUser(account.user) });
    }
    await saveStore(store, persistence);
    res.json({ ...record, hasAccount: true, loginPhone: account.user.phone });
  }));

  app.patch('/api/clients/:id/credit-terms', asyncHandler(async (req, res) => {
    const account = store.accounts.find((item) => item.user.id === req.params.id);
    if (!account) {
      res.status(404).json({ error: 'Compte client introuvable.' });
      return;
    }

    const body = req.body || {};
    const creditLimit = Number(body.creditLimit);
    const minimumCreditOrderAmount = Number(body.minimumCreditOrderAmount);
    const paymentTerms = body.paymentTerms;
    const accountStatus = body.accountStatus;
    if (!Number.isSafeInteger(creditLimit) || creditLimit < 0 || creditLimit > 1_000_000_000) {
      res.status(400).json({ error: 'Le plafond de crédit doit être un montant entier compris entre 0 et 1 000 000 000 FCFA.' });
      return;
    }
    if (!Number.isSafeInteger(minimumCreditOrderAmount) || minimumCreditOrderAmount < 0 || minimumCreditOrderAmount > 1_000_000_000) {
      res.status(400).json({ error: 'Le seuil minimum doit être un montant entier positif valide.' });
      return;
    }
    if (creditLimit > 0 && minimumCreditOrderAmount > creditLimit) {
      res.status(400).json({ error: 'Le seuil minimum ne peut pas dépasser le plafond de crédit.' });
      return;
    }
    if (!['comptant', '15_jours', '30_jours', '60_jours', 'acompte_solde'].includes(paymentTerms)) {
      res.status(400).json({ error: 'Les conditions de règlement sélectionnées ne sont pas valides.' });
      return;
    }
    if (!['actif', 'en_attente', 'suspendu', 'bloque'].includes(accountStatus)) {
      res.status(400).json({ error: 'Le statut du compte client est invalide.' });
      return;
    }

    const previous = {
      creditLimit: account.user.creditLimit ?? 0,
      minimumCreditOrderAmount: account.user.minimumCreditOrderAmount ?? 50000,
      paymentTerms: account.user.paymentTerms || 'comptant',
      accountStatus: account.user.accountStatus || 'actif',
    };
    account.user.creditLimit = creditLimit;
    account.user.minimumCreditOrderAmount = minimumCreditOrderAmount;
    account.user.paymentTerms = paymentTerms;
    account.user.accountStatus = accountStatus;
    const outstandingBalance = store.orders
      .filter((order) => order.userId === account.user.id && order.status !== 'Annulée')
      .reduce((sum, order) => sum + getOrderRemainingBalance(order), 0);
    account.user.outstandingBalance = outstandingBalance;

    const termsChanged = previous.creditLimit !== creditLimit
      || previous.minimumCreditOrderAmount !== minimumCreditOrderAmount
      || previous.paymentTerms !== paymentTerms
      || previous.accountStatus !== accountStatus;
    const paymentTermsLabel = paymentTerms === 'comptant'
      ? 'Paiement comptant'
      : paymentTerms === 'acompte_solde'
        ? 'Acompte puis règlement du solde'
        : `Règlement à ${paymentTerms.replace('_jours', ' jours')}`;
    const accountStatusLabel = accountStatus === 'actif'
      ? 'Actif'
      : accountStatus === 'en_attente'
        ? 'En attente'
        : accountStatus === 'suspendu'
          ? 'Suspendu'
          : 'Bloqué';
    const isTermPaymentEnabled = accountStatus === 'actif' && paymentTerms !== 'comptant' && creditLimit > 0;
    const accountTermsNotification: AppNotification | null = termsChanged
      ? {
          id: `notif-${randomUUID()}`,
          timestamp: new Date().toISOString(),
          type: 'account_terms_updated',
          title: 'Conditions de paiement mises à jour',
          message: `Vos conditions de paiement ont été mises à jour. Compte : ${accountStatusLabel}. ${paymentTermsLabel}. Plafond : ${creditLimit.toLocaleString('fr-FR')} FCFA ; encours actuel : ${outstandingBalance.toLocaleString('fr-FR')} FCFA ; disponible estimé : ${Math.max(0, creditLimit - outstandingBalance).toLocaleString('fr-FR')} FCFA. Minimum par commande à terme : ${minimumCreditOrderAmount.toLocaleString('fr-FR')} FCFA.${isTermPaymentEnabled ? ' Les commandes à terme restent soumises aux vérifications dans le panier.' : ' Le paiement à terme n’est pas activé pour le moment.'}`,
          userId: account.user.id,
          targetRole: 'client',
          read: false,
          actionUrl: '/#cart',
        }
      : null;
    if (accountTermsNotification) store.notifications.unshift(accountTermsNotification);

    appendStaffLog((req as AuthenticatedRequest).authenticatedUser, {
      category: 'system',
      severity: 'info',
      actionLabel: 'Mise à jour des conditions de crédit client',
      targetType: 'settings',
      targetId: account.user.id,
      targetLabel: `${account.user.facilityName} · ${account.user.phone}`,
      previousValue: JSON.stringify(previous),
      newValue: JSON.stringify({ creditLimit, minimumCreditOrderAmount, paymentTerms, accountStatus }),
      details: `Plafond ${creditLimit.toLocaleString('fr-FR')} FCFA · seuil minimum ${minimumCreditOrderAmount.toLocaleString('fr-FR')} FCFA · délai ${paymentTerms} · statut ${accountStatus}.`,
    });
    await saveStore(store, persistence);
    if (accountTermsNotification) {
      scheduleBackgroundTask(
        sendPushForNotification(accountTermsNotification, '/#cart'),
        `notification des conditions de paiement client ${account.user.id}`
      );
    }
    res.json(buildClientPurchaseSummary(account.user, store.orders));
  }));

  app.get('/api/admin/clients/:id/purchases', (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const targetId = String(req.params.id || '').trim();
    const account = store.accounts.find(
      (a) => a.user.id === targetId || normalizePhone(a.user.phone) === normalizePhone(targetId)
    );
    if (account) {
      if (user.role === 'Commercial' && account.user.assignedToCommercialId !== user.id) {
        res.status(403).json({ error: 'Ce client ne vous est pas attribué.' });
        return;
      }
      const summary = buildClientPurchaseSummary(account.user, store.orders);
      res.json(canViewOrderFinancials(user) ? summary : redactClientFinancialSummary(summary));
      return;
    }
    const matchingOrder = store.orders.find(
      (o) => o.userId === targetId || normalizePhone(o.customer?.phone || '') === normalizePhone(targetId)
    );
    if (matchingOrder) {
      const summary = buildClientPurchaseSummary({
        id: matchingOrder.userId || targetId,
        phone: matchingOrder.customer.phone,
        facilityName: matchingOrder.customer.facilityName,
        contactName: matchingOrder.customer.contactName,
        facilityType: matchingOrder.customer.facilityType || 'Clinique',
        deliveryAddress: matchingOrder.customer.deliveryAddress,
        role: 'client',
        createdAt: matchingOrder.createdAt,
      }, store.orders);
      res.json(canViewOrderFinancials(user) ? summary : redactClientFinancialSummary(summary));
      return;
    }
    res.status(404).json({ error: 'Client ou historique d’achats introuvable.' });
  });

  app.patch('/api/clients/:id/assign', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const actor = (req as AuthenticatedRequest).authenticatedUser!;
    const body = req.body || {};
    const { commercialId: rawCommercialId } = body;
    if (actor.role !== 'Super-Admin' && !actor.permissions?.includes('clients_manage')) {
      res.status(403).json({ error: 'Vous ne pouvez pas attribuer ce client.' });
      return;
    }
    const commercialId = typeof rawCommercialId === 'string' ? rawCommercialId.trim() : '';
    const managedAssignee = commercialId
      ? store.staffAccounts.find(account => account.id === commercialId && account.active && isStaffRole(account.role))
      : undefined;
    const legacyAssignee = commercialId
      ? store.accounts.find(account => account.user.id === commercialId && account.user.role !== 'client')
      : undefined;
    const environmentAssigneeExists = Boolean(commercialId && environmentStaffAccounts().some(account =>
      'environment-' + Buffer.from(account.identifier).toString('hex').slice(0, 24) === commercialId
    ));
    const assigneeId = managedAssignee?.id || legacyAssignee?.user.id || (environmentAssigneeExists ? commercialId : undefined);
    if (commercialId && !assigneeId) {
      res.status(400).json({ error: 'Le membre choisi ne peut pas recevoir de clients.' });
      return;
    }
    const hasOriginUpdate = Object.prototype.hasOwnProperty.call(body, 'originType');
    const requestedOriginType = body.originType;
    if (hasOriginUpdate && !['staff', 'company', 'unknown'].includes(requestedOriginType)) {
      res.status(400).json({ error: 'Choisissez une origine valide pour ce client.' });
      return;
    }
    const originStaffId = typeof body.originatedByStaffId === 'string' ? body.originatedByStaffId.trim() : '';
    const originStaff = originStaffId
      ? store.staffAccounts.find(account => account.id === originStaffId && account.active && isStaffRole(account.role))
        || store.accounts.find(account => account.user.id === originStaffId && account.user.role !== 'client')
      : undefined;
    const environmentOriginStaff = originStaffId
      ? environmentStaffAccounts().find(account => 'environment-' + Buffer.from(account.identifier).toString('hex').slice(0, 24) === originStaffId)
      : undefined;
    if (hasOriginUpdate && requestedOriginType === 'staff' && !originStaff && !environmentOriginStaff) {
      res.status(400).json({ error: 'Le membre qui a apporté ce client doit être un compte d’équipe actif.' });
      return;
    }
    const originStaffName = (originStaff && 'name' in originStaff ? originStaff.name : undefined)
      || (originStaff && 'user' in originStaff ? originStaff.user.contactName || originStaff.user.facilityName : undefined)
      || environmentOriginStaff?.name;
    const clientRecord = (store.clientRecords || []).find(record => record.id === id);
    if (clientRecord) {
      clientRecord.assignedToCommercialId = assigneeId;
      if (hasOriginUpdate) {
        clientRecord.originType = requestedOriginType;
        clientRecord.originatedByStaffId = requestedOriginType === 'staff' ? originStaffId : undefined;
        clientRecord.originatedByStaffName = requestedOriginType === 'staff' ? originStaffName : undefined;
      }
      clientRecord.updatedAt = new Date().toISOString();
      if (clientRecord.linkedUserId) {
        const linkedAccount = store.accounts.find(account => account.user.id === clientRecord.linkedUserId);
        if (linkedAccount) {
          linkedAccount.user.assignedToCommercialId = assigneeId;
          if (hasOriginUpdate) {
            linkedAccount.user.originType = clientRecord.originType;
            linkedAccount.user.originatedByStaffId = clientRecord.originatedByStaffId;
            linkedAccount.user.originatedByStaffName = clientRecord.originatedByStaffName;
          }
        }
      }
      await saveStore(store, persistence);
      res.json(clientRecord);
      return;
    }
    const found = store.accounts.find(account => account.user.id === id && account.user.role === 'client');
    if (!found) {
      res.status(404).json({ error: 'Client introuvable.' });
      return;
    }
    found.user.assignedToCommercialId = assigneeId;
    if (hasOriginUpdate) {
      found.user.originType = requestedOriginType;
      found.user.originatedByStaffId = requestedOriginType === 'staff' ? originStaffId : undefined;
      found.user.originatedByStaffName = requestedOriginType === 'staff' ? originStaffName : undefined;
    }
    await saveStore(store, persistence);
    res.json(found.user);
  }));
  app.get('/api/quotes', (_req, res) => {
    const user = (_req as AuthenticatedRequest).authenticatedUser!;
    const quotes = user.role === 'Commercial'
      ? store.quotes.filter(q => q.commercialId === user.id)
      : store.quotes;
    res.json(quotes);
  });

  app.post('/api/quotes', asyncHandler(async (req, res) => {
    const quoteData = req.body || {};
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const requestedCustomerId = typeof quoteData.customerId === 'string' ? quoteData.customerId.trim().slice(0, 120) : '';
    const requestedProspectId = typeof quoteData.prospectId === 'string' ? quoteData.prospectId.trim().slice(0, 120) : '';
    const quoteProspect = requestedProspectId
      ? (store.prospects || []).find((prospect) => prospect.id === requestedProspectId)
      : undefined;
    const clientRecord = (store.clientRecords || []).find((record) => record.id === requestedCustomerId)
      || (store.clientRecords || []).find((record) => record.linkedUserId === requestedCustomerId);
    const customerAccount = store.accounts.find((account) => account.user.id === requestedCustomerId)
      || (clientRecord?.linkedUserId ? store.accounts.find((account) => account.user.id === clientRecord.linkedUserId) : undefined);
    if (requestedProspectId && (!quoteProspect || requestedCustomerId !== requestedProspectId)) {
      res.status(404).json({ error: 'La fiche de prospection liée à cette proforma est introuvable.' });
      return;
    }
    if (quoteProspect?.stage === 'non_interesse') {
      res.status(409).json({ error: 'Cette prospection est classée sans suite. Réactivez-la avant de créer une proforma.' });
      return;
    }
    if ((!customerAccount && !clientRecord && !quoteProspect) || (user.role === 'Commercial'
      && customerAccount?.user.assignedToCommercialId !== user.id
      && clientRecord?.assignedToCommercialId !== user.id
      && quoteProspect?.ownerId !== user.id)) {
      res.status(403).json({ error: 'Ce client ne vous est pas attribué ou n’existe pas.' });
      return;
    }
    if (!Array.isArray(quoteData.items) || quoteData.items.length === 0 || quoteData.items.length > 100) {
      res.status(400).json({ error: 'Ajoutez entre 1 et 100 articles au devis.' });
      return;
    }
    if (quoteData.applyCss !== undefined && typeof quoteData.applyCss !== 'boolean') {
      res.status(400).json({ error: 'Le choix d’application de la CSS sur la proforma est invalide.' });
      return;
    }
    const quoteCssApplied = quoteData.applyCss === undefined ? true : quoteData.applyCss;
    const canApplyQuoteDiscount = user.role === 'Super-Admin'
      || normalizeStaffPermissions(user.permissions, user.role as StaffRole).includes('quotes_manage');
    const items: OrderItem[] = [];
    for (const rawItem of quoteData.items) {
      const productId = typeof rawItem?.productId === 'string' ? rawItem.productId.trim() : '';
      const product = store.products.find((candidate) => candidate.id === productId);
      const variant = product?.variants?.find((candidate) => candidate.label === String(rawItem?.variant || ''));
      const quantity = Number(rawItem?.quantity);
      const requestedLineDiscount = rawItem?.discountPercent === undefined ? 0 : Number(rawItem.discountPercent);
      if (!product || !variant || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000) {
        res.status(400).json({ error: 'Un produit, son conditionnement ou sa quantité n’est plus valide. Actualisez le catalogue.' });
        return;
      }
      if (!Number.isFinite(requestedLineDiscount) || requestedLineDiscount < 0 || requestedLineDiscount > 100) {
        res.status(400).json({ error: 'La remise par article doit être comprise entre 0 et 100 %.' });
        return;
      }
      if (requestedLineDiscount > 0 && !canApplyQuoteDiscount) {
        res.status(403).json({ error: 'Votre compte ne peut pas accorder de remise commerciale.' });
        return;
      }
      const hasUnitPriceOverride = rawItem?.unitPriceOverride !== undefined && rawItem?.unitPriceOverride !== null;
      if (hasUnitPriceOverride && !canApplyQuoteDiscount) {
        res.status(403).json({ error: 'Votre compte ne peut pas modifier le prix d’un article sur une proforma.' });
        return;
      }
      const requestedUnitPrice = hasUnitPriceOverride ? Number(rawItem.unitPriceOverride) : Number(variant.price);
      if (!Number.isSafeInteger(requestedUnitPrice) || requestedUnitPrice < 0 || requestedUnitPrice > 1_000_000_000 || requestedUnitPrice * quantity > 1_000_000_000) {
        res.status(400).json({ error: 'Le prix unitaire de la proforma est invalide.' });
        return;
      }
      const isQuote = requestedUnitPrice <= 0 || (Boolean(product.isQuote) && !hasUnitPriceOverride);
      const price = Math.max(0, Math.trunc(requestedUnitPrice));
      const grossLineTotal = isQuote ? 0 : price * quantity;
      const lineSavings = Math.round(grossLineTotal * requestedLineDiscount / 100);
      items.push({
        productId: product.id,
        productReference: product.reference,
        productName: product.name,
        category: product.category,
        variant: variant.label,
        price,
        quantity,
        total: Math.max(0, grossLineTotal - lineSavings),
        discountPercent: grossLineTotal > 0 ? requestedLineDiscount : 0,
        savings: lineSavings,
        isQuote,
      });
    }
    const subtotal = items.reduce((sum, item) => sum + (item.isQuote ? 0 : item.price * item.quantity), 0);
    const lineDiscountAmount = items.reduce((sum, item) => sum + (item.savings || 0), 0);
    const subtotalAfterLineDiscount = Math.max(0, subtotal - lineDiscountAmount);
    const discountType: CommercialQuote['discountType'] = quoteData.discountType === 'amount' ? 'amount' : 'percent';
    const requestedDiscountValue = Number(quoteData.discountValue ?? 0);
    if (!Number.isFinite(requestedDiscountValue) || requestedDiscountValue < 0 || (discountType === 'percent' && requestedDiscountValue > 100)) {
      res.status(400).json({ error: 'La remise doit être comprise entre 0 et 100 % ou un montant positif.' });
      return;
    }
    const discountValue = discountType === 'percent'
      ? requestedDiscountValue
      : Math.min(subtotalAfterLineDiscount, Math.round(requestedDiscountValue));
    const discountAmount = discountType === 'percent'
      ? Math.round(subtotalAfterLineDiscount * discountValue / 100)
      : discountValue;
    const finalTotalBeforeCss = Math.max(0, subtotalAfterLineDiscount - discountAmount);
    const quoteCssAmount = quoteCssApplied ? Math.round(finalTotalBeforeCss * INVOICE_CSS_RATE) : 0;
    const finalTotal = finalTotalBeforeCss + quoteCssAmount;
    const validDaysValue = Number(quoteData.validDays ?? 15);
    if (!Number.isSafeInteger(validDaysValue) || validDaysValue < 1 || validDaysValue > 90) {
      res.status(400).json({ error: 'La validité du devis doit être comprise entre 1 et 90 jours.' });
      return;
    }
    const now = new Date();
    const validUntil = new Date(now.getTime() + validDaysValue * 24 * 60 * 60 * 1000).toISOString();
    const clientUser = customerAccount?.user;
    const newQuote: CommercialQuote = {
      id: `quote-${randomUUID()}`,
      commercialId: user.id,
      commercialName: user.contactName || user.facilityName,
      customerId: clientRecord?.id || clientUser?.id || quoteProspect!.id,
      ...(clientRecord ? { clientRecordId: clientRecord.id } : {}),
      ...(quoteProspect ? { prospectId: quoteProspect.id } : {}),
      customer: quoteProspect ? {
        facilityName: quoteProspect.facilityName,
        facilityType: quoteProspect.facilityType as FacilityType | undefined,
        contactName: quoteProspect.contactName || 'Contact achats',
        phone: quoteProspect.phone,
        companyPhone: quoteProspect.phone,
        secondaryPhone: quoteProspect.secondaryPhone,
        deliveryAddress: [quoteProspect.address, quoteProspect.neighborhood, quoteProspect.city].filter(Boolean).join(', '),
        city: quoteProspect.city,
        deliveryMode: 'livraison',
        paymentMethod: 'especes'
      } : clientRecord ? {
        facilityName: clientRecord.facilityName,
        invoiceName: clientRecord.invoiceName,
        facilityType: clientRecord.facilityType,
        contactName: clientRecord.contactName || 'Contact achats',
        directorName: clientRecord.directorName,
        phone: clientRecord.companyPhone,
        companyPhone: clientRecord.companyPhone,
        secondaryPhone: clientRecord.secondaryPhone,
        deliveryAddress: clientRecord.deliveryAddress || '',
        city: clientRecord.city,
        notes: clientRecord.deliveryInstructions,
        deliveryMode: 'livraison',
        paymentMethod: 'especes'
      } : {
        facilityName: clientUser!.facilityName,
        invoiceName: clientUser!.invoiceName,
        facilityType: clientUser!.facilityType,
        contactName: clientUser!.contactName || 'Responsable Approvisionnement',
        directorName: clientUser!.directorName,
        phone: clientUser!.companyPhone || clientUser!.phone,
        companyPhone: clientUser!.companyPhone,
        secondaryPhone: clientUser!.secondaryPhone,
        deliveryAddress: clientUser!.deliveryAddress || '',
        deliveryMode: 'livraison',
        paymentMethod: 'especes'
      },
      items,
      subtotal,
      discountType,
      discountValue,
      discountAmount,
      cssApplied: quoteCssApplied,
      cssAmount: quoteCssAmount,
      finalTotal,
      status: 'Brouillon',
      notes: typeof quoteData.notes === 'string' ? quoteData.notes.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 1000) || undefined : undefined,
      reference: `DEV-${now.getFullYear()}-${String(store.quotes.length + 1).padStart(4, '0')}`,
      createdAt: now.toISOString(),
      validUntil,
    };
    store.quotes.unshift(newQuote);
    await saveStore(store, persistence);
    res.status(201).json(newQuote);
  }));

  app.patch('/api/quotes/:id/status', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { status } = req.body || {};
    const idx = store.quotes.findIndex(q => q.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Devis introuvable' });
      return;
    }
    if (!['Brouillon', 'Transmis', 'Accepté', 'Refusé'].includes(status)) {
      res.status(400).json({ error: 'Statut de devis invalide.' });
      return;
    }
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role === 'Commercial' && store.quotes[idx].commercialId !== user.id) {
      res.status(403).json({ error: 'Ce devis ne vous est pas attribué.' });
      return;
    }
    store.quotes[idx].status = status;
    await saveStore(store, persistence);
    res.json(store.quotes[idx]);
  }));

  app.get('/api/messages', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const since = Number(req.query.since);
    const sourceMessages = persistence
      ? await persistence.loadDirectMessagesSince(Number.isFinite(since) ? since : undefined)
      : store.messages;
    const assignedClientIds = user.role === 'Commercial'
      ? new Set(store.accounts.filter(a => a.user.assignedToCommercialId === user.id).map(a => a.user.id))
      : new Set<string>();
    const visibleMessages = user.role === 'Super-Admin'
      ? sourceMessages
      : user.role === 'client'
        ? sourceMessages.filter(m => m.senderId === user.id || m.recipientId === user.id)
        : user.role === 'Commercial'
          ? sourceMessages.filter(m => m.senderId === user.id || m.recipientId === user.id || assignedClientIds.has(m.recipientId || '') || assignedClientIds.has(m.senderId))
          : sourceMessages;
    const excludedAtCursor = new Set(
      typeof req.query.excludeIds === 'string'
        ? req.query.excludeIds.split(',').filter(Boolean).slice(0, 200)
        : [],
    );
    const messages = Number.isFinite(since)
      ? visibleMessages.filter(message => {
        const timestamp = Date.parse(message.createdAt);
        return timestamp > since || (timestamp === since && !excludedAtCursor.has(message.id));
      })
      : visibleMessages;
    const messagesWithSignedAttachments = await Promise.all(messages.map(async (message) => {
      if (!persistence || !message.attachments?.length) return message;
      const safeOrderId = message.orderId?.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120);
      const safeSenderId = message.senderId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120);
      const expectedPrefix = safeOrderId ? `orders/${safeOrderId}/` : `direct/${safeSenderId}/`;
      const expectedPath = safeOrderId
        ? new RegExp(`^orders/${safeOrderId}/[A-Za-z0-9_-]{1,120}/[0-9a-f-]{36}\\.(?:jpg|png|webp)$`, 'i')
        : new RegExp(`^direct/${safeSenderId}/[0-9a-f-]{36}\\.(?:jpg|png|webp)$`, 'i');
      const attachments = await Promise.all(message.attachments.map(async (attachment) => {
        if (!attachment.path.startsWith(expectedPrefix) || !expectedPath.test(attachment.path)) return { ...attachment, signedUrl: undefined };
        try {
          return { ...attachment, signedUrl: await persistence.createOrderMessageMediaSignedUrl(attachment.path) };
        } catch {
          return { ...attachment, signedUrl: undefined };
        }
      }));
      return { ...message, attachments };
    }));
    const canViewClientContacts = user.role === 'Super-Admin'
      || (user.permissions || []).some(permission => permission === 'clients_view' || permission === 'clients_manage');
    res.json(canViewClientContacts
      ? messagesWithSignedAttachments
      : messagesWithSignedAttachments.map(({ recipientPhone: _recipientPhone, senderPhone: _senderPhone, ...message }) => message));
  }));

  app.post('/api/messages/read', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const requestedIds = Array.isArray(req.body?.messageIds)
      ? [...new Set(req.body.messageIds.filter((id: unknown): id is string => typeof id === 'string').map((id: string) => id.slice(0, 120)))].slice(0, 200)
      : [];
    if (!requestedIds.length) {
      res.status(400).json({ error: 'Sélectionnez les messages à marquer comme lus.' });
      return;
    }
    const assignedClientIds = user.role === 'Commercial'
      ? new Set(store.accounts.filter(account => account.user.assignedToCommercialId === user.id).map(account => account.user.id))
      : null;
    const requested = new Set(requestedIds);
    const changed: DirectMessage[] = [];
    for (const message of store.messages) {
      if (!requested.has(message.id) || message.isRead || message.senderId === user.id) continue;
      const isClientRecipient = user.role === 'client' && message.recipientId === user.id;
      const isStaffRecipient = user.role !== 'client' && (
        message.recipientId === user.id ||
        (message.recipientId === 'staff' && message.senderRole === 'client')
      );
      const inCommercialPortfolio = !assignedClientIds || assignedClientIds.has(message.senderId) || assignedClientIds.has(message.recipientId || '');
      if ((isClientRecipient || isStaffRecipient) && inCommercialPortfolio) {
        message.isRead = true;
        changed.push(message);
      }
    }
    for (const message of changed) await saveDirectMessage(store, persistence, message, null);
    res.json({ updatedIds: changed.map(message => message.id) });
  }));

  app.post('/api/messages/media-upload-url', asyncHandler(async (req, res) => {
    if (!persistence) {
      res.status(503).json({ error: 'L’envoi de photos nécessite le stockage sécurisé des conversations.' });
      return;
    }
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim().slice(0, 120) : '';
    const linkedOrder = orderId ? store.orders.find((order) => order.id === orderId || order.reference === orderId) : undefined;
    if (orderId && !linkedOrder) {
      res.status(404).json({ error: 'La commande liée à cette conversation est introuvable.' });
      return;
    }
    if (linkedOrder && user.role === 'client' && linkedOrder.userId !== user.id) {
      res.status(403).json({ error: 'Vous ne pouvez joindre des photos qu’à vos propres commandes.' });
      return;
    }
    if (linkedOrder && user.role === 'Commercial' && linkedOrder.assignedCommercialId !== user.id
      && !store.accounts.some((account) => account.user.id === linkedOrder.userId && account.user.assignedToCommercialId === user.id)) {
      res.status(403).json({ error: 'Cette commande ne fait pas partie de votre portefeuille.' });
      return;
    }
    const contentType = String(req.body?.contentType || '').trim().toLowerCase();
    const fileSize = Number(req.body?.fileSize);
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(contentType)) {
      res.status(400).json({ error: 'Format non accepté. Choisissez une image JPEG, PNG ou WebP.' });
      return;
    }
    if (!Number.isFinite(fileSize) || fileSize <= 0 || fileSize > 5 * 1024 * 1024) {
      res.status(400).json({ error: 'Chaque image doit peser au maximum 5 Mo.' });
      return;
    }
    const upload = linkedOrder
      ? await persistence.createOrderMessageMediaUploadUrl(linkedOrder.id, user.id, contentType)
      : await persistence.createDirectMessageMediaUploadUrl(user.id, contentType);
    res.status(201).json(upload);
  }));

  app.post('/api/messages', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const orderId = typeof req.body?.orderId === 'string' ? req.body.orderId.trim().slice(0, 120) : '';
    const linkedOrder = orderId ? store.orders.find((order) => order.id === orderId || order.reference === orderId) : undefined;
    if (orderId && !linkedOrder) {
      res.status(404).json({ error: 'La commande liée à ce message est introuvable.' });
      return;
    }
    if (linkedOrder && user.role === 'client' && linkedOrder.userId !== user.id) {
      res.status(403).json({ error: 'Vous ne pouvez écrire qu’au sujet de vos propres commandes.' });
      return;
    }
    let recipientId: string | undefined;
    let recipientFacilityName: string | undefined;
    let recipientPhone: string | undefined;
    if (user.role === 'client') {
      recipientId = 'staff';
      recipientFacilityName = 'Direction Gloryday Pharma';
    } else if (req.body?.recipientId) {
      const account = store.accounts.find(a => a.user.id === String(req.body.recipientId));
      if (!account || (user.role === 'Commercial' && account.user.assignedToCommercialId !== user.id)) {
        res.status(403).json({ error: 'Destinataire non autorisé.' });
        return;
      }
      recipientId = account.user.id;
      recipientFacilityName = account.user.facilityName;
      recipientPhone = account.user.phone;
    } else {
      recipientId = 'staff';
      recipientFacilityName = 'Direction Gloryday Pharma';
    }
    if (linkedOrder && user.role !== 'client' && linkedOrder.userId !== recipientId) {
      res.status(403).json({ error: 'Ce message ne peut être lié qu’au client de la commande.' });
      return;
    }
    const rawAttachments = Array.isArray(req.body?.attachments) ? req.body.attachments : [];
    if (rawAttachments.length > 3) {
      res.status(400).json({ error: 'Vous pouvez joindre trois images au maximum par message.' });
      return;
    }
    const safeOrderId = linkedOrder?.id.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120);
    const safeSenderId = user.id.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 120);
    const expectedAttachmentPrefix = safeOrderId ? `orders/${safeOrderId}/` : '';
    const attachmentMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const attachments = rawAttachments.map((raw: any) => {
      const file = raw && typeof raw === 'object' ? raw : {};
      const path = typeof file.path === 'string' ? file.path : '';
      const originalName = typeof file.originalName === 'string'
        ? file.originalName.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120)
        : '';
      const mimeType = typeof file.mimeType === 'string' ? file.mimeType : '';
      const size = Number(file.size);
      const isGeneratedOrderPath = expectedAttachmentPrefix
        && path.startsWith(expectedAttachmentPrefix)
        && new RegExp(`^orders/${safeOrderId}/[A-Za-z0-9_-]{1,120}/[0-9a-f-]{36}\\.(?:jpg|png|webp)$`, 'i').test(path);
      const isGeneratedDirectPath = !linkedOrder
        && new RegExp(`^direct/${safeSenderId}/[0-9a-f-]{36}\\.(?:jpg|png|webp)$`, 'i').test(path);
      return (isGeneratedOrderPath || isGeneratedDirectPath) && originalName && attachmentMimeTypes.has(mimeType)
        && Number.isFinite(size) && size > 0 && size <= 5 * 1024 * 1024
        ? { path, originalName, mimeType, size }
        : null;
    });
    if (attachments.some((attachment: any) => !attachment)) {
      res.status(400).json({ error: 'Une photo jointe est invalide ou ne correspond pas à cette commande.' });
      return;
    }
    const msg: DirectMessage = {
      ...req.body,
      id: `msg-${randomUUID()}`,
      senderId: user.id,
      senderName: user.contactName || user.facilityName,
      senderRole: user.role,
      recipientId,
      recipientFacilityName,
      recipientPhone,
      senderPhone: user.role === 'client' ? user.phone : undefined,
      orderId: linkedOrder?.id,
      orderReference: linkedOrder?.reference,
      subject: String(req.body?.subject || '').trim().slice(0, 160),
      content: String(req.body?.content || '').trim().slice(0, 5000),
      attachments: attachments as DirectMessage['attachments'],
      channel: ['whatsapp', 'both'].includes(req.body?.channel) ? req.body.channel : 'in_app',
      createdAt: new Date().toISOString()
    };
    if (!msg.subject || (!msg.content && !msg.attachments?.length)) {
      res.status(400).json({ error: 'Ajoutez un message ou au moins une photo.' });
      return;
    }
    store.messages.unshift(msg);
    const messagePushNotifications: AppNotification[] = [];
    if (recipientId && recipientId !== 'staff' && (msg.channel === 'in_app' || msg.channel === 'both')) {
      messagePushNotifications.push({
        id: `notif-${randomUUID()}`,
        timestamp: msg.createdAt,
        type: 'admin_message',
        title: msg.subject,
        message: msg.content || (msg.orderId ? 'Une photo a été jointe à la commande.' : 'Une photo a été jointe à la conversation.'),
        targetRole: 'client',
        userId: recipientId,
        read: false,
        orderId: msg.orderId,
        orderReference: msg.orderReference,
        actionUrl: '/#dashboard',
      });
    } else if (user.role === 'client' && (msg.channel === 'in_app' || msg.channel === 'both')) {
      const messageRecipientAccounts = store.accounts.filter((account) => {
        const recipient = account.user;
        if (recipient.role === 'client') return false;
        const canReadMessages = recipient.role === 'Super-Admin' || recipient.permissions?.includes('messages_view') === true;
        const isAssignedCommercial = recipient.role !== 'Commercial' || user.assignedToCommercialId === recipient.id;
        return canReadMessages && isAssignedCommercial;
      });
      for (const account of messageRecipientAccounts) {
        messagePushNotifications.push({
          id: `notif-${randomUUID()}`,
          timestamp: msg.createdAt,
          type: 'admin_message',
          title: msg.orderReference ? `Message client · ${msg.orderReference}` : msg.subject,
          message: msg.content
            ? `${msg.senderName} : ${msg.content}`
            : `${msg.senderName} a joint une photo à une commande.`,
          targetRole: account.user.role,
          userId: account.user.id,
          read: false,
          orderId: msg.orderId,
          orderReference: msg.orderReference,
          actionUrl: '/#admin-messages',
        });
      }
    }
    if (messagePushNotifications.length) store.notifications.unshift(...messagePushNotifications);
    await saveDirectMessage(store, persistence, msg, messagePushNotifications);
    for (const notification of messagePushNotifications) {
      if (notification.userId) {
        scheduleBackgroundTask(
          sendPushForNotification(notification, notification.actionUrl || '/#dashboard'),
          `message ${msg.orderReference || msg.id} · ${notification.userId}`
        );
      }
    }
    res.status(201).json(msg);
  }));

  // ==========================================
  // 5. ORDERS & LOGISTICS ROUTES
  // ==========================================
  app.get('/api/orders', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const currentOrders = persistence
      ? await persistence.loadOrders(user.role === 'client' ? user.id : undefined)
      : store.orders;
    if (persistence && user.role !== 'client') store.orders = currentOrders;
    let visibleOrders = currentOrders;
    if (user.role === 'client') {
      visibleOrders = visibleOrders.filter(o => o.userId === user.id);
    } else if (user.role === 'Commercial') {
      visibleOrders = visibleOrders.filter(o => o.assignedCommercialId === user.id || store.accounts.some(a => a.user.id === o.userId && a.user.assignedToCommercialId === user.id));
    } else if (user.role === 'Secrétaire' && !normalizeStaffPermissions(user.permissions, user.role).includes('orders_view')) {
      // A secretary with only the creation right can follow orders they created,
      // without gaining access to the entire order book.
      visibleOrders = visibleOrders.filter(o => o.createdByUserId === user.id);
    } else if (user.role === 'Logistique') {
      res.json(currentOrders.map(order => {
        const permittedOrder = user.role === 'Super-Admin' ? order : redactOrderFinancialFields(order, user);
        return {
          ...permittedOrder,
          customer: {
            facilityName: order.customer.facilityName,
            contactName: order.customer.contactName,
            phone: order.customer.phone,
            deliveryAddress: order.customer.deliveryAddress,
            neighborhoodName: order.customer.neighborhoodName,
            deliveryMode: order.customer.deliveryMode,
            coordinates: order.customer.coordinates,
            googleMapsUrl: order.customer.googleMapsUrl,
            notes: order.customer.notes
          } as Order['customer']
        };
      }));
      return;
    }
    if (user.role !== 'Super-Admin' && user.role !== 'client') {
      visibleOrders = visibleOrders.map(order => redactOrderFinancialFields(order, user));
    }
    res.json(user.role === 'client' ? visibleOrders.map(redactOrderForClient) : visibleOrders);
  }));

  app.post('/api/orders/:id/remainder-choice', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role !== 'client') {
      res.status(403).json({ error: 'Cette demande est réservée au compte client de la commande.' });
      return;
    }
    if (persistence) {
      const freshOrder = await persistence.loadOrderById(req.params.id);
      if (!freshOrder) {
        res.status(404).json({ error: 'Commande introuvable dans votre espace client.' });
        return;
      }
      const existingOrderIndex = store.orders.findIndex((item) => item.id === freshOrder.id);
      if (existingOrderIndex >= 0) store.orders[existingOrderIndex] = freshOrder;
      else store.orders.unshift(freshOrder);
    }
    const order = store.orders.find((item) => item.id === req.params.id || item.reference === req.params.id);
    if (!order || order.userId !== user.id) {
      res.status(404).json({ error: 'Commande introuvable dans votre espace client.' });
      return;
    }
    if (order.status === 'Annulée' || order.status === 'Livrée') {
      res.status(409).json({ error: 'Cette commande ne peut plus recevoir de choix sur les articles manquants.' });
      return;
    }
    if ((order.clientRemainderRequests || []).some((request) => request.status === 'pending')) {
      res.status(409).json({ error: 'Votre demande précédente est déjà en cours de traitement par l’équipe.' });
      return;
    }
    const choice = String(req.body?.choice || '');
    const validChoices = ['continue_partial', 'wait_for_restock', 'cancel_remaining', 'request_equivalent'];
    if (!validChoices.includes(choice)) {
      res.status(400).json({ error: 'Choisissez une option valide pour les articles manquants.' });
      return;
    }
    const outstanding = order.items.filter((item, itemIndex) => {
      const delivered = (order.deliveryFulfillments || []).reduce((sum, fulfillment) => sum + fulfillment.lines
        .filter((line) => line.itemIndex === itemIndex)
        .reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
      return item.quantity - delivered > 0 && !item.isQuote && (order.deliveryFulfillments?.length || item.isDeferredStock);
    });
    if (outstanding.length === 0) {
      res.status(409).json({ error: 'Aucun article manquant ne peut recevoir de consigne pour le moment.' });
      return;
    }

    const choiceLabels: Record<string, string> = {
      continue_partial: 'Poursuivre avec les articles disponibles',
      wait_for_restock: 'Attendre les articles manquants',
      cancel_remaining: 'Demander l’annulation des articles manquants',
      request_equivalent: 'Demander une proposition d’article équivalent',
    };
    const request: ClientRemainderRequest = {
      id: `remainder-${randomUUID()}`,
      choice: choice as ClientRemainderRequest['choice'],
      source: 'client',
      note: typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 500) || undefined : undefined,
      requestedAt: new Date().toISOString(),
      requestedByName: user.contactName || user.facilityName,
      status: 'pending',
    };
    order.clientRemainderRequests = [...(order.clientRemainderRequests || []), request].slice(-20);
    const outstandingSummary = outstanding.map((item) => {
      const itemIndex = order.items.indexOf(item);
      const delivered = (order.deliveryFulfillments || []).reduce((sum, fulfillment) => sum + fulfillment.lines
        .filter((line) => line.itemIndex === itemIndex)
        .reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
      return `${item.quantity - delivered} × ${item.productName}`;
    }).join(', ');
    const clientChoiceNotification: AppNotification = {
      id: `notif-${randomUUID()}`,
      timestamp: request.requestedAt,
      type: 'admin_message',
      title: `Choix client · ${order.reference}`,
      orderId: order.id,
      orderReference: order.reference,
      message: `${user.facilityName} demande : ${choiceLabels[choice]}. Articles concernés : ${outstandingSummary}.${request.note ? ` Note : ${request.note}` : ''}`,
      targetRole: 'Super-Admin',
      read: false,
      actionUrl: '/#admin',
    };
    store.notifications.unshift(clientChoiceNotification);
    const staffLog = appendStaffLog(user, {
      category: 'orders',
      severity: 'info',
      actionLabel: 'Choix client sur articles manquants',
      targetType: 'order',
      targetId: order.id,
      targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: `${choiceLabels[choice]} · ${outstandingSummary}${request.note ? ` · ${request.note}` : ''}`,
    });

    if (persistence) {
      await persistence.persistOrderFinance({ order, notifications: [clientChoiceNotification], staffLog });
    } else {
      saveStoreLocal(store);
    }
    const adminUserIds = store.accounts.filter((account) => account.user.role === 'Super-Admin').map((account) => account.user.id);
    scheduleBackgroundTask(
      sendPushNotifications(adminUserIds, clientChoiceNotification.title || 'Choix client', clientChoiceNotification.message, '/#admin'),
      `choix client pour la commande ${order.reference}`
    );
    res.json(redactOrderForClient(order));
  }));

  app.post('/api/orders/:id/remainder-requests/:requestId/respond', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role === 'client' || !(user.role === 'Super-Admin' || user.permissions?.some((permission) => ['logistics_manage', 'orders_manage'].includes(permission)) === true)) {
      res.status(403).json({ error: 'La gestion des commandes ou de la logistique est requise pour répondre au client.' });
      return;
    }
    if (persistence) {
      const freshOrder = await persistence.loadOrderById(req.params.id);
      if (!freshOrder) {
        res.status(404).json({ error: 'Commande introuvable.' });
        return;
      }
      const existingIndex = store.orders.findIndex((item) => item.id === freshOrder.id);
      if (existingIndex >= 0) store.orders[existingIndex] = freshOrder;
      else store.orders.unshift(freshOrder);
    }
    const orderIndex = store.orders.findIndex((item) => item.id === req.params.id || item.reference === req.params.id);
    const order = store.orders[orderIndex];
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    if (!canAccessDiscountOrder(order, user)) {
      res.status(403).json({ error: 'Cette commande ne fait pas partie des commandes accessibles à votre compte.' });
      return;
    }
    if (order.status === 'Annulée' || order.status === 'Livrée') {
      res.status(409).json({ error: 'Cette commande est terminée; sa demande sur les articles manquants ne peut plus être modifiée.' });
      return;
    }
    const requestIndex = (order.clientRemainderRequests || []).findIndex((item) => item.id === req.params.requestId);
    const clientRequest = order.clientRemainderRequests?.[requestIndex];
    if (!clientRequest || clientRequest.status !== 'pending') {
      res.status(409).json({ error: 'Cette demande a déjà été traitée ou n’existe plus.' });
      return;
    }
    const decision = req.body?.decision;
    const responseNote = typeof req.body?.responseNote === 'string' ? req.body.responseNote.trim().slice(0, 500) : '';
    if (!['accepted', 'declined'].includes(decision) || responseNote.length < 2) {
      res.status(400).json({ error: 'Choisissez explicitement d’accepter ou de refuser, puis expliquez la réponse au client.' });
      return;
    }

    const beforeOrder = JSON.parse(JSON.stringify(order)) as Order;
    const beforeNotifications = [...store.notifications];
    const beforeLogs = [...(store.staffLogs || [])];
    const now = new Date().toISOString();
    const closures: NonNullable<Order['remainderClosures']> = [];
    let totalReduction = 0;
    if (decision === 'accepted' && clientRequest.choice === 'cancel_remaining') {
      for (let itemIndex = 0; itemIndex < order.items.length; itemIndex += 1) {
        const item = order.items[itemIndex];
        const quantity = getOrderClosableShortage(order, itemIndex);
        if (!quantity || item.isQuote || Number(item.price) <= 0) continue;
        const quantityBefore = Math.max(0, Math.trunc(Number(item.quantity) || 0));
        const quantityAfter = quantityBefore - quantity;
        const delivered = (order.deliveryFulfillments || []).reduce((sum, fulfillment) => sum + fulfillment.lines
          .filter((line) => line.itemIndex === itemIndex)
          .reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
        if (quantityAfter < delivered) {
          store.orders[orderIndex] = beforeOrder;
          res.status(409).json({ error: `Le retrait demandé laisserait une quantité inférieure à ce qui a déjà été livré pour « ${item.productName} ».` });
          return;
        }
        const billedQuantity = (order.invoices || []).reduce((sum, invoice) => {
          if (invoice.type === 'facture' && !invoice.lineItems?.length) return Number.POSITIVE_INFINITY;
          return sum + (invoice.type === 'facture' ? 1 : -1) * (invoice.lineItems || [])
            .filter((line) => line.itemIndex === itemIndex)
            .reduce((lineSum, line) => lineSum + Math.max(0, Math.trunc(Number(line.quantity) || 0)), 0);
        }, 0);
        if (!Number.isFinite(billedQuantity) || Math.max(0, billedQuantity) > quantityAfter) {
          store.orders[orderIndex] = beforeOrder;
          res.status(409).json({ error: `La facture couvre déjà des unités de « ${item.productName} ». Corrigez d’abord la facture par un avoir et une nouvelle facture, puis traitez le retrait.` });
          return;
        }
        const lineTotalBefore = Math.max(0, Math.trunc(Number(item.total) || 0));
        const lineTotalAfter = quantityBefore > 0 ? Math.round(lineTotalBefore * quantityAfter / quantityBefore) : 0;
        const scaleAmount = (value: number | undefined) => value === undefined || quantityBefore <= 0
          ? value
          : Math.max(0, Math.round(Math.max(0, Number(value) || 0) * quantityAfter / quantityBefore));
        order.items[itemIndex] = {
          ...item,
          quantity: quantityAfter,
          total: lineTotalAfter,
          ...(item.savings !== undefined ? { savings: scaleAmount(item.savings) } : {}),
          ...(item.orderDiscountShare !== undefined ? { orderDiscountShare: scaleAmount(item.orderDiscountShare) } : {}),
          isDeferredStock: order.isDemoOrder ? false : quantityAfter > (Number(item.stockReservedQuantity) || 0) + (Number(item.stockAllocatedQuantity) || 0),
        };
        totalReduction += lineTotalBefore - lineTotalAfter;
        closures.push({
          id: randomUUID(), itemIndex, productName: item.productName, variant: item.variant,
          quantity, quantityBefore, quantityAfter, lineTotalBefore, lineTotalAfter,
          contactMethod: 'client_request', agreedByName: clientRequest.requestedByName,
          note: clientRequest.note || responseNote, agreedAt: now,
          recordedById: user.id, recordedByName: user.contactName || user.facilityName || 'Collaborateur Gloryday',
        });
      }
      if (closures.length === 0) {
        res.status(409).json({ error: 'Aucun article manquant non réservé ne peut être retiré. Les unités déjà réservées doivent être remises ou réaffectées avant de clôturer le reliquat.' });
        return;
      }
      order.remainderClosures = [...(order.remainderClosures || []), ...closures];
      order.estimatedTotal = Math.max(0, Math.trunc(Number(order.estimatedTotal) || 0) - totalReduction);
      order.hasQuoteItems = order.items.some((item) => item.isQuote || item.isDeferredStock);
      if (order.orderDiscountType) {
        order.orderDiscountAmount = order.items.reduce((sum, item) => sum + Math.max(0, Math.trunc(Number(item.orderDiscountShare) || 0)), 0);
        if (order.orderDiscountType === 'amount') order.orderDiscountValue = order.orderDiscountAmount;
      }
      const anyAcceptedItems = order.items.some((item) => item.quantity > 0);
      const fullyDelivered = anyAcceptedItems && order.items.every((item, itemIndex) => getOrderDeliveredQuantity(order, itemIndex) >= item.quantity);
      if (fullyDelivered) {
        order.status = 'Livrée';
        order.deliveryStage = 'delivered';
      } else if (!anyAcceptedItems) {
        order.status = 'Annulée';
        order.cancellationReason = 'Commande annulée après accord explicite du client sur les articles indisponibles.';
      }
      if ((order.deliveryFulfillments || []).length > 0) order.isPartialDelivery = !fullyDelivered;
      order.isPaid = getOrderPaidAmount(order) >= getOrderBillingTotal(order);
      for (const closure of closures) appendOrderTimelineEvent(order, {
        type: 'remainder_closed',
        label: 'Reliquat retiré après demande du client',
        timestamp: now,
        description: `${closure.quantity} × ${closure.productName}${closure.variant ? ` (${closure.variant})` : ''} retiré(s) à la demande du client; ${closure.quantityAfter} conservé(s). ${responseNote}`.slice(0, 500),
      });
    }

    const reviewedRequest: ClientRemainderRequest = {
      ...clientRequest,
      status: 'reviewed',
      decision,
      reviewedAt: now,
      reviewedByName: user.contactName || user.facilityName || 'Équipe Gloryday',
      responseNote,
    };
    order.clientRemainderRequests![requestIndex] = reviewedRequest;
    const notification: AppNotification | null = order.userId ? {
      id: `notif-${randomUUID()}`,
      timestamp: now,
      type: 'admin_message',
      title: `Réponse de Gloryday · ${order.reference}`,
      orderId: order.id,
      orderReference: order.reference,
      message: `${decision === 'accepted' ? 'Votre demande a été acceptée' : 'Votre demande ne peut pas être appliquée'} pour les articles manquants.${closures.length ? ` La commande et son montant estimé ont été ajustés; ${closures.map((closure) => `${closure.quantity} × ${closure.productName}`).join(', ')} ont été retirés.` : ''} Réponse : ${responseNote}`,
      targetRole: 'client', userId: order.userId, read: false, actionUrl: '/#dashboard',
    } : null;
    if (notification) store.notifications.unshift(notification);
    const staffLog = appendStaffLog(user, {
      category: 'orders', severity: decision === 'accepted' && closures.length ? 'warning' : 'info',
      actionLabel: decision === 'accepted' ? 'Demande de reliquat acceptée' : 'Demande de reliquat refusée',
      targetType: 'order', targetId: order.id, targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: `${clientRequest.choice}${closures.length ? ` · retrait accepté : ${closures.map((closure) => `${closure.quantity} × ${closure.productName}`).join(', ')}` : ''} · ${responseNote}`,
      ...(closures.length ? { previousValue: `${beforeOrder.estimatedTotal.toLocaleString('fr-FR')} FCFA`, newValue: `${order.estimatedTotal.toLocaleString('fr-FR')} FCFA` } : {}),
    });
    try {
      if (persistence) await persistence.persistOrderFinance({ order, notifications: notification ? [notification] : [], staffLog });
      else saveStoreLocal(store);
    } catch (error) {
      store.orders[orderIndex] = beforeOrder;
      store.notifications = beforeNotifications;
      store.staffLogs = beforeLogs;
      throw error;
    }
    if (notification) scheduleBackgroundTask(sendPushForNotification(notification), `réponse au client ${order.reference}`);
    res.json(redactOrderFinancialFields(order, user));
  }));

  app.post('/api/orders/:id/phone-partial-agreement', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role === 'client' || !(user.role === 'Super-Admin' || user.permissions?.some((permission) => ['logistics_manage', 'orders_manage'].includes(permission)) === true)) {
      res.status(403).json({ error: 'La gestion des commandes ou de la logistique est requise pour enregistrer cet accord.' });
      return;
    }
    if (persistence) {
      const freshOrder = await persistence.loadOrderById(req.params.id);
      if (!freshOrder) {
        res.status(404).json({ error: 'Commande introuvable.' });
        return;
      }
      const existingOrderIndex = store.orders.findIndex((item) => item.id === freshOrder.id);
      if (existingOrderIndex >= 0) store.orders[existingOrderIndex] = freshOrder;
      else store.orders.unshift(freshOrder);
    }

    const orderIndex = store.orders.findIndex((item) => item.id === req.params.id || item.reference === req.params.id);
    const order = store.orders[orderIndex];
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    if (order.status === 'Annulée' || order.status === 'Livrée') {
      res.status(409).json({ error: 'Cette commande est terminée; son reliquat ne peut plus être modifié.' });
      return;
    }

    const currentRequests = order.clientRemainderRequests || [];
    if (currentRequests.some((request) => request.choice === 'continue_partial' && request.status === 'reviewed')) {
      res.json(redactOrderFinancialFields(order, user));
      return;
    }
    if (currentRequests.some((request) => request.status === 'pending')) {
      res.status(409).json({ error: 'Une demande de reliquat du client attend déjà une réponse. Traitez-la avant d’ajouter l’accord téléphonique.' });
      return;
    }

    const hasReadyDeferredQuantity = order.items.some((item, itemIndex) => {
      if (!item.isDeferredStock || item.isQuote) return false;
      const delivered = (order.deliveryFulfillments || []).reduce((sum, fulfillment) => sum + fulfillment.lines
        .filter((line) => line.itemIndex === itemIndex)
        .reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
      return item.quantity > delivered && getOrderAllocatedStockRemaining(order, itemIndex) > 0;
    });
    if (!hasReadyDeferredQuantity) {
      res.status(409).json({ error: 'Aucune unité réapprovisionnée n’est encore affectée à cette commande. Enregistrez d’abord la réception liée.' });
      return;
    }

    const now = new Date().toISOString();
    const staffName = user.contactName || user.facilityName || user.phone || 'Collaborateur Gloryday';
    const clientName = order.customer.contactName || order.customer.facilityName || 'Client';
    const request: ClientRemainderRequest = {
      id: `remainder-${randomUUID()}`,
      choice: 'continue_partial',
      source: 'telephone',
      note: 'Accord recueilli par téléphone pour préparer les quantités déjà affectées et conserver le reste en reliquat.',
      requestedAt: now,
      requestedByName: clientName,
      status: 'reviewed',
      reviewedAt: now,
      reviewedByName: staffName,
      responseNote: 'Accord téléphonique enregistré. La remise peut être préparée en plusieurs étapes; le reliquat reste ouvert.',
    };
    const previousOrder = JSON.parse(JSON.stringify(order)) as Order;
    const previousNotifications = [...store.notifications];
    const previousStaffLogs = [...(store.staffLogs || [])];
    order.clientRemainderRequests = [...currentRequests, request].slice(-20);
    const notification: AppNotification | null = order.userId ? {
      id: `notif-${randomUUID()}`,
      timestamp: now,
      type: 'admin_message',
      title: `Organisation de la remise · ${order.reference}`,
      orderId: order.id,
      orderReference: order.reference,
      message: 'À la suite de votre échange avec Gloryday Pharma, la remise de votre commande sera organisée en plusieurs étapes. Le suivi de votre commande indiquera les articles remis et le reliquat restant.',
      targetRole: 'client',
      userId: order.userId,
      read: false,
      actionUrl: '/#dashboard',
    } : null;
    if (notification) store.notifications.unshift(notification);
    const staffLog = appendStaffLog(user, {
      category: 'orders',
      severity: 'info',
      actionLabel: 'Accord téléphonique de remise partielle',
      targetType: 'order',
      targetId: order.id,
      targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: `Accord recueilli auprès de ${clientName}. Préparer les quantités affectées à la commande; conserver le reste en reliquat. Aucune quantité, facture ou ligne de commande n’a été réduite.`,
    });

    try {
      if (persistence) {
        await persistence.persistOrderFinance({ order, notifications: notification ? [notification] : [], staffLog });
        if (!process.env.VERCEL) saveStoreLocal(store);
      } else {
        saveStoreLocal(store);
      }
    } catch (error) {
      store.orders[orderIndex] = previousOrder;
      store.notifications = previousNotifications;
      store.staffLogs = previousStaffLogs;
      throw error;
    }
    if (notification) scheduleBackgroundTask(sendPushForNotification(notification), `accord téléphonique de remise partielle ${order.reference}`);
    res.json(redactOrderFinancialFields(order, user));
  }));

  app.post('/api/orders/:id/change-requests', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role !== 'client') {
      res.status(403).json({ error: 'Seul le client peut envoyer cette demande.' });
      return;
    }
    if (persistence) {
      const freshOrder = await persistence.loadOrderById(req.params.id);
      if (!freshOrder) {
        res.status(404).json({ error: 'Commande introuvable dans votre espace client.' });
        return;
      }
      const existingOrderIndex = store.orders.findIndex((item) => item.id === freshOrder.id);
      if (existingOrderIndex >= 0) store.orders[existingOrderIndex] = freshOrder;
      else store.orders.unshift(freshOrder);
    }
    const orderIndex = store.orders.findIndex((item) => item.id === req.params.id || item.reference === req.params.id);
    const order = store.orders[orderIndex];
    if (!order || order.userId !== user.id) {
      res.status(404).json({ error: 'Commande introuvable dans votre espace client.' });
      return;
    }
    if (order.status === 'Annulée' || order.status === 'Livrée') {
      res.status(409).json({ error: 'Cette commande est terminée et ne peut plus recevoir de demande.' });
      return;
    }
    if ((order.clientOrderChangeRequests || []).some((request) => request.status === 'pending' || request.status === 'needs_info' || (request.type === 'modification' && request.status === 'accepted'))) {
      res.status(409).json({ error: 'Une demande est déjà en cours pour cette commande. Attendez que l’équipe termine son traitement.' });
      return;
    }
    const type = req.body?.type;
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (type !== 'modification' && type !== 'annulation') {
      res.status(400).json({ error: 'Choisissez une demande de modification ou d’annulation.' });
      return;
    }
    if (message.length < 3 || message.length > 1500) {
      res.status(400).json({ error: 'Ajoutez une précision de 3 à 1 500 caractères.' });
      return;
    }
    const request: ClientOrderChangeRequest = {
      id: `order-change-${randomUUID()}`,
      type,
      message,
      requestedAt: new Date().toISOString(),
      requestedById: user.id,
      requestedByName: user.contactName || user.facilityName || 'Client',
      status: 'pending',
      beforeSnapshot: {
        capturedAt: new Date().toISOString(),
        status: order.status,
        estimatedTotal: order.estimatedTotal,
        expectedDeliveryDate: order.expectedDeliveryDate,
        deliveryAddress: order.customer.deliveryAddress,
        items: order.items.map((item) => ({
          productName: item.productName,
          variant: item.variant,
          quantity: item.quantity,
          price: item.price,
          total: item.total,
        })),
      },
    };
    order.clientOrderChangeRequests = [...(order.clientOrderChangeRequests || []), request].slice(-20);
    const title = type === 'modification' ? `Modification demandée · ${order.reference}` : `Annulation demandée · ${order.reference}`;
    const staffMessage = `${order.customer.facilityName} demande une ${type === 'modification' ? 'modification' : 'annulation'} : ${message}`;
    const staffUserIds = store.accounts
      .filter((account) => account.user.role === 'Super-Admin' || account.user.permissions?.some((permission) => ['orders_confirm', 'orders_cancel'].includes(permission)))
      .map((account) => account.user.id);
    const staffNotifications: AppNotification[] = staffUserIds.length > 0
      ? staffUserIds.map((userId) => ({
        id: `notif-${randomUUID()}`,
        timestamp: request.requestedAt,
        type: 'admin_message',
        title,
        orderId: order.id,
        orderReference: order.reference,
        message: staffMessage,
        targetRole: 'all',
        userId,
        read: false,
        actionUrl: '/#admin',
      }))
      : [{
        id: `notif-${randomUUID()}`,
        timestamp: request.requestedAt,
        type: 'admin_message',
        title,
        orderId: order.id,
        orderReference: order.reference,
        message: staffMessage,
        targetRole: 'Super-Admin',
        read: false,
        actionUrl: '/#admin',
      }];
    store.notifications.unshift(...staffNotifications);
    const staffLog = appendStaffLog(user, {
      category: 'orders',
      severity: 'info',
      actionLabel: type === 'modification' ? 'Demande client de modification' : 'Demande client d’annulation',
      targetType: 'order',
      targetId: order.id,
      targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: message,
    });
    if (persistence) await persistence.persistOrderFinance({ order, notifications: staffNotifications, staffLog });
    else saveStoreLocal(store);
    scheduleBackgroundTask(sendPushNotifications(staffUserIds, title, staffMessage, '/#admin'), `demande client ${order.reference}`);
    res.json(redactOrderForClient(order));
  }));

  app.patch('/api/orders/:id/change-requests/:requestId', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role === 'client') {
      res.status(403).json({ error: 'La décision appartient à l’équipe Gloryday.' });
      return;
    }
    if (persistence) {
      const freshOrder = await persistence.loadOrderById(req.params.id);
      if (!freshOrder) {
        res.status(404).json({ error: 'Commande introuvable.' });
        return;
      }
      const existingOrderIndex = store.orders.findIndex((item) => item.id === freshOrder.id);
      if (existingOrderIndex >= 0) store.orders[existingOrderIndex] = freshOrder;
      else store.orders.unshift(freshOrder);
    }
    const orderIndex = store.orders.findIndex((item) => item.id === req.params.id || item.reference === req.params.id);
    const order = store.orders[orderIndex];
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    const request = (order.clientOrderChangeRequests || []).find((item) => item.id === req.params.requestId);
    if (!request) {
      res.status(404).json({ error: 'Demande client introuvable.' });
      return;
    }
    const decision = req.body?.decision;
    const responseNote = typeof req.body?.responseNote === 'string' ? req.body.responseNote.trim().slice(0, 500) : '';
    const hasStaffPermission = (permission: StaffPermission) => user.role === 'Super-Admin' || user.permissions?.includes(permission) === true;
    const requiredPermission: StaffPermission = request.type === 'annulation' ? 'orders_cancel' : 'orders_confirm';
    if (!hasStaffPermission(requiredPermission)) {
      res.status(403).json({ error: request.type === 'annulation' ? 'Le droit « Annuler une commande » est requis pour traiter cette demande.' : 'Le droit « Confirmer une commande » est requis pour traiter cette demande.' });
      return;
    }
    if (user.role === 'Commercial') {
      const isAssigned = order.assignedCommercialId === user.id ||
        store.accounts.some((account) => account.user.id === order.userId && account.user.assignedToCommercialId === user.id);
      if (!isAssigned) {
        res.status(403).json({ error: 'Cette commande ne vous est pas attribuée.' });
        return;
      }
    }
    if (request.type === 'annulation' && decision === 'accepted') {
      res.status(409).json({ error: 'Pour accepter l’annulation, utilisez « Accepter et annuler la commande » afin que le statut et le stock soient mis à jour ensemble.' });
      return;
    }
    const isCompletingModification = decision === 'completed' && request.type === 'modification' && request.status === 'accepted';
    const requestCanBeDecided = request.status === 'pending' || request.status === 'needs_info';
    if ((!isCompletingModification && (!['accepted', 'rejected', 'needs_info'].includes(decision) || !requestCanBeDecided)) ||
        ((isCompletingModification || decision === 'rejected' || decision === 'needs_info') && responseNote.length < 3)) {
      res.status(409).json({ error: 'Cette demande a déjà reçu une décision ou la décision est invalide.' });
      return;
    }
    const now = new Date().toISOString();
    request.status = isCompletingModification ? 'completed' : decision;
    request.decision = isCompletingModification ? 'accepted' : decision;
    request.decidedAt = now;
    request.decidedByName = user.contactName || user.facilityName || user.role;
    request.responseNote = responseNote || (decision === 'accepted' && request.type === 'modification'
      ? 'Votre demande est acceptée. L’équipe poursuit la mise à jour de la commande et des documents associés.'
      : decision === 'rejected'
        ? 'Votre demande n’a pas été acceptée. Consultez la précision de l’équipe ou contactez-la dans la conversation de la commande.'
        : undefined);
    if (decision === 'needs_info') {
      request.clarificationHistory = [
        ...(request.clarificationHistory || []),
        { requestedAt: now, requestedByName: request.decidedByName, message: responseNote },
      ].slice(-10);
    }
    if (isCompletingModification) {
      request.responseNote = responseNote || 'La mise à jour convenue a été effectuée.';
      request.afterSnapshot = {
        capturedAt: now,
        status: order.status,
        estimatedTotal: order.estimatedTotal,
        expectedDeliveryDate: order.expectedDeliveryDate,
        deliveryAddress: order.customer.deliveryAddress,
        items: order.items.map((item) => ({
          productName: item.productName,
          variant: item.variant,
          quantity: item.quantity,
          price: item.price,
          total: item.total,
        })),
      };
    }
    const outcome = isCompletingModification ? 'traitée' : decision === 'accepted' ? 'acceptée' : decision === 'needs_info' ? 'en attente de précision' : 'refusée';
    const clientNotification: AppNotification | null = order.userId ? {
      id: `notif-${randomUUID()}`,
      timestamp: now,
      type: 'admin_message',
      title: `${isCompletingModification ? 'Modification' : `Demande de ${request.type}`} ${outcome} · ${order.reference}`,
      orderId: order.id,
      orderReference: order.reference,
      message: `${decision === 'needs_info' ? 'L’équipe demande une précision sur votre demande' : `${isCompletingModification ? 'La modification demandée' : request.type === 'modification' ? 'Votre demande de modification' : 'Votre demande d’annulation'} a été ${outcome}`}.${request.responseNote ? ` ${request.responseNote}` : ''}`,
      targetRole: 'client',
      userId: order.userId,
      read: false,
      actionUrl: '/#dashboard',
    } : null;
    if (clientNotification) store.notifications.unshift(clientNotification);
    const staffLog = appendStaffLog(user, {
      category: 'orders',
      severity: decision === 'rejected' ? 'warning' : 'info',
      actionLabel: `${isCompletingModification ? 'Modification finalisée' : decision === 'needs_info' ? 'Précision demandée au client' : request.type === 'modification' ? 'Décision sur modification' : 'Décision sur annulation'} : ${outcome}`,
      targetType: 'order',
      targetId: order.id,
      targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: `${request.message}${request.responseNote ? ` · Réponse : ${request.responseNote}` : ''}`,
    });
    if (persistence) await persistence.persistOrderFinance({ order, notifications: clientNotification ? [clientNotification] : [], staffLog });
    else saveStoreLocal(store);
    if (clientNotification) scheduleBackgroundTask(sendPushForNotification(clientNotification), `décision sur demande client ${order.reference}`);
    res.json(redactOrderFinancialFields(order, user));
  }));

  app.post('/api/orders/:id/change-requests/:requestId/reply', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role !== 'client') {
      res.status(403).json({ error: 'Seul le client concerné peut répondre à cette demande de précision.' });
      return;
    }
    if (persistence) {
      const freshOrder = await persistence.loadOrderById(req.params.id);
      if (!freshOrder) {
        res.status(404).json({ error: 'Commande introuvable.' });
        return;
      }
      const existingOrderIndex = store.orders.findIndex((item) => item.id === freshOrder.id);
      if (existingOrderIndex >= 0) store.orders[existingOrderIndex] = freshOrder;
      else store.orders.unshift(freshOrder);
    }
    const order = store.orders.find((item) => item.id === req.params.id || item.reference === req.params.id);
    if (!order || order.userId !== user.id) {
      res.status(404).json({ error: 'Commande introuvable dans votre espace client.' });
      return;
    }
    const changeRequest = order.clientOrderChangeRequests?.find((item) => item.id === req.params.requestId);
    if (!changeRequest || changeRequest.status !== 'needs_info') {
      res.status(409).json({ error: 'Aucune demande de précision n’attend votre réponse.' });
      return;
    }
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    if (message.length < 3 || message.length > 1500) {
      res.status(400).json({ error: 'Ajoutez une réponse de 3 à 1 500 caractères.' });
      return;
    }
    const now = new Date().toISOString();
    changeRequest.clientReply = { message, sentAt: now, sentByName: user.contactName || user.facilityName || 'Client' };
    const clarificationHistory = [...(changeRequest.clarificationHistory || [])];
    const latestClarification = clarificationHistory[clarificationHistory.length - 1];
    if (latestClarification && !latestClarification.reply) latestClarification.reply = changeRequest.clientReply;
    changeRequest.clarificationHistory = clarificationHistory;
    changeRequest.status = 'pending';
    const title = `Précision reçue · ${order.reference}`;
    const staffMessage = `${order.customer.facilityName} a répondu à la demande de précision : ${message}`;
    const staffUserIds = store.accounts
      .filter((account) => account.user.role === 'Super-Admin' || account.user.permissions?.some((permission) => ['orders_confirm', 'orders_cancel'].includes(permission)))
      .map((account) => account.user.id);
    const staffNotifications: AppNotification[] = staffUserIds.length > 0
      ? staffUserIds.map((userId) => ({ id: `notif-${randomUUID()}`, timestamp: now, type: 'admin_message', title, orderId: order.id, orderReference: order.reference, message: staffMessage, targetRole: 'all', userId, read: false, actionUrl: '/#admin' }))
      : [{ id: `notif-${randomUUID()}`, timestamp: now, type: 'admin_message', title, orderId: order.id, orderReference: order.reference, message: staffMessage, targetRole: 'Super-Admin', read: false, actionUrl: '/#admin' }];
    store.notifications.unshift(...staffNotifications);
    const staffLog = appendStaffLog(user, {
      category: 'orders', severity: 'info', actionLabel: 'Précision client reçue sur une demande de commande',
      targetType: 'order', targetId: order.id, targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: message,
    });
    if (persistence) await persistence.persistOrderFinance({ order, notifications: staffNotifications, staffLog });
    else saveStoreLocal(store);
    scheduleBackgroundTask(sendPushNotifications(staffUserIds, title, staffMessage, '/#admin'), `réponse client ${order.reference}`);
    res.json(redactOrderForClient(order));
  }));

  app.post('/api/orders', asyncHandler(async (req, res) => {
    const orderRequestStartedAt = Date.now();
    let productRefreshDurationMs = 0;
    let atomicSaveDurationMs = 0;
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const requestedClientId = typeof req.body?.clientId === 'string' ? req.body.clientId.trim().slice(0, 120) : '';
    const isStaffOrderCreation = user.role !== 'client';
    const canCreateForClient = user.role === 'Super-Admin' || normalizeStaffPermissions(user.permissions, user.role as StaffRole).includes('orders_create_for_client');
    const canApplyManualDiscount = user.role !== 'client';
    if (isStaffOrderCreation && !canCreateForClient) {
      res.status(403).json({ error: 'Le droit « Créer une commande pour un client » est requis.' });
      return;
    }
    if (isStaffOrderCreation && !requestedClientId) {
      res.status(400).json({ error: 'Sélectionnez le client pour lequel créer la commande.' });
      return;
    }
    if (!isStaffOrderCreation && requestedClientId && requestedClientId !== user.id) {
      res.status(403).json({ error: 'Un client ne peut créer une commande que pour son propre compte.' });
      return;
    }
    const selectedRecord = isStaffOrderCreation
      ? (store.clientRecords || []).find((record) => record.id === requestedClientId)
      : (store.clientRecords || []).find((record) => record.linkedUserId === user.id);
    const account = store.accounts.find(a => a.user.id === (isStaffOrderCreation ? requestedClientId : user.id))
      || (selectedRecord?.linkedUserId ? store.accounts.find((item) => item.user.id === selectedRecord.linkedUserId) : undefined);
    const clientRecord = selectedRecord || (account
      ? (store.clientRecords || []).find((record) => record.linkedUserId === account.user.id || record.id === account.user.structureId)
      : undefined);
    const clientProfile: User | undefined = account?.user || (clientRecord ? {
      id: clientRecord.id,
      phone: clientRecord.companyPhone,
      companyPhone: clientRecord.companyPhone,
      facilityName: clientRecord.facilityName,
      invoiceName: clientRecord.invoiceName,
      contactName: clientRecord.contactName,
      directorName: clientRecord.directorName,
      facilityType: clientRecord.facilityType,
      facilityTypeOther: clientRecord.facilityTypeOther,
      secondaryPhone: clientRecord.secondaryPhone,
      deliveryAddress: clientRecord.deliveryAddress,
      deliveryInstructions: clientRecord.deliveryInstructions,
      role: 'client',
      createdAt: clientRecord.createdAt,
    } : undefined);
    const clientRecordId = clientRecord?.id || clientProfile?.structureId || account?.user.id;
    const customerInput = req.body?.customer || {};
    if (req.body?.proformaCssApplied !== undefined && typeof req.body.proformaCssApplied !== 'boolean') {
      res.status(400).json({ error: 'Le choix d’application de la CSS sur la proforma est invalide.' });
      return;
    }
    if (req.body?.applyVolumeDiscount !== undefined && typeof req.body.applyVolumeDiscount !== 'boolean') {
      res.status(400).json({ error: 'Le choix de la remise par quantité est invalide.' });
      return;
    }
    // Preserve the historic default for older clients, while honoring the explicit
    // optional CSS choice from current client and staff proforma flows.
    const proformaCssApplied = user.role === 'client' || req.body?.proformaCssApplied === undefined
      ? true
      : req.body.proformaCssApplied;
    const requestedItems = req.body?.items;
    if (!clientProfile || (isStaffOrderCreation && !clientRecordId) || !Array.isArray(requestedItems) || requestedItems.length === 0 || requestedItems.length > 100) {
      res.status(400).json({ error: 'Informations client et articles requis.' });
      return;
    }
    const isDemoOrder = account?.user.isDemoAccount === true || clientProfile.isDemoAccount === true;
    const rawIdempotencyKey = req.body?.idempotencyKey;
    const idempotencyKey = typeof rawIdempotencyKey === 'string' ? rawIdempotencyKey.trim() : '';
    if (rawIdempotencyKey !== undefined && (!idempotencyKey || !/^[A-Za-z0-9_-]{8,128}$/.test(idempotencyKey))) {
      res.status(400).json({ error: 'Identifiant de validation invalide. Actualisez la page avant de réessayer.' });
      return;
    }
    if (idempotencyKey) {
      const existingOrder = store.orders.find(order =>
        (order.clientRecordId === clientRecordId || order.userId === clientProfile.id) && order.idempotencyKey === idempotencyKey
      );
      if (existingOrder) {
        res.status(200).json(user.role === 'client' ? redactOrderForClient(existingOrder) : existingOrder);
        return;
      }
    }
    if (account?.user.accountStatus && account.user.accountStatus !== 'actif') {
      res.status(403).json({ error: 'Ce compte ne peut pas encore passer commande. Contactez Gloryday Pharma.' });
      return;
    }

    // Refresh only the products requested in this order. The previous full
    // catalogue read made every checkout transfer all products and variants;
    // the atomic RPC below still locks and reserves the latest stock.
    if (persistence) {
      const requestedProductIds = requestedItems
        .map((item: unknown) => String((item as { productId?: unknown } | null)?.productId || '').trim())
        .filter(Boolean);
      const productRefreshStartedAt = Date.now();
      const latestProducts = await persistence.loadProductsByIds(requestedProductIds);
      productRefreshDurationMs = Date.now() - productRefreshStartedAt;
      const productsById = new Map(store.products.map((product) => [product.id, product]));
      for (const product of latestProducts) productsById.set(product.id, product);
      store.products = Array.from(productsById.values());
    }

    const items = [] as CartItem[];
    for (const requested of requestedItems) {
      const product = store.products.find(p => p.id === String(requested?.productId || ''));
      const variant = product?.variants?.find(v => v.label === String(requested?.variant || ''));
      const quantity = Number(requested?.quantity);
      const requestedDiscountPercent = requested?.discountPercent === undefined ? 0 : Number(requested.discountPercent);
      if (!product || !variant || !Number.isInteger(quantity) || quantity < 1 || quantity > 10000) {
        res.status(400).json({ error: 'Un article, son format ou sa quantité n’est plus valide. Actualisez le catalogue.' });
        return;
      }
      if (!Number.isFinite(requestedDiscountPercent) || requestedDiscountPercent < 0 || requestedDiscountPercent > 100) {
        res.status(400).json({ error: 'La remise par article doit être comprise entre 0 et 100 %.' });
        return;
      }
      if (requestedDiscountPercent > 0 && !canApplyManualDiscount) {
        res.status(403).json({ error: 'Seul un collaborateur peut appliquer une remise commerciale.' });
        return;
      }
      const currentPrice = getEffectiveProductPrice(product, variant);
      const isQuoteItem = currentPrice === 0 || Boolean(product.isQuote);
      items.push({
        productId: product.id,
        productReference: product.reference,
        productName: product.name,
        category: product.category,
        variant: variant.label,
        price: currentPrice,
        quantity,
        discountPercent: requestedDiscountPercent,
        isQuote: isQuoteItem
      });
    }

    const requestedByProduct = new Map<string, number>();
    if (!isDemoOrder) {
      for (const item of items) {
        if (item.isQuote || item.price === 0) continue;
        requestedByProduct.set(item.productId, (requestedByProduct.get(item.productId) || 0) + item.quantity);
      }
    }
    const stockUpdates: Array<{ product: Product; remaining: number }> = [];
    for (const [productId, requestedQuantity] of requestedByProduct) {
      const product = store.products.find(candidate => candidate.id === productId)!;
      const availableQuantity = getTrackedProductStock(product) ?? 0;
      let reservableRemaining = availableQuantity;
      for (const item of items) {
        if (item.productId !== productId || item.isQuote || item.price <= 0) continue;
        const reserved = Math.min(item.quantity, reservableRemaining);
        item.stockReservedQuantity = reserved;
        item.isDeferredStock = reserved < item.quantity;
        if (item.isDeferredStock) {
          item.stockAvailableAtOrder = availableQuantity;
          item.stockRequestedAtOrder = requestedQuantity;
          item.stockShortfallAtOrder = requestedQuantity - availableQuantity;
        } else {
          delete item.stockAvailableAtOrder;
          delete item.stockRequestedAtOrder;
          delete item.stockShortfallAtOrder;
        }
        reservableRemaining -= reserved;
      }
      if (reservableRemaining !== availableQuantity) stockUpdates.push({ product, remaining: reservableRemaining });
    }

    const deliveryMode: 'retrait' | 'livraison' = customerInput.deliveryMode === 'retrait' ? 'retrait' : 'livraison';
    const city = String(customerInput.city || clientProfile.city || clientRecord?.city || 'Libreville')
      .replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100) || 'Libreville';
    const hasAutomaticDeliveryRates = isGrandLibrevilleLocality(city);
    const neighborhood = deliveryMode === 'retrait' || !hasAutomaticDeliveryRates
      ? undefined
      : getNeighborhoodById(String(customerInput.neighborhoodId || ''));
    const requestedNeighborhoodName = typeof customerInput.neighborhoodName === 'string'
      ? customerInput.neighborhoodName.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100)
      : '';
    const neighborhoodName = deliveryMode === 'retrait'
      ? undefined
      : neighborhood?.name || requestedNeighborhoodName || (hasAutomaticDeliveryRates ? '' : String(clientProfile.neighborhoodName || '').slice(0, 100));
    if (deliveryMode === 'livraison' && (hasAutomaticDeliveryRates ? !neighborhood : !neighborhoodName)) {
      res.status(400).json({ error: 'Choisissez la ville et le quartier de livraison.' });
      return;
    }
    const deliveryFeePending = deliveryMode === 'livraison' && !hasAutomaticDeliveryRates;
    const requestedCoordinates = customerInput.coordinates;
    const hasRequestedCoordinates = requestedCoordinates !== undefined && requestedCoordinates !== null;
    const coordinatesAreValid = hasRequestedCoordinates && typeof requestedCoordinates === 'object' &&
      typeof requestedCoordinates.lat === 'number' && Number.isFinite(requestedCoordinates.lat) && requestedCoordinates.lat >= -90 && requestedCoordinates.lat <= 90 &&
      typeof requestedCoordinates.lng === 'number' && Number.isFinite(requestedCoordinates.lng) && requestedCoordinates.lng >= -180 && requestedCoordinates.lng <= 180 &&
      (requestedCoordinates.accuracy === undefined || (typeof requestedCoordinates.accuracy === 'number' && Number.isFinite(requestedCoordinates.accuracy) && requestedCoordinates.accuracy >= 0 && requestedCoordinates.accuracy <= 100000));
    if (hasRequestedCoordinates && !coordinatesAreValid) {
      res.status(400).json({ error: 'Coordonnées GPS de livraison invalides. Relevez à nouveau la position.' });
      return;
    }
    const orderCoordinates = deliveryMode === 'livraison'
      ? (coordinatesAreValid
          ? {
              lat: requestedCoordinates.lat,
              lng: requestedCoordinates.lng,
              ...(typeof requestedCoordinates.accuracy === 'number' ? { accuracy: requestedCoordinates.accuracy } : {}),
              source: 'checkout' as const,
            }
          : neighborhood?.defaultCoordinates
            ? {
                lat: neighborhood.defaultCoordinates.lat,
                lng: neighborhood.defaultCoordinates.lng,
                source: 'neighborhood' as const,
              }
            : undefined)
      : undefined;
    const customer = {
      facilityName: clientProfile.facilityName,
      invoiceName: clientProfile.invoiceName,
      facilityType: clientProfile.facilityType,
      facilityTypeOther: clientProfile.facilityTypeOther,
      contactName: clientProfile.contactName || 'Responsable Approvisionnement',
      directorName: clientProfile.directorName,
      phone: clientProfile.companyPhone || clientRecord?.companyPhone || clientProfile.phone,
      companyPhone: clientProfile.companyPhone || clientRecord?.companyPhone,
      city,
      secondaryPhone: clientProfile.secondaryPhone,
      deliveryAddress: String(customerInput.deliveryAddress || clientProfile.deliveryAddress || '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim().slice(0, 300),
      neighborhoodId: neighborhood?.id,
      neighborhoodName,
      deliveryFeePending: deliveryFeePending || undefined,
      notes: [clientRecord?.deliveryInstructions, String(customerInput.notes || '').trim()].filter(Boolean).join(' · ').slice(0, 1000),
      deliveryMode,
      paymentMethod: ['especes', 'airtel_money', 'moov_money', 'virement', 'cheque', 'en_compte'].includes(customerInput.paymentMethod) ? customerInput.paymentMethod : 'especes',
      mobilePayment: customerInput.mobilePayment ? {
        provider: customerInput.mobilePayment.provider === 'moov_money' ? 'moov_money' as const : 'airtel_money' as const,
        merchantPhone: String(customerInput.mobilePayment.merchantPhone || '').slice(0, 40),
        transactionReference: String(customerInput.mobilePayment.transactionReference || '').slice(0, 100),
        senderPhone: String(customerInput.mobilePayment.senderPhone || '').slice(0, 40),
        isPrePaid: false,
        status: 'submitted' as const
      } : undefined,
      coordinates: deliveryMode === 'retrait' ? undefined : orderCoordinates,
      googleMapsUrl: clientProfile.googleMapsUrl,
      deliveryFee: 0
    };

    const year = new Date().getFullYear();
    const orderNum = String(store.orders.length + 1).padStart(4, '0');
    const reference = `GP-${year}-${orderNum}`;

    const zoneName = deliveryMode === 'retrait' ? 'Retrait au dépôt' : neighborhood?.name || `${neighborhoodName}, ${city}`;
    const estimatedTime = deliveryFeePending
      ? 'Délai à confirmer par Gloryday Pharma'
      : getEstimatedDeliveryText(customer.neighborhoodId, customer.deliveryAddress);

    const activeDiscountSettings = sanitizeVolumeDiscountSettings(store.volumeDiscounts);
    const orderDiscountSettings = req.body?.applyVolumeDiscount === false
      ? { ...activeDiscountSettings, enabled: false }
      : activeDiscountSettings;
    const pricedItems: OrderItem[] = items.map((item) => {
      const volumePrice = calculateItemVolumePrice(item.price, item.quantity, item.isQuote, orderDiscountSettings);
      const manualSavings = Math.round(volumePrice.totalWithDiscount * (Number(item.discountPercent) || 0) / 100);
      const finalLineTotal = Math.max(0, volumePrice.totalWithDiscount - manualSavings);
      const totalSavings = volumePrice.savings + manualSavings;
      return {
        productId: item.productId,
        productReference: item.productReference,
        productName: item.productName,
        category: item.category,
        variant: item.variant,
        price: item.price,
        quantity: item.quantity,
        total: finalLineTotal,
        isQuote: item.isQuote,
        isDeferredStock: Boolean(item.isDeferredStock),
        stockReservedQuantity: isDemoOrder || item.isQuote ? 0 : Math.max(0, Math.min(item.quantity, Math.trunc(Number(item.stockReservedQuantity ?? item.quantity) || 0))),
        stockAllocatedQuantity: 0,
        ...(item.isDeferredStock ? {
          stockAvailableAtOrder: item.stockAvailableAtOrder ?? 0,
          stockRequestedAtOrder: item.stockRequestedAtOrder ?? item.quantity,
          stockShortfallAtOrder: item.stockShortfallAtOrder ?? item.quantity,
        } : {}),
        discountPercent: volumePrice.totalWithoutDiscount > 0
          ? Math.round(totalSavings / volumePrice.totalWithoutDiscount * 10000) / 100
          : 0,
        savings: totalSavings,
      };
    });
    const netSubtotal = pricedItems.reduce((sum, item) => sum + item.total, 0);
    const hasThresholdFreeDelivery = !deliveryFeePending && neighborhood?.id !== 'centre-ville' && netSubtotal >= FREE_DELIVERY_THRESHOLD_FCFA;
    const deliveryFee = customer.deliveryMode === 'retrait' || hasThresholdFreeDelivery ? 0 : neighborhood?.baseDeliveryFee || 0;
    const finalTotal = netSubtotal + deliveryFee;
    customer.deliveryFee = deliveryFee;
    const volumeSummary = pricedItems.reduce((summary, item) => ({
      grossTotal: summary.grossTotal + Math.max(0, Number(item.price) * Number(item.quantity)),
      totalSavings: summary.totalSavings + Math.max(0, Number(item.savings) || 0),
    }), { grossTotal: 0, totalSavings: 0 });

    let collectionDueDate: string | undefined;
    if (customer.paymentMethod === 'en_compte') {
      if (customer.deliveryFeePending) {
        res.status(409).json({ error: 'Les frais de livraison de cette ville doivent être confirmés avant une commande à terme.' });
        return;
      }
      if (!account || account.user.accountStatus !== 'actif' || account.user.paymentTerms === 'comptant' || !account.user.paymentTerms) {
        res.status(403).json({ error: 'Le paiement à terme n’est pas autorisé pour ce compte. Contactez Gloryday Pharma.' });
        return;
      }
      if (account.user.paymentTerms === 'acompte_solde') {
        res.status(409).json({ error: 'Votre compte est configuré en acompte et solde. Contactez Gloryday Pharma pour enregistrer l’acompte avant cette commande.' });
        return;
      }
      if (items.some((item) => item.isQuote || item.isDeferredStock)) {
        res.status(409).json({ error: 'Les commandes contenant un article sur devis ou en réapprovisionnement doivent être chiffrées avant un paiement à terme.' });
        return;
      }
      const minimumOrderAmount = Math.max(0, Math.trunc(Number(account.user.minimumCreditOrderAmount ?? 50000) || 0));
      if (finalTotal < minimumOrderAmount) {
        const missingAmount = minimumOrderAmount - finalTotal;
        res.status(400).json({ error: `Le seuil de paiement à terme est de ${minimumOrderAmount.toLocaleString('fr-FR')} FCFA. Il manque ${missingAmount.toLocaleString('fr-FR')} FCFA à cette commande.` });
        return;
      }
      const creditLimit = Math.max(0, Math.trunc(Number(account.user.creditLimit) || 0));
      if (creditLimit <= 0) {
        res.status(409).json({ error: 'Aucun plafond de crédit n’est activé pour ce compte.' });
        return;
      }
      if (persistence) {
        const creditGuardReady = await persistence.hasAtomicClientCreditGuard();
        if (!creditGuardReady) {
          res.status(503).json({ error: 'Le paiement à terme sera activé après l’application de la migration Supabase 20261102000003_enforce_client_credit_limit.sql.' });
          return;
        }
      } else {
        const localOutstanding = store.orders
          .filter((order) => order.userId === account.user.id && order.status !== 'Annulée')
          .reduce((sum, order) => sum + getOrderRemainingBalance(order), 0);
        if (finalTotal > Math.max(0, creditLimit - localOutstanding)) {
          res.status(409).json({ error: `Plafond dépassé. Encours actuel : ${localOutstanding.toLocaleString('fr-FR')} FCFA.` });
          return;
        }
      }
      const dueDays = account.user.paymentTerms === '15_jours' ? 15 : account.user.paymentTerms === '60_jours' ? 60 : 30;
      const librevilleDateParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit',
      }).formatToParts(new Date());
      const partValue = (type: Intl.DateTimeFormatPartTypes) => librevilleDateParts.find((part) => part.type === type)?.value || '0';
      const dueDate = new Date(Date.UTC(
        Number(partValue('year')),
        Number(partValue('month')) - 1,
        Number(partValue('day')) + dueDays,
      ));
      collectionDueDate = dueDate.toISOString().slice(0, 10);
    }

    const createdNow = new Date();
    const isAfterHours = createdNow.getHours() >= 18 || createdNow.getHours() < 7;
    const defaultExpectedDate = new Date(createdNow);
    if (isAfterHours) {
      defaultExpectedDate.setDate(defaultExpectedDate.getDate() + 1);
    }
    const expectedDeliveryDate = `${defaultExpectedDate.getFullYear()}-${String(defaultExpectedDate.getMonth() + 1).padStart(2, '0')}-${String(defaultExpectedDate.getDate()).padStart(2, '0')}`;
    const expectedDeliverySlot = customer.deliveryMode === 'retrait'
      ? 'Retrait Dépôt Oloumi (20-30 min)'
      : customer.deliveryFeePending
        ? 'Livraison et tarif à confirmer'
      : isAfterHours
        ? 'Matin · 08h30 - 10h00 (1ère tournée)'
        : estimatedTime;

    const hasQuoteOrDeferred = items.some((it: any) => it.isQuote || it.isDeferredStock);

    const newOrder: Order = {
      id: `ord-${randomUUID()}`,
      reference,
      ...(idempotencyKey ? { idempotencyKey } : {}),
      createdAt: createdNow.toISOString(),
      timelineEvents: [{
        id: `received-${reference}`,
        type: 'order_received',
        label: 'Commande reçue',
        timestamp: createdNow.toISOString(),
      }],
      ...(account ? { userId: account.user.id } : {}),
      ...(typeof customerInput.customerOrderNumber === 'string' && customerInput.customerOrderNumber.trim()
        ? { customerOrderNumber: customerInput.customerOrderNumber.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 100) }
        : {}),
      ...(isDemoOrder ? { isDemoOrder: true } : {}),
      ...(clientRecordId ? { clientRecordId } : {}),
      ...(isStaffOrderCreation ? {
        createdByUserId: user.id,
        createdByName: user.contactName || user.facilityName || 'Collaborateur Gloryday',
        createdByRole: user.role,
      } : {}),
      assignedCommercialId: clientProfile.assignedToCommercialId || clientRecord?.assignedToCommercialId,
      clientOriginType: clientRecord?.originType || clientProfile.originType || 'unknown',
      clientOriginStaffId: clientRecord?.originatedByStaffId || clientProfile.originatedByStaffId,
      clientOriginStaffName: clientRecord?.originatedByStaffName || clientProfile.originatedByStaffName,
      customer,
      items: pricedItems,
      estimatedTotal: finalTotal,
      proformaCssApplied,
      collectionDueDate,
      hasQuoteItems: hasQuoteOrDeferred,
      status: 'À confirmer',
      isPaid: false,
      mobilePayment: customer.mobilePayment,
      deliveryStage: 'preparation',
      stockReserved: isDemoOrder ? false : stockUpdates.some((update) => (getTrackedProductStock(update.product) ?? 0) > update.remaining),
      deliveryZone: zoneName,
      deliveryEstimated: estimatedTime,
      expectedDeliveryDate,
      expectedDeliverySlot,
      deliveryFee,
      whatsappLogs: []
    };

    let orderToSave = newOrder;
    let stockSnapshotNeedsPersist = false;
    if (persistence) {
      const atomicSaveStartedAt = Date.now();
      const atomicResult = await persistence.createOrderAtomically(newOrder, store);
      atomicSaveDurationMs = Date.now() - atomicSaveStartedAt;
      if (!atomicResult.created) {
        res.status(200).json(user.role === 'client' ? redactOrderForClient(atomicResult.order) : atomicResult.order);
        return;
      }
      orderToSave = atomicResult.order;
      const lockedStocksByProduct = new Map(atomicResult.stocks.map((stock) => [stock.productId, stock.quantity]));
      const requestedQuantitiesByProduct = new Map<string, number>();
      for (const item of orderToSave.items) {
        if (item.isQuote || Number(item.price) <= 0 || !item.productId) continue;
        requestedQuantitiesByProduct.set(item.productId, (requestedQuantitiesByProduct.get(item.productId) || 0) + item.quantity);
      }
      for (const item of orderToSave.items) {
        const expectedReservedQuantity = orderToSave.isDemoOrder || item.isQuote
          ? 0
          : Math.max(0, Math.min(item.quantity, Math.trunc(Number(item.stockReservedQuantity ?? item.quantity) || 0)));
        if (item.stockReservedQuantity !== expectedReservedQuantity) {
          item.stockReservedQuantity = expectedReservedQuantity;
          stockSnapshotNeedsPersist = true;
        }
        if (!item.isDeferredStock) {
          if (item.stockAvailableAtOrder !== undefined || item.stockRequestedAtOrder !== undefined || item.stockShortfallAtOrder !== undefined) {
            delete item.stockAvailableAtOrder;
            delete item.stockRequestedAtOrder;
            delete item.stockShortfallAtOrder;
            stockSnapshotNeedsPersist = true;
          }
          continue;
        }
        const available = lockedStocksByProduct.get(item.productId);
        const requestedQuantity = requestedQuantitiesByProduct.get(item.productId);
        if (available === undefined || requestedQuantity === undefined) continue;
        const shortfall = Math.max(0, requestedQuantity - available);
        if (item.stockAvailableAtOrder !== available || item.stockRequestedAtOrder !== requestedQuantity || item.stockShortfallAtOrder !== shortfall) {
          item.stockAvailableAtOrder = available;
          item.stockRequestedAtOrder = requestedQuantity;
          item.stockShortfallAtOrder = shortfall;
          stockSnapshotNeedsPersist = true;
        }
      }
      for (const update of atomicResult.stocks) {
        const product = store.products.find((candidate) => candidate.id === update.productId);
        if (product) {
          setTrackedProductStock(product, update.quantity);
          product.status = update.quantity > 0 ? 'disponible' : 'rupture';
          product.hasPhysicalStock = update.quantity > 0;
        }
      }
    } else {
      for (const update of stockUpdates) {
        const previousQuantity = getTrackedProductStock(update.product) ?? 0;
        setTrackedProductStock(update.product, update.remaining);
        update.product.status = update.remaining > 0 ? 'disponible' : 'rupture';
        update.product.hasPhysicalStock = update.remaining > 0;
        const movedQuantity = previousQuantity - update.remaining;
        if (movedQuantity > 0) {
          store.stockMovements.unshift({
            id: randomUUID(),
            productId: update.product.id,
            productName: update.product.name,
            reference: orderToSave.reference,
            type: 'sortie_commande',
            quantity: movedQuantity,
            previousQuantity,
            newQuantity: update.remaining,
            reason: `Réservation liée à la commande ${orderToSave.reference}`,
            date: new Date().toISOString(),
            performedBy: isStaffOrderCreation
              ? (user.contactName || user.facilityName || user.phone || 'Collaborateur Gloryday')
              : (clientProfile.contactName || clientProfile.facilityName || clientProfile.phone),
            performedById: isStaffOrderCreation ? user.id : clientProfile.id,
            performedByRole: isStaffOrderCreation ? user.role : clientProfile.role,
          });
        }
      }
    }
    store.orders.unshift(orderToSave);

    const hasDeferredStockItems = orderToSave.items.some((item) => Boolean(item.isDeferredStock));
    const orderNeedsQuote = orderToSave.hasQuoteItems || orderToSave.items.some((item) => item.isQuote || item.isDeferredStock);

    let autoQuote: CommercialQuote | undefined;
    if (orderNeedsQuote) {
      const validUntil = new Date(createdNow.getTime() + 15 * 24 * 60 * 60 * 1000).toISOString();
      const autoQuoteCssAmount = calculateInvoiceTaxAmounts(netSubtotal, proformaCssApplied).cssAmount;
      const createdQuote: CommercialQuote = {
        id: `qte-${randomUUID()}`,
        reference: `DEV-${year}-${orderToSave.reference.split('-').at(-1) || randomUUID().slice(0, 8).toUpperCase()}`,
        createdAt: createdNow.toISOString(),
        validUntil,
        commercialId: clientProfile.assignedToCommercialId || 'staff-super-admin',
        commercialName: clientProfile.assignedToCommercialName || 'Service Commercial Gloryday',
        customerId: clientProfile.id,
        customer,
        items: orderToSave.items,
        subtotal: volumeSummary.grossTotal,
        discountType: 'amount',
        discountValue: volumeSummary.totalSavings,
        discountAmount: volumeSummary.totalSavings,
        cssApplied: proformaCssApplied,
        cssAmount: autoQuoteCssAmount,
        finalTotal: finalTotal + autoQuoteCssAmount,
        status: 'Transmis',
        notes: `Demande de devis / proforma liée au bon de commande ${orderToSave.reference}${hasDeferredStockItems ? ' (conversion automatique stock à 0)' : ''}.`
      };
      autoQuote = createdQuote;
      store.quotes.unshift(createdQuote);
    }

    const staffOrderNotificationRoles: AppRole[] = ['Super-Admin', 'Admin simple', 'Commercial', 'Gestionnaire Catalogue', 'Logistique', 'Secrétaire'];
    const staffOrderNotifications: AppNotification[] = staffOrderNotificationRoles.map(targetRole => ({
      id: `notif-${randomUUID()}`,
      timestamp: new Date().toISOString(),
      type: 'order_created',
      orderId: orderToSave.id,
      orderReference: orderToSave.reference,
      message: `Nouvelle commande ${orderToSave.reference} reçue de ${customer.facilityName} (${finalTotal.toLocaleString('fr-FR')} FCFA).${hasDeferredStockItems ? ' Une vérification interne des articles est requise.' : ''}`,
      targetRole,
      read: false
    }));
    const deferredItemsByProduct = new Map<string, OrderItem[]>();
    for (const item of orderToSave.items.filter((entry) => entry.isDeferredStock)) {
      const key = item.productId || item.productName;
      const group = deferredItemsByProduct.get(key) || [];
      group.push(item);
      deferredItemsByProduct.set(key, group);
    }
    const internalStockDetails = Array.from(deferredItemsByProduct.values()).map((group) => {
      const first = group[0];
      const available = first.stockAvailableAtOrder;
      const requested = group.reduce((sum, item) => sum + item.quantity, 0);
      const missing = Math.max(0, requested - (available ?? 0));
      const variants = group.map((item) => `${item.quantity} × ${item.variant}`).join(', ');
      if (available === undefined) {
        return `${first.productName} (${variants}) : quantité demandée ${requested} ; stock actuel à vérifier avant décision.`;
      }
      return available === 0
        ? `RUPTURE TOTALE — ${first.productName} (${variants}) : demandé ${requested}, stock constaté 0, à réapprovisionner ${missing}.`
        : `STOCK INSUFFISANT — ${first.productName} (${variants}) : demandé ${requested}, stock constaté ${available}, manque ${missing}.`;
    });
    const stockAlertAccounts = hasDeferredStockItems
      ? store.accounts.filter((account) => account.user.role === 'Super-Admin' || normalizeStaffPermissions(account.user.permissions, account.user.role as StaffRole)
        .some((permission) => ['stock_view', 'stock_receive', 'stock_adjust', 'catalog_stock', 'catalog_manage'].includes(permission)))
      : [];
    const stockAlertNotifications: AppNotification[] = stockAlertAccounts.length > 0
      ? stockAlertAccounts.map((account) => ({
        id: `notif-${randomUUID()}`,
        timestamp: createdNow.toISOString(),
        type: 'order_created',
        title: `Stock à traiter · ${orderToSave.reference}`,
        orderId: orderToSave.id,
        orderReference: orderToSave.reference,
        message: `${customer.facilityName} · ${internalStockDetails.join(' ')} Vérifiez à nouveau le stock avant de confirmer une remise ou un délai.`,
        targetRole: 'all',
        userId: account.user.id,
        read: false,
        actionUrl: '/#admin',
      }))
      : hasDeferredStockItems ? [{
        id: `notif-${randomUUID()}`,
        timestamp: createdNow.toISOString(),
        type: 'order_created',
        title: `Stock à traiter · ${orderToSave.reference}`,
        orderId: orderToSave.id,
        orderReference: orderToSave.reference,
        message: `${customer.facilityName} · ${internalStockDetails.join(' ')} Vérifiez à nouveau le stock avant de confirmer une remise ou un délai.`,
        targetRole: 'Super-Admin',
        read: false,
        actionUrl: '/#admin',
      }] : [];
    const clientOrderNotification: AppNotification | undefined = account ? {
      id: `notif-${randomUUID()}`,
      timestamp: new Date().toISOString(),
      type: hasDeferredStockItems ? 'admin_message' : 'order_created',
      orderId: orderToSave.id,
      orderReference: orderToSave.reference,
      title: hasDeferredStockItems ? `Suivi de votre commande · ${orderToSave.reference}` : undefined,
      message: hasDeferredStockItems
        ? `Votre commande ${orderToSave.reference} a été reçue. L’équipe vérifie les articles et vous communiquera ici toute adaptation nécessaire à votre commande ou à la livraison. Vous n’avez rien à faire pour le moment.`
        : `Votre commande ${orderToSave.reference} a été reçue. Elle est en attente de confirmation par Gloryday Pharma.`,
      targetRole: 'client',
      userId: account.user.id,
      read: false,
      actionUrl: '/#dashboard',
    } : undefined;
    const orderNotifications = [...staffOrderNotifications, ...stockAlertNotifications, ...(clientOrderNotification ? [clientOrderNotification] : [])];
    store.notifications.unshift(...orderNotifications);
    const messageSenderAccount = isStaffOrderCreation
      ? store.accounts.find((candidate) => candidate.user.id === user.id)
      : store.accounts.find((candidate) => candidate.user.role === 'Super-Admin');
    const automaticClientMessage: DirectMessage | undefined = hasDeferredStockItems && account && messageSenderAccount
      ? {
        id: `msg-${randomUUID()}`,
        senderId: messageSenderAccount.user.id,
        senderName: 'Équipe Gloryday Pharma',
        senderRole: messageSenderAccount.user.role,
        recipientId: account.user.id,
        recipientFacilityName: customer.facilityName,
        recipientPhone: customer.phone,
        orderId: orderToSave.id,
        orderReference: orderToSave.reference,
        subject: `Suivi de votre commande ${orderToSave.reference}`,
        content: `Votre commande ${orderToSave.reference} a été reçue. L’équipe vérifie les articles et vous communiquera ici toute adaptation nécessaire à votre commande ou à la livraison. Vous n’avez rien à faire pour le moment.`,
        channel: 'in_app',
        createdAt: createdNow.toISOString(),
      }
      : undefined;
    if (automaticClientMessage) store.messages.unshift(automaticClientMessage);
    let orderCreationLog: StaffActivityLog | undefined;
    if (isStaffOrderCreation) {
      orderCreationLog = appendStaffLog(user, {
        category: 'orders',
        severity: 'info',
        actionLabel: 'Création d’une commande pour un client',
        targetType: 'order',
        targetId: orderToSave.id,
        targetLabel: `${orderToSave.reference} · ${customer.facilityName}`,
        details: `Commande de ${orderToSave.estimatedTotal.toLocaleString('fr-FR')} FCFA créée par ${user.contactName || user.phone || user.id} pour le client ${clientRecordId || clientProfile.id}.`,
      });
    }
    const sideEffectsPromise = persistence
      ? (async () => {
          if (stockSnapshotNeedsPersist) {
            await persistence.persistOrderFinance({ order: orderToSave, notifications: [] });
          }
          await persistence.persistOrderCreationSideEffects({
            quote: autoQuote,
            notifications: orderNotifications,
            staffLog: orderCreationLog,
          });
          if (automaticClientMessage) await persistence.persistDirectMessage(automaticClientMessage, null, store);
        })()
      : saveStore(store, persistence);
    const pushPromise = Promise.all([
      ...(clientOrderNotification ? [sendPushForNotification(clientOrderNotification)] : []),
      ...(stockAlertNotifications.length > 0
        ? [sendPushNotifications(stockAlertAccounts.map((entry) => entry.user.id), `Stock à traiter · ${orderToSave.reference}`, internalStockDetails.join(' '), '/#admin')]
        : []),
    ]).then(() => undefined);
    if (persistence && process.env.VERCEL) {
      scheduleBackgroundTask(
        Promise.all([sideEffectsPromise, pushPromise]),
        `notifications annexes de la commande ${orderToSave.reference}`
      );
    } else {
      await sideEffectsPromise;
      scheduleBackgroundTask(pushPromise, `notification Push de la commande ${orderToSave.reference}`);
    }
    console.info('[api/orders] création terminée', {
      productRefreshMs: productRefreshDurationMs,
      atomicSaveMs: atomicSaveDurationMs,
      responseReadyMs: Date.now() - orderRequestStartedAt,
      sideEffectsDeferred: Boolean(persistence && process.env.VERCEL),
    });
    res.status(201).json(user.role === 'client' ? redactOrderForClient(orderToSave) : orderToSave);
  }));

  app.post('/api/orders/upload-pdf', asyncHandler(async (req, res) => {
    const { orderReference, pdfBase64 } = req.body || {};
    const idx = store.orders.findIndex(o => o.reference === orderReference || o.id === orderReference);
    if (idx === -1) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const order = store.orders[idx];
    const isStaff = ['Super-Admin', 'Admin simple', 'Commercial', 'Logistique'].includes(user.role);
    if (!isStaff && (user.role !== 'client' || order.userId !== user.id)) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    if (
      typeof pdfBase64 !== 'string' ||
      !/^data:application\/pdf(?:;[^,]+)*;base64,/i.test(pdfBase64) ||
      pdfBase64.length > 4_000_000
    ) {
      res.status(400).json({ error: 'Fichier PDF invalide ou trop volumineux.' });
      return;
    }
    // Keep compatibility with older installed clients without storing a
    // multi-hundred-kilobyte data URL in every order row. PDFs are generated
    // in the browser whenever they are viewed or downloaded.
    res.json({ success: true, pdfUrl: '' });
  }));

  app.get('/api/courier-tracking/:token', asyncHandler(async (req, res) => {
    let tracking: Awaited<ReturnType<typeof resolveCourierTrackingToken>>;
    try {
      tracking = await resolveCourierTrackingToken(req.params.token);
    } catch (error) {
      if (isDeliveryLocationsMigrationError(error)) {
        res.status(503).json({ error: 'Les liens GPS ne sont pas activés : appliquez la migration Supabase 20261021000002_delivery_location_points.sql.' });
        return;
      }
      throw error;
    }
    if (!tracking) {
      res.status(410).json({ error: 'Ce lien de suivi a expiré ou a été désactivé.' });
      return;
    }
    const { order, session } = tracking;
    const resolvedDest = order.customer.coordinates
      ? { lat: order.customer.coordinates.lat, lng: order.customer.coordinates.lng }
      : resolveOrderDestinationCoordinates(order.customer.neighborhoodId, order.customer.deliveryAddress);
    res.json({
      orderReference: order.reference,
      courierName: order.courier?.name || 'Coursier Gloryday Pharma',
      facilityName: order.customer.facilityName,
      deliveryAddress: order.customer.deliveryAddress,
      neighborhoodName: order.customer.neighborhoodName || order.deliveryZone,
      destinationCoordinates: { lat: resolvedDest.lat, lng: resolvedDest.lng },
      contactName: order.customer.contactName,
      contactPhone: order.customer.phone,
      expiresAt: session.expiresAt,
    });
  }));

  app.post('/api/courier-tracking/:token', asyncHandler(async (req, res) => {
    let tracking: Awaited<ReturnType<typeof resolveCourierTrackingToken>>;
    try {
      tracking = await resolveCourierTrackingToken(req.params.token);
    } catch (error) {
      if (isDeliveryLocationsMigrationError(error)) {
        res.status(503).json({ error: 'Le suivi GPS n’est pas activé. Contactez la logistique Gloryday Pharma.' });
        return;
      }
      throw error;
    }
    if (!tracking) {
      res.status(410).json({ error: 'Ce lien de suivi a expiré ou la livraison est terminée.' });
      return;
    }
    const { latitude, longitude, accuracy } = req.body || {};
    if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
        typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100000) {
      res.status(400).json({ error: 'Coordonnées GPS invalides.' });
      return;
    }
    const tokenHash = createHash('sha256').update(req.params.token).digest('hex');
    const nowMs = Date.now();
    const lastPostAt = deliveryTrackingLastPost.get(tokenHash) || 0;
    if (nowMs - lastPostAt < 10_000) {
      res.status(429).json({ error: 'Attendez quelques secondes avant le prochain relevé GPS.' });
      return;
    }
    deliveryTrackingLastPost.set(tokenHash, nowMs);
    if (deliveryTrackingLastPost.size > 5000) {
      for (const [key, timestamp] of deliveryTrackingLastPost) {
        if (nowMs - timestamp > 60 * 60 * 1000) deliveryTrackingLastPost.delete(key);
      }
    }
    const point: DeliveryLocationPoint = { latitude, longitude, accuracy, recordedAt: new Date().toISOString() };
    if (persistence) {
      try {
        await persistence.appendDeliveryLocation(tracking.order.id, point, 'courier-link');
      } catch (error) {
        if (/too frequent/i.test(error instanceof Error ? error.message : String(error))) {
          res.status(429).json({ error: 'Attendez quelques secondes avant le prochain relevé GPS.' });
          return;
        }
        if (isDeliveryLocationsMigrationError(error)) {
          store.deliveryLocations ||= {};
          const existing = store.deliveryLocations[tracking.order.id] || [];
          store.deliveryLocations[tracking.order.id] = [...existing, point].slice(-400);
          saveStoreLocal(store);
          res.json({ success: true, point });
          return;
        }
        throw error;
      }
    } else {
      store.deliveryLocations ||= {};
      const existing = store.deliveryLocations[tracking.order.id] || [];
      store.deliveryLocations[tracking.order.id] = [...existing, point].slice(-400);
      saveStoreLocal(store);
    }
    res.json({ success: true, point });
  }));

  app.get('/api/orders/:id/tracking-link', asyncHandler(async (req, res) => {
    const order = store.orders.find(item => item.id === req.params.id || item.reference === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    try {
      const localSession = store.deliveryTrackingSessions?.[order.id];
      const localActive = Boolean(localSession && !localSession.revokedAt && Date.parse(localSession.expiresAt) > Date.now());
      let status: { active: boolean; expiresAt?: string; token?: string } = {
        active: localActive,
        expiresAt: localSession?.expiresAt || order.courierTrackingExpiresAt,
        token: localActive ? (localSession?.token || order.courierTrackingToken) : undefined,
      };
      if (!status.active && persistence) {
        try {
          const remoteStatus = await persistence.getDeliveryTrackingStatus(order.id);
          status = {
            active: remoteStatus.active,
            expiresAt: remoteStatus.expiresAt || order.courierTrackingExpiresAt,
            token: remoteStatus.active ? order.courierTrackingToken : undefined,
          };
        } catch (err) {
          if (!isDeliveryLocationsMigrationError(err)) throw err;
        }
      }
      const isActiveDelivery = order.status !== 'Livrée' && order.status !== 'Annulée' && order.customer.deliveryMode !== 'retrait';
      if ((!status.active || !status.token) && isActiveDelivery && order.courier?.name) {
        const user = (req as AuthenticatedRequest).authenticatedUser;
        const issued = await issueCourierTrackingSession(order, user?.id || 'system');
        await saveStore(store, persistence);
        status = { active: true, expiresAt: issued.expiresAt, token: issued.token };
      }
      res.json(status);
    } catch (error) {
      if (isDeliveryLocationsMigrationError(error)) {
        res.status(503).json({ error: 'Les liens GPS ne sont pas activés : appliquez la migration Supabase 20261021000002_delivery_location_points.sql.' });
        return;
      }
      throw error;
    }
  }));

  app.post('/api/orders/:id/tracking-link', asyncHandler(async (req, res) => {
    const order = store.orders.find(item => item.id === req.params.id || item.reference === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    const currentStage = order.status === 'Livrée' ? 'delivered' : order.deliveryStage || 'preparation';
    if (order.status === 'Annulée' || currentStage === 'delivered' ||
        !order.courier || order.customer.deliveryMode === 'retrait') {
      res.status(409).json({ error: 'Affectez d’abord un coursier à cette commande pour générer le lien GPS.' });
      return;
    }
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const issued = await issueCourierTrackingSession(order, user.id);
    await saveStore(store, persistence);
    res.json(issued);
  }));

  app.delete('/api/orders/:id/tracking-link', asyncHandler(async (req, res) => {
    const order = store.orders.find(item => item.id === req.params.id || item.reference === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    await clearDeliveryLocations(order.id);
    res.json({ success: true });
  }));

  app.get('/api/orders/:id/live-location', asyncHandler(async (req, res) => {
    const order = store.orders.find(item => item.id === req.params.id || item.reference === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role === 'client' && order.userId !== user.id) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    let points: DeliveryLocationPoint[];
    try {
      points = persistence
        ? await persistence.getDeliveryLocationHistory(order.id)
        : (store.deliveryLocations?.[order.id] || []).slice(-400);
    } catch (error) {
      if (isDeliveryLocationsMigrationError(error)) {
        res.status(503).json({ error: 'Suivi GPS indisponible : appliquez la migration Supabase 20261021000002_delivery_location_points.sql.' });
        return;
      }
      throw error;
    }
    res.json({ points });
  }));

  app.post('/api/orders/:id/live-location', asyncHandler(async (req, res) => {
    const order = store.orders.find(item => item.id === req.params.id || item.reference === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    const currentStage = order.status === 'Livrée' ? 'delivered' : order.deliveryStage || 'preparation';
    if (order.status === 'Annulée' || currentStage === 'delivered' || !['picked_up', 'in_transit'].includes(currentStage)) {
      res.status(409).json({ error: 'Le partage de position est réservé aux livraisons en cours.' });
      return;
    }
    if (!order.courier || order.customer.deliveryMode === 'retrait') {
      res.status(409).json({ error: 'Cette commande ne peut pas partager une position de livraison.' });
      return;
    }
    const { latitude, longitude, accuracy } = req.body || {};
    if (typeof latitude !== 'number' || !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
        typeof longitude !== 'number' || !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
        typeof accuracy !== 'number' || !Number.isFinite(accuracy) || accuracy < 0 || accuracy > 100000) {
      res.status(400).json({ error: 'Coordonnées GPS invalides.' });
      return;
    }
    const point: DeliveryLocationPoint = {
      latitude,
      longitude,
      accuracy,
      recordedAt: new Date().toISOString(),
    };
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (persistence) {
      try {
        await persistence.appendDeliveryLocation(order.id, point, user.id);
      } catch (error) {
        if (isDeliveryLocationsMigrationError(error)) {
          res.status(503).json({ error: 'Suivi GPS indisponible : appliquez la migration Supabase 20261021000002_delivery_location_points.sql.' });
          return;
        }
        throw error;
      }
    } else {
      const existing = store.deliveryLocations?.[order.id] || [];
      store.deliveryLocations ||= {};
      store.deliveryLocations[order.id] = [...existing, point].slice(-400);
      saveStoreLocal(store);
    }
    res.json({ success: true, point });
  }));

  app.delete('/api/orders/:id/live-location', asyncHandler(async (req, res) => {
    const order = store.orders.find(item => item.id === req.params.id || item.reference === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    await clearDeliveryLocations(order.id);
    res.json({ success: true });
  }));

  app.patch('/api/orders/:id/status', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { status, cancellationReason } = req.body || {};
    const changeRequestId = typeof req.body?.changeRequestId === 'string' ? req.body.changeRequestId.trim() : '';
    const decisionResponseNote = typeof req.body?.decisionResponseNote === 'string' ? req.body.decisionResponseNote.trim().slice(0, 500) : '';
    const idx = store.orders.findIndex(o => o.id === id || o.reference === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Commande introuvable' });
      return;
    }
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const currentStatus = store.orders[idx].status;
    const allowedTransitions: Record<OrderStatus, OrderStatus[]> = {
      'À confirmer': ['Confirmée', 'Annulée'],
      'Confirmée': ['En préparation', 'Annulée'],
      'En préparation': ['Annulée'],
      'Livrée': [],
      'Annulée': []
    };
    const shipmentHasLeftDepot = ['picked_up', 'in_transit', 'delivered'].includes(store.orders[idx].deliveryStage || 'preparation');
    const canTransition = allowedTransitions[currentStatus]?.includes(status) &&
      !(currentStatus === 'En préparation' && status === 'Annulée' && shipmentHasLeftDepot);

    if (user.role === 'client') {
      if (store.orders[idx].userId !== user.id || status !== 'Annulée' || currentStatus !== 'À confirmer') {
        res.status(403).json({ error: 'Vous ne pouvez annuler que votre commande en attente de confirmation.' });
        return;
      }
    } else {
      const hasStaffPermission = (permission: StaffPermission) => user.role === 'Super-Admin' || user.permissions?.includes(permission) === true;
      const canStartPreparation = status === 'En préparation' && hasStaffPermission('logistics_manage');
      if (status === 'Annulée' ? !hasStaffPermission('orders_cancel') : !hasStaffPermission('orders_confirm') && !canStartPreparation) {
        res.status(403).json({ error: status === 'Annulée' ? 'Le droit « Annuler une commande » est requis.' : 'Le droit « Confirmer une commande » est requis.' });
        return;
      }
      if (user.role === 'Commercial') {
      const isAssigned = store.orders[idx].assignedCommercialId === user.id ||
        store.accounts.some(account => account.user.id === store.orders[idx].userId && account.user.assignedToCommercialId === user.id);
      const canCommercialTransition = (currentStatus === 'À confirmer' && ['Confirmée', 'Annulée'].includes(status)) ||
        (currentStatus === 'Confirmée' && status === 'Annulée');
      if (!isAssigned || !canCommercialTransition) {
        res.status(403).json({ error: 'Cette commande ne vous est pas attribuée ou cette transition n’est pas autorisée.' });
        return;
      }
      }
    }
    if (changeRequestId) {
      const cancellationRequest = (store.orders[idx].clientOrderChangeRequests || []).find((request) => request.id === changeRequestId);
      if (user.role === 'client' || status !== 'Annulée' || !cancellationRequest || cancellationRequest.type !== 'annulation' || cancellationRequest.status !== 'pending') {
        res.status(409).json({ error: 'Cette demande d’annulation ne peut plus être acceptée.' });
        return;
      }
    }
    if (!canTransition) {
      res.status(409).json({ error: status === 'Livrée'
        ? 'Marquez la livraison comme terminée depuis le suivi logistique, avec sa preuve de réception.'
        : 'Cette transition de statut n’est pas autorisée.' });
      return;
    }
    let order = store.orders[idx];
    const cleanCancellationReason = String(cancellationReason || '').trim().slice(0, 500) || 'Annulation demandée';
    if (status === 'Annulée' && persistence) {
      try {
        const cancellation = await persistence.cancelOrderAndRestoreStock({
          order,
          reason: cleanCancellationReason,
          actor: {
            id: user.id,
            name: user.contactName || user.facilityName || user.phone || user.role,
            role: user.role,
          },
          store,
        });
        order = cancellation.order;
        store.orders[idx] = order;
        if (!cancellation.cancelled) {
          res.json(user.role === 'client' ? redactOrderForClient(order) : redactOrderFinancialFields(order, user));
          return;
        }
      } catch (error) {
        if (isStockLedgerMigrationError(error)) {
          res.status(503).json({ error: 'L’annulation avec journal de stock n’est pas encore disponible. Appliquez les migrations Supabase 20261102000001_stock_movement_ledger.sql et 20261102000002_order_stock_movements.sql.' });
          return;
        }
        const cancellationError = error instanceof Error ? error.message : String(error);
        if (/ne peut plus être annulée|restitution dépasserait|quantité de stock invalide/i.test(cancellationError)) {
          res.status(409).json({ error: 'Le stock ou le statut de cette commande a changé. Actualisez la commande avant de réessayer.' });
          return;
        }
        throw error;
      }
    } else if (status === 'Annulée' && order.stockReserved) {
      const quantitiesByProduct = new Map<string, number>();
      for (const item of order.items) {
        if (item.isQuote || item.isDeferredStock || !item.productId) continue;
        quantitiesByProduct.set(item.productId, (quantitiesByProduct.get(item.productId) || 0) + item.quantity);
      }
      const restorePlan = Array.from(quantitiesByProduct, ([productId, quantity]) => {
        const product = store.products.find(candidate => candidate.id === productId);
        const previousQuantity = product ? getTrackedProductStock(product) : undefined;
        return product && previousQuantity !== undefined
          ? { product, previousQuantity, newQuantity: previousQuantity + quantity, quantity }
          : null;
      }).filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
      if (restorePlan.some(entry => !Number.isSafeInteger(entry.newQuantity) || entry.newQuantity > 2147483647)) {
        res.status(409).json({ error: 'La quantité retournée ferait dépasser la limite de stock autorisée.' });
        return;
      }
      for (const entry of restorePlan) {
        setTrackedProductStock(entry.product, entry.newQuantity);
        entry.product.status = 'disponible';
        entry.product.hasPhysicalStock = true;
        store.stockMovements.unshift({
          id: randomUUID(),
          productId: entry.product.id,
          productName: entry.product.name,
          reference: order.reference,
          type: 'retour',
          quantity: entry.quantity,
          previousQuantity: entry.previousQuantity,
          newQuantity: entry.newQuantity,
          reason: `Restitution liée à l’annulation de la commande ${order.reference} : ${cleanCancellationReason}`,
          date: new Date().toISOString(),
          performedBy: user.contactName || user.facilityName || user.phone || user.role,
          performedById: user.id,
          performedByRole: user.role,
        });
      }
      order.stockReserved = false;
    }
    if (status === 'Annulée') await clearDeliveryLocations(order.id);
    store.orders[idx].status = status;
    if (status === 'Annulée') store.orders[idx].cancellationReason = cleanCancellationReason;
    if (changeRequestId && status === 'Annulée') {
      const approvedRequest = store.orders[idx].clientOrderChangeRequests?.find((request) => request.id === changeRequestId);
      if (approvedRequest) {
        const decidedAt = new Date().toISOString();
        approvedRequest.status = 'completed';
        approvedRequest.decision = 'accepted';
        approvedRequest.decidedAt = decidedAt;
        approvedRequest.decidedByName = user.contactName || user.facilityName || user.role;
        approvedRequest.responseNote = decisionResponseNote || 'Votre demande a été acceptée et la commande est maintenant annulée.';
      }
    }
    if (currentStatus !== status) {
      const statusTimelineLabel = status === 'Confirmée'
        ? 'Commande confirmée'
        : status === 'En préparation'
          ? 'Préparation démarrée'
          : status === 'Annulée'
            ? 'Commande annulée'
            : `Statut mis à jour : ${status}`;
      appendOrderTimelineEvent(store.orders[idx], {
        type: 'status_changed',
        label: statusTimelineLabel,
        timestamp: new Date().toISOString(),
        ...(status === 'Annulée' ? { description: cleanCancellationReason } : {}),
      });
    }
    let statusStaffLog: StaffActivityLog | undefined;
    if (user.role !== 'client') {
      statusStaffLog = appendStaffLog(user, {
        category: 'orders',
        severity: status === 'Annulée' ? 'critical' : 'info',
        actionLabel: status === 'Confirmée'
          ? 'Validation bon de commande'
          : status === 'En préparation'
            ? 'Mise en préparation / colisage'
            : status === 'Annulée'
              ? 'Annulation de commande'
              : `Statut commande -> ${status}`,
        targetType: 'order',
        targetId: order.id,
        targetLabel: `${order.reference} · ${order.customer.facilityName}`,
        details: status === 'Annulée'
          ? `Commande ${order.reference} annulée (${order.estimatedTotal.toLocaleString('fr-FR')} FCFA). Motif : ${cleanCancellationReason}.`
          : `Commande ${order.reference} (${order.estimatedTotal.toLocaleString('fr-FR')} FCFA) passée de « ${currentStatus} » à « ${status} ».`,
        previousValue: currentStatus,
        newValue: status
      });
    }
    const approvedCancellationResponse = changeRequestId
      ? store.orders[idx].clientOrderChangeRequests?.find((request) => request.id === changeRequestId)?.responseNote
      : undefined;
    if (store.orders[idx].userId) {
      store.notifications.unshift({
        id: `notif-${randomUUID()}`,
        timestamp: new Date().toISOString(),
        type: 'status_changed',
        orderId: store.orders[idx].id,
        orderReference: store.orders[idx].reference,
        message: changeRequestId && status === 'Annulée'
          ? `Votre demande d’annulation a été acceptée. La commande ${store.orders[idx].reference} est maintenant annulée.${approvedCancellationResponse ? ` ${approvedCancellationResponse}` : ''}`
          : `Le statut de votre commande ${store.orders[idx].reference} est maintenant : ${status}.`,
        targetRole: 'client',
        userId: store.orders[idx].userId,
        read: false
      });
    }
    const customerStatusNotification = store.orders[idx].userId ? store.notifications[0] : null;
    if (persistence) {
      await persistence.persistOrderFinance({
        order: store.orders[idx],
        notifications: customerStatusNotification ? [customerStatusNotification] : [],
        ...(statusStaffLog ? { staffLog: statusStaffLog } : {}),
      });
      if (!process.env.VERCEL) saveStoreLocal(store);
    } else {
      saveStoreLocal(store);
    }
    if (customerStatusNotification) {
      scheduleBackgroundTask(sendPushForNotification(customerStatusNotification), `notification de statut ${store.orders[idx].reference}`);
    }
    res.json(user.role === 'client' ? redactOrderForClient(store.orders[idx]) : redactOrderFinancialFields(store.orders[idx], user));
  }));

  app.patch('/api/orders/:id/delivery-stage', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { deliveryStage, courier, deliveryProof } = req.body || {};
    const idx = store.orders.findIndex(o => o.id === id || o.reference === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Commande introuvable' });
      return;
    }

    const stage = deliveryStage as DeliveryStage;
    const stageOrder: DeliveryStage[] = ['preparation', 'picked_up', 'in_transit', 'delivered'];
    if (!stageOrder.includes(stage)) {
      res.status(400).json({ error: 'Étape de livraison invalide.' });
      return;
    }
    const actorRole = (req as AuthenticatedRequest).authenticatedUser?.role;
    const order = store.orders[idx];
    const hasCompleteDeliveryProof = Boolean(order.deliveryProof?.receivedBy?.trim() && order.deliveryProof?.receiptReference?.trim());
    const isCompletingLegacyProof = order.status === 'Livrée' && stage === 'delivered' && !hasCompleteDeliveryProof;
    if (order.status === 'Annulée' || (order.status === 'Livrée' && !isCompletingLegacyProof)) {
      res.status(409).json({ error: 'Une commande annulée ou livrée ne peut plus avancer.' });
      return;
    }
    const currentStage = order.status === 'Livrée' ? 'delivered' : order.deliveryStage || 'preparation';
    const stageChanged = currentStage !== stage;
    if (stageChanged) {
      if (order.status !== 'En préparation') {
        res.status(409).json({ error: 'Confirmez la commande et lancez le colisage avant son départ.' });
        return;
      }
      if (stageOrder.indexOf(stage) !== stageOrder.indexOf(currentStage) + 1) {
        res.status(409).json({ error: 'Suivez les étapes dans l’ordre, sans en sauter ni revenir en arrière.' });
        return;
      }
    }

    let courierChanged = false;
    let courierToSave: Order['courier'];
    const deliveryEventTimestamp = new Date().toISOString();
    if (courier !== undefined) {
      if (actorRole !== 'Super-Admin' && actorRole !== 'Admin simple' && actorRole !== 'Logistique') {
        res.status(403).json({ error: 'Seule la logistique peut affecter un coursier.' });
        return;
      }
      if (order.status !== 'Confirmée' && order.status !== 'En préparation') {
        res.status(409).json({ error: 'Confirmez la commande avant d’affecter un coursier.' });
        return;
      }
      const name = String(courier?.name || '').trim().slice(0, 100);
      const phone = String(courier?.phone || '').trim().slice(0, 40);
      if (!name || !phone) {
        res.status(400).json({ error: 'Indiquez le nom et le téléphone du coursier.' });
        return;
      }
      courierToSave = {
        name,
        phone,
        vehicle: String(courier.vehicle || '').trim().slice(0, 100),
        matricule: String(courier.matricule || '').trim().slice(0, 50),
        currentZone: String(courier.currentZone || '').trim().slice(0, 100),
        estimatedTime: String(courier.estimatedTime || '').trim().slice(0, 100)
      };
    }

    if (!stageChanged && courier === undefined && !isCompletingLegacyProof) {
      res.status(400).json({ error: 'Aucun changement de livraison à enregistrer.' });
      return;
    }
    if (stage === 'picked_up' && stageChanged && !(courierToSave || order.courier)) {
      res.status(409).json({ error: 'Affectez un coursier avant de confirmer sa prise en charge.' });
      return;
    }
    if (stage === 'delivered' && (stageChanged || isCompletingLegacyProof)) {
      const receivedBy = String(deliveryProof?.receivedBy || '').trim().slice(0, 120);
      const receiptReference = String(deliveryProof?.receiptReference || '').trim().slice(0, 200);
      if (!receivedBy || !receiptReference) {
        res.status(400).json({ error: 'Indiquez le nom du réceptionnaire et la référence du bon de livraison signé.' });
        return;
      }
      order.deliveryProof = { receivedBy, receiptReference, timestamp: deliveryEventTimestamp };
    }

    if (courierToSave) {
      courierToSave = upsertCourierDirectory(store, courierToSave);
      order.courier = courierToSave;
      courierChanged = true;
    }
    if (stageChanged) {
      order.deliveryStage = stage;
      if (stage === 'delivered') {
        order.status = 'Livrée';
        order.stockReserved = false;
      }
    }
    if (courierChanged && courierToSave) {
      appendOrderTimelineEvent(order, {
        type: 'courier_assigned',
        label: 'Livreur affecté',
        timestamp: deliveryEventTimestamp,
        description: courierToSave.name,
      });
    }
    if (stageChanged) {
      const deliveryStageLabels: Record<DeliveryStage, string> = {
        preparation: 'Préparation démarrée',
        picked_up: 'Colis remis au livreur',
        in_transit: 'Commande en cours de livraison',
        delivered: 'Livraison terminée',
      };
      appendOrderTimelineEvent(order, {
        ...(stage === 'delivered' ? { id: `proof-${deliveryEventTimestamp}` } : {}),
        type: 'delivery_stage',
        label: deliveryStageLabels[stage],
        timestamp: deliveryEventTimestamp,
        ...(stage === 'delivered' && order.deliveryProof?.receivedBy
          ? { description: `Réception enregistrée par ${order.deliveryProof.receivedBy}.` }
          : {}),
      });
    }
    if (stage === 'delivered') {
      await clearDeliveryLocations(order.id);
    } else if (order.customer.deliveryMode !== 'retrait' && order.courier?.name) {
      const existingSession = store.deliveryTrackingSessions?.[order.id];
      const hasValidSession = Boolean(
        existingSession &&
        !existingSession.revokedAt &&
        Date.parse(existingSession.expiresAt) > Date.now() &&
        (existingSession.token || order.courierTrackingToken)
      );
      if (courierChanged || !hasValidSession) {
        const actorId = (req as AuthenticatedRequest).authenticatedUser?.id || 'system';
        await issueCourierTrackingSession(order, actorId);
      }
    }

    const stageLabel: Record<DeliveryStage, string> = {
      preparation: 'préparation',
      picked_up: 'prise en charge par le coursier',
      in_transit: 'acheminement',
      delivered: 'livraison terminée'
    };
    if (order.userId && (stageChanged || courierChanged)) {
      store.notifications.unshift({
        id: `notif-${randomUUID()}`,
        timestamp: new Date().toISOString(),
        type: 'status_changed',
        orderId: order.id,
        orderReference: order.reference,
        message: stageChanged
          ? `Le suivi de votre commande ${order.reference} est passé à l’étape : ${stageLabel[stage]}.`
          : `Un coursier a été affecté à votre commande ${order.reference}.`,
        targetRole: 'client',
        userId: order.userId,
        read: false
      });
    }
    const customerDeliveryNotification = order.userId && (stageChanged || courierChanged) ? store.notifications[0] : null;

    if (courierChanged && courierToSave) {
      const assignmentMessage = `${courierToSave.name} (${courierToSave.phone}) est affecté à la commande ${order.reference}. Le lien GPS de suivi en direct a été généré automatiquement.`;
      const dispatchRoles: AppRole[] = ['Super-Admin', 'Admin simple', 'Logistique'];
      const dispatchNotifications: AppNotification[] = dispatchRoles.map(targetRole => ({
        id: `notif-${randomUUID()}`,
        timestamp: new Date().toISOString(),
        type: 'status_changed',
        title: 'Coursier affecté · Lien GPS prêt',
        orderId: order.id,
        orderReference: order.reference,
        message: assignmentMessage,
        targetRole,
        read: false
      }));
      store.notifications.unshift(...dispatchNotifications);
    }

    const actorUser = (req as AuthenticatedRequest).authenticatedUser;
    appendStaffLog(actorUser, {
      category: 'orders',
      severity: 'info',
      actionLabel: stage === 'delivered'
        ? 'Livraison terminée & validée'
        : courierChanged
          ? 'Affectation coursier & étape logistique'
          : 'Avancement étape logistique',
      targetType: 'order',
      targetId: order.id,
      targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: stage === 'delivered'
        ? `Livraison confirmée pour ${order.reference} (Réceptionné par : ${order.deliveryProof?.receivedBy || 'Client'}, BL : ${order.deliveryProof?.receiptReference || 'Signé'}).`
        : `Suivi logistique de ${order.reference} mis à jour : ${stageLabel[stage]}${order.courier?.name ? ` · Coursier : ${order.courier.name}` : ''}.`,
      previousValue: stageLabel[currentStage],
      newValue: stageLabel[stage]
    });

    await saveStore(store, persistence);
    if (customerDeliveryNotification) {
      scheduleBackgroundTask(sendPushForNotification(customerDeliveryNotification), `notification de livraison ${order.reference}`);
    }
    res.json(redactOrderFinancialFields(order, actorUser!));
  }));

  const loadDiscountOrder = async (orderId: string): Promise<Order | undefined> => {
    if (persistence) {
      const freshOrder = await persistence.loadOrderById(orderId);
      if (!freshOrder) return undefined;
      const existingOrderIndex = store.orders.findIndex((item) => item.id === freshOrder.id);
      if (existingOrderIndex >= 0) store.orders[existingOrderIndex] = freshOrder;
      else store.orders.unshift(freshOrder);
      return freshOrder;
    }
    return store.orders.find((item) => item.id === orderId || item.reference === orderId);
  };

  const canAccessDiscountOrder = (order: Order, user: User): boolean => {
    if (user.role === 'client') return false;
    const staffPermissions = normalizeStaffPermissions(user.permissions, user.role as StaffRole);
    const orderViewPermissions = new Set<StaffPermission>([
      'orders_view', 'orders_create_for_client', 'orders_confirm', 'orders_cancel', 'orders_status_manage',
      'orders_finance_view', 'orders_finance_manage', 'orders_invoice_correct', 'payments_manage', 'logistics_view', 'logistics_manage',
      'receivables_view', 'receivables_payments_manage', 'receivables_reminders_manage', 'finance_view',
    ]);
    const canAccessOrders = user.role === 'Super-Admin' || staffPermissions.some((permission) => orderViewPermissions.has(permission));
    if (!canAccessOrders) return false;
    if (user.role === 'Commercial') {
      return order.assignedCommercialId === user.id
        || order.createdByUserId === user.id
        || store.accounts.some((account) => account.user.id === order.userId && account.user.assignedToCommercialId === user.id);
    }
    if (user.role === 'Secrétaire'
      && !staffPermissions.includes('orders_view')) {
      return order.createdByUserId === user.id;
    }
    return true;
  };

  app.get('/api/orders/:id/discount', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const order = await loadDiscountOrder(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    if (!canAccessDiscountOrder(order, user)) {
      res.status(403).json({ error: 'Cette commande ne fait pas partie des commandes accessibles à votre compte.' });
      return;
    }
    const baseLineTotals = order.items.map((item) => {
      const savedTotal = Number(item.total);
      const lineTotal = Number.isFinite(savedTotal)
        ? Math.max(0, Math.trunc(savedTotal))
        : Math.max(0, Math.trunc(Number(item.price) * Number(item.quantity)));
      return lineTotal + Math.max(0, Math.trunc(Number(item.orderDiscountShare) || 0));
    });
    const baseSubtotal = order.items.reduce((sum, item, index) => item.isQuote ? sum : sum + baseLineTotals[index], 0);
    const lineDiscountTotal = (order.items || []).reduce((sum, item) => sum + Math.max(0, Math.trunc(Number(item.orderDiscountShare) || 0)), 0);
    const neighborhood = order.customer.neighborhoodId ? getNeighborhoodById(order.customer.neighborhoodId) : undefined;
    const fallbackDeliveryFee = Math.max(0, Math.trunc(Number(order.deliveryFee ?? order.customer.deliveryFee) || 0));
    res.json({
      baseSubtotal,
      currentDiscountAmount: Number.isFinite(Number(order.orderDiscountAmount)) ? Math.max(0, Math.trunc(Number(order.orderDiscountAmount))) : lineDiscountTotal,
      discountType: order.orderDiscountType,
      discountValue: order.orderDiscountValue,
      deliveryMode: order.customer.deliveryMode,
      neighborhoodId: order.customer.neighborhoodId,
      baseDeliveryFee: neighborhood?.baseDeliveryFee ?? fallbackDeliveryFee,
      hasInvoice: (order.invoices || []).some((invoice) => invoice.type === 'facture'),
      isCancelled: order.status === 'Annulée',
    });
  }));

  app.patch('/api/orders/:id/discount', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role === 'client') {
      res.status(403).json({ error: 'Cette action est réservée aux collaborateurs.' });
      return;
    }
    const order = await loadDiscountOrder(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    if (!canAccessDiscountOrder(order, user)) {
      res.status(403).json({ error: 'Cette commande ne fait pas partie des commandes accessibles à votre compte.' });
      return;
    }
    if (order.status === 'Annulée') {
      res.status(409).json({ error: 'Une commande annulée ne peut pas recevoir de remise.' });
      return;
    }
    if ((order.invoices || []).some((invoice) => invoice.type === 'facture')) {
      res.status(409).json({ error: 'Une facture a déjà été émise. La remise ne peut plus modifier cette commande.' });
      return;
    }

    const body = req.body || {};
    const discountType = body.discountType === 'amount' || body.discountType === 'percent' ? body.discountType : null;
    const requestedValue = Number(body.discountValue);
    if (!discountType || !Number.isFinite(requestedValue) || requestedValue < 0 || (discountType === 'percent' && requestedValue > 100)) {
      res.status(400).json({ error: 'Choisissez un montant positif ou un pourcentage compris entre 0 et 100.' });
      return;
    }

    const oldTotal = order.estimatedTotal;
    const baseLineTotals = order.items.map((item) => {
      const savedTotal = Number(item.total);
      const currentTotal = Number.isFinite(savedTotal)
        ? Math.max(0, Math.trunc(savedTotal))
        : Math.max(0, Math.trunc(Number(item.price) * Number(item.quantity)));
      return Math.min(Number.MAX_SAFE_INTEGER, currentTotal + Math.max(0, Math.trunc(Number(item.orderDiscountShare) || 0)));
    });
    const discountableSubtotal = order.items.reduce((sum, item, index) => item.isQuote ? sum : sum + baseLineTotals[index], 0);
    const discountAmount = discountType === 'percent'
      ? Math.round(discountableSubtotal * requestedValue / 100)
      : Math.round(requestedValue);
    if (discountAmount > discountableSubtotal) {
      res.status(400).json({ error: 'La remise ne peut pas dépasser le montant des articles chiffrés.' });
      return;
    }

    const shares = order.items.map(() => 0);
    const eligibleItemIndexes = order.items.flatMap((item, index) => !item.isQuote && baseLineTotals[index] > 0 ? [index] : []);
    let remainingDiscount = discountAmount;
    let remainingSubtotal = discountableSubtotal;
    for (let position = 0; position < eligibleItemIndexes.length; position += 1) {
      const itemIndex = eligibleItemIndexes[position];
      const share = position === eligibleItemIndexes.length - 1
        ? remainingDiscount
        : Math.floor(remainingDiscount * baseLineTotals[itemIndex] / Math.max(1, remainingSubtotal));
      shares[itemIndex] = Math.min(baseLineTotals[itemIndex], Math.max(0, share));
      remainingDiscount -= shares[itemIndex];
      remainingSubtotal -= baseLineTotals[itemIndex];
    }

    order.items = order.items.map((item, index) => {
      const priorShare = Math.max(0, Math.trunc(Number(item.orderDiscountShare) || 0));
      const previousSavings = Math.max(0, Math.trunc(Number(item.savings) || 0) - priorShare);
      const savings = previousSavings + shares[index];
      const grossLineTotal = Math.max(0, Number(item.price) * Number(item.quantity));
      return {
        ...item,
        total: Math.max(0, baseLineTotals[index] - shares[index]),
        savings,
        discountPercent: grossLineTotal > 0 ? Math.min(100, Math.round(savings / grossLineTotal * 10000) / 100) : 0,
        orderDiscountShare: shares[index],
      };
    });

    const itemsNetTotal = order.items.reduce((sum, item) => sum + (item.isQuote ? 0 : item.total), 0);
    const neighborhood = order.customer.neighborhoodId ? getNeighborhoodById(order.customer.neighborhoodId) : undefined;
    const thresholdFreeDelivery = Boolean(neighborhood && neighborhood.id !== 'centre-ville' && itemsNetTotal >= FREE_DELIVERY_THRESHOLD_FCFA);
    const deliveryFee = order.customer.deliveryMode === 'retrait' || thresholdFreeDelivery
      ? 0
      : neighborhood?.baseDeliveryFee ?? Math.max(0, Math.trunc(Number(order.deliveryFee ?? order.customer.deliveryFee) || 0));
    order.deliveryFee = deliveryFee;
    order.customer.deliveryFee = deliveryFee;
    order.estimatedTotal = itemsNetTotal + deliveryFee;
    order.orderDiscountAmount = discountAmount;
    order.orderDiscountType = discountType;
    order.orderDiscountValue = requestedValue;
    order.orderDiscountUpdatedAt = new Date().toISOString();
    order.orderDiscountUpdatedBy = user.contactName || user.facilityName || user.id;
    order.isPaid = getOrderPaidAmount(order) >= order.estimatedTotal;

    const note = typeof body.note === 'string' ? body.note.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500) : '';
    const staffLog = appendStaffLog(user, {
      category: 'orders',
      severity: 'info',
      actionLabel: discountAmount > 0 ? 'Remise appliquée à une commande' : 'Remise de commande retirée',
      targetType: 'order',
      targetId: order.id,
      targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: `${discountAmount.toLocaleString('fr-FR')} FCFA de remise · total ${oldTotal.toLocaleString('fr-FR')} → ${order.estimatedTotal.toLocaleString('fr-FR')} FCFA${note ? ` · Motif : ${note}` : ''}`,
      previousValue: `${oldTotal} FCFA`,
      newValue: `${order.estimatedTotal} FCFA · remise ${discountAmount} FCFA`,
    });
    let clientNotification: AppNotification | undefined;
    if (order.userId) {
      clientNotification = {
        id: `notif-${randomUUID()}`,
        timestamp: order.orderDiscountUpdatedAt,
        type: 'admin_message',
        title: discountAmount > 0 ? 'Remise appliquée à votre commande' : 'Remise de commande mise à jour',
        orderId: order.id,
        orderReference: order.reference,
        message: discountAmount > 0
          ? `Une remise de ${discountAmount.toLocaleString('fr-FR')} FCFA a été appliquée. Le nouveau total de la commande est de ${order.estimatedTotal.toLocaleString('fr-FR')} FCFA. Vous pouvez consulter la proforma mise à jour dans votre espace.`
          : `La remise de votre commande a été retirée. Le nouveau total est de ${order.estimatedTotal.toLocaleString('fr-FR')} FCFA.`,
        targetRole: 'client',
        userId: order.userId,
        read: false,
        actionUrl: '/#dashboard',
      };
      store.notifications.unshift(clientNotification);
    }

    if (persistence) {
      await persistence.persistOrderFinance({ order, notifications: clientNotification ? [clientNotification] : [], staffLog });
      if (!process.env.VERCEL) saveStoreLocal(store);
    } else {
      saveStoreLocal(store);
    }
    if (clientNotification) scheduleBackgroundTask(sendPushForNotification(clientNotification), `remise sur la commande ${order.reference}`);
    res.json({ success: true });
  }));

  app.patch('/api/orders/:id/delivery-fee', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role !== 'Super-Admin' && user.permissions?.includes('logistics_manage') !== true) {
      res.status(403).json({ error: 'Le droit « Gérer les livraisons » est requis pour confirmer ces frais.' });
      return;
    }
    const order = await loadDiscountOrder(req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    if (order.status === 'Annulée' || order.customer.deliveryMode === 'retrait') {
      res.status(409).json({ error: 'Cette commande ne nécessite pas de frais de livraison.' });
      return;
    }
    if (!order.customer.deliveryFeePending) {
      res.status(409).json({ error: 'Les frais de livraison de cette commande ont déjà été confirmés.' });
      return;
    }
    if ((order.invoices || []).some((invoice) => invoice.type === 'facture')) {
      res.status(409).json({ error: 'Une facture existe déjà. Corrigez le document selon la procédure de facture corrigée.' });
      return;
    }
    const body = req.body || {};
    const deliveryFee = Number(body.deliveryFee);
    if (!Number.isSafeInteger(deliveryFee) || deliveryFee < 0 || deliveryFee > 1_000_000_000) {
      res.status(400).json({ error: 'Saisissez des frais de livraison valides en FCFA.' });
      return;
    }
    if (!isTodayOrFutureLibrevilleDate(body.expectedDeliveryDate)) {
      res.status(400).json({ error: 'Choisissez une date de livraison prévue, aujourd’hui ou ultérieure.' });
      return;
    }

    const oldTotal = Math.max(0, Math.trunc(Number(order.estimatedTotal) || 0));
    const previousFee = Math.max(0, Math.trunc(Number(order.deliveryFee ?? order.customer.deliveryFee) || 0));
    order.deliveryFee = deliveryFee;
    order.customer.deliveryFee = deliveryFee;
    order.customer.deliveryFeePending = undefined;
    order.estimatedTotal = Math.max(0, oldTotal - previousFee + deliveryFee);
    order.expectedDeliveryDate = body.expectedDeliveryDate;
    order.expectedDeliverySlot = 'Créneau à confirmer par le livreur';
    order.deliveryEstimated = `Livraison prévue le ${new Intl.DateTimeFormat('fr-FR', {
      timeZone: 'Africa/Libreville', day: 'numeric', month: 'long', year: 'numeric',
    }).format(new Date(`${body.expectedDeliveryDate}T12:00:00+01:00`))}`;
    order.isPaid = getOrderPaidAmount(order) >= order.estimatedTotal;

    const timestamp = new Date().toISOString();
    const staffLog = appendStaffLog(user, {
      category: 'orders',
      severity: 'info',
      actionLabel: 'Frais de livraison confirmés',
      targetType: 'order',
      targetId: order.id,
      targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: `Livraison ${order.deliveryFee.toLocaleString('fr-FR')} FCFA · prévue le ${body.expectedDeliveryDate}`,
      previousValue: 'Tarif à confirmer',
      newValue: `${order.deliveryFee.toLocaleString('fr-FR')} FCFA · total ${order.estimatedTotal.toLocaleString('fr-FR')} FCFA`,
    });
    let clientNotification: AppNotification | undefined;
    if (order.userId) {
      clientNotification = {
        id: `notif-${randomUUID()}`,
        timestamp,
        type: 'admin_message',
        title: 'Livraison confirmée',
        orderId: order.id,
        orderReference: order.reference,
        message: `Les frais de livraison sont de ${deliveryFee.toLocaleString('fr-FR')} FCFA. Le nouveau total estimé est de ${order.estimatedTotal.toLocaleString('fr-FR')} FCFA. Livraison prévue le ${order.deliveryEstimated?.replace(/^Livraison prévue le /, '')}.`,
        targetRole: 'client',
        userId: order.userId,
        read: false,
        actionUrl: '/#dashboard',
      };
      store.notifications.unshift(clientNotification);
    }

    if (persistence) {
      await persistence.persistOrderFinance({ order, notifications: clientNotification ? [clientNotification] : [], staffLog });
      if (!process.env.VERCEL) saveStoreLocal(store);
    } else {
      saveStoreLocal(store);
    }
    if (clientNotification) scheduleBackgroundTask(sendPushForNotification(clientNotification), `confirmation livraison ${order.reference}`);
    res.json({ success: true });
  }));

  app.patch('/api/orders/:id/finance', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (persistence) {
      const freshOrder = await persistence.loadOrderById(req.params.id);
      if (!freshOrder) {
        res.status(404).json({ error: 'Commande introuvable.' });
        return;
      }
      const existingOrderIndex = store.orders.findIndex((item) => item.id === freshOrder.id);
      if (existingOrderIndex >= 0) store.orders[existingOrderIndex] = freshOrder;
      else store.orders.unshift(freshOrder);
    }

    const idx = store.orders.findIndex(order => order.id === req.params.id || order.reference === req.params.id);
    if (idx === -1) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }

    const order = store.orders[idx];
    const body = req.body || {};
    if (body.remainderClosures !== undefined) {
      if (Object.keys(body).some((key) => key !== 'remainderClosures')) {
        res.status(400).json({ error: 'Enregistrez séparément l’accord de clôture du reliquat et les autres opérations.' });
        return;
      }
      if (user.role === 'client' || !(user.role === 'Super-Admin' || user.permissions?.some((permission) => ['logistics_manage', 'orders_manage'].includes(permission)) === true)) {
        res.status(403).json({ error: 'Le droit de gestion des commandes ou de la logistique est requis pour clôturer un reliquat.' });
        return;
      }
      if (!canAccessDiscountOrder(order, user)) {
        res.status(403).json({ error: 'Cette commande ne fait pas partie des commandes accessibles à votre compte.' });
        return;
      }
      const submittedClosures = body.remainderClosures;
      const currentClosures = order.remainderClosures || [];
      if (!Array.isArray(submittedClosures) || submittedClosures.length > 200 || submittedClosures.length < currentClosures.length) {
        res.status(400).json({ error: 'L’historique de clôture du reliquat est invalide.' });
        return;
      }
      if (order.status === 'Annulée' || order.status === 'Livrée') {
        res.status(409).json({ error: 'Le reliquat ne peut plus être modifié après l’annulation ou la livraison de la commande.' });
        return;
      }
      for (let index = 0; index < currentClosures.length; index += 1) {
        if (JSON.stringify(submittedClosures[index] ?? null) !== JSON.stringify(currentClosures[index] ?? null)) {
          res.status(409).json({ error: 'L’historique des accords téléphoniques ne peut pas être modifié ni supprimé.' });
          return;
        }
      }
      const newClosureInputs = submittedClosures.slice(currentClosures.length);
      if (newClosureInputs.length === 0) {
        res.json(redactOrderFinancialFields(order, user));
        return;
      }
      const closureIds = new Set(currentClosures.map((closure) => closure.id));
      const closureItemIndexes = new Set<number>();
      const addedClosures: NonNullable<Order['remainderClosures']> = [];
      const previousEstimatedTotal = Math.max(0, Math.trunc(Number(order.estimatedTotal) || 0));
      const previousOrderSnapshot = JSON.parse(JSON.stringify(order)) as Order;
      let totalReduction = 0;
      const assignedName = user.contactName || user.facilityName || user.phone || 'Collaborateur Gloryday';
      const now = new Date().toISOString();
      for (const raw of newClosureInputs) {
        const id = typeof raw?.id === 'string' ? raw.id : '';
        const itemIndex = Number(raw?.itemIndex);
        const quantity = Number(raw?.quantity);
        const agreedByName = typeof raw?.agreedByName === 'string' ? raw.agreedByName.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120) : '';
        const note = typeof raw?.note === 'string' ? raw.note.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500) : '';
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) || closureIds.has(id) ||
            !Number.isInteger(itemIndex) || itemIndex < 0 || itemIndex >= order.items.length || closureItemIndexes.has(itemIndex) ||
            !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000 || raw?.contactMethod !== 'telephone' ||
            !agreedByName || note.length < 3) {
          res.status(400).json({ error: 'Indiquez une quantité, le nom du client joint et une note confirmant son accord par téléphone.' });
          return;
        }
        closureIds.add(id);
        closureItemIndexes.add(itemIndex);
        const item = order.items[itemIndex];
        if (item.isQuote || Number(item.price) <= 0) {
          res.status(409).json({ error: `« ${item.productName} » doit d’abord être chiffré avant de clôturer son reliquat.` });
          return;
        }
        const delivered = (order.deliveryFulfillments || []).reduce((sum, fulfillment) => sum + fulfillment.lines
          .filter((line) => line.itemIndex === itemIndex)
          .reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
        const quantityBefore = Math.max(0, Math.trunc(Number(item.quantity) || 0));
        const quantityAfter = quantityBefore - quantity;
        if (quantityAfter < delivered) {
          res.status(409).json({ error: `La quantité conservée pour « ${item.productName} » ne peut pas être inférieure aux unités déjà remises.` });
          return;
        }
        const soldWithoutStock = getOrderSoldWithoutStockReservationQuantity(order, itemIndex);
        const initiallyReserved = item.stockReservedQuantity === undefined
          ? (item.isDeferredStock ? 0 : quantityBefore)
          : Math.max(0, Math.trunc(Number(item.stockReservedQuantity) || 0));
        const laterAllocated = Math.max(0, Math.trunc(Number(item.stockAllocatedQuantity) || 0));
        const deliveredFromReserved = getOrderStockAllocatedDeliveredQuantity(order, itemIndex);
        const reservedForFutureDelivery = Math.max(0, initiallyReserved + laterAllocated - deliveredFromReserved);
        const unallocatedShortage = order.isDemoOrder
          ? Math.max(0, quantityBefore - delivered)
          : Math.max(0, quantityBefore - delivered - reservedForFutureDelivery);
        if (quantity > unallocatedShortage) {
          res.status(409).json({ error: `Seules ${unallocatedShortage} unité(s) de « ${item.productName} » ne sont pas déjà réservées ou réapprovisionnées. Remettez ou réaffectez d’abord les unités couvertes par le stock.` });
          return;
        }

        const billedQuantity = (order.invoices || []).reduce((sum, invoice) => {
          if (invoice.type === 'facture' && !invoice.lineItems?.length) return Number.POSITIVE_INFINITY;
          return sum + (invoice.type === 'facture' ? 1 : -1) * (invoice.lineItems || [])
            .filter((line) => line.itemIndex === itemIndex)
            .reduce((lineSum, line) => lineSum + Math.max(0, Math.trunc(Number(line.quantity) || 0)), 0);
        }, 0);
        if (!Number.isFinite(billedQuantity) || Math.max(0, billedQuantity) > quantityAfter) {
          res.status(409).json({ error: `Une facture couvre déjà plus d’unités de « ${item.productName} » que la quantité conservée. Faites d’abord corriger la facture.` });
          return;
        }

        const lineTotalBefore = Math.max(0, Math.trunc(Number(item.total) || 0));
        const lineTotalAfter = quantityBefore > 0 ? Math.round(lineTotalBefore * quantityAfter / quantityBefore) : 0;
        const scaleLineAmount = (value: number | undefined) => value === undefined || quantityBefore <= 0
          ? value
          : Math.max(0, Math.round(Math.max(0, Number(value) || 0) * quantityAfter / quantityBefore));
        order.items[itemIndex] = {
          ...item,
          quantity: quantityAfter,
          total: lineTotalAfter,
          ...(item.savings !== undefined ? { savings: scaleLineAmount(item.savings) } : {}),
          ...(item.orderDiscountShare !== undefined ? { orderDiscountShare: scaleLineAmount(item.orderDiscountShare) } : {}),
          isDeferredStock: order.isDemoOrder ? false : quantityAfter > soldWithoutStock + initiallyReserved + laterAllocated,
        };
        totalReduction += lineTotalBefore - lineTotalAfter;
        addedClosures.push({
          id,
          itemIndex,
          productName: item.productName,
          variant: item.variant,
          quantity,
          quantityBefore,
          quantityAfter,
          lineTotalBefore,
          lineTotalAfter,
          contactMethod: 'telephone',
          agreedByName,
          note,
          agreedAt: now,
          recordedById: user.id,
          recordedByName: assignedName,
        });
      }

      order.remainderClosures = [...currentClosures, ...addedClosures];
      order.estimatedTotal = Math.max(0, previousEstimatedTotal - totalReduction);
      order.hasQuoteItems = order.items.some((item) => item.isQuote || item.isDeferredStock);
      if (order.orderDiscountType) {
        order.orderDiscountAmount = order.items.reduce((sum, item) => sum + Math.max(0, Math.trunc(Number(item.orderDiscountShare) || 0)), 0);
      }
      if (order.orderDiscountType === 'amount') {
        order.orderDiscountValue = order.orderDiscountAmount;
      }
      const hasAcceptedProducts = order.items.some((item) => item.quantity > 0);
      const fullyDelivered = hasAcceptedProducts && order.items.every((item, itemIndex) => {
        const delivered = (order.deliveryFulfillments || []).reduce((sum, fulfillment) => sum + fulfillment.lines
          .filter((line) => line.itemIndex === itemIndex)
          .reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
        return delivered >= item.quantity;
      });
      if (fullyDelivered) {
        order.status = 'Livrée';
        order.deliveryStage = 'delivered';
      } else if (!hasAcceptedProducts) {
        order.status = 'Annulée';
        order.cancellationReason = 'Commande annulée après accord téléphonique sur l’indisponibilité des articles.';
      }
      if ((order.deliveryFulfillments || []).length > 0) order.isPartialDelivery = !fullyDelivered;
      order.isPaid = getOrderPaidAmount(order) >= getOrderBillingTotal(order);
      for (const closure of addedClosures) {
        appendOrderTimelineEvent(order, {
          type: 'remainder_closed',
          label: 'Commande ajustée après accord téléphonique',
          timestamp: closure.agreedAt,
          description: `${closure.quantity} × ${closure.productName}${closure.variant ? ` (${closure.variant})` : ''} non servi(s) annulé(s) après accord de ${closure.agreedByName}. Quantité conservée : ${closure.quantityAfter} sur ${closure.quantityBefore}. ${closure.note}`.slice(0, 500),
        });
      }
      const closedSummary = addedClosures.map((closure) => `${closure.quantity} × ${closure.productName} annulé(s), ${closure.quantityAfter} conservé(s)`).join(' ; ');
      const totalMessage = `Le montant estimé de la commande passe de ${previousEstimatedTotal.toLocaleString('fr-FR')} à ${order.estimatedTotal.toLocaleString('fr-FR')} FCFA.`;
      const staffLog = appendStaffLog(user, {
        category: 'orders',
        severity: 'warning',
        actionLabel: 'Reliquat clôturé après accord téléphonique',
        targetType: 'order',
        targetId: order.id,
        targetLabel: `${order.reference} · ${order.customer.facilityName}`,
        details: `${closedSummary}. Accord recueilli auprès de ${addedClosures.map((closure) => closure.agreedByName).join(', ')}. ${totalMessage}`,
        previousValue: `${previousEstimatedTotal.toLocaleString('fr-FR')} FCFA`,
        newValue: `${order.estimatedTotal.toLocaleString('fr-FR')} FCFA`,
      });
      let clientNotification: AppNotification | undefined;
      if (order.userId) {
        clientNotification = {
          id: `notif-${randomUUID()}`,
          timestamp: now,
          type: 'admin_message',
          title: 'Commande ajustée selon votre accord',
          orderId: order.id,
          orderReference: order.reference,
          message: `À la suite de votre échange téléphonique avec Gloryday Pharma, votre commande a été ajustée : ${closedSummary}. ${totalMessage}`,
          targetRole: 'client',
          userId: order.userId,
          read: false,
          actionUrl: '/#dashboard',
        };
        store.notifications.unshift(clientNotification);
      }
      try {
        if (persistence) {
          await persistence.persistOrderFinance({ order, notifications: clientNotification ? [clientNotification] : [], staffLog });
          if (!process.env.VERCEL) saveStoreLocal(store);
        } else {
          saveStoreLocal(store);
        }
      } catch (error) {
        if (clientNotification) store.notifications = store.notifications.filter((notification) => notification.id !== clientNotification!.id);
        store.staffLogs = (store.staffLogs || []).filter((entry) => entry.id !== staffLog.id);
        store.orders[idx] = previousOrderSnapshot;
        throw error;
      }
      if (clientNotification) scheduleBackgroundTask(sendPushForNotification(clientNotification), `accord de reliquat ${order.reference}`);
      res.json(redactOrderFinancialFields(order, user));
      return;
    }
    const locallyAllocatedInvoiceNumbers = new Set<string>();
    const allocateDocumentNumber = async (type: 'facture' | 'avoir', issueDate: string): Promise<string> => {
      if (persistence) return persistence.allocateInvoiceNumber(type, issueDate);
      const prefix = type === 'facture' ? 'F' : 'A';
      const shortYear = issueDate.slice(2, 4);
      const matcher = new RegExp(`^${prefix}${shortYear}-([0-9]{3,})$`);
      const used = new Set(locallyAllocatedInvoiceNumbers);
      for (const savedOrder of store.orders) {
        for (const invoice of savedOrder.invoices || []) used.add(invoice.number);
      }
      const maxSequence = Array.from(used).reduce((maximum, number) => Math.max(maximum, Number(matcher.exec(number)?.[1] || 0)), 0);
      let sequence = maxSequence + 1;
      let number = `${prefix}${shortYear}-${String(sequence).padStart(3, '0')}`;
      while (used.has(number)) {
        sequence += 1;
        number = `${prefix}${shortYear}-${String(sequence).padStart(3, '0')}`;
      }
      locallyAllocatedInvoiceNumbers.add(number);
      return number;
    };
    const hasPermission = (permission: StaffPermission) => user.role === 'Super-Admin' || user.permissions?.includes(permission) === true;
    const previousCollectionDueDate = order.collectionDueDate;
    const previousCourier = order.courier;
    const previousDeliveryProof = order.deliveryProof;
    const sameValue = (left: unknown, right: unknown) => JSON.stringify(left ?? null) === JSON.stringify(right ?? null);
    const currentInvoices = order.invoices || [];
    const currentInstallments = order.installments || [];
    const invoices = Array.isArray(body.invoices) ? body.invoices : [];
    const installments = Array.isArray(body.installments) ? body.installments : [];
    const submittedFulfillments = Array.isArray(body.deliveryFulfillments) ? body.deliveryFulfillments : [];
    const currentClientRemainderRequests = order.clientRemainderRequests || [];
    const submittedClientRemainderRequests = Array.isArray(body.clientRemainderRequests) ? body.clientRemainderRequests : [];
    if ((body.invoices !== undefined && (!Array.isArray(body.invoices) || invoices.length > 200)) ||
        (body.installments !== undefined && (!Array.isArray(body.installments) || installments.length > 200)) ||
        (body.deliveryFulfillments !== undefined && (!Array.isArray(body.deliveryFulfillments) || submittedFulfillments.length > 200)) ||
        (body.clientRemainderRequests !== undefined && (!Array.isArray(body.clientRemainderRequests) || submittedClientRemainderRequests.length > 20))) {
      res.status(400).json({ error: 'La liste des documents ou des paiements est invalide.' });
      return;
    }
    if (body.customerOrderNumber !== undefined) {
      if (body.customerOrderNumber !== null && typeof body.customerOrderNumber !== 'string') {
        res.status(400).json({ error: 'Le numéro de commande client est invalide.' });
        return;
      }
      const customerOrderNumber = typeof body.customerOrderNumber === 'string'
        ? body.customerOrderNumber.trim().slice(0, 100) || undefined
        : undefined;
      if (!sameValue(customerOrderNumber, order.customerOrderNumber) && !hasPermission('logistics_manage')) {
        res.status(403).json({ error: 'Vous ne pouvez pas modifier le numéro de commande client.' });
        return;
      }
      order.customerOrderNumber = customerOrderNumber;
    }
    if (body.invoiceCorrection !== undefined) {
      if (Object.keys(body).length !== 1 || (!hasPermission('orders_invoice_correct') && !hasPermission('orders_finance_manage'))) {
        res.status(403).json({ error: 'Vous n’avez pas le droit de corriger une facture émise.' });
        return;
      }
      if (!canAccessDiscountOrder(order, user)) {
        res.status(403).json({ error: 'Cette facture ne fait pas partie des commandes accessibles à votre compte.' });
        return;
      }

      const correction = body.invoiceCorrection;
      const correctionId = typeof correction?.correctionId === 'string' ? correction.correctionId.trim() : '';
      const invoiceId = typeof correction?.invoiceId === 'string' ? correction.invoiceId.trim() : '';
      const reason = typeof correction?.reason === 'string' ? correction.reason.trim().slice(0, 500) : '';
      const replacementIssueDate = typeof correction?.issueDate === 'string' ? correction.issueDate.trim() : '';
      const parsedReplacementIssueDate = new Date(`${replacementIssueDate}T00:00:00.000Z`);
      const validReplacementIssueDate = /^\d{4}-\d{2}-\d{2}$/.test(replacementIssueDate) &&
        Number.isFinite(parsedReplacementIssueDate.getTime()) &&
        parsedReplacementIssueDate.toISOString().slice(0, 10) === replacementIssueDate;
      const correctionCustomerOrderNumber = typeof correction?.customerOrderNumber === 'string'
        ? correction.customerOrderNumber.trim().slice(0, 100) || undefined
        : undefined;
      const rawLines = Array.isArray(correction?.lineItems) ? correction.lineItems : null;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(correctionId) ||
          !invoiceId || !reason || !validReplacementIssueDate ||
          !rawLines || rawLines.length === 0 || rawLines.length > 200) {
        res.status(400).json({ error: 'Indiquez la facture, une date valide, le motif et ses lignes corrigées.' });
        return;
      }
      if (correction.customerOrderNumber !== undefined && typeof correction.customerOrderNumber !== 'string') {
        res.status(400).json({ error: 'Le numéro de bon de commande client est invalide.' });
        return;
      }
      if (correction.applyCss !== undefined && typeof correction.applyCss !== 'boolean') {
        res.status(400).json({ error: 'Le choix d’application de la CSS sur la facture corrigée est invalide.' });
        return;
      }
      if (currentInvoices.some((invoice) => invoice.correctionGroupId === correctionId)) {
        res.json(redactOrderFinancialFields(order, user));
        return;
      }

      const originalInvoice = currentInvoices.find((invoice) => invoice.id === invoiceId);
      if (!originalInvoice || originalInvoice.type !== 'facture') {
        res.status(404).json({ error: 'La facture à corriger est introuvable.' });
        return;
      }
      if (originalInvoice.correctedByInvoiceId) {
        res.status(409).json({ error: 'Cette version a déjà été remplacée. Corrigez la facture la plus récente.' });
        return;
      }
      const originalLines = originalInvoice.lineItems || [];
      if (originalLines.length === 0) {
        res.status(409).json({ error: 'Cette ancienne facture ne contient pas le détail par article nécessaire à une correction.' });
        return;
      }

      const submittedIndexes = rawLines.map((line: any) => Number(line?.itemIndex));
      if (submittedIndexes.some((itemIndex: number) => !Number.isSafeInteger(itemIndex) || itemIndex < 0) ||
          new Set(submittedIndexes).size !== submittedIndexes.length) {
        res.status(400).json({ error: 'Les références des lignes de facture sont invalides ou en double.' });
        return;
      }
      const submittedExistingLineKeys = rawLines
        .filter((line: any) => originalLines.some((saved) => saved.itemIndex === Number(line?.itemIndex)))
        .map((line: any) => `${Number(line?.itemIndex)}:${Number(line?.quantity)}`)
        .sort();
      const originalLineKeys = new Set(originalLines.map((line) => `${line.itemIndex}:${line.quantity}`));
      if (submittedExistingLineKeys.some((key: string) => !originalLineKeys.has(key)) ||
          rawLines.some((line: any) => !originalLines.some((saved) => saved.itemIndex === Number(line?.itemIndex)) && line?.isAddedToInvoice !== true)) {
        res.status(400).json({ error: 'La correction peut retirer une ligne, changer la désignation, le conditionnement et les prix, ou ajouter une ligne; les quantités livrées restent inchangées.' });
        return;
      }

      const correctedLines: InvoiceLineItem[] = [];
      for (const raw of rawLines) {
        const itemIndex = Number(raw.itemIndex);
        const quantity = Number(raw.quantity);
        const previousLine = originalLines.find((line) => line.itemIndex === itemIndex && line.quantity === quantity);
        const productId = typeof raw.productId === 'string' ? raw.productId.trim().slice(0, 120) : '';
        const product = store.products.find((candidate) => candidate.id === productId);
        const sameOriginalProduct = previousLine && productId === previousLine.productId;
        const isAddedToInvoice = !previousLine && raw.isAddedToInvoice === true;
        const productName = product?.name || (sameOriginalProduct ? previousLine.productName : '');
        const variant = typeof raw.variant === 'string' ? raw.variant.trim().slice(0, 120) : '';
        const currentVariant = product?.variants.find((candidate) => candidate.label === variant);
        const unchangedLegacyVariant = sameOriginalProduct && variant === previousLine.variant;
        const unitPrice = Number(raw.unitPrice);
        const lineTotal = Number(raw.lineTotal);
        const savings = raw.savings === undefined ? 0 : Number(raw.savings);
        if ((!previousLine && !isAddedToInvoice) || !productName || !variant || (!currentVariant && !unchangedLegacyVariant) ||
            !Number.isSafeInteger(quantity) || quantity <= 0 ||
            !Number.isSafeInteger(unitPrice) || unitPrice < 0 || unitPrice > 1_000_000_000 ||
            !Number.isSafeInteger(lineTotal) || lineTotal < 0 || lineTotal > 1_000_000_000 ||
            !Number.isSafeInteger(savings) || savings < 0 || savings > unitPrice * quantity || lineTotal !== unitPrice * quantity - savings) {
          res.status(400).json({ error: 'Une ligne corrigée contient un produit, un conditionnement ou un montant invalide.' });
          return;
        }
        correctedLines.push({
          itemIndex,
          productId: product?.id || previousLine?.productId || '',
          productReference: product?.reference || (sameOriginalProduct ? previousLine?.productReference : undefined),
          productName,
          variant,
          quantity,
          unitPrice,
          lineTotal,
          ...(savings > 0 ? { savings } : {}),
          ...(Number.isFinite(Number(raw.discountPercent)) && Number(raw.discountPercent) > 0
            ? { discountPercent: Math.min(100, Math.max(0, Number(raw.discountPercent))) }
            : {}),
          ...((isAddedToInvoice || previousLine?.isAddedToInvoice) ? { isAddedToInvoice: true } : {}),
          isQuote: false,
        });
      }

      const correctedBaseAmount = correctedLines.reduce((sum, line) => sum + line.lineTotal, 0);
      const correctionCssApplied = correction.applyCss === undefined
        ? (originalInvoice.cssRate === undefined || Number(originalInvoice.cssRate) > 0)
        : correction.applyCss;
      const correctionTaxes = calculateInvoiceTaxAmounts(correctedBaseAmount, correctionCssApplied);
      if (!Number.isSafeInteger(correctionTaxes.totalTTC) || correctionTaxes.totalTTC <= 0 || correctionTaxes.totalTTC > 1_000_000_000) {
        res.status(400).json({ error: 'Le total corrigé doit être supérieur à 0 FCFA et rester dans la limite autorisée.' });
        return;
      }

      if (currentInvoices.length + 2 > 200) {
        res.status(409).json({ error: 'La limite de documents de cette commande est atteinte.' });
        return;
      }
      const now = new Date();
      const timestamp = now.toISOString();
      const creditIssueDate = timestamp.slice(0, 10);
      const creditNumber = await allocateDocumentNumber('avoir', creditIssueDate);
      const replacementNumber = await allocateDocumentNumber('facture', replacementIssueDate);
      const correctionGroupId = correctionId;
      const creditId = `DOC-${randomUUID()}`;
      const replacementId = `DOC-${randomUUID()}`;
      const previousOrder = JSON.parse(JSON.stringify(order)) as Order;
      const previousNotifications = [...store.notifications];
      const previousStaffLogs = [...(store.staffLogs || [])];
      const paidBeforeCorrection = getOrderPaidAmount(order);
      const oldInvoice = { ...originalInvoice };
      const credit: InvoiceRecord = {
        ...oldInvoice,
        id: creditId,
        type: 'avoir',
        number: creditNumber,
        issueDate: creditIssueDate,
        reason: `Annulation de ${oldInvoice.number} : ${reason}`,
        correctionGroupId,
        correctionOfInvoiceId: oldInvoice.id,
        correctionReason: reason,
      };
      const replacement: InvoiceRecord = {
        id: replacementId,
        orderId: order.id,
        orderReference: order.reference,
        type: 'facture',
        number: replacementNumber,
        issueDate: replacementIssueDate,
        clientFacilityName: oldInvoice.clientFacilityName || order.customer.invoiceName || order.customer.facilityName,
        customerOrderNumber: correctionCustomerOrderNumber || oldInvoice.customerOrderNumber || order.customerOrderNumber,
        tvaRate: correctionTaxes.tvaRate,
        tvaAmount: correctionTaxes.tvaAmount,
        cssRate: correctionTaxes.cssRate,
        cssAmount: correctionTaxes.cssAmount,
        totalHT: correctionTaxes.totalHT,
        totalTTC: correctionTaxes.totalTTC,
        lineItems: correctedLines,
        deliveryFee: 0,
        includeStamp: oldInvoice.includeStamp === true,
        reason: `Facture corrigée après ${oldInvoice.number} : ${reason}`,
        correctionGroupId,
        correctionOfInvoiceId: oldInvoice.id,
        correctionReason: reason,
      };
      const correctionTimestamp = timestamp;
      order.invoices = currentInvoices.map((invoice) => invoice.id === oldInvoice.id
        ? { ...invoice, correctedByInvoiceId: replacement.id, correctedAt: correctionTimestamp, correctionReason: reason }
        : invoice).concat(credit, replacement);
      if (!order.installments?.length && order.isPaid && (!Number.isFinite(Number(order.amountPaid)) || Number(order.amountPaid) <= 0)) {
        order.amountPaid = paidBeforeCorrection;
      }
      order.isPaid = paidBeforeCorrection >= getOrderBillingTotal(order);
      if (order.isPaid) order.collectionDueDate = undefined;

      const clientNotification: AppNotification = {
        id: `notification-${randomUUID()}`,
        timestamp,
        type: 'admin_message',
        message: `La facture ${oldInvoice.number} a été corrigée. L’avoir ${credit.number} et la nouvelle facture ${replacement.number} sont disponibles dans votre espace client.`,
        targetRole: 'client',
        userId: order.userId,
        read: false,
        actionUrl: '/#dashboard',
      };
      store.notifications.unshift(clientNotification);
      const staffLog = appendStaffLog(user, {
        category: 'finance',
        severity: 'warning',
        actionLabel: 'Facture corrigée par avoir et réémission',
        targetType: 'order',
        targetId: order.id,
        targetLabel: `${order.reference} · ${order.customer.facilityName}`,
        details: `${oldInvoice.number} annulée par ${credit.number}; ${replacement.number} émise. Motif : ${reason}. Livraison et stock inchangés.`,
        previousValue: `${oldInvoice.totalTTC.toLocaleString('fr-FR')} FCFA TTC`,
        newValue: `${replacement.totalTTC.toLocaleString('fr-FR')} FCFA TTC`,
      });
      try {
        if (persistence) {
          const savedOrder = await persistence.persistOrderFinance({ order, notifications: [clientNotification], staffLog });
          order.invoices = savedOrder.invoices;
          if (!process.env.VERCEL) saveStoreLocal(store);
        } else {
          saveStoreLocal(store);
        }
      } catch (error) {
        store.orders[idx] = previousOrder;
        store.notifications = previousNotifications;
        store.staffLogs = previousStaffLogs;
        throw error;
      }
      scheduleBackgroundTask(sendPushForNotification(clientNotification), `correction de facture ${order.reference}`);
      res.json(redactOrderFinancialFields(order, user));
      return;
    }
    const remainderResponseUpdates: ClientRemainderRequest[] = [];
    if (body.clientRemainderRequests !== undefined) {
      if (user.role === 'client' || !(hasPermission('logistics_manage') || hasPermission('orders_manage')) || submittedClientRemainderRequests.length !== currentClientRemainderRequests.length) {
        res.status(403).json({ error: 'Vous ne pouvez pas traiter les demandes de reliquat de cette commande.' });
        return;
      }
      const normalizedRequests: ClientRemainderRequest[] = [];
      for (const savedRequest of currentClientRemainderRequests) {
        const rawRequest = submittedClientRemainderRequests.find((candidate: any) => candidate?.id === savedRequest.id);
        if (!rawRequest || rawRequest.choice !== savedRequest.choice || rawRequest.requestedAt !== savedRequest.requestedAt || rawRequest.requestedByName !== savedRequest.requestedByName || (rawRequest.note || undefined) !== (savedRequest.note || undefined)) {
          res.status(400).json({ error: 'L’historique des choix du client ne peut pas être remplacé ou supprimé.' });
          return;
        }
        if (savedRequest.status === 'pending' && rawRequest.status === 'reviewed') {
          res.status(409).json({ error: 'Traitez la demande avec une décision explicite : accepter ou refuser, depuis la fiche de reliquat.' });
          return;
        } else if (rawRequest.status === savedRequest.status) {
          normalizedRequests.push(savedRequest);
        } else {
          res.status(400).json({ error: 'Le statut de traitement de la demande client est invalide.' });
          return;
        }
      }
      order.clientRemainderRequests = normalizedRequests;
    }

    const invoiceIds = new Set<string>();
    const newInvoices: InvoiceRecord[] = [];
    for (const raw of invoices) {
      if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id.trim() || invoiceIds.has(raw.id)) {
        res.status(400).json({ error: 'Un identifiant de facture ou d’avoir est invalide ou en double.' });
        return;
      }
      invoiceIds.add(raw.id);
      if (currentInvoices.some(invoice => invoice.id === raw.id)) continue;

      const type = raw.type === 'facture' || raw.type === 'avoir' ? raw.type : null;
      const issueDate = typeof raw.issueDate === 'string' ? raw.issueDate : '';
      const customerOrderNumber = raw.customerOrderNumber === undefined
        ? order.customerOrderNumber
        : typeof raw.customerOrderNumber === 'string'
          ? raw.customerOrderNumber.trim().slice(0, 100) || undefined
          : null;
      const requestedTvaRate = Number(raw.tvaRate);
      const requestedCssRate = raw.cssRate === undefined ? INVOICE_CSS_RATE : Number(raw.cssRate);
      const reason = typeof raw.reason === 'string' ? raw.reason.trim().slice(0, 500) : undefined;
      if (raw.includeStamp !== undefined && typeof raw.includeStamp !== 'boolean') {
        res.status(400).json({ error: 'Le choix du cachet sur le document est invalide.' });
        return;
      }
      if (!type ||
          !/^\d{4}-\d{2}-\d{2}$/.test(issueDate) || !Number.isFinite(Date.parse(issueDate)) ||
          customerOrderNumber === null ||
          !Number.isFinite(requestedTvaRate) || requestedTvaRate !== INVOICE_TVA_RATE ||
          !Number.isFinite(requestedCssRate) || ![0, INVOICE_CSS_RATE].includes(requestedCssRate) ||
          (type === 'avoir' && !reason)) {
        res.status(400).json({ error: 'Les informations de la facture ou de l’avoir sont invalides.' });
        return;
      }
      const deliveryTracked = (order.deliveryFulfillments || []).length > 0;
      const lineItems = type === 'facture' ? getInvoiceReadyLineItems(order) : [];
      const lineItemsTotal = lineItems.reduce((sum, item) => sum + item.lineTotal, 0);
      if (type === 'facture' && !deliveryTracked && currentInvoices.some((invoice) => invoice.type === 'facture')) {
        res.status(409).json({ error: 'Une facture existe déjà pour cette commande. Évitez de la facturer une seconde fois ; utilisez un avoir si une correction est nécessaire.' });
        return;
      }
      if (type === 'facture' && deliveryTracked && currentInvoices.some((invoice) => invoice.type === 'facture' && !invoice.lineItems?.length)) {
        res.status(409).json({ error: 'Une ancienne facture sans détail par article existe déjà. Cette commande doit être vérifiée avant toute nouvelle facture partielle.' });
        return;
      }
      const baseAmount = type === 'avoir' ? getOrderBillingTotal(order) : lineItemsTotal;
      if (type === 'facture' && baseAmount <= 0) {
        res.status(409).json({ error: 'Aucun article commandé non facturé ne peut être ajouté à cette facture.' });
        return;
      }
      const invoiceTaxes = type === 'facture'
        ? calculateInvoiceTaxAmounts(baseAmount, requestedCssRate > 0)
        : { totalHT: baseAmount, tvaRate: 0, tvaAmount: 0, cssRate: 0, cssAmount: 0, totalTTC: baseAmount };
      const number = await allocateDocumentNumber(type, issueDate);
      newInvoices.push({
        id: raw.id.slice(0, 120),
        orderId: order.id,
        orderReference: order.reference,
        type,
        number,
        issueDate,
        clientFacilityName: order.customer.facilityName,
        customerOrderNumber: customerOrderNumber || undefined,
        tvaRate: invoiceTaxes.tvaRate,
        tvaAmount: invoiceTaxes.tvaAmount,
        cssRate: invoiceTaxes.cssRate,
        cssAmount: invoiceTaxes.cssAmount,
        totalHT: invoiceTaxes.totalHT,
        totalTTC: invoiceTaxes.totalTTC,
        lineItems: type === 'facture' ? lineItems : undefined,
        deliveryFee: 0,
        includeStamp: raw.includeStamp === true,
        reason: type === 'avoir' ? reason : undefined,
      });
    }
    if (newInvoices.length > 0 && !hasPermission('orders_finance_manage')) {
      res.status(403).json({ error: 'Vous ne pouvez pas créer ou modifier les documents de facturation.' });
      return;
    }

    const installmentIds = new Set<string>();
    const usedPaymentReferences = new Set(
      store.orders.flatMap((candidate) => [
        candidate.mobilePayment?.transactionReference,
        ...(candidate.installments || []).map((installment) => installment.transactionReference),
      ]).filter((reference): reference is string => Boolean(reference?.trim()))
        .map((reference) => reference.trim().toLocaleLowerCase('fr')),
    );
    const newInstallments: PaymentInstallment[] = [];
    for (const raw of installments) {
      if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !raw.id.trim() || installmentIds.has(raw.id)) {
        res.status(400).json({ error: 'Un identifiant de paiement est invalide ou en double.' });
        return;
      }
      installmentIds.add(raw.id);
      if (currentInstallments.some(installment => installment.id === raw.id)) continue;

      const amount = Number(raw.amount);
      const paymentMethod = ['especes', 'airtel_money', 'moov_money', 'virement', 'cheque'].includes(raw.paymentMethod)
        ? raw.paymentMethod as PaymentInstallment['paymentMethod']
        : null;
      const type = raw.type === 'acompte' || raw.type === 'solde' ? raw.type : null;
      const transactionReference = typeof raw.transactionReference === 'string' ? raw.transactionReference.trim().slice(0, 120) : '';
      if (!type || !paymentMethod || !Number.isSafeInteger(amount) || amount <= 0 || raw.status !== 'valide') {
        res.status(400).json({ error: 'Les informations du versement sont invalides.' });
        return;
      }
      if (paymentMethod !== 'especes' && !transactionReference) {
        res.status(400).json({ error: 'Pour ce mode de paiement, indiquez la référence ou le numéro du reçu.' });
        return;
      }
      if (raw.verificationConfirmed !== true) {
        res.status(400).json({ error: 'Confirmez que les fonds ont bien été reçus.' });
        return;
      }
      if (transactionReference) {
        const normalizedReference = transactionReference.toLocaleLowerCase('fr');
        if (usedPaymentReferences.has(normalizedReference)) {
          res.status(409).json({ error: 'Cette référence ou ce numéro de reçu est déjà associé à un paiement.' });
          return;
        }
        usedPaymentReferences.add(normalizedReference);
      }
      const verifiedAt = new Date().toISOString();
      newInstallments.push({
        id: raw.id.slice(0, 120),
        type,
        amount,
        paymentMethod,
        transactionReference,
        status: 'valide',
        paidAt: verifiedAt,
        verificationConfirmedAt: verifiedAt,
        validatedBy: user.contactName || user.facilityName || user.phone || user.role,
      });
    }
    if (newInstallments.length > 0 && !hasPermission('payments_manage') && !hasPermission('receivables_payments_manage')) {
      res.status(403).json({ error: 'Vous ne pouvez pas enregistrer un paiement sur cette commande.' });
      return;
    }

    if (newInstallments.length > 0) {
      const totalPaid = getOrderPaidAmount(order) + newInstallments
        .reduce((sum, installment) => sum + (installment.status === 'valide' ? installment.amount : 0), 0);
      const payableTotal = getOrderBillingTotal({ ...order, invoices: [...currentInvoices, ...newInvoices] });
      if (totalPaid > payableTotal) {
        res.status(409).json({ error: 'Le montant des versements dépasse le total de la commande.' });
        return;
      }
      order.installments = [...currentInstallments, ...newInstallments];
      order.amountPaid = totalPaid;
      order.isPaid = totalPaid >= payableTotal;
      if (order.isPaid) order.collectionDueDate = undefined;
    }

    if (body.collectionDueDate !== undefined) {
      const rawDueDate = body.collectionDueDate === null ? '' : String(body.collectionDueDate).trim();
      if (rawDueDate !== (order.collectionDueDate || '') && !hasPermission('receivables_reminders_manage')) {
        res.status(403).json({ error: 'Vous ne pouvez pas modifier l’échéance de recouvrement.' });
        return;
      }
      const parsedDueDate = rawDueDate ? new Date(`${rawDueDate}T00:00:00.000Z`) : null;
      const invalidDueDate = rawDueDate && (
        !/^\d{4}-\d{2}-\d{2}$/.test(rawDueDate)
        || !parsedDueDate
        || !Number.isFinite(parsedDueDate.getTime())
        || parsedDueDate.toISOString().slice(0, 10) !== rawDueDate
      );
      if (invalidDueDate) {
        res.status(400).json({ error: 'La date de recouvrement doit être une date valide au format AAAA-MM-JJ.' });
        return;
      }
      order.collectionDueDate = rawDueDate || undefined;
    }

    if (newInvoices.length > 0) {
      order.invoices = [...currentInvoices, ...newInvoices];
      order.isPaid = getOrderPaidAmount(order) >= getOrderBillingTotal(order);
    }

    if (body.courier !== undefined) {
      const requestedCourier = body.courier === null ? undefined : body.courier;
      if (!sameValue(requestedCourier, order.courier) && !hasPermission('logistics_manage')) {
        res.status(403).json({ error: 'Vous ne pouvez pas modifier l’affectation du coursier.' });
        return;
      }
      if (body.courier === null) {
        order.courier = undefined;
      } else if (typeof body.courier === 'object' && typeof body.courier.name === 'string' && body.courier.name.trim() &&
          typeof body.courier.phone === 'string' && body.courier.phone.trim()) {
        order.courier = upsertCourierDirectory(store, {
          courierId: typeof body.courier.courierId === 'string' ? body.courier.courierId.trim().slice(0, 120) : undefined,
          name: body.courier.name.trim().slice(0, 120),
          phone: body.courier.phone.trim().slice(0, 40),
          vehicle: typeof body.courier.vehicle === 'string' ? body.courier.vehicle.trim().slice(0, 80) : '',
          matricule: typeof body.courier.matricule === 'string' ? body.courier.matricule.trim().slice(0, 80) : '',
          currentZone: '',
        });
      } else {
        res.status(400).json({ error: 'Les informations du coursier sont invalides.' });
        return;
      }
    }
    if (order.courier && !sameValue(previousCourier, order.courier)) {
      appendOrderTimelineEvent(order, {
        type: 'courier_assigned',
        label: 'Livreur affecté',
        timestamp: new Date().toISOString(),
        description: order.courier.name,
      });
    }

    if (body.deliveryProof !== undefined) {
      if (!sameValue(body.deliveryProof, order.deliveryProof) && !hasPermission('logistics_manage')) {
        res.status(403).json({ error: 'Vous ne pouvez pas modifier la preuve de livraison.' });
        return;
      }
      if (body.deliveryProof === null) {
        order.deliveryProof = undefined;
      } else if (typeof body.deliveryProof === 'object' && typeof body.deliveryProof.receivedBy === 'string' && body.deliveryProof.receivedBy.trim()) {
        const timestamp = typeof body.deliveryProof.timestamp === 'string' ? body.deliveryProof.timestamp : '';
        if (!Number.isFinite(Date.parse(timestamp))) {
          res.status(400).json({ error: 'La date de preuve de livraison est invalide.' });
          return;
        }
        order.deliveryProof = {
          receivedBy: body.deliveryProof.receivedBy.trim().slice(0, 120),
          receiptReference: typeof body.deliveryProof.receiptReference === 'string' ? body.deliveryProof.receiptReference.trim().slice(0, 120) || undefined : undefined,
          signatureUrl: typeof body.deliveryProof.signatureUrl === 'string' ? body.deliveryProof.signatureUrl.trim().slice(0, 1000) || undefined : undefined,
          photoUrl: typeof body.deliveryProof.photoUrl === 'string' ? body.deliveryProof.photoUrl.trim().slice(0, 2000) || undefined : undefined,
          timestamp,
        };
      } else {
        res.status(400).json({ error: 'Les informations de preuve de livraison sont invalides.' });
        return;
      }
    }
    if (order.deliveryProof && !sameValue(previousDeliveryProof, order.deliveryProof)) {
      appendOrderTimelineEvent(order, {
        id: `proof-${order.deliveryProof.timestamp}`,
        type: 'delivery_stage',
        label: 'Preuve de réception enregistrée',
        timestamp: order.deliveryProof.timestamp,
        description: `Réceptionnaire : ${order.deliveryProof.receivedBy}${order.deliveryProof.receiptReference ? ` · Bon ${order.deliveryProof.receiptReference}` : ''}`,
      });
    }

    if (body.isPartialDelivery !== undefined) {
      if (body.isPartialDelivery !== order.isPartialDelivery && !hasPermission('logistics_manage')) {
        res.status(403).json({ error: 'Vous ne pouvez pas modifier le statut de livraison partielle.' });
        return;
      }
      if (typeof body.isPartialDelivery !== 'boolean') {
        res.status(400).json({ error: 'Le statut de livraison partielle est invalide.' });
        return;
      }
      order.isPartialDelivery = body.isPartialDelivery;
    }
    if (body.partialDeliveryNotes !== undefined) {
      const requestedNotes = typeof body.partialDeliveryNotes === 'string' ? body.partialDeliveryNotes.trim().slice(0, 2000) || undefined : body.partialDeliveryNotes;
      if (!sameValue(requestedNotes, order.partialDeliveryNotes) && !hasPermission('logistics_manage')) {
        res.status(403).json({ error: 'Vous ne pouvez pas modifier les reliquats de livraison.' });
        return;
      }
      if (typeof body.partialDeliveryNotes !== 'string') {
        res.status(400).json({ error: 'Le détail de livraison partielle est invalide.' });
        return;
      }
      order.partialDeliveryNotes = body.partialDeliveryNotes.trim().slice(0, 2000) || undefined;
    }

    let newFulfillments: NonNullable<Order['deliveryFulfillments']> = [];
    if (body.deliveryFulfillments !== undefined) {
      const existingFulfillments = order.deliveryFulfillments || [];
      const existingById = new Map(existingFulfillments.map((fulfillment) => [fulfillment.id, fulfillment]));
      const submittedIds = new Set<string>();
      if (submittedFulfillments.length < existingFulfillments.length) {
        res.status(409).json({ error: 'L’historique des livraisons ne peut pas être supprimé.' });
        return;
      }
      for (const raw of submittedFulfillments) {
        if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || submittedIds.has(raw.id)) {
          res.status(400).json({ error: 'Une opération de livraison est invalide ou en double.' });
          return;
        }
        submittedIds.add(raw.id);
        const existing = existingById.get(raw.id);
        if (existing) {
          const sameLines = Array.isArray(raw.lines) && sameValue(
            raw.lines.map((line: any) => ({ itemIndex: Number(line.itemIndex), quantity: Number(line.quantity), soldWithoutStockReservation: line.soldWithoutStockReservation === true })).sort((a: any, b: any) => a.itemIndex - b.itemIndex),
            [...existing.lines].map((line) => ({ itemIndex: line.itemIndex, quantity: line.quantity, soldWithoutStockReservation: line.soldWithoutStockReservation === true })).sort((a, b) => a.itemIndex - b.itemIndex),
          );
          const sameNotes = (typeof raw.notes === 'string' ? raw.notes.trim() || undefined : undefined) === existing.notes;
          if (!sameLines || !sameNotes) {
            res.status(409).json({ error: 'Une livraison déjà enregistrée ne peut pas être modifiée.' });
            return;
          }
          continue;
        }
        if (!hasPermission('logistics_manage')) {
          res.status(403).json({ error: 'Vous ne pouvez pas enregistrer les quantités livrées.' });
          return;
        }
        if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw.id)) {
          res.status(400).json({ error: 'L’identifiant de l’enregistrement de livraison est invalide.' });
          return;
        }
        const requestedLines = Array.isArray(raw.lines) ? raw.lines : null;
        const notes = typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 2000) : '';
        if (!requestedLines || requestedLines.length > order.items.length || (requestedLines.length === 0 && !notes)) {
          res.status(400).json({ error: 'Indiquez au moins une quantité remise ou une note expliquant le reliquat.' });
          return;
        }
        const lineIndexes = new Set<number>();
        const validatedLines: NonNullable<Order['deliveryFulfillments']>[number]['lines'] = [];
        for (const line of requestedLines) {
          const itemIndex = Number(line?.itemIndex);
          const quantity = Number(line?.quantity);
          if (!Number.isInteger(itemIndex) || itemIndex < 0 || itemIndex >= order.items.length || lineIndexes.has(itemIndex) ||
              !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10000) {
            res.status(400).json({ error: 'Une quantité remise est invalide ou répétée.' });
            return;
          }
          const orderItem = order.items[itemIndex];
          const soldWithoutStockReservation = line?.soldWithoutStockReservation === true;
          if (orderItem.isQuote || Number(orderItem.price) <= 0) {
            res.status(409).json({ error: `« ${orderItem.productName} » doit d’abord être chiffré avant l’enregistrement de sa remise.` });
            return;
          }
          if ((!orderItem.isDeferredStock && soldWithoutStockReservation) ||
              (orderItem.isDeferredStock && !soldWithoutStockReservation && quantity > getOrderAllocatedStockRemaining(order, itemIndex))) {
            res.status(409).json({ error: orderItem.isDeferredStock
              ? `« ${orderItem.productName} » n’a pas encore assez d’unités réapprovisionnées et affectées à cette commande. La différence reste en reliquat.`
              : `« ${orderItem.productName} » dispose d’une réservation de stock et ne peut pas être déclaré vendu à stock zéro.` });
            return;
          }
          const alreadyDelivered = existingFulfillments.reduce((sum, fulfillment) => sum + fulfillment.lines
            .filter((savedLine) => savedLine.itemIndex === itemIndex)
            .reduce((lineSum, savedLine) => lineSum + savedLine.quantity, 0), 0)
            + newFulfillments.reduce((sum, fulfillment) => sum + fulfillment.lines
              .filter((savedLine) => savedLine.itemIndex === itemIndex)
              .reduce((lineSum, savedLine) => lineSum + savedLine.quantity, 0), 0);
          if (alreadyDelivered + quantity > orderItem.quantity) {
            res.status(409).json({ error: `La quantité livrée pour « ${orderItem.productName} » dépasserait la quantité commandée.` });
            return;
          }
          lineIndexes.add(itemIndex);
          validatedLines.push({ itemIndex, quantity, ...(soldWithoutStockReservation ? { soldWithoutStockReservation: true } : {}) });
        }
        newFulfillments.push({
          id: raw.id,
          fulfilledAt: new Date().toISOString(),
          lines: validatedLines,
          notes: notes || undefined,
          recordedById: user.id,
          recordedByName: user.contactName || user.facilityName || 'Collaborateur Gloryday',
        });
      }
      if (submittedIds.size !== existingFulfillments.length + newFulfillments.length) {
        res.status(409).json({ error: 'L’historique transmis ne correspond pas à celui de la commande.' });
        return;
      }
      if (newFulfillments.length > 0) {
        order.deliveryFulfillments = [...existingFulfillments, ...newFulfillments];
        const fullyResolved = order.items.every((item, itemIndex) => {
          const delivered = order.deliveryFulfillments!.reduce((sum, fulfillment) => sum + fulfillment.lines
            .filter((line) => line.itemIndex === itemIndex)
            .reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
          return delivered >= item.quantity;
        });
        order.isPartialDelivery = !fullyResolved;
        order.partialDeliveryNotes = newFulfillments[newFulfillments.length - 1]?.notes;
        for (const fulfillment of newFulfillments) {
          const handedOverLines = fulfillment.lines.map((line) => `${line.quantity} × ${order.items[line.itemIndex]?.productName || 'article'}`);
          appendOrderTimelineEvent(order, {
            id: `fulfillment-${fulfillment.id}`,
            type: 'delivery_fulfillment',
            label: fullyResolved ? 'Livraison terminée · toutes les quantités remises' : 'Remise partielle enregistrée',
            timestamp: fulfillment.fulfilledAt,
            ...(handedOverLines.length ? { description: handedOverLines.join(' · ').slice(0, 400) } : {}),
          });
        }
        if (order.status !== 'Annulée') {
          order.status = fullyResolved ? 'Livrée' : 'En préparation';
          order.deliveryStage = fullyResolved ? 'delivered' : 'preparation';
        }
      }
    }

    const unreservedStockSales = newFulfillments.flatMap((fulfillment) => fulfillment.lines
      .filter((line) => line.soldWithoutStockReservation)
      .map((line) => `${line.quantity} × ${order.items[line.itemIndex]?.productName || 'article'}`));
    const financeLog = appendStaffLog(user, {
      category: 'orders',
      severity: 'info',
      actionLabel: 'Mise à jour financière et logistique',
      targetType: 'order',
      targetId: order.id,
      targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: `${newInvoices.length} document(s) créé(s), ${newInstallments.length} versement(s) ajouté(s), ${remainderResponseUpdates.length} demande(s) client traitée(s) pour ${order.reference}.${unreservedStockSales.length ? ` Ventes sans sortie de stock : ${unreservedStockSales.join(', ')}.` : ''}`,
    });
    let clientFinanceNotification: AppNotification | undefined;
    let hasOutstandingDeliveryItems = false;
    const dueDateChanged = previousCollectionDueDate !== order.collectionDueDate;
    if (order.userId && (newInstallments.length > 0 || newInvoices.length > 0 || dueDateChanged || newFulfillments.length > 0 || remainderResponseUpdates.length > 0)) {
      const paidAmount = getOrderPaidAmount(order);
      const remainingBalance = getOrderRemainingBalance(order);
      const paymentLines = newInstallments.map((installment) =>
        installment.amount.toLocaleString('fr-FR') + ' FCFA re\u00e7us (' + (installment.type === 'acompte' ? 'acompte' : 'solde') + ').'
      );
      if (newFulfillments.length > 0) {
        const latest = newFulfillments[newFulfillments.length - 1];
        const handedOver = latest.lines.map((line) => `${line.quantity} × ${order.items[line.itemIndex]?.productName || 'article'}`).join(', ');
        const remaining = order.items.flatMap((item, itemIndex) => {
          const delivered = (order.deliveryFulfillments || []).reduce((sum, fulfillment) => sum + fulfillment.lines
            .filter((line) => line.itemIndex === itemIndex)
            .reduce((lineSum, line) => lineSum + line.quantity, 0), 0);
          const quantity = Math.max(0, item.quantity - delivered);
          return quantity > 0 ? [`${quantity} × ${item.productName}`] : [];
        });
        hasOutstandingDeliveryItems = remaining.length > 0;
        paymentLines.push(handedOver ? `Livraison enregistrée : ${handedOver}.` : 'Un reliquat a été enregistré ; aucun article n’a été déclaré remis.');
        paymentLines.push(remaining.length ? `Articles restant à fournir : ${remaining.join(', ')}.` : 'Toutes les quantités commandées ont été remises.');
        if (latest.notes) paymentLines.push(`Note : ${latest.notes}`);
      }
      if (newInvoices.length > 0) {
        paymentLines.push('Document(s) ' + newInvoices.map((invoice) => invoice.number).join(', ') + ' \u00e9mis.');
      }
      for (const response of remainderResponseUpdates) {
        paymentLines.push(`Réponse de ${response.reviewedByName || 'l’équipe Gloryday'} concernant les articles manquants : ${response.responseNote}`);
      }
      if (dueDateChanged) {
        paymentLines.push(order.collectionDueDate
          ? '\u00c9ch\u00e9ance fix\u00e9e au ' + order.collectionDueDate.split('-').reverse().join('/') + '.'
          : 'L\u2019\u00e9ch\u00e9ance de paiement a \u00e9t\u00e9 retir\u00e9e.');
      }
      paymentLines.push(remainingBalance > 0
        ? 'Total re\u00e7u : ' + paidAmount.toLocaleString('fr-FR') + ' FCFA. Reste \u00e0 payer : ' + remainingBalance.toLocaleString('fr-FR') + ' FCFA.'
        : 'Commande sold\u00e9e le ' + new Date().toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville' }) + '.');
      clientFinanceNotification = {
        id: 'notif-' + randomUUID(),
        timestamp: new Date().toISOString(),
        type: remainderResponseUpdates.length > 0 && newFulfillments.length === 0 ? 'admin_message' : newFulfillments.length > 0 ? 'status_changed' : 'payment_updated',
        title: remainderResponseUpdates.length > 0
          ? 'Réponse de Gloryday sur votre commande'
          : newFulfillments.length > 0
          ? hasOutstandingDeliveryItems ? 'Produits manquants dans votre commande' : 'Livraison mise \u00e0 jour'
          : remainingBalance <= 0 ? 'Commande sold\u00e9e' : dueDateChanged && newInstallments.length === 0 ? '\u00c9ch\u00e9ance mise \u00e0 jour' : 'Paiement mis \u00e0 jour',
        orderId: order.id,
        orderReference: order.reference,
        message: paymentLines.join(' '),
        targetRole: 'client',
        userId: order.userId,
        read: false,
        actionUrl: '/#dashboard',
      };
      store.notifications.unshift(clientFinanceNotification);
    }
    if (persistence) {
      const financeSideEffects = {
        notifications: clientFinanceNotification ? [clientFinanceNotification] : [],
        staffLog: financeLog,
        couriers: body.courier !== undefined ? store.couriers : undefined,
      };
      const savedOrder = await persistence.persistOrderFinance({
        order,
        ...financeSideEffects,
      }, { deferSideEffects: true });
      order.invoices = savedOrder.invoices;
      scheduleBackgroundTask(
        persistence.persistOrderFinanceSideEffects(financeSideEffects),
        `journal et notifications de la commande ${order.reference}`
      );
      if (!process.env.VERCEL) saveStoreLocal(store);
    } else {
      saveStoreLocal(store);
    }
    if (clientFinanceNotification) {
      scheduleBackgroundTask(sendPushForNotification(clientFinanceNotification), `notification financi\u00e8re ${order.reference}`);
    }
    res.json(redactOrderFinancialFields(order, user));
  }));

  app.post('/api/orders/:id/collection-reminders', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (persistence) store.orders = await persistence.loadOrders();
    const order = store.orders.find((item) => item.id === req.params.id || item.reference === req.params.id);
    if (!order) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    if (user.role === 'Commercial') {
      const assigned = order.assignedCommercialId === user.id || store.accounts.some(
        (account) => account.user.id === order.userId && account.user.assignedToCommercialId === user.id
      );
      if (!assigned) {
        res.status(403).json({ error: 'Cette créance ne vous est pas attribuée.' });
        return;
      }
    }
    if (order.status === 'Annulée' || getOrderRemainingBalance(order) <= 0) {
      res.status(409).json({ error: 'Cette commande ne présente plus de solde à recouvrer.' });
      return;
    }

    const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
    const channel = req.body?.channel;
    const outcome = req.body?.outcome;
    const notes = typeof req.body?.notes === 'string' ? req.body.notes.trim().slice(0, 1000) : '';
    const nextFollowUpDate = typeof req.body?.nextFollowUpDate === 'string' ? req.body.nextFollowUpDate.trim() : '';
    const parsedFollowUp = nextFollowUpDate ? new Date(`${nextFollowUpDate}T00:00:00.000Z`) : null;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) ||
        !COLLECTION_REMINDER_CHANNELS.includes(channel) || !COLLECTION_REMINDER_OUTCOMES.includes(outcome) ||
        (nextFollowUpDate && (!/^\d{4}-\d{2}-\d{2}$/.test(nextFollowUpDate) || !parsedFollowUp ||
          !Number.isFinite(parsedFollowUp.getTime()) || parsedFollowUp.toISOString().slice(0, 10) !== nextFollowUpDate)) ||
        (outcome === 'promesse_paiement' && !nextFollowUpDate)) {
      res.status(400).json({ error: 'Vérifiez le canal, le résultat et la date de suivi. Une promesse de paiement doit avoir une date de rappel.' });
      return;
    }

    const existing = (store.collectionReminders || []).find((item) => item.id === id);
    if (existing) {
      res.status(200).json(existing);
      return;
    }
    const reminder: CollectionReminder = {
      id,
      orderId: order.id,
      orderReference: order.reference,
      clientId: order.userId,
      clientName: order.customer.facilityName,
      occurredAt: new Date().toISOString(),
      channel,
      outcome,
      notes: notes || undefined,
      nextFollowUpDate: nextFollowUpDate || undefined,
      recordedById: user.id,
      recordedByName: user.contactName || user.facilityName || 'Collaborateur',
      recordedByRole: user.role,
    };
    store.collectionReminders ||= [];
    store.collectionReminders.unshift(reminder);
    const previousLogs = [...(store.staffLogs || [])];
    const log = appendStaffLog(user, {
      category: 'finance',
      actionLabel: 'Relance de créance enregistrée',
      targetType: 'order',
      targetId: order.id,
      targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: `Relance ${channel} · ${outcome}${nextFollowUpDate ? ` · prochain suivi le ${nextFollowUpDate}` : ''}${notes ? ` · ${notes}` : ''}.`,
      newValue: `${getOrderRemainingBalance(order).toLocaleString('fr-FR')} FCFA restant dû`,
    });
    try {
      await saveCollectionReminder(store, persistence, reminder, log);
    } catch (error) {
      store.collectionReminders = store.collectionReminders.filter((item) => item.id !== reminder.id);
      store.staffLogs = previousLogs;
      if (isCollectionRemindersMigrationError(error)) {
        res.status(503).json({ error: 'Le journal des relances n’est pas encore créé dans Supabase. Appliquez la migration 20261102000005_collection_reminders.sql.' });
        return;
      }
      throw error;
    }
    res.status(201).json(reminder);
  }));

  app.patch('/api/orders/:id/payment', asyncHandler(async (_req, res) => {
    res.status(410).json({ error: 'Le statut « payée » ne peut plus être changé directement. Enregistrez un versement avec sa référence ou son reçu, puis confirmez sa réception.' });
  }));

  app.patch('/api/orders/:id/mobile-payment', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { mobilePayment } = req.body || {};
    const idx = store.orders.findIndex(o => o.id === id || o.reference === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Commande introuvable' });
      return;
    }
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role === 'client' && store.orders[idx].userId !== user.id) {
      res.status(403).json({ error: 'Cette commande ne vous appartient pas.' });
      return;
    }
    const order = store.orders[idx];
    if (order.status === 'Annulée' || getOrderRemainingBalance(order) <= 0) {
      res.status(409).json({ error: 'Cette commande ne présente aucun solde à payer.' });
      return;
    }
    if (order.mobilePayment?.status === 'submitted') {
      res.status(409).json({ error: 'Votre justificatif est déjà en cours de vérification.' });
      return;
    }
    const transactionReference = String(mobilePayment?.transactionReference || '').trim();
    if (!transactionReference) {
      res.status(400).json({ error: 'La référence de transaction est obligatoire.' });
      return;
    }
    const remainingBalance = getOrderRemainingBalance(order);
    const paymentType = mobilePayment?.paymentType;
    const amount = Number(mobilePayment?.amount);
    if ((paymentType !== 'total' && paymentType !== 'partial') || !Number.isSafeInteger(amount) || amount <= 0 || amount > remainingBalance) {
      res.status(400).json({ error: 'Choisissez un paiement total ou partiel et indiquez un montant valide.' });
      return;
    }
    if (paymentType === 'total' && amount !== remainingBalance) {
      res.status(400).json({ error: 'Le paiement total doit correspondre au solde restant de la commande.' });
      return;
    }
    if (paymentType === 'partial' && amount >= remainingBalance) {
      res.status(400).json({ error: 'Un paiement partiel doit être inférieur au solde restant.' });
      return;
    }
    const plannedRemainderDueDate = String(mobilePayment?.plannedRemainderDueDate || '').trim();
    if (paymentType === 'partial' && !isFutureLibrevilleDate(plannedRemainderDueDate)) {
      res.status(400).json({ error: 'Indiquez une date valide pour régler le solde restant.' });
      return;
    }
    if (transactionReference && store.orders.some((order, orderIndex) =>
      orderIndex !== idx && (
        order.mobilePayment?.transactionReference?.toLowerCase() === transactionReference.toLowerCase() ||
        order.installments?.some((installment) => installment.transactionReference?.toLowerCase() === transactionReference.toLowerCase())
      )
    )) {
      res.status(409).json({ error: 'Cette référence de transaction est déjà associée à une autre commande.' });
      return;
    }
    if (order.installments?.some((installment) => installment.transactionReference?.toLowerCase() === transactionReference.toLowerCase())) {
      res.status(409).json({ error: 'Cette référence figure déjà dans l’historique des paiements de cette commande.' });
      return;
    }
    const submittedPayment = mobilePayment ? {
      provider: mobilePayment.provider === 'moov_money' ? 'moov_money' as const : 'airtel_money' as const,
      merchantPhone: String(mobilePayment.merchantPhone || '').slice(0, 40),
      paymentType: paymentType as 'total' | 'partial',
      transactionReference: transactionReference.slice(0, 100),
      senderPhone: String(mobilePayment.senderPhone || '').slice(0, 40),
      isPrePaid: false,
      status: 'submitted' as const,
      amount,
      ...(paymentType === 'partial' ? { plannedRemainderDueDate } : {})
    } : undefined;
    store.orders[idx].mobilePayment = submittedPayment;
    store.orders[idx].customer.mobilePayment = submittedPayment;
    store.notifications.unshift({
      id: `notif-${randomUUID()}`,
      timestamp: new Date().toISOString(),
      type: 'payment_updated',
      orderId: store.orders[idx].id,
      orderReference: store.orders[idx].reference,
      message: `Versement ${paymentType === 'partial' ? 'partiel' : 'total'} de ${amount.toLocaleString('fr-FR')} FCFA reçu pour ${store.orders[idx].reference}; vérifiez la référence${paymentType === 'partial' ? ` et la date proposée (${plannedRemainderDueDate})` : ''}.`,
      targetRole: 'Super-Admin',
      read: false
    });
    if (store.orders[idx].userId) {
      store.notifications.unshift({
        id: `notif-${randomUUID()}`,
        timestamp: new Date().toISOString(),
        type: 'payment_updated',
        orderId: store.orders[idx].id,
        orderReference: store.orders[idx].reference,
        message: `Votre demande de paiement ${paymentType === 'partial' ? 'partiel' : 'total'} de ${amount.toLocaleString('fr-FR')} FCFA pour la commande ${store.orders[idx].reference} est en attente de vérification${paymentType === 'partial' ? `; date proposée pour le solde : ${plannedRemainderDueDate}` : ''}.`,
        targetRole: 'client',
        userId: store.orders[idx].userId,
        read: false
      });
    }
    const customerMobilePaymentNotification = store.orders[idx].userId ? store.notifications[0] : null;
    await saveStore(store, persistence);
    if (customerMobilePaymentNotification) {
      scheduleBackgroundTask(sendPushForNotification(customerMobilePaymentNotification), `notification de preuve de paiement ${store.orders[idx].reference}`);
    }
    res.json(user.role === 'client' ? redactOrderForClient(store.orders[idx]) : redactOrderFinancialFields(store.orders[idx], user));
  }));

  app.patch('/api/orders/:id/mobile-payment/verification', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role === 'client' || (user.role !== 'Super-Admin' && !user.permissions?.includes('payments_manage'))) {
      res.status(403).json({ error: 'Le droit de gestion des paiements est requis pour valider ce versement.' });
      return;
    }
    const idx = store.orders.findIndex((order) => order.id === id || order.reference === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Commande introuvable.' });
      return;
    }
    const order = store.orders[idx];
    const payment = order.mobilePayment;
    if (!payment || payment.status !== 'submitted' || !payment.transactionReference) {
      res.status(409).json({ error: 'Aucun versement mobile en attente de vérification pour cette commande.' });
      return;
    }

    const approved = req.body?.approved === true;
    const now = new Date().toISOString();
    if (!approved) {
      const reason = String(req.body?.reason || '').trim();
      if (reason.length < 5) {
        res.status(400).json({ error: 'Indiquez un motif précis d’au moins 5 caractères pour refuser ce versement.' });
        return;
      }
      payment.status = 'failed';
      payment.operatorNotes = reason.slice(0, 300);
      payment.validatedAt = now;
      payment.validatedBy = user.contactName || user.facilityName || user.phone || user.role;
    } else {
      if (req.body?.verificationConfirmed !== true) {
        res.status(400).json({ error: 'Confirmez que vous avez vérifié le relevé opérateur et la réception réelle des fonds.' });
        return;
      }
      const remainingBalance = getOrderRemainingBalance(order);
      const amount = Number(payment.amount);
      if (!Number.isSafeInteger(amount) || amount <= 0 || amount > remainingBalance) {
        res.status(409).json({ error: 'Le solde a changé depuis la demande. Actualisez la commande avant de valider ce versement.' });
        return;
      }
      const paymentType = payment.paymentType || (amount === remainingBalance ? 'total' : 'partial');
      if ((paymentType === 'total' && amount !== remainingBalance) || (paymentType === 'partial' && amount >= remainingBalance)) {
        res.status(409).json({ error: 'Le montant ne correspond plus au type de paiement demandé.' });
        return;
      }
      if (paymentType === 'partial' && !isFutureLibrevilleDate(payment.plannedRemainderDueDate || '')) {
        res.status(409).json({ error: 'La date proposée pour le solde est invalide. Demandez au client de retransmettre sa demande.' });
        return;
      }
      if ((order.installments || []).some((installment) => installment.transactionReference?.toLowerCase() === payment.transactionReference!.toLowerCase()) ||
          store.orders.some((candidate, candidateIndex) => candidateIndex !== idx && (
            candidate.mobilePayment?.transactionReference?.toLowerCase() === payment.transactionReference!.toLowerCase() ||
            candidate.installments?.some((installment) => installment.transactionReference?.toLowerCase() === payment.transactionReference!.toLowerCase())
          ))) {
        res.status(409).json({ error: 'Cette référence a déjà été enregistrée dans un paiement.' });
        return;
      }
      const validatorName = user.contactName || user.facilityName || user.phone || user.role;
      const confirmedPaymentsBefore = (order.installments || []).reduce(
        (sum, installment) => sum + (installment.status === 'valide' ? Math.max(0, Math.trunc(Number(installment.amount) || 0)) : 0),
        0,
      );
      const previouslyPaid = getOrderPaidAmount(order);
      const carriedPaidAmount = Math.max(0, previouslyPaid - confirmedPaymentsBefore);
      if (carriedPaidAmount > 0) {
        order.legacyPaidAmount = Math.max(Number(order.legacyPaidAmount) || 0, carriedPaidAmount);
      }
      order.installments = [...(order.installments || []), {
        id: `inst-${randomUUID()}`,
        type: paymentType === 'total' ? 'solde' : 'acompte',
        amount,
        paymentMethod: payment.provider,
        transactionReference: payment.transactionReference,
        status: 'valide',
        paidAt: now,
        verificationConfirmedAt: now,
        validatedBy: validatorName,
      }];
      order.amountPaid = getOrderPaidAmount(order);
      order.isPaid = getOrderRemainingBalance(order) <= 0;
      order.collectionDueDate = order.isPaid ? undefined : payment.plannedRemainderDueDate || order.collectionDueDate;
      payment.status = 'verified';
      payment.validatedAt = now;
      payment.validatedBy = validatorName;
      payment.operatorNotes = undefined;
    }
    order.customer.mobilePayment = payment;
    appendStaffLog(user, {
      category: 'orders',
      severity: approved ? 'info' : 'warning',
      actionLabel: approved ? 'Validation versement Mobile Money' : 'Refus versement Mobile Money',
      targetType: 'order',
      targetId: order.id,
      targetLabel: `${order.reference} · ${order.customer.facilityName}`,
      details: approved
        ? `${payment.amount?.toLocaleString('fr-FR')} FCFA confirmés; solde restant ${getOrderRemainingBalance(order).toLocaleString('fr-FR')} FCFA.`
        : `Versement déclaré ${payment.amount?.toLocaleString('fr-FR')} FCFA refusé; référence ${payment.transactionReference}. Motif : ${payment.operatorNotes}.`,
      newValue: approved ? payment.status : 'failed',
    });
    const clientNotification = order.userId ? {
      id: `notif-${randomUUID()}`,
      timestamp: now,
      type: 'payment_updated' as const,
      orderId: order.id,
      orderReference: order.reference,
      message: approved
        ? order.isPaid
          ? `Votre paiement total de ${payment.amount?.toLocaleString('fr-FR')} FCFA pour ${order.reference} est confirmé.`
          : `Votre versement de ${payment.amount?.toLocaleString('fr-FR')} FCFA pour ${order.reference} est confirmé. Solde restant : ${getOrderRemainingBalance(order).toLocaleString('fr-FR')} FCFA${order.collectionDueDate ? ` · échéance proposée acceptée : ${order.collectionDueDate}` : ''}.`
        : `Le versement déclaré pour ${order.reference} n’a pas pu être confirmé : ${payment.operatorNotes}. Vérifiez la référence puis transmettez un nouveau justificatif.`,
      targetRole: 'client' as const,
      userId: order.userId,
      read: false,
    } : null;
    if (clientNotification) store.notifications.unshift(clientNotification);
    await saveStore(store, persistence);
    if (clientNotification) scheduleBackgroundTask(sendPushForNotification(clientNotification), `validation du paiement ${order.reference}`);
    res.json(redactOrderFinancialFields(order, user));
  }));

  app.patch('/api/orders/:id/expected-delivery', asyncHandler(async (req, res) => {
    const { id } = req.params;
    const { expectedDeliveryDate, expectedDeliverySlot } = req.body || {};
    const idx = store.orders.findIndex(o => o.id === id || o.reference === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Commande introuvable' });
      return;
    }
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    if (user.role === 'client' && store.orders[idx].userId !== user.id) {
      res.status(403).json({ error: 'Cette commande ne vous appartient pas.' });
      return;
    }
    if (store.orders[idx].status === 'Annulée' || store.orders[idx].status === 'Livrée') {
      res.status(409).json({ error: 'Impossible de modifier la date de livraison d’une commande déjà livrée ou annulée.' });
      return;
    }
    const cleanDate = String(expectedDeliveryDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      res.status(400).json({ error: 'Format de date de livraison invalide (AAAA-MM-JJ requis).' });
      return;
    }
    const cleanSlot = String(expectedDeliverySlot || '').trim().slice(0, 120);
    store.orders[idx].expectedDeliveryDate = cleanDate;
    if (cleanSlot) {
      store.orders[idx].expectedDeliverySlot = cleanSlot;
    }
    await saveStore(store, persistence);
    res.json(user.role === 'client' ? redactOrderForClient(store.orders[idx]) : redactOrderFinancialFields(store.orders[idx], user));
  }));

  // ==========================================
  // 6. REAL-TIME ADMIN STATS & EVENTS
  // ==========================================
  app.get('/api/admin/stats', (_req, res) => {
    const validOrders = store.orders.filter(o => o.status !== 'Annulée');
    const totalRevenue = validOrders.reduce((s, o) => s + o.estimatedTotal, 0);
    const ordersToConfirm = store.orders.filter(o => o.status === 'À confirmer').length;

    const now = new Date();
    const monthOrders = validOrders.filter(o => {
      const d = new Date(o.createdAt);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });

    const averageBasket = validOrders.length > 0 ? Math.round(totalRevenue / validOrders.length) : 0;
    const pendingPaymentAmount = validOrders.reduce((sum, order) => sum + getOrderRemainingBalance(order), 0);

    const ordersByStatus: Record<OrderStatus, number> = {
      'À confirmer': store.orders.filter(o => o.status === 'À confirmer').length,
      'Confirmée': store.orders.filter(o => o.status === 'Confirmée').length,
      'En préparation': store.orders.filter(o => o.status === 'En préparation').length,
      'Livrée': store.orders.filter(o => o.status === 'Livrée').length,
      'Annulée': store.orders.filter(o => o.status === 'Annulée').length
    };

    const productSalesMap = new Map<string, { name: string; quantity: number; revenue: number }>();
    validOrders.forEach(o => {
      o.items.forEach(item => {
        const cur = productSalesMap.get(item.productName) || { name: item.productName, quantity: 0, revenue: 0 };
        cur.quantity += item.quantity;
        cur.revenue += item.total;
        productSalesMap.set(item.productName, cur);
      });
    });

    const topProducts = Array.from(productSalesMap.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6);

    const stats: AdminStats = {
      totalRevenue,
      ordersToConfirm,
      monthOrdersCount: monthOrders.length,
      averageBasket,
      totalClients: store.accounts.length,
      pendingPaymentAmount,
      salesLast14Days: [],
      ordersByStatus,
      topProducts,
      priorityOrders: store.orders.filter(o => o.status === 'À confirmer').slice(0, 5),
      inactiveClientsCount: 0
    };

    res.json(stats);
  });

  app.get('/api/admin/logs', (_req, res) => {
    const logs = Array.isArray(store.staffLogs) ? store.staffLogs.map(normalizeActivityLogEntry) : [];
    res.json(logs);
  });

  app.get('/api/admin/activity-logs', (_req, res) => {
    const logs = Array.isArray(store.staffLogs) ? store.staffLogs.map(normalizeActivityLogEntry) : [];
    res.json(logs);
  });

  app.delete('/api/admin/logs', asyncHandler(async (req, res) => {
    const actor = (req as AuthenticatedRequest).authenticatedUser;
    store.staffLogs = [];
    appendStaffLog(actor, {
      actionType: 'LOGS_RESET',
      category: 'system',
      severity: 'warning',
      actionLabel: 'Réinitialisation du journal des logs',
      targetType: 'settings',
      targetId: 'activity_logs',
      targetLabel: 'Journal des actions collaborateurs',
      details: 'Le journal des événements collaborateurs (activity_logs) a été archivé et réinitialisé par le Super-Admin.'
    });
    await saveStore(store, persistence);
    res.json({ success: true, logs: store.staffLogs });
  }));

  app.post('/api/push/subscriptions', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const raw = req.body?.subscription;
    const endpoint = String(raw?.endpoint || '').trim();
    const p256dh = String(raw?.keys?.p256dh || '').trim();
    const auth = String(raw?.keys?.auth || '').trim();
    let endpointUrl: URL | null = null;
    try { endpointUrl = new URL(endpoint); } catch {}
    const hostname = endpointUrl?.hostname.toLowerCase() || '';
    const allowedPushHost = hostname === 'fcm.googleapis.com'
      || hostname === 'fcmregistrations.googleapis.com'
      || hostname === 'push.services.mozilla.com'
      || hostname.endsWith('.push.services.mozilla.com')
      || hostname.endsWith('.push.apple.com')
      || hostname.endsWith('.notify.windows.com');

    if (!endpointUrl || endpointUrl.protocol !== 'https:' || endpointUrl.username || endpointUrl.password || endpointUrl.port || !allowedPushHost
      || endpoint.length > 2048 || p256dh.length < 20 || p256dh.length > 256 || auth.length < 8 || auth.length > 128) {
      res.status(400).json({ error: 'Abonnement de notifications invalide.' });
      return;
    }
    if (!persistence || !process.env.VAPID_PUBLIC_KEY?.trim() || !process.env.VAPID_PRIVATE_KEY?.trim() || !process.env.VAPID_SUBJECT?.trim()) {
      res.status(503).json({ error: 'Les notifications push ne sont pas encore configurées sur le serveur.' });
      return;
    }

    const currentSubscriptions = await persistence.listPushSubscriptions([user.id]);
    if (currentSubscriptions.length >= 20 && !currentSubscriptions.some(item => item.endpoint === endpoint)) {
      res.status(409).json({ error: 'Cet utilisateur a déjà atteint la limite d’appareils activés.' });
      return;
    }

    await persistence.upsertPushSubscription(user.id, {
      endpoint,
      expirationTime: Number.isFinite(Number(raw?.expirationTime)) ? Number(raw.expirationTime) : null,
      keys: { p256dh, auth }
    });
    res.status(201).json({ success: true });
  }));

  app.post('/api/push/unsubscribe', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const endpoint = String(req.body?.endpoint || '').trim();
    if (!endpoint || endpoint.length > 2048) {
      res.status(400).json({ error: 'Adresse d’abonnement invalide.' });
      return;
    }
    if (persistence) await persistence.deletePushSubscription(user.id, endpoint);
    res.json({ success: true });
  }));

  app.get('/api/events', asyncHandler(async (_req, res) => {
    const user = (_req as AuthenticatedRequest).authenticatedUser!;
    const requestedSince = Number(_req.query.since);
    const since = Number.isFinite(requestedSince) && requestedSince > 0 ? requestedSince : 0;
    if (persistence) {
      try {
        res.json(await persistence.listNotificationsForUser(user, since));
        return;
      } catch (error) {
        console.warn('Lecture des notifications Supabase impossible, utilisation du cache local :', error instanceof Error ? error.message : error);
      }
    }
    const visibleNotifications = store.notifications.filter(notification => {
      if (user.role === 'Super-Admin') {
        return notification.userId === user.id || (!notification.userId && (notification.targetRole === 'all' || notification.targetRole === 'Super-Admin'));
      }
      return notification.userId === user.id || (!notification.userId && (notification.targetRole === 'all' || notification.targetRole === user.role));
    });
    const recentNotifications = visibleNotifications
      .filter(notification => Date.parse(notification.timestamp) >= since)
      .sort((left, right) => Date.parse(right.timestamp) - Date.parse(left.timestamp))
      .slice(0, 30);
    res.json(recentNotifications);
  }));

  app.get('/api/cron/collection-due-reminders', asyncHandler(async (req, res) => {
    const cronSecret = process.env.CRON_SECRET?.trim() || '';
    const expectedAuthorization = 'Bearer ' + cronSecret;
    const suppliedAuthorization = String(req.headers.authorization || '');
    const expectedBuffer = Buffer.from(expectedAuthorization);
    const suppliedBuffer = Buffer.from(suppliedAuthorization);
    if (!cronSecret || expectedBuffer.length !== suppliedBuffer.length || !timingSafeEqual(expectedBuffer, suppliedBuffer)) {
      res.status(401).json({ error: 'Autorisation du traitement planifi\u00e9 refus\u00e9e.' });
      return;
    }
    if (!persistence) {
      res.status(503).json({ error: 'Les rappels d\u2019\u00e9ch\u00e9ance n\u00e9cessitent la base Supabase.' });
      return;
    }

    store.orders = await persistence.loadOrders();
    const dateParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit',
    }).formatToParts(new Date());
    const datePart = (type: Intl.DateTimeFormatPartTypes) => dateParts.find((part) => part.type === type)?.value || '0';
    const today = datePart('year') + '-' + datePart('month') + '-' + datePart('day');
    const todayUtc = Date.parse(today + 'T00:00:00.000Z');
    const reminderDays = new Set([7, 3, 1, 0]);
    const existingNotificationIds = new Set(store.notifications.map((notification) => notification.id));
    const reminders: AppNotification[] = [];
    const prospectReminders: AppNotification[] = [];

    for (const order of store.orders) {
      if (!order.userId || !order.collectionDueDate || order.status === 'Annul\u00e9e' || getOrderRemainingBalance(order) <= 0) continue;
      const dueUtc = Date.parse(order.collectionDueDate + 'T00:00:00.000Z');
      if (!Number.isFinite(dueUtc)) continue;
      const daysRemaining = Math.round((dueUtc - todayUtc) / 86400000);
      if (!reminderDays.has(daysRemaining)) continue;
      const id = 'due-' + order.id + '-' + order.collectionDueDate + '-' + daysRemaining;
      if (existingNotificationIds.has(id)) continue;
      const remaining = getOrderRemainingBalance(order);
      const dueText = daysRemaining === 0
        ? 'arrive \u00e0 \u00e9ch\u00e9ance aujourd\u2019hui'
        : 'arrive \u00e0 \u00e9ch\u00e9ance dans ' + daysRemaining + ' jour' + (daysRemaining > 1 ? 's' : '');
      reminders.push({
        id,
        timestamp: new Date().toISOString(),
        type: 'payment_updated',
        title: daysRemaining === 0 ? '\u00c9ch\u00e9ance de paiement aujourd\u2019hui' : '\u00c9ch\u00e9ance de paiement \u00e0 venir',
        orderId: order.id,
        orderReference: order.reference,
        message: 'Votre commande ' + order.reference + ' ' + dueText + ' (' + order.collectionDueDate.split('-').reverse().join('/') + '). Solde restant : ' + remaining.toLocaleString('fr-FR') + ' FCFA.',
        targetRole: 'client',
        userId: order.userId,
        read: false,
      });
      existingNotificationIds.add(id);
    }

    for (const prospect of store.prospects || []) {
      if (!prospect.ownerId || !prospect.nextContactAt || prospect.stage === 'client' || prospect.stage === 'non_interesse') continue;
      if (prospect.nextContactAt > today) continue;
      const id = `prospect-followup-${prospect.id}-${prospect.nextContactAt}`;
      if (existingNotificationIds.has(id)) continue;
      const overdue = prospect.nextContactAt < today;
      prospectReminders.push({
        id,
        timestamp: new Date().toISOString(),
        type: 'prospect_followup',
        title: overdue ? 'Relance de prospection en retard' : 'Relance de prospection prévue aujourd’hui',
        message: `${prospect.facilityName} · ${prospect.nextAction || 'Action à préciser'}${overdue ? ` · prévue le ${prospect.nextContactAt.split('-').reverse().join('/')}` : ''}. Ouvrez la fiche pour noter la suite.`,
        targetRole: 'all',
        userId: prospect.ownerId,
        prospectId: prospect.id,
        actionUrl: '/#clients-list',
        read: false,
      });
      existingNotificationIds.add(id);
    }

    const allReminders = [...reminders, ...prospectReminders];
    if (allReminders.length > 0) {
      store.notifications.unshift(...allReminders);
      await saveNotificationBatch(store, persistence, allReminders);
    }
    if (reminders.length > 0) {
      const messagesByClient = new Map<string, string[]>();
      for (const notification of reminders) {
        if (!notification.userId) continue;
        const messages = messagesByClient.get(notification.userId) || [];
        messages.push(notification.message);
        messagesByClient.set(notification.userId, messages);
      }
      scheduleBackgroundTask(
        Promise.all(Array.from(messagesByClient, ([userId, messages]) =>
          sendPushNotifications([userId], 'Rappel de paiement Gloryday Pharma', messages.join(' '), '/#dashboard')
        )),
        'notifications Push des \u00e9ch\u00e9ances clients'
      );
    }
    if (prospectReminders.length > 0) {
      scheduleBackgroundTask(
        Promise.all(prospectReminders.map((notification) => sendPushForNotification(notification, notification.actionUrl || '/#clients-list'))),
        'notifications Push des relances de prospection'
      );
    }
    res.json({
      success: true,
      checkedAt: new Date().toISOString(),
      paymentRemindersCreated: reminders.length,
      prospectRemindersCreated: prospectReminders.length,
      remindersCreated: allReminders.length,
    });
  }));

  app.post('/api/events/announcement', asyncHandler(async (req, res) => {
    const title = String(req.body?.title || '').trim();
    const message = String(req.body?.message || '').trim();
    if (title.length < 3 || title.length > 120 || message.length < 3 || message.length > 2000) {
      res.status(400).json({ error: 'Le titre doit contenir 3 à 120 caractères et le message 3 à 2 000 caractères.' });
      return;
    }

    const clients = store.accounts.filter(account => account.user.role === 'client');
    if (clients.length === 0) {
      res.status(409).json({ error: 'Aucun compte client ne peut recevoir cette information.' });
      return;
    }

    const timestamp = new Date().toISOString();
    const announcements: AppNotification[] = clients.map(({ user }) => ({
      id: `notif-${randomUUID()}`,
      timestamp,
      type: 'admin_message',
      title,
      message,
      targetRole: 'client',
      userId: user.id,
      read: false
    }));
    store.notifications.unshift(...announcements);
    await saveNotificationBatch(store, persistence, announcements);
    const push = await sendPushNotifications(clients.map(({ user }) => user.id), title, message, '/#packs');
    res.status(201).json({
      sentCount: announcements.length,
      pushConfigured: push.configured,
      pushSentCount: push.sentCount
    });
  }));

  app.post('/api/events/read', asyncHandler(async (req, res) => {
    const user = (req as AuthenticatedRequest).authenticatedUser!;
    const requestedIds = Array.isArray(req.body?.ids)
      ? new Set(req.body.ids.slice(0, 100).map((id: unknown) => String(id)))
      : new Set<string>();
    const updatedNotifications: AppNotification[] = [];
    for (const notification of store.notifications) {
      const belongsToUser = notification.userId === user.id || (
        !notification.userId && (notification.targetRole === 'all' || notification.targetRole === user.role)
      );
      if (requestedIds.has(notification.id) && belongsToUser && !notification.read) {
        notification.read = true;
        updatedNotifications.push(notification);
      }
    }
    // Marking notifications read must not rewrite the whole application store:
    // on Vercel that turns a tiny action into many Supabase writes and can hit
    // the function's 60s limit, especially when several users are active.
    if (updatedNotifications.length > 0) {
      await saveNotificationBatch(store, persistence, updatedNotifications);
    }
    res.json({ updated: updatedNotifications.length });
  }));

  app.get('/api/supabase/migration-sql', (_req, res) => {
    try {
      const migrationsDir = path.join(__dirname, 'supabase', 'migrations');
      const fileNames = fs.readdirSync(migrationsDir).filter(name => name.endsWith('.sql')).sort();
      const incrementalFiles = fileNames.filter(name =>
        name.startsWith('20261021') ||
        name.startsWith('20261022000001') ||
        name.startsWith('20261023') ||
        name.startsWith('20261102') ||
        name.startsWith('20261104')
      );
      const targetFiles = incrementalFiles.length > 0 ? incrementalFiles : fileNames.slice(-1);
      if (targetFiles.length > 0) {
        const combinedSql = targetFiles
          .map(name => `-- Migration: ${name}\n${fs.readFileSync(path.join(migrationsDir, name), 'utf-8').trim()}`)
          .join('\n\n');
        res.json({ sql: combinedSql, name: targetFiles[targetFiles.length - 1] });
        return;
      }
    } catch (err) {
      console.error('Error reading Supabase migrations:', err);
    }
    res.json({ sql: '' });
  });

  app.get('/api/download-project-zip', (_req, res) => {
    const updatedZipPath = path.join(__dirname, 'public', 'gloryday-pharma-corrige-20261022.zip');
    const fallbackZipPath = path.join(__dirname, 'public', 'assets', 'aistudio', 'gloryday-pharma-corrige-20261022_c96e8e48.zip');
    const targetPath = fs.existsSync(updatedZipPath) ? updatedZipPath : fallbackZipPath;
    if (!fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Archive ZIP introuvable.' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="gloryday-pharma-corrige-20261022.zip"');
    fs.createReadStream(targetPath).pipe(res);
  });

  app.use(async (err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (res.headersSent) return next(err);
    const statusCode = Number((err as { statusCode?: unknown } | null)?.statusCode);
    if (statusCode === 409) {
      try {
        if (persistence) store.orders = await persistence.loadOrders();
      } catch (refreshError) {
        console.warn('Impossible de recharger les commandes après un conflit concurrent :', refreshError instanceof Error ? refreshError.message : refreshError);
      }
      res.status(409).json({ error: err instanceof Error ? err.message : 'La commande a changé. Actualisez la page avant de réessayer.' });
      return;
    }
    const requestId = randomUUID();
    console.error(`[request:${requestId}] ${req.method} ${req.originalUrl} failed:`, err);
    res.status(500).json({ error: `Une erreur est survenue pendant l’enregistrement. Réessayez dans un instant. Référence : ${requestId}` });
  });

  // ==========================================
  // 7. VITE DEV MIDDLEWARE OR STATIC PROD
  // ==========================================
  if (options.serveFrontend) {
    if (process.env.NODE_ENV !== 'production') {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        root: __dirname,
        server: { middlewareMode: true },
        appType: 'spa'
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.join(__dirname, 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return app;
}

let vercelAppPromise: ReturnType<typeof createServerApp> | undefined;
export function getVercelApp() {
  if (!vercelAppPromise) {
    const pending = createServerApp();
    vercelAppPromise = pending;
    void pending.catch(() => {
      // Keep successful initialization warm, but let a later request retry after
      // transient Supabase or network failures during cold start.
      if (vercelAppPromise === pending) vercelAppPromise = undefined;
    });
  }
  return vercelAppPromise;
}

function resolveServerPort(): number {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = Number(process.argv[portArgIndex + 1]);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  if (process.env.NODE_ENV !== 'production') {
    return 3000;
  }
  return Number(process.env.APP_PORT || process.env.PORT) || 3000;
}

async function startServer() {
  const app = await createServerApp({ serveFrontend: true });
  const preferredPort = resolveServerPort();
  const server = app.listen(preferredPort, '0.0.0.0', () => {
    console.log(`Gloryday Pharma Server running on http://0.0.0.0:${preferredPort}`);
  });
  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE' && preferredPort !== 3000) {
      console.warn(`Port ${preferredPort} occupé, basculement sur le port 3000...`);
      app.listen(3000, '0.0.0.0', () => {
        console.log(`Gloryday Pharma Server running on http://0.0.0.0:3000`);
      });
    } else {
      throw err;
    }
  });
}

if (!process.env.VERCEL) void startServer();
