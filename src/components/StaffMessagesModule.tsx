import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Camera, FileText, Inbox, LoaderCircle, MessageCircle, RefreshCw, Search, ExternalLink, ReceiptText, ImagePlus, Send, X } from 'lucide-react';
import { api } from '../api';
import type { ClientOrderChangeRequest, DirectMessage, DirectMessageAttachment, Order } from '../types';
import { DirectMessagingModal } from './DirectMessagingModal';
import { OrderChangeRequestsPanel } from './OrderChangeRequestsPanel';
import { advanceDirectMessageCursor, mergeDirectMessages, type DirectMessageCursor } from '../utils/directMessagePolling';

interface StaffMessagesModuleProps {
  clients: any[];
  orders?: Order[];
  canSend: boolean;
  canReviewModification?: boolean;
  canReviewCancellation?: boolean;
  compact?: boolean;
  initialConversationId?: string;
  onOpenAll?: (conversationId?: string) => void;
  onOpenRelatedOrder?: (orderReference: string) => void;
  onOpenRelatedInvoices?: (order: Order) => void;
  onDecideChangeRequest?: (orderId: string, request: ClientOrderChangeRequest, decision: 'accepted' | 'rejected' | 'needs_info' | 'completed', responseNote: string) => Promise<void>;
}

interface ClientConversation {
  id: string;
  clientId: string;
  clientName: string;
  facilityName: string;
  phone?: string;
  orderId?: string;
  orderReference?: string;
  subject: string;
  messages: DirectMessage[];
  latest: DirectMessage;
  requestLabel?: string;
}

function formatMessageDate(value: string): string {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? date.toLocaleString('fr-FR', { timeZone: 'Africa/Libreville', dateStyle: 'medium', timeStyle: 'short' })
    : 'Date indisponible';
}

function conversationSubject(subject: string): string {
  return subject.replace(/^(?:(?:re|fw)\s*:\s*)+/i, '').trim() || 'Discussion';
}

function getClientId(message: DirectMessage): string {
  return message.senderRole === 'client' || message.recipientId === 'staff'
    ? message.senderId
    : message.recipientId || message.senderId;
}

