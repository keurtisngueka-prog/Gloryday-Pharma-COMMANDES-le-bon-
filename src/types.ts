export type AppRole = 'client' | 'Super-Admin' | 'Admin simple' | 'Commercial' | 'Gestionnaire Catalogue' | 'Logistique' | 'Secrétaire';

export type FacilityType = 
  | 'CHU'
  | 'Clinique' 
  | 'Clinique médicale'
  | 'Polyclinique' 
  | 'Hôpital' 
  | 'Centre de santé'
  | 'PMI'
  | 'Laboratoire' 
  | 'Pharmacie' 
  | 'Cabinet médical' 
  | 'Autre';

export type OrderStatus = 'À confirmer' | 'Confirmée' | 'En préparation' | 'Livrée' | 'Annulée';

export interface ProductSpecifications {
  gauge?: string;
  sterility?: 'Stérile' | 'Non stérile' | 'Usage unique';
  latexFree?: boolean;
  shelfLife?: string;
  material?: string;
  packaging?: string;
  storage?: string;
  recommendedUse?: string;
}

export interface ProductVariant {
  label: string;
  price: number; // 0 means "Sur devis"
  originalPrice?: number;
  discountPercentage?: number;
  /** Underlying inventory row when multiple package rows are grouped in the customer catalogue. */
  inventoryProductId?: string;
  inventoryProductName?: string;
  inventoryProductReference?: string;
  availabilityToConfirm?: boolean;
  otherPackagingAvailable?: boolean;
}

export interface InventoryStockEntry {
  sourceRow: number;
  quantity: number;
  lotNumber?: string;
  expiryDate?: string;
  expiryYear?: number;
  expiryRaw?: string;
}

export interface Product {
  id: string;
  /** Human-readable catalogue code, for example GP 326. */
  reference?: string;
  name: string;
  /** Product brand printed on the packaging, separate from the legal manufacturer. */
  brand?: string;
  /** Verified company that manufactures this specific product. */
  manufacturer?: string;
  /** Trading company that supplies this product to Gloryday Pharma; kept internal. */
  supplier?: string;
  /** Page or catalog URL documenting the product image/manufacturer. */
  imageSourceUrl?: string;
  category: string;
  subcategory?: string;
  specialty?: string;
  specifications?: ProductSpecifications;
  variants: ProductVariant[];
  status: 'disponible' | 'rupture';
  /** Public, quantity-free hint: the customer may order, but staff must confirm availability. */
  availabilityToConfirm?: boolean;
  image?: string;
  thumbnailUrl?: string;
  galleryImages?: string[];
  pdfNoticeUrl?: string;
  pdfNoticeName?: string;
  description?: string;
  /** Manufacturer-sourced or operator-reviewed instructions for using the product. */
  modeOfOperation?: string;
  /** Flags labels whose sale unit was not stated explicitly in the source inventory. */
  packagingNeedsReview?: boolean;
  /** Distinguishes a counted zero from a blank count in the source inventory. */
  stockCountStatus?: 'counted' | 'not_recorded';
  /** Source stock rows retained for the prepared opening-stock import. */
  inventoryStockEntries?: InventoryStockEntry[];
  isPromotion?: boolean;
  /** Optional last day of a product promotion, in Gabon local time. */
  promotionEndDate?: string;
  /** Customer-visible conditions attached to a product promotion. */
  promotionTerms?: string;
  isQuote?: boolean;
  price?: number;
  originalPrice?: number;
  discountPercentage?: number;
  quantityAvailable?: number;
  stockQuantity?: number;
  alertThreshold?: number;
  lowStockAlertThreshold?: number;
  purchasePrice?: number;
  /** True only after an authorized operator explicitly confirms the recorded cost. */
  purchasePriceVerified?: boolean;
  hasPhysicalStock?: boolean;
}

export interface PackItem {
  productId?: string;
  productName: string;
  variant?: string;
  quantity: number;
}

