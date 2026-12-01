import React, { useState } from 'react';
import { AlertCircle, Check, Clock3, MessageSquareText, X } from 'lucide-react';
import type { ClientOrderChangeRequest, Order } from '../types';

interface OrderChangeRequestsPanelProps {
  order: Order;
  canReviewModification: boolean;
  canReviewCancellation: boolean;
  onDecide: (request: ClientOrderChangeRequest, decision: 'accepted' | 'rejected' | 'needs_info' | 'completed', responseNote: string) => Promise<void>;
}

const statusLabel = (request: ClientOrderChangeRequest) => {
  if (request.status === 'pending') return 'À décider';
  if (request.status === 'needs_info') return 'Précision demandée au client';
  if (request.status === 'rejected') return 'Refusée';
  if (request.status === 'completed') return request.type === 'annulation' ? 'Annulation effectuée' : 'Traitée';
  return request.type === 'annulation' ? 'Acceptée' : 'Acceptée · mise à jour à finaliser';
};

export const OrderChangeRequestsPanel: React.FC<OrderChangeRequestsPanelProps> = ({
  order,
  canReviewModification,
  canReviewCancellation,
  onDecide,
}) => {
  const requests = order.clientOrderChangeRequests || [];
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<{ request: ClientOrderChangeRequest; action: 'cancel' | 'complete' } | null>(null);

  if (requests.length === 0) return null;

  const saveDecision = async (request: ClientOrderChangeRequest, decision: 'accepted' | 'rejected' | 'needs_info', confirmed = false) => {
    if (busyId) return;
    const responseNote = notes[request.id]?.trim() || '';
    if ((decision === 'rejected' || decision === 'needs_info') && responseNote.length < 3) {
      setError(decision === 'rejected' ? 'Ajoutez le motif du refus avant de valider.' : 'Précisez ce qui manque avant d’envoyer la demande au client.');
      return;
    }
    if (request.type === 'annulation' && decision === 'accepted' && !confirmed) {
      setConfirmation({ request, action: 'cancel' });
      return;
    }
    setBusyId(request.id);
    setError('');
    try {
      await onDecide(request, decision, responseNote);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La décision n’a pas pu être enregistrée. Actualisez puis réessayez.');
    } finally {
      setBusyId('');
    }
  };

  const completeModification = async (request: ClientOrderChangeRequest, confirmed = false) => {
    const responseNote = notes[request.id]?.trim() || '';
    if (busyId || responseNote.length < 3) return;
    if (!confirmed) {
      setConfirmation({ request, action: 'complete' });
      return;
    }
    setBusyId(request.id);
    setError('');
    try {
      await onDecide(request, 'completed', responseNote);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La clôture de la demande a échoué. Actualisez puis réessayez.');
    } finally {
      setBusyId('');
    }
  };

  const confirmPendingAction = async () => {
    if (!confirmation || busyId) return;
    const pending = confirmation;
    setConfirmation(null);
    if (pending.action === 'cancel') {
      await saveDecision(pending.request, 'accepted', true);
      return;
    }
    await completeModification(pending.request, true);
  };

  const dateLabel = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('fr-FR', { timeZone: 'Africa/Libreville', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  return (
    <section className="w-full rounded-2xl border border-amber-200 bg-amber-50/60 p-3 sm:p-4" aria-label="Demandes de modification ou d’annulation">
      <header className="flex items-center justify-between gap-3 border-b border-amber-200/80 pb-2">
        <div className="flex items-center gap-2 text-sm font-black text-slate-900">
          <MessageSquareText className="h-4 w-4 text-emerald-800" />
          Demandes du client
        </div>
        <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-slate-700">
          {requests.filter((request) => request.status === 'pending').length} à décider
          {requests.filter((request) => request.status === 'needs_info').length > 0 && ` · ${requests.filter((request) => request.status === 'needs_info').length} en attente client`}
        </span>
      </header>
      <div className="mt-3 space-y-3">
        {requests.slice(-3).reverse().map((request) => {
          const canReview = request.type === 'annulation' ? canReviewCancellation : canReviewModification;
          const isPending = request.status === 'pending';
          return (
            <article key={request.id} className="rounded-xl border border-amber-200/80 bg-white p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-black text-slate-900">Demande de {request.type === 'modification' ? 'modification' : 'annulation'} · {request.requestedByName}</h3>
                  <p className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500"><Clock3 className="h-3 w-3" /> Reçue le {dateLabel(request.requestedAt)}</p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${isPending ? 'bg-amber-100 text-amber-900' : request.status === 'rejected' ? 'bg-rose-100 text-rose-900' : 'bg-emerald-100 text-emerald-900'}`}>{statusLabel(request)}</span>
              </div>
              <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1fr)_16rem]">
                <div className="min-w-0 space-y-2">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <p className="text-[9px] font-black uppercase tracking-wide text-slate-500">Motif et changement demandés</p>
                <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-800">{request.message}</p>
              </div>
              {request.clientReply && (
                <div className="mt-2 rounded-xl border border-blue-100 bg-blue-50/70 p-3 text-[11px] text-blue-950">
                  <strong>Précision du client · {dateLabel(request.clientReply.sentAt)}</strong>
                  <p className="mt-1 whitespace-pre-wrap">{request.clientReply.message}</p>
                </div>
              )}
              {request.clarificationHistory && request.clarificationHistory.length > 0 && (
                <details className="mt-2 rounded-xl border border-blue-100 bg-blue-50/50 px-3 py-2 text-[11px]">
                  <summary className="cursor-pointer font-bold text-blue-950">Historique des précisions ({request.clarificationHistory.length})</summary>
                  <div className="mt-2 space-y-2">
                    {request.clarificationHistory.map((entry, index) => (
                      <div key={`${entry.requestedAt}-${index}`} className="rounded-lg bg-white/80 p-2 text-blue-950">
                        <p><strong>Équipe · {dateLabel(entry.requestedAt)} :</strong> {entry.message}</p>
                        {entry.reply && <p className="mt-1"><strong>Client · {dateLabel(entry.reply.sentAt)} :</strong> {entry.reply.message}</p>}
                      </div>
                    ))}
                  </div>
                </details>
              )}
              {request.beforeSnapshot && (
                <details className="mt-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-[11px]" open={request.status === 'pending'}>
                  <summary className="cursor-pointer font-bold text-slate-700">État de la commande avant la demande</summary>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-slate-600">
                    <span>Statut : <strong>{request.beforeSnapshot.status}</strong></span>
                    <span>Total : <strong>{request.beforeSnapshot.estimatedTotal.toLocaleString('fr-FR')} FCFA</strong></span>
                    {request.beforeSnapshot.expectedDeliveryDate && <span>Date : <strong>{request.beforeSnapshot.expectedDeliveryDate}</strong></span>}
                    {request.beforeSnapshot.deliveryAddress && <span>Adresse : <strong>{request.beforeSnapshot.deliveryAddress}</strong></span>}
                  </div>
                  <ul className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                    {request.beforeSnapshot.items.map((item, index) => <li key={`${item.productName}-${index}`} className="flex justify-between gap-3"><span>{item.productName} · {item.variant} × {item.quantity}</span><strong className="shrink-0 tabular-nums">{item.total.toLocaleString('fr-FR')} F</strong></li>)}
                  </ul>
                </details>
              )}
              {request.afterSnapshot && (
                <div className="mt-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-[11px] text-emerald-950">
                  <strong>État après traitement · {dateLabel(request.afterSnapshot.capturedAt)}</strong>
                  <p className="mt-1">{request.afterSnapshot.status} · Total : {request.afterSnapshot.estimatedTotal.toLocaleString('fr-FR')} FCFA{request.afterSnapshot.expectedDeliveryDate ? ` · Livraison : ${request.afterSnapshot.expectedDeliveryDate}` : ''}</p>
                  <ul className="mt-1 space-y-0.5">{request.afterSnapshot.items.map((item, index) => <li key={`${item.productName}-${index}`}>{item.productName} · {item.variant} × {item.quantity} · {item.total.toLocaleString('fr-FR')} F</li>)}</ul>
                </div>
              )}
              {request.decidedByName && <p className="mt-2 text-[10px] text-slate-500">Décision de {request.decidedByName}{request.decidedAt ? ` · ${dateLabel(request.decidedAt)}` : ''}</p>}
              {request.responseNote && <p className="mt-2 rounded-lg border border-emerald-100 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-950">Réponse transmise : {request.responseNote}</p>}
                </div>
                <aside className="min-w-0 space-y-2 lg:border-l lg:border-slate-200 lg:pl-3" aria-label="Décision et actions sur la demande">
              {request.status === 'needs_info' && <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-[11px] leading-relaxed text-amber-950">En attente de la réponse du client. La demande reviendra ici dès qu’il aura envoyé la précision.</p>}
              {request.type === 'modification' && request.status === 'accepted' && <p className="mt-2 text-[10px] text-amber-900">La demande est acceptée, mais les lignes de commande et la proforma ne changent pas automatiquement. L’équipe doit effectuer la mise à jour puis en informer le client.</p>}
              {request.type === 'modification' && request.status === 'accepted' && (
                <div className="mt-3 space-y-2">
                  <label className="block text-[10px] font-bold text-slate-600" htmlFor={`completion-note-${request.id}`}>Résumé de la mise à jour effectuée (obligatoire)
                    <textarea id={`completion-note-${request.id}`} rows={2} maxLength={500} value={notes[request.id] || ''} onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Ex. : La quantité a été corrigée et la proforma mise à jour." className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-normal outline-none focus:border-emerald-700" />
                  </label>
                  <button type="button" disabled={Boolean(busyId) || (notes[request.id]?.trim().length || 0) < 3} onClick={() => void completeModification(request)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3 py-2 text-[11px] font-bold text-white hover:bg-emerald-900 disabled:opacity-50">
                    {busyId === request.id ? <Clock3 className="h-3.5 w-3.5 animate-pulse" /> : <Check className="h-3.5 w-3.5" />}
                    Marquer comme traitée et informer le client
                  </button>
                </div>
              )}
              {isPending && (
                <div className="space-y-2">
                  {canReview ? <>
                    <p className="rounded-lg border border-blue-100 bg-blue-50/70 px-3 py-2 text-[10px] leading-relaxed text-blue-950">Approuver valide la demande exacte du client. Si l’équipe propose une autre quantité, un autre prix ou une autre date, demandez une précision et attendez sa réponse avant de modifier la commande.</p>
                    <label className="block text-[10px] font-bold text-slate-600" htmlFor={`decision-note-${request.id}`}>Message au client <span className="font-normal">(obligatoire en cas de refus ou de précision demandée)</span>
                      <textarea id={`decision-note-${request.id}`} rows={2} maxLength={500} value={notes[request.id] || ''} onChange={(event) => setNotes((current) => ({ ...current, [request.id]: event.target.value }))} placeholder="Expliquez la décision ou la précision attendue…" className="mt-1 w-full rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-normal outline-none focus:border-emerald-700" />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={Boolean(busyId)} onClick={() => void saveDecision(request, 'accepted')} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-800 px-3 py-2 text-[11px] font-bold text-white hover:bg-emerald-900 disabled:opacity-50">
                        {busyId === request.id ? <Clock3 className="h-3.5 w-3.5 animate-pulse" /> : <Check className="h-3.5 w-3.5" />}
                        {request.type === 'annulation' ? 'Accepter et annuler' : 'Approuver la demande'}
                      </button>
                      <button type="button" disabled={Boolean(busyId)} onClick={() => void saveDecision(request, 'needs_info')} className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-900 hover:bg-amber-100 disabled:opacity-50"><MessageSquareText className="h-3.5 w-3.5" /> Demander une précision</button>
                      <button type="button" disabled={Boolean(busyId)} onClick={() => void saveDecision(request, 'rejected')} className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] font-bold text-rose-800 hover:bg-rose-100 disabled:opacity-50"><X className="h-3.5 w-3.5" /> Refuser</button>
                    </div>
                  </> : <p className="text-[10px] text-amber-900"><AlertCircle className="mr-1 inline h-3 w-3" />Droit de validation ou d’annulation requis pour traiter cette demande.</p>}
                </div>
              )}
              {confirmation?.request.id === request.id && (
                <div className="rounded-xl border border-amber-300 bg-amber-50 p-3" role="group" aria-label="Confirmer l’action">
                  <p className="text-[11px] font-bold text-amber-950">
                    {confirmation.action === 'cancel'
                      ? `Confirmer l’annulation de ${order.reference} ? Les quantités réservées seront restituées.`
                      : 'Confirmer que la commande et les documents sont à jour ? Le client sera informé.'}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" disabled={Boolean(busyId)} onClick={() => void confirmPendingAction()} className="min-h-10 rounded-lg bg-emerald-800 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-50">
                      Confirmer
                    </button>
                    <button type="button" disabled={Boolean(busyId)} onClick={() => setConfirmation(null)} className="min-h-10 rounded-lg border border-slate-300 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 disabled:opacity-50">
                      Retour
                    </button>
                  </div>
                </div>
              )}
                </aside>
              </div>
            </article>
          );
        })}
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</p>}
    </section>
  );
};