function groupMessages(messages: DirectMessage[], clients: any[]): ClientConversation[] {
  const grouped = new Map<string, DirectMessage[]>();

  for (const message of messages) {
    const clientId = getClientId(message);
    const subjectKey = conversationSubject(message.subject).toLocaleLowerCase('fr');
    const topic = message.orderId ? `order:${message.orderId}` : `subject:${subjectKey}`;
    const id = `${clientId}:${topic}`;
    const conversationMessages = grouped.get(id) || [];
    conversationMessages.push(message);
    grouped.set(id, conversationMessages);
  }

  return Array.from(grouped, ([id, groupedMessages]) => {
    const sortedMessages = [...groupedMessages].sort((left, right) => left.createdAt.localeCompare(right.createdAt));
    const latest = sortedMessages[sortedMessages.length - 1];
    const clientId = getClientId(latest);
    const clientRecord = clients.find(client => client.id === clientId || client.userId === clientId);
    const clientMessage = [...sortedMessages].reverse().find(message => message.senderRole === 'client' || message.senderId === clientId);
    const staffMessage = [...sortedMessages].reverse().find(message => message.senderId !== clientId);
    const clientName = clientRecord?.contactName || clientMessage?.senderName || staffMessage?.recipientFacilityName || 'Client';
    const facilityName = clientRecord?.facilityName || staffMessage?.recipientFacilityName || clientName;
    const requestMessage = [...sortedMessages].reverse().find(message => /demande (?:de modification|d’annulation|d'annulation)/i.test(conversationSubject(message.subject)));
    const requestLabel = requestMessage
      ? `${latest.senderRole === 'client' || latest.senderId === clientId ? 'À traiter' : 'Réponse envoyée'} · ${/modification/i.test(requestMessage.subject) ? 'modification' : 'annulation'}`
      : undefined;

    return {
      id,
      clientId,
      clientName,
      facilityName,
      phone: clientRecord?.phone || clientMessage?.senderPhone || staffMessage?.recipientPhone,
      orderId: latest.orderId || sortedMessages.find(message => message.orderId)?.orderId,
      orderReference: latest.orderReference || sortedMessages.find(message => message.orderReference)?.orderReference,
      subject: conversationSubject(sortedMessages[0].subject),
      messages: sortedMessages,
      latest,
      requestLabel,
    };
  }).sort((left, right) => right.latest.createdAt.localeCompare(left.latest.createdAt));
}

export const StaffMessagesModule: React.FC<StaffMessagesModuleProps> = ({
  clients,
  orders = [],
  canSend,
  canReviewModification = false,
  canReviewCancellation = false,
  compact = false,
  initialConversationId,
  onOpenAll,
  onOpenRelatedOrder,
  onOpenRelatedInvoices,
  onDecideChangeRequest,
}) => {
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'all' | 'unread' | 'orders' | 'general'>('all');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(initialConversationId || null);
  const [mobileConversationOpen, setMobileConversationOpen] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [replyImages, setReplyImages] = useState<Array<{ id: string; file: File; preview: string; uploaded?: DirectMessageAttachment }>>([]);
  const [replyError, setReplyError] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const replyPreviewUrls = useRef(new Set<string>());
  const [newMessageTarget, setNewMessageTarget] = useState<any | null>(null);
  const [newMessageClientId, setNewMessageClientId] = useState('');
  const [showNewMessageSelector, setShowNewMessageSelector] = useState(false);
  const messageCursor = useRef<DirectMessageCursor | undefined>(undefined);
  const refreshInFlight = useRef(false);
  const lastFullRefreshAt = useRef(0);

  const refresh = useCallback(async (quiet = false) => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const fullRefresh = !quiet || !messageCursor.current || Date.now() - lastFullRefreshAt.current >= 10 * 60 * 1000;
      const incoming = await api.getDirectMessages(fullRefresh ? undefined : messageCursor.current);
      messageCursor.current = advanceDirectMessageCursor(incoming, fullRefresh ? undefined : messageCursor.current);
      setMessages(previous => fullRefresh ? mergeDirectMessages([], incoming) : mergeDirectMessages(previous, incoming));
      if (fullRefresh) lastFullRefreshAt.current = Date.now();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Les conversations ne sont pas disponibles.');
    } finally {
      refreshInFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const refreshWhenVisible = () => {
      if (document.visibilityState === 'visible') void refresh(true);
    };
    const intervalId = window.setInterval(refreshWhenVisible, 10_000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [refresh]);

  useEffect(() => () => {
    replyPreviewUrls.current.forEach(url => URL.revokeObjectURL(url));
    replyPreviewUrls.current.clear();
  }, []);

  const conversations = useMemo(() => {
    const grouped = groupMessages(messages, clients);
    const normalizedQuery = query.trim().toLocaleLowerCase('fr');
    return grouped.filter(conversation => {
      const matchesScope = scope === 'all'
        || (scope === 'unread' && conversation.messages.some(message => message.senderId === conversation.clientId && !message.isRead))
        || (scope === 'orders' && Boolean(conversation.orderId || conversation.orderReference))
        || (scope === 'general' && !conversation.orderId && !conversation.orderReference);
      const matchesQuery = !normalizedQuery || [
      conversation.clientName,
      conversation.facilityName,
      conversation.orderReference,
      conversation.subject,
      conversation.latest.content,
      ].some(value => value?.toLocaleLowerCase('fr').includes(normalizedQuery));
      return matchesScope && matchesQuery;
    });
  }, [clients, messages, query, scope]);

  const activeConversation = conversations.find(conversation => conversation.id === selectedConversationId) || conversations[0] || null;

  useEffect(() => {
    if (!activeConversation) return;
    const unreadIds = activeConversation.messages
      .filter(message => message.senderId === activeConversation.clientId && !message.isRead)
      .map(message => message.id);
    if (!unreadIds.length) return;
    let cancelled = false;
    void api.markDirectMessagesRead(unreadIds).then(updatedIds => {
      if (cancelled || !updatedIds.length) return;
      const updated = new Set(updatedIds);
      setMessages(previous => previous.map(message => updated.has(message.id) ? { ...message, isRead: true } : message));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [activeConversation?.id, activeConversation?.messages]);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedConversationId(initialConversationId);
      setMobileConversationOpen(true);
    }
  }, [initialConversationId]);

  const relatedOrder = activeConversation
    ? orders.find(order => order.id === activeConversation.orderId || order.reference === activeConversation.orderReference)
    : undefined;
  const relatedClient = activeConversation
    ? clients.find(client => client.id === activeConversation.clientId || client.userId === activeConversation.clientId || client.linkedUserId === activeConversation.clientId)
    : undefined;
  const scopeCounts = useMemo(() => {
    const grouped = groupMessages(messages, clients);
    return {
      all: grouped.length,
      unread: grouped.filter(conversation => conversation.messages.some(message => message.senderId === conversation.clientId && !message.isRead)).length,
      orders: grouped.filter(conversation => Boolean(conversation.orderId || conversation.orderReference)).length,
      general: grouped.filter(conversation => !conversation.orderId && !conversation.orderReference).length,
    };
  }, [clients, messages]);

  const clearReplyImages = () => {
    replyImages.forEach(image => {
      URL.revokeObjectURL(image.preview);
      replyPreviewUrls.current.delete(image.preview);
    });
    setReplyImages([]);
  };

  useEffect(() => {
    setReplyText('');
    setReplyError('');
    clearReplyImages();
  }, [activeConversation?.id]);

  const addReplyImages = (files: FileList | null) => {
    if (!files?.length) return;
    const accepted: Array<{ id: string; file: File; preview: string }> = [];
    let message = '';
    for (const file of Array.from(files)) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        message = 'Choisissez une image JPEG, PNG ou WebP.';
        continue;
      }
      if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
        message = 'Chaque image doit peser au maximum 5 Mo.';
        continue;
      }
      if (replyImages.length + accepted.length >= 3) {
        message = 'Trois images maximum par message.';
        continue;
      }
      const preview = URL.createObjectURL(file);
      replyPreviewUrls.current.add(preview);
      accepted.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, preview });
    }
    if (accepted.length) setReplyImages(current => [...current, ...accepted]);
    setReplyError(message);
  };

  const removeReplyImage = (id: string) => {
    const removed = replyImages.find(image => image.id === id);
    if (removed) {
      URL.revokeObjectURL(removed.preview);
      replyPreviewUrls.current.delete(removed.preview);
    }
    setReplyImages(current => current.filter(image => image.id !== id));
    setReplyError('');
  };

  const sendReply = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!activeConversation || (!replyText.trim() && !replyImages.length) || sendingReply) return;
    setSendingReply(true);
    setReplyError('');
    try {
      const attachments: DirectMessageAttachment[] = [];
      for (const image of replyImages) {
        const uploaded = image.uploaded || (activeConversation.orderId
          ? await api.uploadOrderMessageAttachment(image.file, activeConversation.orderId)
          : await api.uploadDirectMessageAttachment(image.file));
        attachments.push(uploaded);
        if (!image.uploaded) setReplyImages(current => current.map(item => item.id === image.id ? { ...item, uploaded } : item));
      }
      await api.sendDirectMessage({
        recipientId: activeConversation.clientId,
        recipientFacilityName: activeConversation.facilityName,
        recipientPhone: activeConversation.phone,
        orderId: activeConversation.orderId,
        orderReference: activeConversation.orderReference,
        subject: activeConversation.orderReference ? `Commande ${activeConversation.orderReference}` : `Re : ${activeConversation.subject}`,
        content: replyText.trim(),
        attachments,
        channel: 'in_app',
      });
      setReplyText('');
      clearReplyImages();
      await refresh(true);
    } catch (cause) {
      setReplyError(cause instanceof Error ? cause.message : 'Le message n’a pas pu être envoyé. Réessayez.');
    } finally {
      setSendingReply(false);
    }
  };

  if (compact) {
    return (
      <div className="staff-messages-compact">
        {loading ? (
          <div className="admin-workspace-inline-loading"><LoaderCircle className="h-4 w-4 animate-spin" />Chargement des conversations…</div>
        ) : error ? (
          <div className="staff-messages-compact-empty" role="status">Les conversations ne sont pas disponibles pour le moment.</div>
        ) : conversations.length === 0 ? (
          <div className="staff-messages-compact-empty">Aucune conversation récente. Les messages des clients apparaîtront ici.</div>
        ) : (
          conversations.slice(0, 3).map(conversation => (
            <button
              key={conversation.id}
              type="button"
              className="staff-messages-compact-row"
              onClick={() => onOpenAll?.(conversation.id)}
            >
              <span className="staff-messages-compact-avatar" aria-hidden="true">{conversation.facilityName.slice(0, 2).toLocaleUpperCase('fr')}</span>
              <span className="staff-messages-compact-body">
                <strong>{conversation.facilityName}</strong>
                <small>{conversation.orderReference ? `Commande ${conversation.orderReference} · ` : ''}{conversation.latest.content || 'Photo jointe'}</small>
                {conversation.requestLabel && <small className="staff-messages-compact-request">{conversation.requestLabel}</small>}
              </span>
              <time dateTime={conversation.latest.createdAt}>{formatMessageDate(conversation.latest.createdAt).replace(/^.* à /, '')}</time>
              {conversation.latest.senderRole === 'client' && <span className="staff-messages-compact-unread" aria-label="Dernier message envoyé par le client" />}
            </button>
          ))
        )}
      </div>
    );
  }

  return (
    <>
      <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
        <header className="flex flex-col gap-3 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div>
            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-800">Relation client</p>
            <h2 className="mt-1 flex items-center gap-2 text-lg font-black text-slate-900">
              <Inbox className="h-5 w-5 text-emerald-700" /> Boîte de réception
            </h2>
            <p className="mt-1 max-w-2xl text-xs text-slate-500">Les discussions générales et celles liées à une commande sont réunies ici. « Non lus » affiche les messages du client que l’équipe n’a pas encore ouverts.</p>
          </div>
          <button type="button" onClick={() => void refresh(true)} disabled={refreshing || loading} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50">
            {refreshing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Actualiser
          </button>
        </header>

        <div className="border-b border-slate-100 p-4 sm:px-6">
          <div className="mb-3 flex flex-wrap gap-2" role="group" aria-label="Filtrer les conversations">
            {([
              ['all', `Toutes · ${scopeCounts.all}`],
              ['unread', `Non lus · ${scopeCounts.unread}`],
              ['orders', `Commandes · ${scopeCounts.orders}`],
              ['general', `Généraux · ${scopeCounts.general}`],
            ] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={scope === value} onClick={() => setScope(value)} className={`min-h-9 rounded-full px-3.5 text-[11px] font-bold transition ${scope === value ? 'bg-emerald-100 text-emerald-950 ring-1 ring-emerald-200' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <label className="relative block w-full max-w-xl">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input value={query} onChange={event => setQuery(event.target.value)} placeholder="Rechercher un client, une commande ou un message…" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-4 focus:ring-emerald-50" />
            </label>
            {canSend && <button type="button" onClick={() => setShowNewMessageSelector(value => !value)} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-3.5 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-900"><MessageCircle className="h-4 w-4" />Nouveau message</button>}
          </div>
          {canSend && showNewMessageSelector && (
            <div className="mt-3 flex flex-col gap-2 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-3 sm:flex-row sm:items-center">
              <label className="min-w-0 flex-1 text-[10px] font-bold text-emerald-950">
                Choisir un client avec un compte
                <select value={newMessageClientId} onChange={event => setNewMessageClientId(event.target.value)} className="mt-1 block w-full rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800">
                  <option value="">Sélectionner un client…</option>
                  {clients.filter(client => client.hasAccount && client.linkedUserId).map(client => <option key={client.linkedUserId} value={client.linkedUserId}>{client.facilityName} · {client.contactName}</option>)}
                </select>
              </label>
              <button type="button" disabled={!newMessageClientId} onClick={() => {
                const client = clients.find(item => item.linkedUserId === newMessageClientId);
                if (!client) return;
                setNewMessageTarget({ id: client.linkedUserId, facilityName: client.facilityName, phone: client.phone || client.loginPhone });
                setShowNewMessageSelector(false);
              }} className="rounded-xl border border-emerald-800 bg-white px-4 py-2.5 text-xs font-bold text-emerald-900 transition hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-50">Écrire au client</button>
            </div>
          )}
        </div>

        {error && <p role="alert" className="m-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs font-semibold text-rose-800">{error}</p>}
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-12 text-sm font-semibold text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" /> Chargement des conversations…</div>
        ) : conversations.length === 0 ? (
          <div className="p-10 text-center">
            <MessageCircle className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-3 text-sm font-bold text-slate-700">Aucune conversation à afficher</p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-500">Les messages envoyés depuis l’espace client apparaîtront ici. Les discussions liées à une commande afficheront aussi sa référence.</p>
          </div>
        ) : (
          <div className="grid min-h-[36rem] grid-cols-1 lg:grid-cols-[15rem_minmax(0,1fr)_13.5rem] xl:grid-cols-[17rem_minmax(0,1fr)_15rem]">
            <aside className={`${mobileConversationOpen ? 'hidden' : 'block'} border-b border-slate-100 bg-slate-50/70 lg:block lg:border-b-0 lg:border-r`} aria-label="Liste des conversations">
              <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                <span className="text-[10px] font-black uppercase tracking-wider text-slate-500">Discussions</span>
                <span className="text-[11px] font-semibold text-slate-500">{conversations.length}</span>
              </div>
              <div className="max-h-[68vh] space-y-1 overflow-y-auto p-2">
                {conversations.map(conversation => {
                  const isSelected = activeConversation?.id === conversation.id;
                  return (
                    <button
                      type="button"
                      key={conversation.id}
                      onClick={() => { setSelectedConversationId(conversation.id); setMobileConversationOpen(true); }}
                      aria-pressed={isSelected}
                      className={`w-full rounded-xl border p-3 text-left transition ${isSelected ? 'border-emerald-200 bg-white shadow-sm' : 'border-transparent hover:border-slate-200 hover:bg-white'}`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="min-w-0 truncate text-xs font-black text-slate-900">{conversation.facilityName}</span>
                        <time className="shrink-0 text-[9px] font-semibold text-slate-400" dateTime={conversation.latest.createdAt}>{formatMessageDate(conversation.latest.createdAt)}</time>
                      </div>
                      {conversation.clientName !== conversation.facilityName && <p className="mt-0.5 truncate text-[10px] text-slate-500">{conversation.clientName}</p>}
                      <p className="mt-2 truncate text-[10px] font-bold text-slate-700">{conversation.orderReference ? `Commande ${conversation.orderReference}` : conversation.subject}</p>
                      {conversation.requestLabel && <span className="mt-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-black text-amber-900">{conversation.requestLabel}</span>}
                      <p className="mt-1 truncate text-[11px] text-slate-500">{conversation.latest.content || 'Photo jointe'}</p>
                    </button>
                  );
                })}
              </div>
            </aside>

            <div className={`${mobileConversationOpen ? 'flex' : 'hidden'} min-h-[32rem] min-w-0 flex-col lg:flex`}>
              {activeConversation ? (
                <>
                  <header className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 sm:px-5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <button type="button" onClick={() => setMobileConversationOpen(false)} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="Retour à la liste des conversations"><ArrowLeft className="h-4 w-4" /></button>
                      <div className="min-w-0">
                        <h3 className="truncate text-sm font-black text-slate-900">{activeConversation.facilityName}</h3>
                        <p className="mt-0.5 truncate text-[10px] text-slate-500">
                          {activeConversation.orderReference ? `Commande ${activeConversation.orderReference}` : activeConversation.subject}
                          {activeConversation.clientName !== activeConversation.facilityName ? ` · ${activeConversation.clientName}` : ''}
                        </p>
                        {activeConversation.requestLabel && <span className="mt-1 inline-flex rounded-full bg-amber-100 px-2 py-0.5 text-[9px] font-black text-amber-900">{activeConversation.requestLabel}</span>}
                      </div>
                    </div>
                    {activeConversation.orderReference && onOpenRelatedOrder && <button type="button" onClick={() => onOpenRelatedOrder(activeConversation.orderReference!)} className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-900 transition hover:bg-emerald-100"><FileText className="h-3.5 w-3.5" />Voir la commande</button>}
                    {canSend && <span className="hidden shrink-0 items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-[10px] font-bold text-emerald-900 sm:inline-flex"><MessageCircle className="h-3.5 w-3.5" />Réponse directe</span>}
                  </header>

                  {relatedOrder && relatedOrder.clientOrderChangeRequests?.length ? (
                    <div className="max-h-[42vh] overflow-y-auto border-b border-slate-100 p-3 sm:p-4">
                      <OrderChangeRequestsPanel
                        order={relatedOrder}
                        canReviewModification={canReviewModification}
                        canReviewCancellation={canReviewCancellation}
                        onDecide={(request, decision, note) => onDecideChangeRequest?.(relatedOrder.id, request, decision, note) || Promise.resolve()}
                      />
                    </div>
                  ) : null}

                  <details className="border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 lg:hidden">
                    <summary className="cursor-pointer text-[10px] font-bold text-emerald-900">Contexte · {relatedOrder ? `${relatedOrder.reference} · ${relatedOrder.status}` : 'discussion générale'}</summary>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-[10px] text-slate-600">
                      <span>Client : <strong className="text-slate-900">{activeConversation.facilityName}</strong></span>
                      {relatedOrder && <><span>NB client : <strong className="text-slate-900">{relatedOrder.customerOrderNumber || 'Non renseigné'}</strong></span>{onOpenRelatedOrder && <button type="button" onClick={() => onOpenRelatedOrder(relatedOrder.reference)} className="font-bold text-emerald-900 underline">Ouvrir la commande</button>}{onOpenRelatedInvoices && <button type="button" onClick={() => onOpenRelatedInvoices(relatedOrder)} className="font-bold text-emerald-900 underline">Voir les factures</button>}</>}
                      {activeConversation.phone && <span>{activeConversation.phone}</span>}
                    </div>
                  </details>

                  <div className="flex-1 space-y-3 overflow-y-auto bg-slate-50/70 p-3 sm:p-5" aria-label="Historique des messages">
                    {activeConversation.messages.map(message => {
                      const isClientMessage = message.senderId === activeConversation.clientId;
                      return (
                        <article key={message.id} className={`flex ${isClientMessage ? 'justify-start' : 'justify-end'}`}>
                          <div className={`max-w-[92%] rounded-2xl border p-3 shadow-xs sm:max-w-[82%] ${isClientMessage ? 'border-slate-200 bg-white text-slate-800' : 'border-emerald-800 bg-emerald-800 text-white'}`}>
                            <p className={`text-[10px] font-black ${isClientMessage ? 'text-emerald-800' : 'text-emerald-100'}`}>{isClientMessage ? activeConversation.clientName : message.senderName || 'Équipe Gloryday'}</p>
                            {message.content && <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed">{message.content}</p>}
                            {message.attachments?.length ? (
                              <div className="mt-2 grid max-w-sm grid-cols-2 gap-2">
                                {message.attachments.map(attachment => attachment.signedUrl ? (
                                  <a key={attachment.path} href={attachment.signedUrl} target="_blank" rel="noreferrer" className="overflow-hidden rounded-lg border border-white/20 bg-white/10">
                                    <img src={attachment.signedUrl} alt={attachment.originalName || 'Photo jointe'} loading="lazy" className="aspect-square w-full object-cover" />
                                  </a>
                                ) : <span key={attachment.path} className="rounded-lg bg-slate-100 px-3 py-4 text-center text-[10px] text-slate-500">Photo indisponible</span>)}
                              </div>
                            ) : null}
                            <time className={`mt-2 block text-right text-[9px] ${isClientMessage ? 'text-slate-400' : 'text-emerald-100'}`} dateTime={message.createdAt}>{formatMessageDate(message.createdAt)}</time>
                            <span className={`mt-1 block text-right text-[9px] ${isClientMessage ? 'text-slate-400' : 'text-emerald-100'}`}>{isClientMessage ? (message.isRead ? 'Lu par l’équipe' : 'Nouveau') : (message.isRead ? 'Lu par le client' : 'Envoyé')}</span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                  {canSend ? <form onSubmit={sendReply} className="border-t border-slate-100 bg-white p-3 sm:p-4" aria-label="Répondre dans cette conversation">
                    {replyImages.length > 0 && <div className="mb-2 flex flex-wrap gap-2">{replyImages.map(image => <div key={image.id} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-1.5"><img src={image.preview} alt="Aperçu de la pièce jointe" className="h-9 w-9 rounded-md object-cover" /><span className="max-w-28 truncate text-[9px] text-slate-600">{image.file.name}</span><button type="button" onClick={() => removeReplyImage(image.id)} aria-label={`Retirer ${image.file.name}`} className="rounded-full p-1 text-slate-500 hover:bg-slate-200"><X className="h-3 w-3" /></button></div>)}</div>}
                    {replyError && <p role="alert" className="mb-2 text-[10px] font-semibold text-rose-700">{replyError}</p>}
                    <div className="flex items-end gap-2">
                      <label className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50" aria-label="Choisir des photos"><ImagePlus className="h-4 w-4" /><input type="file" accept="image/jpeg,image/png,image/webp" multiple className="sr-only" onChange={event => { addReplyImages(event.currentTarget.files); event.currentTarget.value = ''; }} /></label>
                      <label className="grid h-10 w-10 shrink-0 cursor-pointer place-items-center rounded-xl border border-slate-200 text-slate-600 transition hover:bg-slate-50" aria-label="Prendre une photo"><Camera className="h-4 w-4" /><input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={event => { addReplyImages(event.currentTarget.files); event.currentTarget.value = ''; }} /></label>
                      <label className="sr-only" htmlFor="staff-message-reply">Votre réponse</label>
                      <textarea id="staff-message-reply" value={replyText} onChange={event => setReplyText(event.target.value)} rows={2} maxLength={5000} placeholder="Écrire une réponse au client…" className="min-h-10 min-w-0 flex-1 resize-y rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs outline-none focus:border-emerald-500 focus:bg-white" />
                      <button type="submit" disabled={sendingReply || (!replyText.trim() && !replyImages.length)} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-emerald-800 px-3 text-[10px] font-bold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50">{sendingReply ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}<span className="hidden sm:inline">Envoyer</span></button>
                    </div>
                  </form> : <div className="border-t border-slate-100 px-4 py-3 text-[10px] text-slate-500 sm:px-5">Votre compte peut consulter ces échanges, mais ne dispose pas du droit de réponse.</div>}
                </>
              ) : (
                <div className="grid flex-1 place-items-center p-8 text-center text-xs text-slate-500">Choisissez une discussion pour voir son historique.</div>
              )}
            </div>

            <aside className="hidden min-w-0 border-l border-slate-100 bg-slate-50/60 p-4 lg:block" aria-label="Contexte de la conversation">
              <h3 className="text-xs font-black text-slate-900">Contexte</h3>
              <div className="mt-3 border-t border-slate-200 pt-3">
                <p className="text-[9px] font-black uppercase tracking-wide text-slate-500">Client</p>
                <p className="mt-1 break-words text-xs font-bold text-slate-900">{activeConversation.facilityName}</p>
                <p className="mt-1 break-words text-[10px] text-slate-600">{activeConversation.phone || relatedClient?.companyPhone || relatedClient?.phone || 'Téléphone non renseigné'}</p>
              </div>
              {relatedOrder ? (
                <div className="mt-4 border-t border-slate-200 pt-3">
                  <p className="text-[9px] font-black uppercase tracking-wide text-slate-500">Commande</p>
                  <p className="mt-1 text-xs font-black text-emerald-900">{relatedOrder.reference}</p>
                  <p className="mt-1 text-[10px] text-slate-600">{relatedOrder.status}</p>
                  <p className="mt-3 text-[9px] font-black uppercase tracking-wide text-slate-500">NB client</p>
                  <p className="mt-1 break-words text-[10px] font-semibold text-slate-700">{relatedOrder.customerOrderNumber || 'Non renseigné'}</p>
                  <div className="mt-4 space-y-2 border-t border-slate-200 pt-3">
                    {onOpenRelatedOrder && <button type="button" onClick={() => onOpenRelatedOrder(relatedOrder.reference)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[10px] font-bold text-emerald-900 hover:bg-emerald-50"><ExternalLink className="h-3.5 w-3.5" />Ouvrir la commande</button>}
                    {onOpenRelatedInvoices && <button type="button" onClick={() => onOpenRelatedInvoices(relatedOrder)} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left text-[10px] font-bold text-emerald-900 hover:bg-emerald-50"><ReceiptText className="h-3.5 w-3.5" />Voir les factures</button>}
                  </div>
                </div>
              ) : (
                <div className="mt-4 rounded-xl border border-slate-200 bg-white p-3 text-[10px] leading-relaxed text-slate-600">Discussion générale · aucun numéro de commande n’est associé à ce fil.</div>
              )}
              {activeConversation.clientName !== activeConversation.facilityName && <p className="mt-4 border-t border-slate-200 pt-3 text-[10px] text-slate-500">Contact : <strong className="text-slate-800">{activeConversation.clientName}</strong></p>}
            </aside>
          </div>
        )}
      </section>

      {newMessageTarget && (
        <DirectMessagingModal
          isOpen
          onClose={() => setNewMessageTarget(null)}
          targetClient={newMessageTarget}
          initialSubject="Message Gloryday Pharma"
          onSuccess={() => { setNewMessageTarget(null); void refresh(true); }}
        />
      )}
    </>
  );
};