export interface Pack {
  id: string;
  title: string;
  description: string;
  price: number;
  items: PackItem[];
  image: string;
  thumbnailUrl?: string;
  posterLayout?: 1 | 2 | 4;
  endDate?: string;
  active: boolean;
}

export interface CartItem {
  productId: string;
  productReference?: string;
  productName: string;
  category: string;
  variant: string;
  price: number; // 0 = sur devis
  quantity: number;
  isQuote: boolean;
  availabilityToConfirm?: boolean;
  otherPackagingAvailable?: boolean;
  isDeferredStock?: boolean;
  /** Quantity reserved for this order during checkout; never exposed as global inventory. */
  stockReservedQuantity?: number;
  /** Stock count and shortage snapshot captured when an order could not be fully reserved. */
  stockAvailableAtOrder?: number;
  stockRequestedAtOrder?: number;
  stockShortfallAtOrder?: number;
  discountPercent?: number;
  savings?: number;
}

export interface Coordinates {
  lat: number;
  lng: number;
  accuracy?: number;
  source?: 'checkout' | 'neighborhood' | 'prospecting';
}

export interface MobilePaymentDetails {
  provider: 'airtel_money' | 'moov_money';
  merchantPhone: string;
  paymentType?: 'total' | 'partial';
  transactionReference?: string;
  senderPhone?: string;
  isPrePaid?: boolean;
  validatedAt?: string;
  validatedBy?: string;
  screenshotUrl?: string;
  status?: 'pending' | 'submitted' | 'verified' | 'failed';
  amount?: number;
  plannedRemainderDueDate?: string;
  ussdDialCode?: string;
  operatorNotes?: string;
}

export interface CustomerInfo {
  facilityName: string;
  invoiceName?: string;
  facilityType?: FacilityType;
  facilityTypeOther?: string;
  contactName: string;
  directorName?: string;
  phone: string;
  companyPhone?: string;
  secondaryPhone?: string;
  deliveryAddress: string;
  /** Optional customer-side purchase order reference (NB commande client). */
  customerOrderNumber?: string;
  neighborhoodId?: string;
  neighborhoodName?: string;
  /** True when the delivery cost is outside configured zones and must be confirmed by staff. */
  deliveryFeePending?: boolean;
  notes?: string;
  deliveryMode: 'livraison' | 'retrait';
  paymentMethod: 'especes' | 'airtel_money' | 'moov_money' | 'virement' | 'cheque' | 'en_compte';
  mobilePayment?: MobilePaymentDetails;
  coordinates?: Coordinates;
  googleMapsUrl?: string;
  city?: string;
  deliveryFee?: number;
}

export interface OrderItem {
  productId: string;
  productReference?: string;
  productName: string;
  category?: string;
  variant: string;
  price: number;
  quantity: number;
  total: number;
  isQuote: boolean;
  isDeferredStock?: boolean;
  /** Quantity removed from available stock when the order was created. */
  stockReservedQuantity?: number;
  /** Additional quantity reserved for this deferred line from later receipts. */
  stockAllocatedQuantity?: number;
  /** Customer-safe count confirmed for this order, derived from this line's reservations only. */
  quantityConfirmedForOrder?: number;
  /** Stock count and shortage snapshot captured when an order could not be fully reserved. */
  stockAvailableAtOrder?: number;
  stockRequestedAtOrder?: number;
  stockShortfallAtOrder?: number;
  discountPercent?: number;
  savings?: number;
  /** Share of an order-wide discount distributed across this line. */
  orderDiscountShare?: number;
}

export interface DeliveryFulfillmentLine {
  itemIndex: number;
  quantity: number;
  /** Explicitly records fulfillment without reducing inventory reserved at checkout. */
  soldWithoutStockReservation?: boolean;
}

export interface DeliveryFulfillment {
  id: string;
  fulfilledAt: string;
  lines: DeliveryFulfillmentLine[];
  notes?: string;
  recordedById: string;
  recordedByName: string;
}

export type ClientRemainderChoice = 'continue_partial' | 'wait_for_restock' | 'cancel_remaining' | 'request_equivalent';

