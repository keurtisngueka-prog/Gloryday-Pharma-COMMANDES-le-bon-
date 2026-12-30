import { 
  Product, 
  Pack, 
  Order, 
  OrderDiscountSummary,
  User, 
  AppNotification, 
  AdminStats, 
  CartItem, 
  OrderDraft,
  MediaItem, 
  CommercialQuote, 
  DirectMessage,
  DirectMessageAttachment,
  ClientRecord,
  AppRole,
  JobTitle,
  DeliveryStage,
  CourierInfo,
  DeliveryProof,
  InvoiceLineItem,
  DeliveryLocationPoint,
  Courier,
  CourierTrackingInfo,
  StaffPermission,
  VolumeDiscountSettings,
  StaffActivityStats,
  StaffActivityLog,
  StockBatch,
  StockAdjustmentMetadata,
  StockMovement,
  OperatingExpense,
  OperatingExpenseCategory,
  CollectionReminder,
  CollectionReminderChannel,
  CollectionReminderOutcome,
  SalesProspect,
  ProspectActivity,
  MobilePaymentVerificationDecision
} from './types';
import type { PushSubscriptionPayload } from './utils/pushNotifications';
import { clearLegacyCourierDirectory, getLegacyCouriersForMigration } from './utils/courierDirectory';

export type StaffRole = Extract<AppRole, 'Admin simple' | 'Commercial' | 'Gestionnaire Catalogue' | 'Logistique' | 'Secrétaire'>;

export interface StaffAccountSummary {
  id: string;
  identifier: string;
  name: string;
  role: StaffRole;
  permissions?: StaffPermission[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
  source: 'managed' | 'environment';
  isOnline?: boolean;
  lastSeenAt?: string;
  lastLoginAt?: string;
  stats?: StaffActivityStats;
}

export type CommercialAccountOption = Pick<StaffAccountSummary, 'id' | 'name' | 'role' | 'active'>;

interface ProductMediaUploadUrl {
  bucket: string;
  path: string;
  token: string;
  signedUrl: string;
  publicUrl: string;
}

export function clearLocalDraftsAndCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('gloryday_auth_token');
    localStorage.removeItem('gloryday_session_token');
    localStorage.removeItem('gloryday_registered_users');
    localStorage.removeItem('gloryday_guest_orders');
    localStorage.removeItem('gloryday_customer_info');
    localStorage.removeItem('gloryday_drafts_guest');
    localStorage.removeItem('gloryday_autodraft_guest');
    localStorage.removeItem('gloryday_current_user');
  } catch {}
}

export function clearStoredSessionToken() {
  try {
    localStorage.removeItem('gloryday_session_token');
  } catch {}
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string> || {})
  };
  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  let response: Response;
  const controller = new AbortController();
  // The first auth call can initialize a cold Vercel instance and hydrate
  // Supabase before the route is ready. Leave headroom below its 60s limit.
  const timeoutMs = endpoint.startsWith('/api/auth/') ? 55_000 : 30_000;
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const callerSignal = options.signal;
  const abortFromCaller = () => controller.abort();
  if (callerSignal?.aborted) controller.abort();
  else callerSignal?.addEventListener('abort', abortFromCaller, { once: true });

  try {
    response = await fetch(endpoint, {
      ...options,
      headers,
      credentials: 'include',
      signal: controller.signal
    });

    if (!response.ok) {
      let errorMsg = `Erreur (${response.status})`;
      try {
        const data = await response.json();
        if (data.error) errorMsg = data.error;
      } catch {
        // ignore
      }
      const serverError = new Error(errorMsg);
      (serverError as Error & { status?: number }).status = response.status;
      throw serverError;
    }
    try {
      return await response.json();
    } catch (cause) {
      if (timedOut) throw cause;
      const invalidResponse = new Error('Le serveur a renvoyé une réponse illisible.');
      (invalidResponse as Error & { status?: number; cause?: unknown }).status = response.status;
      (invalidResponse as Error & { cause?: unknown }).cause = cause;
      throw invalidResponse;
    }
  } catch (error) {
    if ((error as Error & { status?: number }).status !== undefined) throw error;
    const networkError = new Error(timedOut
      ? 'Le serveur met trop de temps à répondre. Vérifiez si l’action a été enregistrée avant de réessayer.'
      : 'Le serveur est injoignable pour le moment. Vérifiez votre connexion puis réessayez.');
    (networkError as Error & { status?: number; cause?: unknown; timedOut?: boolean }).status = 0;
    (networkError as Error & { timedOut?: boolean }).timedOut = timedOut;
    (networkError as Error & { cause?: unknown }).cause = error;
    throw networkError;
  } finally {
    clearTimeout(timeoutId);
    callerSignal?.removeEventListener('abort', abortFromCaller);
  }
}

