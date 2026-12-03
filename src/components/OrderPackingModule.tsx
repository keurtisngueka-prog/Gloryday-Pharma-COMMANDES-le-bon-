import React, { useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft, Check, ClipboardCheck, FileText, PackageCheck, Truck } from 'lucide-react';
import type { Order } from '../types';

interface OrderPackingModuleProps {
  orders: Order[];
  canManage: boolean;
  onUpdateStatus: (orderId: string, status: Order['status']) => Promise<void>;
  onOpenDelivery?: (order: Order) => void;
  onViewOrderPdf?: (order: Order) => void;
}

type QueueFilter = 'all' | 'confirmed' | 'preparation';

function alreadyFulfilled(order: Order, itemIndex: number): number {
  return (order.deliveryFulfillments || []).reduce((total, fulfillment) => total + fulfillment.lines
    .filter(line => line.itemIndex === itemIndex)
    .reduce((lineTotal, line) => lineTotal + Math.max(0, Number(line.quantity) || 0), 0), 0);
}

export const OrderPackingModule: React.FC<OrderPackingModuleProps> = ({
  orders,
  canManage,
  onUpdateStatus,
  onOpenDelivery,
  onViewOrderPdf,
}) => {
  const [filter, setFilter] = useState<QueueFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [referenceChecked, setReferenceChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const queue = useMemo(() => orders
    .filter(order => order.status === 'Confirmée' || order.status === 'En préparation')
    .filter(order => filter === 'all' || (filter === 'confirmed' ? order.status === 'Confirmée' : order.status === 'En préparation'))
    .sort((left, right) => {
      if (left.status !== right.status) return left.status === 'Confirmée' ? -1 : 1;
      return left.createdAt.localeCompare(right.createdAt);
    }), [orders, filter]);
  const selected = queue.find(order => order.id === selectedId) || queue[0] || null;

  const startPreparation = async () => {
    if (!selected || !canManage || selected.status !== 'Confirmée' || !referenceChecked || busy) return;
    setBusy(true);
    setError('');
    try {
      await onUpdateStatus(selected.id, 'En préparation');
      setReferenceChecked(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La préparation n’a pas pu être lancée.');
    } finally {
      setBusy(false);
    }
  };

  const counts = {
    all: orders.filter(order => order.status === 'Confirmée' || order.status === 'En préparation').length,
    confirmed: orders.filter(order => order.status === 'Confirmée').length,
    preparation: orders.filter(order => order.status === 'En préparation').length,
  };

  return (
    <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xs">
      <header className="flex flex-col gap-2 border-b border-slate-100 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-emerald-800">Logistique · préparation</p>
          <h2 className="mt-1 text-base font-black text-slate-900">Colisage / Commandes à préparer</h2>
          <p className="mt-1 text-xs text-slate-500">Commandé, déjà remis et reliquat restent visibles ensemble. Le stock réellement livré se confirme dans la remise.</p>
        </div>
        {selected && <div className="flex flex-wrap gap-2 text-[10px] font-bold"><span className={`rounded-full px-3 py-1.5 ${selected.status === 'Confirmée' ? 'bg-amber-100 text-amber-950' : 'bg-emerald-100 text-emerald-950'}`}>{selected.status === 'Confirmée' ? 'À préparer' : 'En préparation'}</span><span className="rounded-full bg-slate-100 px-3 py-1.5 text-slate-700">{selected.items.length} article(s)</span></div>}
      </header>

      {error && <p role="alert" className="m-4 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</p>}

      <div className="grid min-h-[35rem] grid-cols-1 lg:grid-cols-[minmax(15rem,.85fr)_minmax(0,1.2fr)_minmax(12rem,.68fr)]">
        <aside className={`${mobileDetailOpen ? 'hidden' : 'block'} min-w-0 border-b border-slate-100 bg-slate-50/50 lg:block lg:border-b-0 lg:border-r`} aria-label="File de colisage">
          <div className="border-b border-slate-100 p-3">
            <p className="mb-2 text-[10px] font-black uppercase tracking-wide text-slate-500">File de colisage · {queue.length}</p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer les commandes de colisage">
              {([
                ['all', `Toutes · ${counts.all}`],
                ['confirmed', `À préparer · ${counts.confirmed}`],
                ['preparation', `En cours · ${counts.preparation}`],
              ] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={`min-h-8 rounded-full px-2.5 text-[9px] font-bold ${filter === value ? 'bg-emerald-100 text-emerald-950' : 'bg-white text-slate-600 hover:bg-slate-100'}`}>{label}</button>)}
            </div>
          </div>
          <div className="max-h-[68vh] divide-y divide-slate-100 overflow-y-auto">
            {queue.map(order => <button key={order.id} type="button" onClick={() => { setSelectedId(order.id); setReferenceChecked(false); setError(''); setMobileDetailOpen(true); }} aria-pressed={selected?.id === order.id} className={`w-full px-4 py-3 text-left transition ${selected?.id === order.id ? 'bg-emerald-50 ring-inset ring-1 ring-emerald-300' : 'hover:bg-white'}`}>
              <div className="flex items-center justify-between gap-2"><strong className="text-xs font-black text-slate-900">{order.reference} · {order.customer.facilityName}</strong><span className={`h-2 w-2 shrink-0 rounded-full ${order.status === 'Confirmée' ? 'bg-amber-500' : 'bg-emerald-700'}`} /></div>
              <p className="mt-1 text-[10px] text-slate-600">{order.items.length} article(s) · {order.status === 'Confirmée' ? 'en attente de préparation' : 'préparation commencée'}</p>
              {order.customerOrderNumber && <p className="mt-1 text-[9px] font-semibold text-slate-500">NB client : {order.customerOrderNumber}</p>}
            </button>)}
            {queue.length === 0 && <p className="p-6 text-center text-xs text-slate-500">Aucune commande à préparer dans ce filtre.</p>}
          </div>
          <p className="border-t border-slate-100 p-3 text-[9px] text-slate-500">Une livraison partielle conserve les quantités restant à remettre.</p>
        </aside>

        <main className={`${mobileDetailOpen ? 'block' : 'hidden'} min-w-0 p-4 sm:p-5 lg:block`} aria-label="Détail du colisage">
          {selected ? <>
            <div className="border-b border-slate-100 pb-3">
              <button type="button" onClick={() => setMobileDetailOpen(false)} className="mb-2 inline-flex items-center gap-1 rounded-md py-1 pr-2 text-[10px] font-bold text-slate-600 lg:hidden"><ArrowLeft className="h-3.5 w-3.5" />File de colisage</button>
              <h3 className="text-sm font-black text-slate-900">Préparer {selected.reference}</h3>
              <p className="mt-1 text-[10px] text-slate-600">{selected.customer.facilityName}{selected.customerOrderNumber ? ` · NB client : ${selected.customerOrderNumber}` : ''}</p>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[28rem] text-left text-[10px]">
                <thead><tr className="border-b border-slate-200 text-[9px] font-black uppercase text-slate-500"><th className="py-2 pr-3">Article · réf.</th><th className="px-2 py-2 text-right">Commandé</th><th className="px-2 py-2 text-right">Déjà remis</th><th className="py-2 pl-2 text-right">Reste</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{selected.items.map((item, index) => {
                  const fulfilled = Math.min(item.quantity, alreadyFulfilled(selected, index));
                  const remaining = Math.max(0, item.quantity - fulfilled);
                  return <tr key={`${item.productId}-${index}`}>
                    <td className="py-2.5 pr-3"><strong className="block font-bold text-slate-900">{item.productName}</strong><span className="text-slate-500">{item.variant}{item.productReference ? ` · ${item.productReference}` : ''}</span></td>
                    <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-slate-700">{item.quantity}</td>
                    <td className="px-2 py-2.5 text-right font-semibold tabular-nums text-slate-700">{fulfilled}</td>
                    <td className="py-2.5 pl-2 text-right"><span className={`rounded-full px-2 py-1 font-black tabular-nums ${remaining ? 'bg-amber-100 text-amber-950' : 'bg-emerald-100 text-emerald-950'}`}>{remaining}</span></td>
                  </tr>;
                })}</tbody>
              </table>
            </div>
            {selected.isPartialDelivery && <div className="mt-4 rounded-xl border border-amber-200 bg-amber-100/70 p-3"><p className="text-[10px] font-black text-amber-950">Reliquat à remettre plus tard</p><p className="mt-1 text-[9px] leading-relaxed text-amber-950">Les quantités déjà remises et le reste sont calculés à partir des remises enregistrées sur la commande.</p></div>}
            <details className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-3 lg:hidden">
              <summary className="cursor-pointer text-[10px] font-bold text-slate-800">Documents & réception</summary>
              <div className="mt-2 space-y-1 text-[9px] text-slate-600"><p>NB client : <strong>{selected.customerOrderNumber || 'Non renseigné'}</strong></p><p>Documents émis : <strong>{selected.invoices?.length || 0} facture(s)</strong></p></div>
              <div className="mt-2 flex flex-wrap gap-2">{onViewOrderPdf && <button type="button" onClick={() => onViewOrderPdf(selected)} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[9px] font-bold text-emerald-900">Ouvrir les documents</button>}{onOpenDelivery && <button type="button" disabled={!canManage || selected.status !== 'En préparation'} onClick={() => onOpenDelivery(selected)} className="rounded-lg bg-white px-2.5 py-2 text-[9px] font-bold text-emerald-900 disabled:opacity-40">Saisir les quantités remises</button>}</div>
            </details>
            <label className="mt-4 flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[10px] leading-relaxed text-slate-700">
              <input type="checkbox" checked={referenceChecked} onChange={event => setReferenceChecked(event.target.checked)} disabled={!canManage || selected.status !== 'Confirmée'} className="mt-0.5 h-4 w-4 accent-emerald-800" />
              <span>Je confirme la vérification des références, conditionnements et quantités avant le lancement.</span>
            </label>
            <div className="mt-3 flex flex-wrap justify-end gap-2">
              {selected.status === 'Confirmée' && <button type="button" disabled={!canManage || !referenceChecked || busy} onClick={() => void startPreparation()} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-50">{busy ? <PackageCheck className="h-4 w-4 animate-pulse" /> : <Check className="h-4 w-4" />}{busy ? 'Enregistrement…' : 'Lancer le colisage'}</button>}
              {selected.status === 'En préparation' && onOpenDelivery && <button type="button" disabled={!canManage} onClick={() => onOpenDelivery(selected)} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-800 px-4 text-xs font-bold text-white disabled:opacity-50"><Truck className="h-4 w-4" />Enregistrer la remise</button>}
            </div>
            {!canManage && <p className="mt-3 text-right text-[9px] text-slate-500">Consultation uniquement · droit de confirmation requis pour lancer la préparation.</p>}
          </> : <div className="grid min-h-64 place-items-center text-center"><div><AlertCircle className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-bold text-slate-800">Sélectionnez une commande</p><p className="mt-1 text-xs text-slate-500">Son détail et son reliquat apparaîtront ici.</p></div></div>}
        </main>

        <aside className="hidden min-w-0 border-t border-slate-100 bg-slate-50/60 p-4 sm:p-5 lg:block lg:border-l lg:border-t-0" aria-label="Documents et réception">
          <h3 className="text-xs font-black text-slate-900">Documents & réception</h3>
          {selected ? <>
            <div className="mt-3 space-y-2 border-t border-slate-200 pt-3 text-[10px]">
              <p className="flex items-center justify-between gap-3 text-slate-600"><span>Articles</span><strong className="text-slate-900">{selected.items.length}</strong></p>
              <p className="flex items-center justify-between gap-3 text-slate-600"><span>Bon de livraison</span><strong className="text-slate-900">{selected.customerOrderNumber ? 'NB client indiqué' : 'À compléter'}</strong></p>
              <p className="flex items-center justify-between gap-3 text-slate-600"><span>Documents émis</span><strong className="text-slate-900">{selected.invoices?.length || 0} facture(s)</strong></p>
            </div>
            <div className="mt-4 space-y-2 border-t border-slate-200 pt-3">
              <p className="text-[9px] font-black uppercase tracking-wide text-slate-500">Aperçu & suivi</p>
              {onViewOrderPdf && <button type="button" onClick={() => onViewOrderPdf(selected)} className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-[10px] font-bold text-emerald-900 hover:bg-emerald-50"><FileText className="h-3.5 w-3.5" />Ouvrir les documents</button>}
              {onOpenDelivery && <button type="button" disabled={!canManage || selected.status !== 'En préparation'} onClick={() => onOpenDelivery(selected)} className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-[10px] font-bold text-emerald-900 hover:bg-emerald-50 disabled:opacity-40"><ClipboardCheck className="h-3.5 w-3.5" />Saisir les quantités remises</button>}
            </div>
            <p className="mt-4 rounded-xl border border-slate-200 bg-white p-3 text-[9px] leading-relaxed text-slate-600">La validation de la préparation change l’étape de la commande. Les quantités livrées sont enregistrées séparément dans l’écran de remise pour garder un reliquat exact.</p>
          </> : <p className="mt-3 text-[10px] text-slate-500">Les documents et la réception s’affichent avec la commande sélectionnée.</p>}
        </aside>
      </div>
    </section>
  );
};