export interface ClientRemainderRequest {
  id: string;
  choice: ClientRemainderChoice;
  /** Records whether the client chose in-app or staff documented consent by phone. */
  source?: 'client' | 'telephone';
  note?: string;
  requestedAt: string;
  requestedByName: string;
  status: 'pending' | 'reviewed';
  /** Explicit team decision; historical reviewed requests may not have this field. */
  decision?: 'accepted' | 'declined';
  reviewedAt?: string;
  reviewedByName?: string;
  responseNote?: string;
}

/** Staff record of a customer-approved cancellation of unavailable line quantities. */
export interface OrderRemainderClosure {
  id: string;
  itemIndex: number;
  productName: string;
  variant?: string;
  quantity: number;
  quantityBefore: number;
  quantityAfter: number;
  lineTotalBefore: number;
  lineTotalAfter: number;
  contactMethod: 'telephone' | 'client_request';
  agreedByName: string;
  note: string;
  agreedAt: string;
  recordedById: string;
  recordedByName: string;
}

export type ClientOrderChangeRequestType = 'modification' | 'annulation';
export type ClientOrderChangeRequestStatus = 'pending' | 'needs_info' | 'accepted' | 'rejected' | 'completed';

export interface ClientOrderChangeSnapshot {
  capturedAt: string;
  status: string;
  estimatedTotal: number;
  expectedDeliveryDate?: string;
  deliveryAddress?: string;
  items: Array<Pick<OrderItem, 'productName' | 'variant' | 'quantity' | 'price' | 'total'>>;
}

export interface ClientOrderChangeRequest {
  id: string;
  type: ClientOrderChangeRequestType;
  message: string;
  requestedAt: string;
  requestedById: string;
  requestedByName: string;
  status: ClientOrderChangeRequestStatus;
  decision?: 'accepted' | 'rejected' | 'needs_info';
  decidedAt?: string;
  decidedByName?: string;
  responseNote?: string;
  beforeSnapshot?: ClientOrderChangeSnapshot;
  afterSnapshot?: ClientOrderChangeSnapshot;
  clientReply?: { message: string; sentAt: string; sentByName: string };
  clarificationHistory?: Array<{
    requestedAt: string;
    requestedByName: string;
    message: string;
    reply?: { message: string; sentAt: string; sentByName: string };
  }>;
}

export interface InvoiceLineItem {
  itemIndex: number;
  productId: string;
  productReference?: string;
  productName: string;
  variant: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  savings?: number;
  discountPercent?: number;
  isQuote?: boolean;
  /** Product added as part of a traceable invoice correction; it does not alter order stock. */
  isAddedToInvoice?: boolean;
}

export type DeliveryStage = 'preparation' | 'picked_up' | 'in_transit' | 'delivered';

export interface CourierInfo {
  courierId?: string;
  name: string;
  phone: string;
  vehicle: string;
  matricule: string;
  currentZone?: string;
  estimatedTime?: string;
}

export interface Courier extends CourierInfo {
  id: string;
  active: boolean;
  assignedOrdersCount?: number;
}

export interface PaymentInstallment {
  id: string;
  type: 'acompte' | 'solde';
  amount: number;
  paymentMethod: 'especes' | 'airtel_money' | 'moov_money' | 'virement' | 'cheque';
  transactionReference?: string;
  /** Request-only marker; the server requires it and persists only the verification timestamp. */
  verificationConfirmed?: boolean;
  /** Set by the server after staff attests actual receipt of the payment. */
  verificationConfirmedAt?: string;
  status: 'en_attente' | 'valide' | 'rejete';
  paidAt: string;
  validatedBy?: string;
}

export interface MobilePaymentVerificationDecision {
  approved: boolean;
  /** Required when approving; the staff member confirms they checked the operator or bank record. */
  verificationConfirmed?: boolean;
  /** Required when refusing, so the client sees why the reference could not be confirmed. */
  reason?: string;
}