export const api = {
  async getProducts(): Promise<Product[]> {
    try {
      return await request<Product[]>('/api/products');
    } catch (error) {
      const status = (error as Error & { status?: number }).status;
      const timedOut = (error as Error & { timedOut?: boolean }).timedOut;
      if (timedOut || (status !== 0 && (status === undefined || status < 500))) throw error;
      // A single safe retry for the read-only catalogue request handles brief
      // cold starts and transient gateway errors. Writes are never replayed.
      await new Promise(resolve => setTimeout(resolve, 500));
      return request<Product[]>('/api/products');
    }
  },

  async uploadProductMedia(file: Blob, kind: 'image' | 'pdf', scope: 'product' | 'pack' = 'product'): Promise<string> {
    const contentType = kind === 'pdf' ? 'application/pdf' : file.type;
    const endpoint = scope === 'pack' ? '/api/packs/media-upload-url' : '/api/products/media-upload-url';
    const upload = await request<ProductMediaUploadUrl>(endpoint, {
      method: 'POST',
      body: JSON.stringify({ kind, contentType, fileSize: file.size })
    });

    let response: Response;
    try {
      response = await fetch(upload.signedUrl, {
        method: 'PUT',
        headers: {
          'cache-control': 'max-age=3600',
          'content-type': contentType,
          'x-upsert': 'false'
        },
        body: file
      });
    } catch (error) {
      const networkError = new Error('Le stockage des photos et notices est injoignable. Vérifiez votre connexion puis réessayez.');
      (networkError as Error & { cause?: unknown }).cause = error;
      throw networkError;
    }

    if (!response.ok) {
      let detail = '';
      try {
        const data = await response.json();
        detail = typeof data?.message === 'string' ? data.message : typeof data?.error === 'string' ? data.error : '';
      } catch {}
      throw new Error(detail || `L’envoi du fichier a échoué (erreur ${response.status}).`);
    }

    return upload.publicUrl;
  },

  async createProduct(productData: Partial<Product>): Promise<Product> {
    return request<Product>('/api/products', {
      method: 'POST',
      body: JSON.stringify(productData)
    });
  },

  async bulkUpsertProducts(products: Partial<Product>[]): Promise<{
    success: boolean;
    updatedCount: number;
    createdCount: number;
    products: Product[];
  }> {
    return request('/api/products/bulk', {
      method: 'POST',
      body: JSON.stringify({ products })
    });
  },

  async updateProduct(id: string, productData: Partial<Product>): Promise<Product> {
    return request<Product>(`/api/products/${id}`, {
      method: 'PUT',
      body: JSON.stringify(productData)
    });
  },

  async deleteProduct(id: string): Promise<void> {
    await request(`/api/products/${id}`, { method: 'DELETE' });
  },

  async updateProductStatus(id: string, status: 'disponible' | 'rupture', quantityAvailable?: number): Promise<Product> {
    const res = await request<{ success: boolean; product: Product }>(`/api/products/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, ...(typeof quantityAvailable === 'number' ? { quantityAvailable } : {}) })
    });
    return res.product;
  },

  async updateProductStock(id: string, quantityAvailable: number, status?: 'disponible' | 'rupture', metadata: StockAdjustmentMetadata = {}): Promise<Product> {
    const res = await request<{ success: boolean; product: Product }>(`/api/products/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: status || 'disponible',
        quantityAvailable,
        reason: 'Ajustement manuel du stock depuis le tableau Catalogue & Stock',
        lotNumber: metadata.lotNumber?.trim() || undefined,
        expiryDate: metadata.expiryDate || undefined,
        expiryNotApplicable: metadata.expiryNotApplicable === true,
      })
    });
    return res.product;
  },

  async getStockMovements(productId?: string): Promise<StockMovement[]> {
    const result = await this.getStockMovementsPage(productId, 0, 200);
    return result.movements;
  },

  async getStockMovementsPage(productId?: string, offset = 0, limit = 200): Promise<{ movements: StockMovement[]; hasMore: boolean }> {
    const params = new URLSearchParams({ offset: String(Math.max(0, offset)), limit: String(Math.min(500, Math.max(1, limit))) });
    if (productId) params.set('productId', productId);
    return request<{ movements: StockMovement[]; hasMore: boolean }>(`/api/admin/stock/movements?${params.toString()}`);
  },

  async getStockBatches(productId?: string): Promise<StockBatch[]> {
    const query = productId ? `?productId=${encodeURIComponent(productId)}` : '';
    const result = await request<{ batches: StockBatch[] }>(`/api/admin/stock/batches${query}`);
    return result.batches;
  },

  async updateStockBatchStatus(input: {
    batchId: string;
    targetStatus: 'disponible' | 'quarantaine' | 'detruit';
    reason: string;
    movementId: string;
  }): Promise<{ batch: StockBatch; product: Product; movement: StockMovement | null }> {
    return request(`/api/admin/stock/batches/${encodeURIComponent(input.batchId)}/status`, {
      method: 'PATCH',
      body: JSON.stringify(input),
    });
  },

  async receiveProductStock(input: {
    productId: string;
    quantity: number;
    reason: string;
    movementId: string;
    orderId?: string;
    lotNumber?: string;
    expiryDate?: string;
    expiryNotApplicable?: boolean;
    supplierName?: string;
    supplierReference?: string;
    purchasePrice?: number;
  }): Promise<{ product: Product; movement: StockMovement; allocationMovement?: StockMovement | null; batch: StockBatch; order?: Order; allocatedQuantity?: number; remainingQuantity?: number; alreadyApplied?: boolean }> {
    return request('/api/admin/stock/receive', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  async getVolumeDiscountSettings(): Promise<VolumeDiscountSettings> {
    return request<VolumeDiscountSettings>('/api/settings/volume-discounts');
  },

  async updateVolumeDiscountSettings(settings: VolumeDiscountSettings): Promise<VolumeDiscountSettings> {
    return request<VolumeDiscountSettings>('/api/admin/settings/volume-discounts', {
      method: 'PUT',
      body: JSON.stringify(settings)
    });
  },

  async uploadMediaImage(file: File, tags?: string[]): Promise<MediaItem> {
    const formData = new FormData();
    formData.append('file', file);
    if (tags && tags.length > 0) {
      formData.append('tags', tags.join(','));
    }
    const res = await request<{ success: boolean; mediaItem: MediaItem }>('/api/media/upload', {
      method: 'POST',
      body: formData
    });
    return res.mediaItem;
  },

  async uploadPdfNotice(file: File): Promise<{ pdfUrl: string; originalName: string }> {
    const formData = new FormData();
    formData.append('file', file);
    return request<{ success: boolean; pdfUrl: string; originalName: string }>('/api/media/upload-pdf', {
      method: 'POST',
      body: formData
    });
  },

  async getMediaLibrary(query?: string): Promise<MediaItem[]> {
    const q = query ? `?q=${encodeURIComponent(query)}` : '';
    return request<MediaItem[]>(`/api/media${q}`);
  },

  async deleteMediaItem(id: string): Promise<void> {
    await request(`/api/media/${id}`, { method: 'DELETE' });
  },

  async getPacks(): Promise<Pack[]> {
    try {
      return await request<Pack[]>('/api/packs');
    } catch (error) {
      const status = (error as Error & { status?: number }).status;
      const timedOut = (error as Error & { timedOut?: boolean }).timedOut;
      if (timedOut || (status !== 0 && (status === undefined || status < 500))) throw error;
      await new Promise(resolve => setTimeout(resolve, 500));
      return request<Pack[]>('/api/packs');
    }
  },

  async createPack(packData: Omit<Pack, 'id'>): Promise<Pack> {
    return request<Pack>('/api/packs', {
      method: 'POST',
      body: JSON.stringify(packData)
    });
  },

  async updatePack(id: string, packData: Partial<Pack>): Promise<Pack> {
    return request<Pack>(`/api/packs/${id}`, {
      method: 'PUT',
      body: JSON.stringify(packData)
    });
  },

  async deletePack(id: string): Promise<void> {
    await request(`/api/packs/${id}`, { method: 'DELETE' });
  },

  async register(registrationData: {
    phone: string;
    email?: string;
    companyPhone?: string;
    invoiceName?: string;
    directorName?: string;
    jobTitle?: JobTitle;
    facilityName: string;
    contactName?: string;
    facilityType?: string;
    facilityTypeOther?: string;
    password: string;
    city?: string;
    neighborhoodId?: string;
    neighborhoodName?: string;
    deliveryInstructions?: string;
    deliveryAddress?: string;
    coordinates?: { lat: number; lng: number };
    avatarUrl?: string;
  }): Promise<{ user: User }> {
    const res = await request<{ user: User }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(registrationData)
    });
    return res;
  },

  async updateClientProfile(profileData: Partial<Pick<User,
    'facilityName' | 'invoiceName' | 'directorName' | 'jobTitle' | 'companyPhone' | 'contactName' | 'secondaryPhone' | 'facilityType' | 'facilityTypeOther' |
    'city' | 'neighborhoodId' | 'neighborhoodName' | 'deliveryInstructions'
  >> & { avatarUrl?: string | null }): Promise<{ user: User }> {
    return request<{ user: User }>('/api/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(profileData)
    });
  },

  async login(phone: string, password: string): Promise<{ user: User }> {
    const res = await request<{ user: User }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ phone, password })
    });
    return res;
  },

  async requestPasswordRecovery(phone: string): Promise<void> {
    await request<{ success: boolean }>('/api/auth/recovery-request', {
      method: 'POST',
      body: JSON.stringify({ phone })
    });
  },

  async changeClientPassword(currentPassword: string, newPassword: string): Promise<void> {
    await request<{ success: boolean }>('/api/auth/password', {
      method: 'PATCH',
      body: JSON.stringify({ currentPassword, newPassword })
    });
  },

  async loginWithGoogle(googleProfile: {
    email: string;
    name: string;
    avatarUrl?: string;
  }): Promise<{ isNewUser: boolean; user?: User; profileData: { email: string; name: string; avatarUrl?: string } }> {
    await request('/api/auth/google', { method: 'POST', body: JSON.stringify(googleProfile) });
    return { isNewUser: false, profileData: googleProfile };
  },

  async completeGoogleRegistration(data: {
    email: string;
    name: string;
    avatarUrl?: string;
    facilityName: string;
    phone: string;
    companyPhone?: string;
    invoiceName?: string;
    directorName?: string;
    contactName?: string;
    facilityType?: string;
    city?: string;
    neighborhoodId?: string;
    neighborhoodName?: string;
    deliveryInstructions?: string;
    deliveryAddress?: string;
    coordinates?: { lat: number; lng: number };
  }): Promise<{ user: User }> {
    const res = await request<{ user: User }>('/api/auth/google/complete', { method: 'POST', body: JSON.stringify(data) });
    return res;
  },

  async adminLogin(identifier: string, password: string, accessCode?: string): Promise<{ user: User }> {
    const res = await request<{ user: User }>('/api/auth/admin', {
      method: 'POST',
      body: JSON.stringify({ identifier, password, accessCode })
    });
    return res;
  },

  async getStaffAccounts(): Promise<StaffAccountSummary[]> {
    return request<StaffAccountSummary[]>('/api/admin/staff');
  },

  async getCommercialAccounts(): Promise<CommercialAccountOption[]> {
    return request<CommercialAccountOption[]>('/api/admin/commercial-accounts');
  },

  async createStaffAccount(input: { identifier: string; name: string; role: StaffRole; password: string; permissions?: StaffPermission[] }): Promise<StaffAccountSummary> {
    return request<StaffAccountSummary>('/api/admin/staff', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  async updateStaffAccount(id: string, input: { identifier?: string; name?: string; role?: StaffRole; active?: boolean; password?: string; permissions?: StaffPermission[] }): Promise<StaffAccountSummary> {
    return request<StaffAccountSummary>(`/api/admin/staff/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(input)
    });
  },

  async getLatestMigrationSql(): Promise<string> {
    const result = await request<{ sql: string }>('/api/supabase/migration-sql');
    return result.sql;
  },

  async getCurrentUser(): Promise<{ user: User; role: AppRole } | null> {
    try {
      const result = await request<{ user: User | null }>('/api/auth/session');
      return result.user ? { user: result.user, role: result.user.role } : null;
    } catch { return null; }
  },

  async getClientWorkspace(): Promise<{ cartItems: CartItem[]; drafts: OrderDraft[]; updatedAt: string }> {
    return request('/api/client/workspace');
  },

  async saveClientWorkspace(cartItems: CartItem[], drafts: OrderDraft[]): Promise<{ cartItems: CartItem[]; drafts: OrderDraft[]; updatedAt: string }> {
    return request('/api/client/workspace', {
      method: 'PUT',
      body: JSON.stringify({ cartItems, drafts })
    });
  },

  async logout(): Promise<void> {
    try {
      await request('/api/auth/logout', { method: 'POST', body: '{}' });
    } finally {
      clearStoredSessionToken();
      clearLocalDraftsAndCaches();
    }
  },

  async getClients(): Promise<any[]> {
    return request<any[]>('/api/clients');
  },

  async getProspects(): Promise<SalesProspect[]> {
    return request<SalesProspect[]>('/api/prospects');
  },

  async createProspect(data: Omit<SalesProspect, 'id' | 'ownerId' | 'ownerName' | 'lastContactAt' | 'activities' | 'createdAt' | 'updatedAt'>): Promise<SalesProspect> {
    return request<SalesProspect>('/api/prospects', { method: 'POST', body: JSON.stringify(data) });
  },

  async updateProspect(prospectId: string, data: Partial<Pick<SalesProspect, 'facilityName' | 'facilityType' | 'contactName' | 'contactRole' | 'phone' | 'secondaryPhone' | 'city' | 'neighborhood' | 'address' | 'stage' | 'interest' | 'nextContactAt' | 'nextAction' | 'notes'>>): Promise<SalesProspect> {
    return request<SalesProspect>(`/api/prospects/${encodeURIComponent(prospectId)}`, { method: 'PATCH', body: JSON.stringify(data) });
  },

  async deleteProspect(prospectId: string): Promise<void> {
    await request<{ success: boolean }>(`/api/prospects/${encodeURIComponent(prospectId)}`, { method: 'DELETE' });
  },

  async deleteProspectActivity(prospectId: string, activityId: string): Promise<SalesProspect> {
    return request<SalesProspect>(`/api/prospects/${encodeURIComponent(prospectId)}/activities/${encodeURIComponent(activityId)}`, { method: 'DELETE' });
  },

  async convertProspectToClient(prospectId: string): Promise<{ prospect: SalesProspect; clientRecord: ClientRecord }> {
    return request<{ prospect: SalesProspect; clientRecord: ClientRecord }>(`/api/prospects/${encodeURIComponent(prospectId)}/convert`, { method: 'POST', body: JSON.stringify({ confirmed: true }) });
  },

  async addProspectActivity(prospectId: string, data: Omit<ProspectActivity, 'id' | 'contactedAt' | 'sitePhotoUrl' | 'createdById' | 'createdByName'>): Promise<ProspectActivity> {
    return request<ProspectActivity>(`/api/prospects/${encodeURIComponent(prospectId)}/activities`, { method: 'POST', body: JSON.stringify(data) });
  },

  async uploadProspectPhoto(file: File, prospectId: string): Promise<string> {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size < 1 || file.size > 6 * 1024 * 1024) {
      throw new Error('Choisissez une photo JPG, PNG ou WebP de 6 Mo maximum.');
    }
    const upload = await request<{ path: string; signedUrl: string }>('/api/prospects/media-upload-url', {
      method: 'POST',
      body: JSON.stringify({ prospectId, contentType: file.type, fileSize: file.size }),
    });
    const response = await fetch(upload.signedUrl, {
      method: 'PUT',
      headers: { 'cache-control': 'max-age=3600', 'content-type': file.type, 'x-upsert': 'false' },
      body: file,
    });
    if (!response.ok) throw new Error('La photo de la visite n’a pas pu être enregistrée.');
    return upload.path;
  },

  async createClientRecord(data: Omit<ClientRecord, 'id' | 'createdAt' | 'updatedAt' | 'linkedUserId' | 'assignedToCommercialId'>): Promise<ClientRecord> {
    return request<ClientRecord>('/api/clients', { method: 'POST', body: JSON.stringify(data) });
  },

  async importClientRecords(records: Array<Omit<ClientRecord, 'id' | 'createdAt' | 'updatedAt' | 'linkedUserId' | 'assignedToCommercialId'>>): Promise<{ createdCount: number; duplicateCount: number }> {
    return request<{ createdCount: number; duplicateCount: number }>('/api/clients/import', {
      method: 'POST',
      body: JSON.stringify({ records }),
    });
  },

  async updateClientRecord(recordId: string, data: Partial<Omit<ClientRecord, 'id' | 'createdAt' | 'updatedAt' | 'linkedUserId' | 'assignedToCommercialId'>>): Promise<ClientRecord> {
    return request<ClientRecord>(`/api/clients/${encodeURIComponent(recordId)}`, { method: 'PATCH', body: JSON.stringify(data) });
  },

  async linkClientRecordToAccount(recordId: string, userId: string): Promise<ClientRecord> {
    return request<ClientRecord>(`/api/clients/${encodeURIComponent(recordId)}/link-account`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
  },

  async updateClientCreditTerms(clientId: string, terms: Pick<User, 'creditLimit' | 'minimumCreditOrderAmount' | 'paymentTerms' | 'accountStatus'>): Promise<User> {
    return request<User>(`/api/clients/${encodeURIComponent(clientId)}/credit-terms`, {
      method: 'PATCH',
      body: JSON.stringify(terms)
    });
  },

  async assignClientToCommercial(
    clientId: string,
    commercialId: string,
    attribution?: { originType?: 'staff' | 'company' | 'unknown'; originatedByStaffId?: string }
  ): Promise<any> {
    return request<any>(`/api/clients/${clientId}/assign`, {
      method: 'PATCH',
      body: JSON.stringify({ commercialId, ...attribution })
    });
  },

  async createQuote(quoteData: any): Promise<CommercialQuote> {
    return request<CommercialQuote>('/api/quotes', {
      method: 'POST',
      body: JSON.stringify(quoteData)
    });
  },

  async getQuotes(): Promise<CommercialQuote[]> {
    return request<CommercialQuote[]>('/api/quotes');
  },

  async updateQuoteStatus(quoteId: string, status: string): Promise<CommercialQuote> {
    return request<CommercialQuote>(`/api/quotes/${quoteId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status })
    });
  },

  async sendDirectMessage(msgData: any): Promise<DirectMessage> {
    return request<DirectMessage>('/api/messages', {
      method: 'POST',
      body: JSON.stringify(msgData)
    });
  },

  async uploadOrderMessageAttachment(file: File, orderId: string): Promise<DirectMessageAttachment> {
    const contentType = file.type;
    const upload = await request<{ path: string; signedUrl: string }>('/api/messages/media-upload-url', {
      method: 'POST',
      body: JSON.stringify({ orderId, contentType, fileSize: file.size })
    });
    let response: Response;
    try {
      response = await fetch(upload.signedUrl, {
        method: 'PUT',
        headers: {
          'cache-control': 'max-age=3600',
          'content-type': contentType,
          'x-upsert': 'false'
        },
        body: file
      });
    } catch (cause) {
      const error = new Error('L’envoi de la photo a été interrompu. Vérifiez la connexion et réessayez.');
      (error as Error & { cause?: unknown }).cause = cause;
      throw error;
    }
    if (!response.ok) {
      let detail = '';
      try {
        const data = await response.json();
        detail = typeof data?.message === 'string' ? data.message : typeof data?.error === 'string' ? data.error : '';
      } catch {}
      throw new Error(detail || `L’envoi de la photo a échoué (erreur ${response.status}).`);
    }
    return {
      path: upload.path,
      originalName: file.name.slice(0, 120),
      mimeType: contentType as DirectMessageAttachment['mimeType'],
      size: file.size
    };
  },

  async uploadDirectMessageAttachment(file: File): Promise<DirectMessageAttachment> {
    const contentType = file.type;
    const upload = await request<{ path: string; signedUrl: string }>('/api/messages/media-upload-url', {
      method: 'POST',
      body: JSON.stringify({ contentType, fileSize: file.size })
    });
    let response: Response;
    try {
      response = await fetch(upload.signedUrl, {
        method: 'PUT',
        headers: {
          'cache-control': 'max-age=3600',
          'content-type': contentType,
          'x-upsert': 'false'
        },
        body: file
      });
    } catch (cause) {
      const error = new Error('L’envoi de la photo a été interrompu. Vérifiez la connexion et réessayez.');
      (error as Error & { cause?: unknown }).cause = cause;
      throw error;
    }
    if (!response.ok) {
      let detail = '';
      try {
        const data = await response.json();
        detail = typeof data?.message === 'string' ? data.message : typeof data?.error === 'string' ? data.error : '';
      } catch {}
      throw new Error(detail || `L’envoi de la photo a échoué (erreur ${response.status}).`);
    }
    return {
      path: upload.path,
      originalName: file.name.slice(0, 120),
      mimeType: contentType as DirectMessageAttachment['mimeType'],
      size: file.size
    };
  },

  async getDirectMessages(cursor?: { since: number; idsAtCursor: string[] }): Promise<DirectMessage[]> {
    if (!cursor) return request<DirectMessage[]>('/api/messages');
    const params = new URLSearchParams({ since: String(cursor.since) });
    if (cursor.idsAtCursor.length) params.set('excludeIds', cursor.idsAtCursor.join(','));
    return request<DirectMessage[]>(`/api/messages?${params.toString()}`);
  },

  async markDirectMessagesRead(messageIds: string[]): Promise<string[]> {
    const result = await request<{ updatedIds: string[] }>('/api/messages/read', {
      method: 'POST',
      body: JSON.stringify({ messageIds })
    });
    return result.updatedIds;
  },

  async createOrder(customer: Order['customer'], items: CartItem[], idempotencyKey: string, proformaCssApplied = true, applyVolumeDiscount = false): Promise<Order> {
    try {
      return await request<Order>('/api/orders', {
        method: 'POST',
        body: JSON.stringify({ customer, items, idempotencyKey, proformaCssApplied, applyVolumeDiscount })
      });
    } catch (error) {
      const requestStatus = (error as Error & { status?: number }).status;
      if (requestStatus === 0) {
        throw new Error('La connexion a été interrompue avant la confirmation de la commande. Consultez « Mes commandes » avant de réessayer pour éviter un doublon.');
      }
      if (requestStatus !== undefined && requestStatus >= 200 && requestStatus < 300) {
        throw new Error('Le serveur a répondu sans fournir la confirmation lisible de la commande. Consultez « Mes commandes » avant de réessayer pour éviter un doublon.');
      }
      throw error;
    }
  },

  async createOrderForClient(clientId: string, customer: Partial<Order['customer']>, items: CartItem[], idempotencyKey: string, proformaCssApplied = true): Promise<Order> {
    return request<Order>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ clientId, customer, items, idempotencyKey, proformaCssApplied })
    });
  },

  async getOrders(phone?: string): Promise<Order[]> {
    const query = phone ? `?phone=${encodeURIComponent(phone)}` : '';
    return request<Order[]>(`/api/orders${query}`);
  },

  async submitClientRemainderChoice(
    orderId: string,
    choice: import('./types').ClientRemainderChoice,
    note?: string
  ): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/remainder-choice`, {
      method: 'POST',
      body: JSON.stringify({ choice, note })
    });
  },

  async respondToClientRemainderRequest(
    orderId: string,
    requestId: string,
    decision: 'accepted' | 'declined',
    responseNote: string,
  ): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/remainder-requests/${encodeURIComponent(requestId)}/respond`, {
      method: 'POST',
      body: JSON.stringify({ decision, responseNote }),
    });
  },

  async recordPhonePartialAgreement(orderId: string): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/phone-partial-agreement`, {
      method: 'POST',
      body: JSON.stringify({})
    });
  },

  async submitClientOrderChangeRequest(
    orderId: string,
    type: import('./types').ClientOrderChangeRequestType,
    message: string
  ): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/change-requests`, {
      method: 'POST',
      body: JSON.stringify({ type, message })
    });
  },

  async decideClientOrderChangeRequest(
    orderId: string,
    requestId: string,
    decision: 'accepted' | 'rejected' | 'needs_info' | 'completed',
    responseNote?: string
  ): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/change-requests/${encodeURIComponent(requestId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ decision, responseNote })
    });
  },

  async replyClientOrderChangeRequest(orderId: string, requestId: string, message: string): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/change-requests/${encodeURIComponent(requestId)}/reply`, {
      method: 'POST',
      body: JSON.stringify({ message })
    });
  },

  async updateOrderStatus(orderId: string, status: Order['status'], cancellationReason?: string, changeRequestId?: string, decisionResponseNote?: string): Promise<Order> {
    return request<Order>(`/api/orders/${orderId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, cancellationReason, changeRequestId, decisionResponseNote })
    });
  },

  async getOrderDiscountSummary(orderId: string): Promise<OrderDiscountSummary> {
    return request<OrderDiscountSummary>(`/api/orders/${encodeURIComponent(orderId)}/discount`);
  },

  async updateOrderDiscount(orderId: string, discount: { discountType: 'percent' | 'amount'; discountValue: number; note?: string }): Promise<void> {
    await request<{ success: boolean }>(`/api/orders/${encodeURIComponent(orderId)}/discount`, {
      method: 'PATCH',
      body: JSON.stringify(discount)
    });
  },

  async confirmOrderDeliveryFee(orderId: string, details: { deliveryFee: number; expectedDeliveryDate: string }): Promise<void> {
    await request<{ success: boolean }>(`/api/orders/${encodeURIComponent(orderId)}/delivery-fee`, {
      method: 'PATCH',
      body: JSON.stringify(details)
    });
  },

  async updateOrderDeliveryStage(
    orderId: string,
    deliveryStage: DeliveryStage,
    options: { courier?: CourierInfo; deliveryProof?: DeliveryProof } = {}
  ): Promise<Order> {
    return request<Order>(`/api/orders/${orderId}/delivery-stage`, {
      method: 'PATCH',
      body: JSON.stringify({ deliveryStage, ...options })
    });
  },

  async getDeliveryLocationHistory(orderId: string): Promise<DeliveryLocationPoint[]> {
    const result = await request<{ points: DeliveryLocationPoint[] }>(`/api/orders/${encodeURIComponent(orderId)}/live-location`);
    return result.points;
  },

  async createCourierTrackingLink(orderId: string): Promise<{ url: string; expiresAt: string }> {
    const result = await request<{ token: string; expiresAt: string }>(`/api/orders/${encodeURIComponent(orderId)}/tracking-link`, {
      method: 'POST',
      body: '{}'
    });
    return {
      url: new URL(`/courier-track/${encodeURIComponent(result.token)}`, window.location.origin).href,
      expiresAt: result.expiresAt,
    };
  },

  async getCourierTrackingStatus(orderId: string): Promise<{ active: boolean; expiresAt?: string; token?: string; url?: string }> {
    const result = await request<{ active: boolean; expiresAt?: string; token?: string }>(`/api/orders/${encodeURIComponent(orderId)}/tracking-link`);
    return {
      ...result,
      url: result.token ? new URL(`/courier-track/${encodeURIComponent(result.token)}`, window.location.origin).href : undefined,
    };
  },

  async revokeCourierTracking(orderId: string): Promise<void> {
    await request<{ success: boolean }>(`/api/orders/${encodeURIComponent(orderId)}/tracking-link`, { method: 'DELETE' });
  },

  async getCourierTrackingInfo(token: string): Promise<CourierTrackingInfo> {
    return request<CourierTrackingInfo>(`/api/courier-tracking/${encodeURIComponent(token)}`);
  },

  async postCourierTrackingLocation(token: string, point: Pick<DeliveryLocationPoint, 'latitude' | 'longitude' | 'accuracy'>): Promise<void> {
    await request<{ success: boolean }>(`/api/courier-tracking/${encodeURIComponent(token)}`, {
      method: 'POST',
      body: JSON.stringify(point)
    });
  },

  async updateOrderFinance(orderId: string, patch: Partial<Pick<Order,
    'installments' | 'invoices' | 'isPartialDelivery' | 'partialDeliveryNotes' | 'deliveryFulfillments' | 'clientRemainderRequests' | 'remainderClosures' | 'customerOrderNumber'
  >> & {
    courier?: Order['courier'] | null;
    deliveryProof?: Order['deliveryProof'] | null;
    collectionDueDate?: string | null;
  }): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/finance`, {
      method: 'PATCH',
      body: JSON.stringify(patch)
    });
  },

  async correctInvoice(orderId: string, correction: {
    correctionId: string;
    invoiceId: string;
    reason: string;
    issueDate: string;
    customerOrderNumber?: string;
    applyCss?: boolean;
    lineItems: InvoiceLineItem[];
  }): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/finance`, {
      method: 'PATCH',
      body: JSON.stringify({ invoiceCorrection: correction })
    });
  },

  async updateOrderMobilePayment(orderId: string, mobilePayment: import('./types').MobilePaymentDetails): Promise<Order> {
    return request<Order>(`/api/orders/${orderId}/mobile-payment`, {
      method: 'PATCH',
      body: JSON.stringify({ mobilePayment })
    });
  },

  async verifyOrderMobilePayment(orderId: string, decision: MobilePaymentVerificationDecision): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/mobile-payment/verification`, {
      method: 'PATCH',
      body: JSON.stringify(decision)
    });
  },

  async updateOrderExpectedDelivery(orderId: string, expectedDeliveryDate: string, expectedDeliverySlot?: string): Promise<Order> {
    return request<Order>(`/api/orders/${encodeURIComponent(orderId)}/expected-delivery`, {
      method: 'PATCH',
      body: JSON.stringify({ expectedDeliveryDate, expectedDeliverySlot })
    });
  },

  async getAdminStats(): Promise<AdminStats> {
    return request<AdminStats>('/api/admin/stats');
  },

  async getOperatingExpenses(): Promise<OperatingExpense[]> {
    return request<OperatingExpense[]>('/api/admin/expenses');
  },

  async getCourierDirectory(): Promise<Courier[]> {
    const couriers = await request<Courier[]>('/api/admin/couriers');
    const legacyCouriers = getLegacyCouriersForMigration();
    if (legacyCouriers.length === 0) return couriers;
    const migrated = await request<Courier[]>('/api/admin/couriers', {
      method: 'PUT',
      body: JSON.stringify({ couriers: legacyCouriers }),
    });
    clearLegacyCourierDirectory();
    return migrated;
  },

  async saveCourierDirectory(couriers: Courier[]): Promise<Courier[]> {
    return request<Courier[]>('/api/admin/couriers', {
      method: 'PUT',
      body: JSON.stringify({ couriers }),
    });
  },

  async createOperatingExpense(input: {
    date: string;
    category: OperatingExpenseCategory;
    description: string;
    amount: number;
    paymentMethod?: string;
    supplier?: string;
    reference?: string;
  }): Promise<OperatingExpense> {
    return request<OperatingExpense>('/api/admin/expenses', {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  async voidOperatingExpense(id: string, reason: string): Promise<OperatingExpense> {
    return request<OperatingExpense>(`/api/admin/expenses/${encodeURIComponent(id)}/void`, {
      method: 'PATCH',
      body: JSON.stringify({ reason })
    });
  },

  async getCollectionReminders(): Promise<CollectionReminder[]> {
    return request<CollectionReminder[]>('/api/admin/collection-reminders');
  },

  async addCollectionReminder(orderId: string, input: {
    id: string;
    channel: CollectionReminderChannel;
    outcome: CollectionReminderOutcome;
    notes?: string;
    nextFollowUpDate?: string;
  }): Promise<CollectionReminder> {
    return request<CollectionReminder>(`/api/orders/${encodeURIComponent(orderId)}/collection-reminders`, {
      method: 'POST',
      body: JSON.stringify(input)
    });
  },

  async getEvents(since = 0): Promise<AppNotification[]> {
    return request<AppNotification[]>(`/api/events?since=${since}`);
  },

  async sendClientAnnouncement(title: string, message: string): Promise<{
    sentCount: number;
    pushConfigured: boolean;
    pushSentCount: number;
  }> {
    return request<{ sentCount: number; pushConfigured: boolean; pushSentCount: number }>('/api/events/announcement', {
      method: 'POST',
      body: JSON.stringify({ title, message })
    });
  },

  async registerPushSubscription(subscription: PushSubscriptionPayload): Promise<void> {
    await request<{ success: boolean }>('/api/push/subscriptions', {
      method: 'POST',
      body: JSON.stringify({ subscription })
    });
  },

  async removePushSubscription(endpoint: string): Promise<void> {
    await request<{ success: boolean }>('/api/push/unsubscribe', {
      method: 'POST',
      body: JSON.stringify({ endpoint })
    });
  },

  async markNotificationsRead(ids: string[]): Promise<void> {
    await request<{ updated: number }>('/api/events/read', {
      method: 'POST',
      body: JSON.stringify({ ids })
    });
  },

  async getStaffActivityLogs(): Promise<StaffActivityLog[]> {
    return request<StaffActivityLog[]>('/api/admin/logs');
  },

  async clearStaffActivityLogs(): Promise<StaffActivityLog[]> {
    const res = await request<{ success: boolean; logs: StaffActivityLog[] }>('/api/admin/logs', {
      method: 'DELETE'
    });
    return res.logs;
  },

  async getClientPurchaseHistory(clientId: string): Promise<any> {
    return request<any>(`/api/admin/clients/${encodeURIComponent(clientId)}/purchases`);
  },

};


