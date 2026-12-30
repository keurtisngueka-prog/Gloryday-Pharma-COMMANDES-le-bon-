import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, LoaderCircle, MessageCircle, RefreshCw, Send, X } from 'lucide-react';
import { api } from '../api';
import type { DirectMessage, DirectMessageAttachment, Order, User } from '../types';
import { formatProductNameWithVariant } from '../utils/productDisplay';
import { advanceDirectMessageCursor, mergeDirectMessages, type DirectMessageCursor } from '../utils/directMessagePolling';

interface OrderConversationModalProps {
  order: Order;
  currentUser: User;
  intent?: 'message' | 'modification' | 'annulation';
  onClose: () => void;
  onRefreshOrder?: () => Promise<void>;
}

export const OrderConversationModal: React.FC<OrderConversationModalProps> = ({ order, currentUser, intent = 'message', onClose, onRefreshOrder }) => {
  type PendingImage = { id: string; file: File; preview: string; uploaded?: DirectMessageAttachment };
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [content, setContent] = useState('');
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [attachmentError, setAttachmentError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [requestSent, setRequestSent] = useState(false);
  const previewUrls = useRef(new Set<string>());
  const messageCursor = useRef<DirectMessageCursor | undefined>(undefined);
  const refreshInFlight = useRef(false);
  const lastFullRefreshAt = useRef(0);

  useEffect(() => () => {
    previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
    previewUrls.current.clear();
  }, []);

  const refresh = useCallback(async (quiet = false) => {
    if (refreshInFlight.current) return;
    refreshInFlight.current = true;
    quiet ? setRefreshing(true) : setLoading(true);
    setError('');
    try {
      const fullRefresh = !quiet || !messageCursor.current || Date.now() - lastFullRefreshAt.current >= 10 * 60 * 1000;
      const allMessages = await api.getDirectMessages(fullRefresh ? undefined : messageCursor.current);
      messageCursor.current = advanceDirectMessageCursor(allMessages, fullRefresh ? undefined : messageCursor.current);
      const thread = allMessages.filter((message) => message.orderId === order.id)
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt));
      setMessages(previous => fullRefresh ? mergeDirectMessages([], thread) : mergeDirectMessages(previous, thread));
      if (fullRefresh) lastFullRefreshAt.current = Date.now();
      const unreadIncoming = thread.filter(message => message.senderId !== currentUser.id && !message.isRead).map(message => message.id);
      if (unreadIncoming.length) {
        void api.markDirectMessagesRead(unreadIncoming).then(updatedIds => {
          const updated = new Set(updatedIds);
          if (updated.size) setMessages(previous => previous.map(message => updated.has(message.id) ? { ...message, isRead: true } : message));
        }).catch(() => {});
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de charger les échanges de cette commande.');
    } finally {
      refreshInFlight.current = false;
      setLoading(false);
      setRefreshing(false);
    }
  }, [currentUser.id, order.id]);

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

  const addImages = (files: FileList | null) => {
    if (!files?.length) return;
    const allowedTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const accepted: PendingImage[] = [];
    let nextError = '';
    for (const file of Array.from(files)) {
      if (!allowedTypes.has(file.type)) {
        nextError = 'Utilisez une image JPEG, PNG ou WebP.';
        continue;
      }
      if (file.size <= 0 || file.size > 5 * 1024 * 1024) {
        nextError = 'Chaque image doit peser au maximum 5 Mo.';
        continue;
      }
      if (pendingImages.length + accepted.length >= 3) {
        nextError = 'Trois images maximum peuvent être jointes à un message.';
        continue;
      }
      const preview = URL.createObjectURL(file);
      previewUrls.current.add(preview);
      accepted.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2)}`, file, preview });
    }
    if (accepted.length) setPendingImages((current) => [...current, ...accepted]);
    setAttachmentError(nextError);
  };

  const removeImage = (id: string) => {
    const removed = pendingImages.find((image) => image.id === id);
    if (removed) {
      URL.revokeObjectURL(removed.preview);
      previewUrls.current.delete(removed.preview);
    }
    setPendingImages((current) => current.filter((image) => image.id !== id));
    setAttachmentError('');
  };

  const clearImages = () => {
    pendingImages.forEach((image) => {
      URL.revokeObjectURL(image.preview);
      previewUrls.current.delete(image.preview);
    });
    setPendingImages([]);
    setAttachmentError('');
  };

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    const messageText = content.trim();
    if (intent !== 'message') {
      if (messageText.length < 3 || requestSent || sending) return;
      setSending(true);
      setError('');
      try {
        await api.submitClientOrderChangeRequest(order.id, intent, messageText);
        setContent('');
        setRequestSent(true);
        try { await onRefreshOrder?.(); } catch { /* La demande est enregistrée ; la page actualisera son état plus tard. */ }
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'La demande n’a pas pu être transmise. Réessayez.');
      } finally {
        setSending(false);
      }
      return;
    }
    if ((!messageText && pendingImages.length === 0) || sending) return;
    setSending(true);
    setError('');
    try {
      const attachments: DirectMessageAttachment[] = [];
      for (const image of pendingImages) {
        const uploaded = image.uploaded || await api.uploadOrderMessageAttachment(image.file, order.id);
        attachments.push(uploaded);
        if (!image.uploaded) {
          setPendingImages((current) => current.map((item) => item.id === image.id ? { ...item, uploaded } : item));
        }
      }
      await api.sendDirectMessage({
        orderId: order.id,
        orderReference: order.reference,
        subject: `Commande ${order.reference}`,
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

  return (
    <div className="fixed inset-0 z-[140] flex items-end justify-center bg-slate-950/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !sending) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="order-conversation-title" className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-slate-50 px-4 py-4 sm:px-5">
          <div>
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-emerald-800">{intent === 'modification' ? 'Demande de modification' : intent === 'annulation' ? 'Demande d’annulation' : 'Échange lié à la commande'}</p>
            <h2 id="order-conversation-title" className="mt-1 text-base font-black text-slate-900">{order.reference}</h2>
            <p className="mt-0.5 text-xs text-slate-600">{intent === 'message' ? 'Votre message et la réponse de Gloryday resteront réunis ici.' : 'La demande sera enregistrée sur la commande. La décision apparaîtra dans son suivi.'}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button type="button" onClick={() => void refresh(true)} disabled={refreshing || loading} aria-label="Actualiser les messages" className="rounded-xl p-2 text-slate-500 hover:bg-white disabled:opacity-50">
              {refreshing ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            </button>
            <button type="button" onClick={onClose} disabled={sending} aria-label="Fermer les messages" className="rounded-xl p-2 text-slate-500 hover:bg-white disabled:opacity-50"><X className="h-5 w-5" /></button>
          </div>
        </header>

        {intent !== 'message' && (
          <div className="border-b border-emerald-100 bg-emerald-50 px-4 py-3 text-xs leading-relaxed text-emerald-950 sm:px-5">
            <p className="font-bold">{intent === 'modification' ? 'Décrivez ce que vous souhaitez changer.' : 'Expliquez pourquoi vous souhaitez annuler.'}</p>
            <p className="mt-0.5">{intent === 'modification'
              ? 'La demande sera suivie séparément de la conversation. La commande reste inchangée jusqu’à une décision de l’équipe ; si elle est acceptée, l’équipe finalisera les lignes et les documents.'
              : 'La commande reste active pendant l’examen. Seule l’acceptation explicite de l’équipe déclenchera son annulation et la mise à jour du stock.'}</p>
          </div>
        )}

        <div className="grid min-h-0 flex-1 md:grid-cols-[16rem_minmax(0,1fr)]">
          <aside aria-label="Résumé de la commande" className="border-b border-slate-100 bg-slate-50/80 p-3 md:overflow-y-auto md:border-b-0 md:border-r md:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 md:block">
              <div>
                <p className="text-[10px] font-black uppercase tracking-wider text-slate-500">Résumé de la commande</p>
              </div>
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-[10px] font-bold text-emerald-900">{order.status}</span>
            </div>
            <p className="mt-2 text-[11px] text-slate-600">{order.items.length} article(s) · {Number(order.estimatedTotal || 0).toLocaleString('fr-FR')} FCFA</p>
            <ul className="mt-2 hidden space-y-1.5 border-t border-slate-200 pt-2 text-[10px] leading-snug text-slate-600 md:block">
              {order.items.slice(0, 5).map((item, index) => (
                <li key={`${item.productId}-${index}`} className="flex items-start justify-between gap-2">
                  <span className="line-clamp-2">{formatProductNameWithVariant(item.productName, item.variant)}</span>
                  <strong className="shrink-0 text-slate-800">×{item.quantity}</strong>
                </li>
              ))}
              {order.items.length > 5 && <li className="pt-1 font-semibold text-slate-500">+ {order.items.length - 5} autre(s) article(s)</li>}
            </ul>
          </aside>
          <div className="flex min-h-0 flex-col">
        <div className="min-h-[160px] flex-1 space-y-3 overflow-y-auto bg-white p-4 sm:p-5">
          {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</p>}
          {requestSent && <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">Demande enregistrée. Vous verrez la décision de l’équipe dans le suivi de cette commande.</p>}
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm font-semibold text-slate-500"><LoaderCircle className="h-4 w-4 animate-spin" /> Chargement des messages…</div>
          ) : messages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-7 text-center">
              <MessageCircle className="mx-auto h-7 w-7 text-slate-300" />
              <p className="mt-2 text-sm font-bold text-slate-700">Aucun échange pour le moment</p>
              <p className="mt-1 text-xs text-slate-500">Écrivez à l’équipe au sujet de cette commande.</p>
            </div>
          ) : messages.map((message) => {
            const ownMessage = message.senderId === currentUser.id;
            const timestamp = new Date(message.createdAt);
            return (
              <article key={message.id} className={`max-w-[92%] rounded-2xl px-3.5 py-3 ${ownMessage ? 'ml-auto bg-emerald-800 text-white' : 'mr-auto border border-slate-200 bg-slate-50 text-slate-900'}`}>
                <div className="flex items-center justify-between gap-4 text-[10px] opacity-75">
                  <strong>{ownMessage ? 'Vous' : message.senderRole === 'client' ? message.senderName : 'Équipe Gloryday'}</strong>
                  <time dateTime={message.createdAt}>{Number.isNaN(timestamp.getTime()) ? '' : timestamp.toLocaleString('fr-FR', { timeZone: 'Africa/Libreville', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</time>
                </div>
                {message.content && <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">{message.content}</p>}
                {message.attachments?.length ? (
                  <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {message.attachments.map((attachment) => attachment.signedUrl ? (
                      <a key={attachment.path} href={attachment.signedUrl} target="_blank" rel="noreferrer" className="block overflow-hidden rounded-xl border border-white/20 bg-black/5">
                        <img src={attachment.signedUrl} alt={attachment.originalName || 'Photo jointe'} loading="lazy" className="aspect-square w-full object-cover" />
                      </a>
                    ) : (
                      <p key={attachment.path} className="rounded-xl bg-black/5 px-2 py-3 text-center text-[10px]">Photo indisponible</p>
                    ))}
                  </div>
                ) : null}
                <p className={`mt-1 text-right text-[9px] ${ownMessage ? 'text-emerald-100' : 'text-slate-400'}`}>{ownMessage ? (message.isRead ? 'Lu par l’équipe' : 'Envoyé') : (message.isRead ? 'Lu par vous' : '')}</p>
              </article>
            );
          })}
        </div>

        <form onSubmit={send} className="border-t border-slate-100 bg-white p-3 sm:p-4">
          <label htmlFor="order-conversation-message" className="sr-only">Votre message</label>
          <textarea id="order-conversation-message" rows={3} maxLength={intent === 'message' ? 5000 : 1500} value={content} onChange={(event) => { setContent(event.target.value); setRequestSent(false); }} disabled={sending || requestSent} placeholder={intent === 'modification' ? 'Précisez les articles, quantités ou informations à changer…' : intent === 'annulation' ? 'Indiquez pourquoi vous souhaitez annuler…' : 'Écrivez votre question ou précision…'} className="w-full resize-y rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-50 disabled:bg-slate-50" />
          {intent === 'message' && pendingImages.length > 0 && (
            <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {pendingImages.map((image) => (
                <div key={image.id} className="relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
                  <img src={image.preview} alt={image.file.name} className="aspect-square w-full object-cover" />
                  <button type="button" onClick={() => removeImage(image.id)} disabled={sending} aria-label={`Retirer ${image.file.name}`} className="absolute right-1 top-1 rounded-full bg-slate-950/75 p-1 text-white disabled:opacity-50"><X className="h-3 w-3" /></button>
                  {image.uploaded && <span className="absolute bottom-1 left-1 rounded bg-emerald-700/90 px-1.5 py-0.5 text-[9px] font-bold text-white">Prête</span>}
                </div>
              ))}
            </div>
          )}
          {attachmentError && <p role="alert" className="mt-2 text-xs font-semibold text-rose-700">{attachmentError}</p>}
          <div className="mt-2 flex items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {intent === 'message' && <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
                <ImagePlus className="h-4 w-4 text-emerald-800" /> Joindre une photo
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={sending || pendingImages.length >= 3} onChange={(event) => { addImages(event.target.files); event.currentTarget.value = ''; }} className="sr-only" />
              </label>}
              <span className="text-[10px] text-slate-500">{intent === 'message' ? 'Privé · JPEG, PNG ou WebP · 5 Mo max. par image' : 'La demande sera enregistrée séparément et soumise à une décision de l’équipe.'}</span>
            </div>
            <button type="submit" disabled={sending || requestSent || (intent === 'message' ? !content.trim() && pendingImages.length === 0 : content.trim().length < 3)} className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-bold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:bg-slate-300">
              {sending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{sending ? 'Envoi…' : intent === 'message' ? 'Envoyer' : 'Envoyer la demande'}
            </button>
          </div>
        </form>
          </div>
        </div>
      </section>
    </div>
  );
};