export type CollectionReminderChannel = 'telephone' | 'whatsapp' | 'sms' | 'email' | 'site' | 'visite' | 'autre';
export type CollectionReminderOutcome =
  | 'client_joint'
  | 'message_envoye'
  | 'message_prepare'
  | 'sans_reponse'
  | 'promesse_paiement'
  | 'contestation'
  | 'autre';

export interface CollectionReminder {
  id: string;
  orderId: string;
  orderReference: string;
  clientId?: string;
  clientName: string;
  occurredAt: string;
  channel: CollectionReminderChannel;
  outcome: CollectionReminderOutcome;
  notes?: string;
  nextFollowUpDate?: string;
  recordedById: string;
  recordedByName: string;
  recordedByRole: AppRole;
}

export interface InvoiceRecord {
  id: string;
  orderId: string;
  orderReference: string;
  type: 'facture' | 'avoir';
  number: string;
  issueDate: string;
  clientFacilityName: string;
  customerOrderNumber?: string;
  tvaRate: number;
  tvaAmount: number;
  /** CSS rate and amount are stored separately from TVA. */
  cssRate?: number;
  cssAmount?: number;
  totalHT: number;
  totalTTC: number;
  /** Immutable item snapshot. For partial deliveries only delivered, unbilled quantities are included. */
  lineItems?: InvoiceLineItem[];
  deliveryFee?: number;
  /** Whether the Gloryday company stamp should appear on the generated PDF. */
  includeStamp?: boolean;
  reason?: string;
  /** Links an avoir or replacement invoice to the issued document being corrected. */
  correctionGroupId?: string;
  correctionOfInvoiceId?: string;
  /** Set on the old invoice when a correction pair replaces it. */
  correctedByInvoiceId?: string;
  correctedAt?: string;
  correctionReason?: string;
}

export interface DeliveryProof {
  receivedBy: string;
  receiptReference?: string;
  signatureUrl?: string;
  photoUrl?: string;
  timestamp: string;
}

export type OrderTimelineEventType = 'order_received' | 'status_changed' | 'courier_assigned' | 'delivery_stage' | 'delivery_fulfillment' | 'remainder_closed';

export interface OrderTimelineEvent {
  id: string;
  type: OrderTimelineEventType;
  label: string;
  timestamp: string;
  description?: string;
}

export interface DeliveryLocationPoint {
  latitude: number;
  longitude: number;
  accuracy: number;
  recordedAt: string;
}

export interface CourierTrackingInfo {
  orderReference: string;
  courierName: string;
  facilityName: string;
  deliveryAddress: string;
  neighborhoodName?: string;
  destinationCoordinates?: {
    lat: number;
    lng: number;
  };
  contactName: string;
  contactPhone: string;
  expiresAt: string;
}

export interface OrderDraft {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  items: CartItem[];
  customerInfo: Partial<CustomerInfo>;
  notes?: string;
  status: 'offline_saved' | 'ready_to_sync' | 'synced';
  totalAmount: number;
  itemsCount: number;
  autoSaved?: boolean;
}

