import React, { useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import type { Order } from '../types';
import { getFacilityDisplayName } from '../utils/facilityDisplay';

interface AdminDeliveryCalendarProps {
  orders: Order[];
  onOpenOrder: (order: Order) => void;
}

const getLibrevilleDateKey = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());

const toDateKey = (date: Date) => [
  date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0'),
].join('-');

const parseDateKey = (dateKey: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return null;
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
};

export const AdminDeliveryCalendar: React.FC<AdminDeliveryCalendarProps> = ({ orders, onOpenOrder }) => {
  const todayKey = getLibrevilleDateKey();
  const [visibleMonth, setVisibleMonth] = useState(() => {
    const date = parseDateKey(todayKey)!;
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });
  const [selectedDayKey, setSelectedDayKey] = useState(todayKey);

  const days = useMemo(() => {
    const first = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth(), 1);
    const mondayOffset = (first.getDay() + 6) % 7;
    const start = new Date(first.getFullYear(), first.getMonth(), 1 - mondayOffset);
    return Array.from({ length: 42 }, (_, index) => new Date(
      start.getFullYear(), start.getMonth(), start.getDate() + index,
    ));
  }, [visibleMonth]);

  const { ordersByDate, undatedCount } = useMemo(() => {
    const byDate = new Map<string, Order[]>();
    let withoutDate = 0;
    orders.forEach(order => {
      if (order.status === 'Annulée') return;
      const dateKey = order.expectedDeliveryDate || '';
      if (!parseDateKey(dateKey)) {
        if (order.status !== 'Livrée') withoutDate += 1;
        return;
      }
      const dayOrders = byDate.get(dateKey) || [];
      dayOrders.push(order);
      byDate.set(dateKey, dayOrders);
    });
    return { ordersByDate: byDate, undatedCount: withoutDate };
  }, [orders]);

  const selectedOrders = ordersByDate.get(selectedDayKey) || [];
  const changeMonth = (offset: number) => {
    const next = new Date(visibleMonth.getFullYear(), visibleMonth.getMonth() + offset, 1);
    setVisibleMonth(next);
    setSelectedDayKey(toDateKey(next));
  };
  const goToToday = () => {
    const today = parseDateKey(getLibrevilleDateKey())!;
    setVisibleMonth(new Date(today.getFullYear(), today.getMonth(), 1));
    setSelectedDayKey(toDateKey(today));
  };

  return (
    <section className="border-b border-slate-100 bg-white p-4 sm:p-5" aria-label="Calendrier des livraisons prévues">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h4 className="flex items-center gap-2 text-sm font-bold text-slate-900"><CalendarDays className="h-4 w-4 text-emerald-700" /> Calendrier des livraisons prévues</h4>
          <p className="mt-1 text-xs text-slate-500">Les dates proviennent des commandes. Sélectionnez un jour pour afficher les livraisons prévues.</p>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={goToToday} className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50">Aujourd’hui</button>
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-1">
            <button type="button" onClick={() => changeMonth(-1)} aria-label="Mois précédent" className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><ChevronLeft className="h-4 w-4" /></button>
            <span className="min-w-32 px-2 text-center text-xs font-extrabold capitalize text-slate-900" aria-live="polite">
              {visibleMonth.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}
            </span>
            <button type="button" onClick={() => changeMonth(1)} aria-label="Mois suivant" className="grid h-9 w-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100"><ChevronRight className="h-4 w-4" /></button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-7 overflow-hidden rounded-2xl border border-slate-200 bg-white">
        {['Lun.', 'Mar.', 'Mer.', 'Jeu.', 'Ven.', 'Sam.', 'Dim.'].map(day => (
          <div key={day} className="border-b border-slate-200 bg-slate-50 px-1 py-2 text-center text-[10px] font-extrabold uppercase tracking-wide text-slate-500 sm:px-3">{day}</div>
        ))}
        {days.map(day => {
          const dateKey = toDateKey(day);
          const count = (ordersByDate.get(dateKey) || []).length;
          const inMonth = day.getMonth() === visibleMonth.getMonth();
          const selected = dateKey === selectedDayKey;
          return (
            <button
              key={dateKey}
              type="button"
              onClick={() => setSelectedDayKey(dateKey)}
              aria-pressed={selected}
              aria-label={`${day.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}${count ? `, ${count} livraison(s)` : ''}`}
              className={`flex min-h-12 flex-col items-center justify-center gap-1 border-b border-r border-slate-100 px-1 py-2 text-xs transition-colors sm:min-h-14 ${selected ? 'bg-emerald-50 text-emerald-900 ring-1 ring-inset ring-emerald-700' : 'text-slate-700 hover:bg-slate-50'} ${inMonth ? '' : 'bg-slate-50/70 text-slate-400'}`}
            >
              <span className="font-bold">{day.getDate()}</span>
              <span className="h-2 text-[9px] font-extrabold leading-2 text-emerald-800" aria-hidden="true">{count ? count > 9 ? '9+' : count : ' '}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h5 className="text-sm font-extrabold text-slate-900">
            Livraisons du {parseDateKey(selectedDayKey)?.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })}
          </h5>
          <span className="text-xs font-semibold text-slate-500">{selectedOrders.length} prévue(s)</span>
        </div>
        {selectedOrders.length ? (
          <ul className="mt-3 divide-y divide-slate-200">
            {selectedOrders.map(order => (
              <li key={order.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold text-slate-900">{getFacilityDisplayName(order.customer)}</p>
                  <p className="mt-0.5 text-[11px] text-slate-600">{order.reference}{order.expectedDeliverySlot ? ` · ${order.expectedDeliverySlot}` : ''} · {order.status}</p>
                </div>
                <button type="button" onClick={() => onOpenOrder(order)} className="min-h-9 rounded-xl border border-emerald-200 bg-white px-3 text-xs font-bold text-emerald-800 hover:bg-emerald-50">Ouvrir la commande</button>
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-xs text-slate-500">Aucune livraison n’est prévue à cette date.</p>}
        {undatedCount > 0 && <p className="mt-3 border-t border-slate-200 pt-3 text-[11px] text-amber-800">{undatedCount} commande(s) active(s) sans date de livraison prévue; elles restent visibles dans la liste.</p>}
      </div>
    </section>
  );
};
