import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CalendarDays, CheckCircle2, CircleDollarSign, Clock3, RefreshCw, Target, TrendingUp, Users } from 'lucide-react';
import type { ClientRecord, Order, Product, SalesProspect, User } from '../types';
import { api, type CommercialAccountOption } from '../api';
import { getOrderRemainingBalance, isCollectionOverdue } from '../utils/orderFinance';

type Period = 'week' | 'month' | 'all';

const gabonDate = (date: Date) => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(date);

const inPeriod = (value: string | undefined, period: Period, now: Date) => {
  if (period === 'all') return Boolean(value);
  if (!value) return false;
  const parsed = new Date(value.length === 10 ? `${value}T12:00:00+01:00` : value);
  if (!Number.isFinite(parsed.getTime())) return false;
  if (period === 'week') return parsed.getTime() >= now.getTime() - 7 * 24 * 60 * 60 * 1000 && parsed.getTime() <= now.getTime();
  return gabonDate(parsed).slice(0, 7) === gabonDate(now).slice(0, 7);
};

const money = (amount: number) => `${Math.round(Number.isFinite(amount) ? amount : 0).toLocaleString('fr-FR')} F CFA`;
const phoneKey = (value?: string) => String(value || '').replace(/\D/g, '');
const isOpenProspect = (prospect: SalesProspect) => prospect.stage !== 'client' && prospect.stage !== 'non_interesse';

interface CommercialPerformanceModuleProps {
  orders: Order[];
  clients: ClientRecord[];
  products: Product[];
  currentUser: User;
  onOpenProspecting: () => void;
}