export interface Order {
  id: string;
  reference: string; // GP-2026-00001
  /** Purchase order number supplied by the client, printed on the delivery note. */
  customerOrderNumber?: string;
  idempotencyKey?: string;
  createdAt: string;
  /** Supabase row version used to reject stale concurrent order updates. */
  updatedAt?: string;
  userId?: string;
  /** Stable client directory identity, including before a login account exists. */
  clientRecordId?: string;
  createdByUserId?: string;
  createdByName?: string;
  createdByRole?: AppRole;
  customer: CustomerInfo;
  items: OrderItem[];
  estimatedTotal: number;
  /** Optional 1% CSS line shown on the proforma; final invoices calculate tax independently. */
  proformaCssApplied?: boolean;
  orderDiscountAmount?: number;
  orderDiscountType?: 'percent' | 'amount';
  orderDiscountValue?: number;
  orderDiscountUpdatedAt?: string;
  orderDiscountUpdatedBy?: string;
  hasQuoteItems: boolean;
  status: OrderStatus;
  /** Customer-visible, timestamped order and delivery milestones. */
  timelineEvents?: OrderTimelineEvent[];
  cancellationReason?: string;
  isPaid: boolean;
  amountPaid?: number;
  /** Confirmed balance carried forward from older orders before installment history was introduced. */
  legacyPaidAmount?: number;
  collectionDueDate?: string;
  installments?: PaymentInstallment[];
  invoices?: InvoiceRecord[];
  deliveryProof?: DeliveryProof;
  isPartialDelivery?: boolean;
  partialDeliveryNotes?: string;
  deliveryFulfillments?: DeliveryFulfillment[];
  clientRemainderRequests?: ClientRemainderRequest[];
  remainderClosures?: OrderRemainderClosure[];
  /** Formal client requests to change or cancel an order, with a recorded team decision. */
  clientOrderChangeRequests?: ClientOrderChangeRequest[];
  pdfUrl?: string;
  assignedCommercialId?: string;
  /** Acquisition source captured when the order is created; distinct from the current account manager. */
  clientOriginType?: 'staff' | 'company' | 'unknown';
  clientOriginStaffId?: string;
  clientOriginStaffName?: string;
  mobilePayment?: MobilePaymentDetails;
  deliveryStage?: DeliveryStage;
  stockReserved?: boolean;
  /** Idempotency ledger for receipts already linked to this order. */
  stockReplenishmentReceiptIds?: string[];
  /** True when the order was placed through the non-stock-affecting demo account. */
  isDemoOrder?: boolean;
  courier?: CourierInfo;
  courierTrackingToken?: string;
  courierTrackingExpiresAt?: string;
  deliveryZone?: string;
  deliveryEstimated?: string;
  expectedDeliveryDate?: string;
  expectedDeliverySlot?: string;
  deliveryFee?: number;
  lastWhatsAppNotifiedStage?: string;
  whatsappLogs?: WhatsAppNotificationLog[];
}

export interface OrderDiscountSummary {
  baseSubtotal: number;
  currentDiscountAmount: number;
  discountType?: 'percent' | 'amount';
  discountValue?: number;
  deliveryMode: CustomerInfo['deliveryMode'];
  neighborhoodId?: string;
  baseDeliveryFee: number;
  hasInvoice: boolean;
  isCancelled: boolean;
}

export interface WhatsAppNotificationLog {
  id: string;
  stage: DeliveryStage;
  stageLabel: string;
  recipientRole: 'client' | 'coursier';
  recipientPhone: string;
  recipientName: string;
  timestamp: string;
  status: 'sent' | 'delivered' | 'failed';
  messagePreview: string;
  triggeredBy: string;
}

export type JobTitle = 'directeur' | 'docteur' | 'charge_commandes' | 'pharmacien' | 'autre';
export type DirectorApprovalStatus = 'pending' | 'approved' | 'rejected';
export type ClientAccountStatus = 'actif' | 'en_attente' | 'suspendu' | 'bloque';
export type PaymentTerms = 'comptant' | '15_jours' | '30_jours' | '60_jours' | 'acompte_solde';

export interface HealthcareStructure {
  id: string;
  name: string;
  type: FacilityType;
  maxAccounts: number;
  city: string;
  deliveryAddress?: string;
  createdAt: string;
  directorName?: string;
  directorPhone?: string;
  directorUserId?: string;
}

export interface StockBatch {
  id: string;
  productId: string;
  productName?: string;
  lotNumber: string;
  expiryDate?: string;
  /** True only when the product is confirmed to have no expiry date. */
  expiryNotApplicable?: boolean;
  quantity: number;
  initialQuantity?: number;
  quantityRemaining?: number;
  quantityDestroyed?: number;
  purchasePrice?: number;
  supplierName?: string;
  supplierReference?: string;
  receivedDate: string;
  receivedBy?: string;
  receivedById?: string;
  status?: 'disponible' | 'quarantaine' | 'perime' | 'detruit';
  statusReason?: string;
  statusUpdatedAt?: string;
  statusUpdatedBy?: string;
  isArchived?: boolean;
}

export interface StockAdjustmentMetadata {
  lotNumber?: string;
  expiryDate?: string;
  expiryNotApplicable?: boolean;
}

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  lotNumber?: string;
  reference?: string;
  type: 'entree' | 'sortie_commande' | 'perte_casse' | 'ajustement' | 'retour';
  quantity: number;
  previousQuantity: number;
  newQuantity: number;
  reason: string;
  date: string;
  performedBy: string;
  performedById?: string;
  performedByRole?: AppRole;
}

export type OperatingExpenseCategory =
  | 'transport'
  | 'loyer'
  | 'salaires'
  | 'communication'
  | 'fournitures'
  | 'frais_bancaires'
  | 'autre';

export interface OperatingExpense {
  id: string;
  date: string;
  category: OperatingExpenseCategory;
  description: string;
  amount: number;
  paymentMethod?: string;
  supplier?: string;
  reference?: string;
  status: 'active' | 'annulee';
  recordedById: string;
  recordedByName: string;
  createdAt: string;
  voidedAt?: string;
  voidedById?: string;
  voidedByName?: string;
  voidReason?: string;
}

export interface Supplier {
  id: string;
  name: string;
  contactPerson: string;
  phone: string;
  email?: string;
  country: string;
  leadTimeDays?: number;
}

export interface PurchaseOrder {
  id: string;
  reference: string;
  supplierId: string;
  supplierName: string;
  createdAt: string;
  expectedDeliveryDate?: string;
  status: 'brouillon' | 'commande' | 'recu' | 'annule';
  items: { productId: string; productName: string; quantity: number; unitPrice: number }[];
  totalAmount: number;
}

export interface User {
  id: string;
  /** Login identifier. Kept separate from the facility's public contact number. */
  phone: string;
  companyPhone?: string;
  secondaryPhone?: string;
  facilityName: string;
  invoiceName?: string;
  contactName?: string;
  directorName?: string;
  facilityType?: FacilityType;
  facilityTypeOther?: string;
  role: AppRole;
  createdAt: string;
  email?: string;
  avatarUrl?: string;
  authProvider?: 'credentials' | 'google';
  /** Demo accounts can place orders without reserving real inventory. */
  isDemoAccount?: boolean;
  jobTitle?: JobTitle;
  directorApprovalStatus?: DirectorApprovalStatus;
  structureId?: string;
  accountStatus?: ClientAccountStatus;
  creditLimit?: number;
  minimumCreditOrderAmount?: number;
  outstandingBalance?: number;
  paymentTerms?: PaymentTerms;
  notes?: string;
  isMergedInto?: string;
  assignedToCommercialId?: string;
  assignedToCommercialName?: string;
  /** Acquisition origin, distinct from the current sales owner. */
  originType?: 'staff' | 'company' | 'unknown';
  originatedByStaffId?: string;
  originatedByStaffName?: string;
  coordinates?: Coordinates;
  city?: string;
  neighborhoodName?: string;
  deliveryAddress?: string;
  neighborhoodId?: string;
  deliveryInstructions?: string;
  googleMapsUrl?: string;
  lastActiveAt?: string;
  lastOrderDate?: string;
  totalOrdersCount?: number;
  totalSpent?: number;
  permissions?: StaffPermission[];
}

export interface ClientRecord {
  id: string;
  facilityName: string;
  invoiceName?: string;
  facilityType?: FacilityType;
  facilityTypeOther?: string;
  contactName: string;
  directorName?: string;
  companyPhone: string;
  secondaryPhone?: string;
  city?: string;
  deliveryAddress?: string;
  deliveryInstructions?: string;
  linkedUserId?: string;
  assignedToCommercialId?: string;
  /** Person who brought this client into the business; kept separate from the current account owner. */
  originatedByStaffId?: string;
  originatedByStaffName?: string;
  originType?: 'staff' | 'company' | 'unknown';
  createdAt: string;
  updatedAt: string;
}