export const CommercialPerformanceModule: React.FC<CommercialPerformanceModuleProps> = ({ orders, clients, products, currentUser, onOpenProspecting }) => {
  const [staff, setStaff] = useState<CommercialAccountOption[]>([]);
  const [prospects, setProspects] = useState<SalesProspect[]>([]);
  const [period, setPeriod] = useState<Period>('month');
  const [selectedId, setSelectedId] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const now = new Date();
  const today = gabonDate(now);

  const refresh = async () => {
    setLoading(true);
    setError('');
    try {
      const canSeeTeam = currentUser.role === 'Super-Admin' || Boolean(currentUser.permissions?.includes('stats_view'));
      const [accounts, prospectRows] = await Promise.all([
        canSeeTeam
          ? api.getCommercialAccounts()
          : Promise.resolve([{
            id: currentUser.id,
            name: currentUser.contactName || currentUser.phone || 'Mon compte commercial',
            role: 'Commercial' as const,
            active: true,
          }]),
        api.getProspects(),
      ]);
      setStaff(accounts);
      setProspects(prospectRows);
      setSelectedId((current) => currentUser.role === 'Commercial' && !currentUser.permissions?.includes('stats_view')
        ? currentUser.id
        : current === 'all' || accounts.some((account) => account.id === current && account.role === 'Commercial') ? current : 'all');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Les indicateurs équipe ne peuvent pas être chargés.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  const canSeeTeam = currentUser.role === 'Super-Admin' || Boolean(currentUser.permissions?.includes('stats_view'));
  const commercialAccounts = useMemo(() => staff.filter((account) => account.role === 'Commercial' && (canSeeTeam || account.id === currentUser.id)), [staff, canSeeTeam, currentUser.id]);
  const clientByRecordId = useMemo(() => new Map(clients.map((client) => [client.id, client])), [clients]);
  const clientByCompanyPhone = useMemo(() => {
    const byPhone = new Map<string, ClientRecord[]>();
    for (const client of clients) {
      const key = phoneKey(client.companyPhone);
      if (!key) continue;
      byPhone.set(key, [...(byPhone.get(key) || []), client]);
    }
    return byPhone;
  }, [clients]);
  const clientByFacilityName = useMemo(() => {
    const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').replace(/[^a-z0-9]+/g, ' ').trim();
    const byName = new Map<string, ClientRecord[]>();
    for (const client of clients) {
      const key = normalize(client.facilityName);
      if (!key) continue;
      byName.set(key, [...(byName.get(key) || []), client]);
    }
    return byName;
  }, [clients]);
  const productById = useMemo(() => new Map(products.map((product) => [product.id, product])), [products]);

  const ownerOfOrder = (order: Order) => {
    if (order.assignedCommercialId) return order.assignedCommercialId;
    const linked = order.clientRecordId ? clientByRecordId.get(order.clientRecordId) : undefined;
    if (linked?.assignedToCommercialId) return linked.assignedToCommercialId;
    const companyPhone = phoneKey(order.customer.companyPhone);
    if (companyPhone) {
      const matchingClients = clientByCompanyPhone.get(companyPhone) || [];
      const owners = [...new Set(matchingClients.map((client) => client.assignedToCommercialId).filter((id): id is string => Boolean(id)))];
      if (owners.length === 1) return owners[0];
      if (owners.length > 1) return '';
    }
    const facilityName = order.customer.facilityName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('fr').replace(/[^a-z0-9]+/g, ' ').trim();
    const matchingFacilities = clientByFacilityName.get(facilityName) || [];
    return matchingFacilities.length === 1 ? matchingFacilities[0].assignedToCommercialId || '' : '';
  };

  const rows = useMemo(() => commercialAccounts.map((account) => {
    const ownedOrders = orders.filter((order) => order.status !== 'Annulée' && !order.isDemoOrder && ownerOfOrder(order) === account.id);
    const ownedProspects = prospects.filter((prospect) => prospect.ownerId === account.id);
    const attributedClients = clients.filter((client) => client.assignedToCommercialId === account.id);
    const periodInvoices = ownedOrders.flatMap((order) => (order.invoices || [])
      .filter((invoice) => inPeriod(invoice.issueDate, period, now))
      .map((invoice) => ({ invoice, order })));
    const invoiced = periodInvoices.reduce((sum, { invoice }) => sum + (invoice.type === 'facture' ? 1 : -1) * (Number(invoice.totalTTC) || 0), 0);
    const paid = ownedOrders.reduce((sum, order) => sum + (order.installments || []).reduce((installmentSum, installment) => {
      if (installment.status !== 'valide' || !inPeriod(installment.paidAt, period, now)) return installmentSum;
      return installmentSum + Math.max(0, Number(installment.amount) || 0);
    }, 0), 0);
    const overdue = ownedOrders.filter((order) => isCollectionOverdue(order)).reduce((sum, order) => sum + getOrderRemainingBalance(order), 0);
    const dueRelances = ownedProspects.filter((prospect) => isOpenProspect(prospect) && prospect.nextContactAt && prospect.nextContactAt <= today).length;
    const newProspects = ownedProspects.filter((prospect) => inPeriod(prospect.createdAt, period, now)).length;
    const converted = ownedProspects.filter((prospect) => prospect.stage === 'client' && inPeriod(prospect.convertedAt, period, now)).length;
    const activePipeline = ownedProspects.filter(isOpenProspect).length;
    let estimatedMargin = 0;
    let verifiedLineCount = 0;
    let pricedLineCount = 0;
    for (const { invoice } of periodInvoices) {
      const sign = invoice.type === 'facture' ? 1 : -1;
      for (const line of invoice.lineItems || []) {
        if (line.isQuote) continue;
        pricedLineCount += 1;
        const product = productById.get(line.productId);
        if (!product?.purchasePriceVerified || !Number.isFinite(Number(product.purchasePrice))) continue;
        verifiedLineCount += 1;
        estimatedMargin += sign * ((Number(line.lineTotal) || 0) - (Number(line.quantity) || 0) * (Number(product.purchasePrice) || 0));
      }
    }
    return {
      account,
      ownedOrders,
      ownedProspects,
      attributedClients,
      invoiced,
      paid,
      overdue,
      dueRelances,
      newProspects,
      converted,
      activePipeline,
      estimatedMargin,
      verifiedLineCount,
      pricedLineCount,
    };
  }), [commercialAccounts, orders, prospects, clients, productById, period, today]);

  const selected = rows.find((row) => row.account.id === selectedId) || null;
  const shownRows = selected ? [selected] : rows;
  const totals = shownRows.reduce((sum, row) => ({
    prospects: sum.prospects + row.newProspects,
    clients: sum.clients + row.attributedClients.length,
    conversions: sum.conversions + row.converted,
    invoiced: sum.invoiced + row.invoiced,
    paid: sum.paid + row.paid,
    overdue: sum.overdue + row.overdue,
    relances: sum.relances + row.dueRelances,
    margin: sum.margin + row.estimatedMargin,
    verified: sum.verified + row.verifiedLineCount,
    lineCount: sum.lineCount + row.pricedLineCount,
  }), { prospects: 0, clients: 0, conversions: 0, invoiced: 0, paid: 0, overdue: 0, relances: 0, margin: 0, verified: 0, lineCount: 0 });
  const peakRevenue = Math.max(1, ...rows.map((row) => Math.max(0, row.invoiced)));

  return (
    <section className="space-y-5" aria-labelledby="commercial-performance-title">
      <header className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-emerald-800">Pilotage de l’équipe</p>
          <h2 id="commercial-performance-title" className="mt-1 text-xl font-black tracking-tight text-slate-950">Performance commerciale</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">Chaque chiffre est rattaché au commercial qui possède la fiche client ou la commande.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="sr-only" htmlFor="commercial-performance-period">Période</label>
          <select id="commercial-performance-period" value={period} onChange={(event) => setPeriod(event.target.value as Period)} className="min-h-10 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700">
            <option value="week">7 derniers jours</option><option value="month">Mois en cours</option><option value="all">Depuis le début</option>
          </select>
          <button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-60"><RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />Actualiser</button>
          <button type="button" onClick={onOpenProspecting} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-800 px-3.5 text-xs font-bold text-white hover:bg-emerald-900"><Target className="h-3.5 w-3.5" />Ouvrir les prospects</button>
        </div>
      </header>

      {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-900"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {loading && staff.length === 0 ? <div role="status" className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Chargement des données de l’équipe…</div> : commercialAccounts.length === 0 ? <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Aucun compte commercial n’est enregistré dans l’équipe.</div> : <>
        <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><span className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-wide text-slate-500"><Users className="h-4 w-4 text-emerald-700" />Clients attribués</span><strong className="mt-2 block text-2xl font-black tabular-nums text-slate-950">{totals.clients}</strong><span className="mt-1 block text-[10px] text-slate-500">Fiches client liées à cette équipe</span></article>
          <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><span className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-wide text-slate-500"><TrendingUp className="h-4 w-4 text-emerald-700" />Facturé sur la période</span><strong className="mt-2 block text-xl font-black tabular-nums text-slate-950">{money(totals.invoiced)}</strong><span className="mt-1 block text-[10px] text-slate-500">Factures moins avoirs émis</span></article>
          <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><span className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-wide text-slate-500"><CircleDollarSign className="h-4 w-4 text-emerald-700" />Encaissements validés</span><strong className="mt-2 block text-xl font-black tabular-nums text-slate-950">{money(totals.paid)}</strong><span className="mt-1 block text-[10px] text-slate-500">Versements confirmés sur la période</span></article>
          <article className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-sm"><span className="flex items-center gap-2 text-[10px] font-extrabold uppercase tracking-wide text-amber-900"><Clock3 className="h-4 w-4" />À relancer aujourd’hui</span><strong className="mt-2 block text-2xl font-black tabular-nums text-amber-950">{totals.relances}</strong><span className="mt-1 block text-[10px] text-amber-800">Pistes encore actives</span></article>
        </div>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(280px,0.75fr)]">
          <section className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 p-4"><div><h3 className="text-sm font-extrabold text-slate-950">Résultats par commercial</h3><p className="mt-0.5 text-[10px] text-slate-500">Sélectionnez un nom pour isoler ses clients, ses relances et son chiffre.</p></div>{selected && <button type="button" onClick={() => setSelectedId('all')} className="text-[11px] font-bold text-emerald-800 underline">Voir toute l’équipe</button>}</div>
            <div className="overflow-x-auto"><table className="w-full min-w-[760px] text-left text-xs"><thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Commercial</th><th className="px-3 py-3 text-right">Prospects</th><th className="px-3 py-3 text-right">Clients</th><th className="px-3 py-3 text-right">Facturé</th><th className="px-3 py-3 text-right">Encaissé</th><th className="px-3 py-3 text-right">Relances</th><th className="px-4 py-3 text-right">Reste dû</th></tr></thead><tbody className="divide-y divide-slate-100">{rows.map((row) => <tr key={row.account.id} className={selectedId === row.account.id ? 'bg-emerald-50/60' : ''}><td className="px-4 py-3"><button type="button" onClick={() => setSelectedId(row.account.id)} className="flex min-w-0 items-center gap-2 text-left"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-emerald-100 font-bold text-emerald-900">{row.account.name.trim().slice(0, 1).toLocaleUpperCase('fr')}</span><span className="min-w-0"><strong className="block truncate text-slate-900">{row.account.name}</strong><span className="text-[10px] text-slate-500">{row.account.active ? 'Actif' : 'Inactif'}</span></span></button></td><td className="px-3 py-3 text-right tabular-nums">{row.newProspects}</td><td className="px-3 py-3 text-right tabular-nums">{row.attributedClients.length}</td><td className="px-3 py-3 text-right font-bold tabular-nums">{money(row.invoiced)}</td><td className="px-3 py-3 text-right tabular-nums">{money(row.paid)}</td><td className="px-3 py-3 text-right tabular-nums">{row.dueRelances}</td><td className="px-4 py-3 text-right font-semibold tabular-nums">{money(row.overdue)}</td></tr>)}</tbody></table></div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-emerald-800" /><div><h3 className="text-sm font-extrabold text-slate-950">Fiche de performance</h3><p className="text-[10px] text-slate-500">{selected ? selected.account.name : 'Ensemble des commerciaux'}</p></div></div>
            <div className="mt-4 space-y-3">
              {shownRows.map((row) => <div key={row.account.id} className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                {!selected && <button type="button" onClick={() => setSelectedId(row.account.id)} className="mb-2 text-xs font-extrabold text-emerald-900 underline">{row.account.name}</button>}
                <div className="flex items-center justify-between gap-2 text-[11px]"><span className="text-slate-600">Pistes créées sur la période</span><strong className="tabular-nums text-slate-950">{row.newProspects}</strong></div>
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]"><span className="text-slate-600">Fiches client converties</span><strong className="tabular-nums text-slate-950">{row.converted}</strong></div>
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]"><span className="text-slate-600">Pipeline encore actif</span><strong className="tabular-nums text-slate-950">{row.activePipeline}</strong></div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-emerald-700" style={{ width: `${Math.min(100, Math.max(0, row.invoiced) / peakRevenue * 100)}%` }} /></div>
                <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500"><span>Facturation de la période</span><strong className="text-slate-700">{money(row.invoiced)}</strong></div>
                <div className="mt-2 flex items-center justify-between gap-2 text-[11px]"><span className="text-slate-600">Créances échues</span><strong className="font-bold tabular-nums text-amber-900">{money(row.overdue)}</strong></div>
                <div className="mt-1 flex items-center justify-between gap-2 text-[11px]"><span className="text-slate-600">Marge estimée*</span><strong className="font-bold tabular-nums text-slate-950">{money(row.estimatedMargin)}</strong></div>
                <p className="mt-1 text-[9px] leading-relaxed text-slate-500">Coût d’achat actuel vérifié sur {row.verifiedLineCount}/{row.pricedLineCount} lignes facturées; estimation indicative, à compléter par un coût d’achat figé à la vente.</p>
              </div>)}
            </div>
          </section>
        </div>

        {totals.overdue > 0 && <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-950"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>Les créances échues sont les soldes dont la date de recouvrement est dépassée. Les autres soldes restent consultables dans Factures & paiements.</span></div>}
        <div className="flex items-start gap-2 rounded-xl border border-emerald-100 bg-emerald-50/70 px-3 py-2.5 text-[10px] leading-relaxed text-emerald-950"><CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /><span>Les commandes de démonstration et les commandes annulées sont exclues. Les commissions ne sont pas calculées ici : aucun taux ni règle de commission n’est enregistré. Les paiements anciens sans date vérifiable ne sont pas affectés artificiellement à une semaine ou à un mois.</span></div>
      </>}
    </section>
  );
};