export type ProspectStage = 'a_contacter' | 'contacte' | 'a_relancer' | 'interesse' | 'client' | 'non_interesse';
export type ProspectContactChannel = 'telephone' | 'visite' | 'whatsapp' | 'email' | 'autre';
export type ProspectSource = 'a_preciser' | 'visite_terrain' | 'appel_entrant' | 'recommandation' | 'reseaux' | 'autre';

export interface ProspectActivity {
  id: string;
  contactedAt: string;
  channel: ProspectContactChannel;
  contactPerson?: string;
  outcome: string;
  note?: string;
  nextContactAt?: string;
  nextAction?: string;
  sitePhotoPath?: string;
  sitePhotoUrl?: string;
  coordinates?: Coordinates;
  createdById: string;
  createdByName: string;
}

/** Shared team record for a facility that is being prospected before it becomes a client. */
export interface SalesProspect {
  id: string;
  facilityName: string;
  facilityType?: string;
  contactName: string;
  contactRole?: string;
  phone: string;
  secondaryPhone?: string;
  city?: string;
  neighborhood?: string;
  address?: string;
  source?: ProspectSource;
  stage: ProspectStage;
  interest: 'faible' | 'moyen' | 'fort';
  ownerId: string;
  ownerName: string;
  lastContactAt?: string;
  nextContactAt?: string;
  nextAction?: string;
  notes?: string;
  clientRecordId?: string;
  convertedAt?: string;
  convertedByName?: string;
  activities: ProspectActivity[];
  createdAt: string;
  updatedAt: string;
}

export interface CommercialQuote {
  id: string;
  reference: string; // DEV-2026-0001
  createdAt: string;
  validUntil: string;
  commercialId: string;
  commercialName: string;
  customerId: string;
  clientRecordId?: string;
  /** Present when the quote was prepared for a prospect before conversion to a client. */
  prospectId?: string;
  customer: CustomerInfo;
  items: OrderItem[];
  subtotal: number;
  discountType: 'percent' | 'amount';
  discountValue: number;
  discountAmount: number;
  /** Optional CSS/C2S choice stored with this commercial proforma. */
  cssApplied?: boolean;
  cssAmount?: number;
  finalTotal: number;
  status: 'Brouillon' | 'Transmis' | 'Accepté' | 'Refusé';
  notes?: string;
}

export interface MediaItem {
  id: string;
  filename: string;
  originalName: string;
  mimeType: string;
  size: number;
  width: number;
  height: number;
  url: string;
  thumbnailUrl: string;
  uploadedBy?: string;
  createdAt: string;
  tags?: string[];
}

export interface DirectMessageAttachment {
  path: string;
  originalName: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  size: number;
  signedUrl?: string;
}

export interface DirectMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderRole?: AppRole;
  recipientId?: string;
  recipientFacilityName?: string;
  recipientPhone?: string;
  senderPhone?: string;
  orderId?: string;
  orderReference?: string;
  subject: string;
  content: string;
  attachments?: DirectMessageAttachment[];
  isRead?: boolean;
  channel: 'in_app' | 'whatsapp' | 'both';
  createdAt: string;
}

export interface AppNotification {
  id: string;
  timestamp: string;
  type: 'order_created' | 'status_changed' | 'payment_updated' | 'account_terms_updated' | 'quote_created' | 'inactivity_reminder' | 'admin_message' | 'promotion' | 'password_recovery' | 'prospect_followup';
  title?: string;
  orderId?: string;
  orderReference?: string;
  message: string;
  userId?: string;
  targetRole: AppRole | 'all';
  read?: boolean;
  actionUrl?: string;
  productId?: string;
  prospectId?: string;
  discountBadge?: string;
}

export interface ClientPurchaseStats {
  clientId: string;
  facilityName: string;
  contactName: string;
  phone: string;
  facilityType: FacilityType;
  totalOrders: number;
  totalSpent: number;
  averageOrderValue: number;
  lastOrderDate: string;
  preferredPaymentMethod: string;
  topOrderedProducts: { name: string; quantity: number; revenue: number }[];
  isInactive10Days: boolean;
  orderStatusCounts: Record<OrderStatus, number>;
}

export type StaffPermission =
  /** Legacy aggregate grant. Expanded to individual catalogue/stock permissions on load. */
  | 'catalog_stock'
  | 'catalog_view'
  | 'catalog_manage'
  | 'packs_manage'
  | 'stock_view'
  | 'stock_receive'
  | 'stock_adjust'
  | 'stock_batches_manage'
  | 'stock_availability_manage'
  | 'stock_costs_view'
  | 'stock_costs_manage'
  | 'stock_export'
  | 'orders_view'
  | 'orders_create_for_client'
  /** Legacy aggregate grant. Expanded to individual order/finance permissions on load. */
  | 'orders_manage'
  | 'orders_confirm'
  | 'orders_cancel'
  /** Legacy combined status grant. */
  | 'orders_status_manage'
  | 'orders_finance_view'
  | 'orders_finance_manage'
  | 'orders_invoice_correct'
  | 'payments_manage'
  | 'quotes_view'
  | 'quotes_manage'
  | 'clients_view'
  | 'clients_manage'
  | 'clients_credit_manage'
  | 'messages_view'
  | 'messages_send'
  | 'campaigns_manage'
  | 'logistics_view'
  | 'logistics_manage'
  | 'receivables_view'
  | 'receivables_payments_manage'
  | 'receivables_reminders_manage'
  | 'finance_view'
  | 'expenses_manage'
  | 'stats_view'
  | 'audit_view'
  | 'settings_manage';

export interface VolumeDiscountSettings {
  enabled: boolean;
  tier1Qty: number;
  tier1Percent: number;
  tier2Qty: number;
  tier2Percent: number;
  tier3Qty: number;
  tier3Percent: number;
}

export interface StaffActivityStats {
  ordersProcessed: number;
  quotesManaged: number;
  deliveriesHandled: number;
  lastLoginAt?: string;
}

export type StaffLogCategory = 'stock_price' | 'orders' | 'finance' | 'access' | 'system';

export type StaffLogSeverity = 'info' | 'warning' | 'critical';

export interface StaffActivityLog {
  id: string;
  userId: string;
  actionType: string;
  entityType: 'product' | 'order' | 'staff' | 'settings' | 'quote' | 'client' | string;
  entityId: string;
  details: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  actorRole: AppRole;
  category: StaffLogCategory;
  severity: StaffLogSeverity;
  actionLabel: string;
  targetType: 'product' | 'order' | 'staff' | 'settings' | 'quote' | 'expense';
  targetId?: string;
  targetLabel: string;
  previousValue?: string;
  newValue?: string;
}

export interface ClientPurchasedProductSummary {
  productId: string;
  productName: string;
  variant: string;
  totalQuantity: number;
  totalRevenue: number;
  ordersCount: number;
  lastPurchasedAt: string;
}

export interface ClientPurchaseHistoryRecord {
  clientId: string;
  facilityName: string;
  facilityType: FacilityType | string;
  contactName: string;
  phone: string;
  deliveryAddress: string;
  totalOrdersCount: number;
  totalSpent: number;
  paidAmount: number;
  unpaidAmount: number;
  averageOrderValue: number;
  firstOrderDate: string | null;
  lastOrderDate: string | null;
  daysSinceLastOrder: number;
  isInactive10Days: boolean;
  orders: Order[];
  purchasedProducts: ClientPurchasedProductSummary[];
}

export interface AdminStats {
  totalRevenue: number;
  ordersToConfirm: number;
  monthOrdersCount: number;
  averageBasket: number;
  totalClients: number;
  pendingPaymentAmount: number;
  salesLast14Days: { date: string; amount: number; count: number }[];
  ordersByStatus: Record<OrderStatus, number>;
  topProducts: { name: string; quantity: number; revenue: number }[];
  priorityOrders: Order[];
  inactiveClientsCount: number;
  clientPurchases?: ClientPurchaseStats[];
  volumeDiscounts?: VolumeDiscountSettings;
}



