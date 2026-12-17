import React, { useMemo, useState } from 'react';
import { Download, FileText, Search } from 'lucide-react';
import type { InvoiceRecord, Order } from '../types';
import { downloadInvoiceProjectPdf } from '../utils/pdfGenerator';
import { getFacilityDisplayName, getFacilitySearchText } from '../utils/facilityDisplay';

type InvoiceEntry = { order: Order; invoice: InvoiceRecord };
type InvoiceTypeFilter = 'all' | 'facture' | 'avoir';
type InvoiceStatusFilter = 'all' | 'active' | 'cancelled';

const money = (value: number) => `${Math.round(Number(value) || 0).toLocaleString('fr-FR')} F CFA`;
const dateLabel = (value: string) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Date inconnue' : date.toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville' });
};
const csvCell = (value: string | number) => {
  const text = String(value ?? '');
  const safe = typeof value === 'string' && /^[\s]*[=+@-]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

interface InvoiceArchiveModuleProps {
  orders: Order[];
  onOpenFinanceModal?: (order: Order) => void;
}

export const InvoiceArchiveModule: React.FC<InvoiceArchiveModuleProps> = ({ orders, onOpenFinanceModal }) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<InvoiceTypeFilter>('all');
  const [statusFilter, setStatusFilter] = useState<InvoiceStatusFilter>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [downloadingKey, setDownloadingKey] = useState('');
  const [error, setError] = useState('');

  const entries = useMemo<InvoiceEntry[]>(() => orders
    .flatMap((order) => (order.invoices || []).map((invoice) => ({ order, invoice })))
    .sort((a, b) => Date.parse(b.invoice.issueDate) - Date.parse(a.invoice.issueDate)), [orders]);

  const filteredEntries = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return entries.filter(({ order, invoice }) => {
      if (typeFilter !== 'all' && invoice.type !== typeFilter) return false;
      const isCancelledInvoice = invoice.type === 'facture' && Boolean(invoice.correctedByInvoiceId);
      if (statusFilter === 'active' && isCancelledInvoice) return false;
      if (statusFilter === 'cancelled' && !isCancelledInvoice) return false;
      const day = String(invoice.issueDate || '').slice(0, 10);
      if (fromDate && day < fromDate) return false;
      if (toDate && day > toDate) return false;
      if (!query) return true;
      return [
        invoice.number,
        invoice.orderReference || order.reference,
        invoice.customerOrderNumber || order.customerOrderNumber,
        invoice.clientFacilityName,
        order.customer.invoiceName,
        getFacilitySearchText(order.customer),
        order.customer.contactName,
        order.customer.phone,
      ].some((value) => String(value || '').toLocaleLowerCase('fr').includes(query));
    });
  }, [entries, fromDate, search, statusFilter, toDate, typeFilter]);

  const invoiceTotal = filteredEntries
    .filter(({ invoice }) => invoice.type === 'facture' && !invoice.correctedByInvoiceId)
    .reduce((sum, { invoice }) => sum + Math.max(0, Number(invoice.totalTTC) || 0), 0);
  const creditTotal = filteredEntries
    .filter(({ invoice }) => invoice.type === 'avoir')
    .reduce((sum, { invoice }) => sum + Math.max(0, Number(invoice.totalTTC) || 0), 0);

  const exportCsv = () => {
    const header = ['Date', 'Type', 'Statut', 'Numéro', 'Client', 'Responsable', 'Téléphone', 'Commande Gloryday', 'NB commande client', 'Montant F CFA'];
    const rows = filteredEntries.map(({ order, invoice }) => [
      String(invoice.issueDate || '').slice(0, 10),
      invoice.type === 'facture' ? 'Facture' : 'Avoir',
      invoice.correctedByInvoiceId ? `Annulée · remplacée par ${entries.find(({ invoice: candidate }) => candidate.id === invoice.correctedByInvoiceId)?.invoice.number || 'facture corrigée'}` : 'Valide',
      invoice.number,
      invoice.clientFacilityName || order.customer.invoiceName || getFacilityDisplayName(order.customer),
      order.customer.contactName || '',
      order.customer.phone || '',
      invoice.orderReference || order.reference,
      invoice.customerOrderNumber || order.customerOrderNumber || '',
      Math.round(Number(invoice.totalTTC) || 0),
    ].map(csvCell).join(';'));
    const content = `\uFEFF${[header.map(csvCell).join(';'), ...rows].join('\r\n')}`;
    const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8;' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `factures_gloryday_${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const downloadPdf = async (entry: InvoiceEntry) => {
    const key = `${entry.order.id}:${entry.invoice.id}`;
    setDownloadingKey(key);
    setError('');
    try {
      await downloadInvoiceProjectPdf(entry.order, entry.invoice);
    } catch {
      setError(`Le PDF ${entry.invoice.number} n’a pas pu être préparé. Réessayez.`);
    } finally {
      setDownloadingKey('');
    }
  };

  return (
    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.16em] text-emerald-800">Documents clients</p>
          <h2 className="mt-1 text-xl font-black text-slate-950">Toutes les factures et tous les avoirs</h2>
          <p className="mt-1 text-xs leading-5 text-slate-600">Recherche par client, numéro de facture, commande ou numéro de bon client. Chaque PDF reste lié à sa commande.</p>
        </div>
        <button type="button" onClick={exportCsv} disabled={filteredEntries.length === 0} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-50">
          <Download className="h-4 w-4" /> Exporter la liste
        </button>
      </header>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase text-slate-500">Documents trouvés</p><p className="mt-1 text-xl font-black tabular-nums text-slate-950">{filteredEntries.length}</p></div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3"><p className="text-[10px] font-bold uppercase text-emerald-800">Factures actives</p><p className="mt-1 text-lg font-black tabular-nums text-emerald-950">{money(invoiceTotal)}</p></div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-[10px] font-bold uppercase text-amber-800">Avoirs</p><p className="mt-1 text-lg font-black tabular-nums text-amber-950">{money(creditTotal)}</p></div>
      </div>

      <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(200px,1fr)_150px_170px_135px_135px]">
        <label className="relative block"><span className="sr-only">Rechercher une facture</span><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Client, facture, commande, téléphone…" className="min-h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" /></label>
        <label className="text-[10px] font-bold text-slate-600"><span className="sr-only">Type de document</span><select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as InvoiceTypeFilter)} className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800"><option value="all">Factures et avoirs</option><option value="facture">Factures seules</option><option value="avoir">Avoirs seuls</option></select></label>
        <label className="text-[10px] font-bold text-slate-600"><span className="sr-only">Statut de la facture</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as InvoiceStatusFilter)} className="min-h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800"><option value="all">Actives et annulées</option><option value="active">Factures actives</option><option value="cancelled">Factures annulées / remplacées</option></select></label>
        <label className="text-[10px] font-bold text-slate-600">Du<input type="date" value={fromDate} max={toDate || undefined} onChange={(event) => setFromDate(event.target.value)} className="mt-1 block min-h-9 w-full rounded-xl border border-slate-200 bg-white px-2 text-xs font-medium" /></label>
        <label className="text-[10px] font-bold text-slate-600">Au<input type="date" value={toDate} min={fromDate || undefined} onChange={(event) => setToDate(event.target.value)} className="mt-1 block min-h-9 w-full rounded-xl border border-slate-200 bg-white px-2 text-xs font-medium" /></label>
      </div>

      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{error}</p>}

      {filteredEntries.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center"><FileText className="mx-auto h-7 w-7 text-slate-400" /><p className="mt-2 text-sm font-bold text-slate-800">Aucun document pour ces critères</p><p className="mt-1 text-xs text-slate-500">Effacez la recherche ou élargissez les dates.</p></div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-xl border border-slate-200 md:block">
            <table className="w-full min-w-[920px] text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase tracking-wide text-slate-600"><tr><th className="px-3 py-3">Date</th><th className="px-3 py-3">Document</th><th className="px-3 py-3">Client</th><th className="px-3 py-3">Commande / NB client</th><th className="px-3 py-3 text-right">Montant</th><th className="px-3 py-3 text-right">Actions</th></tr></thead>
              <tbody className="divide-y divide-slate-100">
                {filteredEntries.map(({ order, invoice }) => {
                  const key = `${order.id}:${invoice.id}`;
                  return <tr key={key} className="align-top hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-3 py-3 text-slate-600">{dateLabel(invoice.issueDate)}</td>
                    <td className="px-3 py-3"><span className={`inline-flex rounded-full px-2 py-1 text-[9px] font-black uppercase ${invoice.type === 'facture' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>{invoice.type === 'facture' ? 'Facture' : 'Avoir'}</span><div className="mt-1 font-mono font-black text-slate-950">{invoice.number}</div>{invoice.correctedByInvoiceId && <div className="mt-1 max-w-44 text-[9px] font-bold leading-4 text-rose-700">Annulée · remplacée par {entries.find(({ invoice: candidate }) => candidate.id === invoice.correctedByInvoiceId)?.invoice.number || 'une facture corrigée'}</div>}</td>
                    <td className="px-3 py-3"><div className="font-bold text-slate-900">{getFacilityDisplayName(order.customer)}</div><div className="mt-0.5 text-[10px] text-slate-500">{order.customer.contactName || 'Contact non renseigné'} · {order.customer.phone}</div></td>
                    <td className="px-3 py-3"><div className="font-mono font-bold text-slate-800">{invoice.orderReference || order.reference}</div><div className="mt-0.5 text-[10px] text-slate-500">NB client : {invoice.customerOrderNumber || order.customerOrderNumber || '—'}</div></td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-black tabular-nums text-slate-900">{money(invoice.totalTTC)}</td>
                    <td className="px-3 py-3"><div className="flex justify-end gap-1.5"><button type="button" onClick={() => void downloadPdf({ order, invoice })} disabled={downloadingKey === key} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 font-bold text-slate-700 hover:bg-white disabled:opacity-50"><Download className="h-3.5 w-3.5" />{downloadingKey === key ? 'PDF…' : 'PDF'}</button>{onOpenFinanceModal && <button type="button" onClick={() => onOpenFinanceModal(order)} className="rounded-lg px-2.5 py-2 font-bold text-emerald-800 hover:bg-emerald-50">Commande</button>}</div></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 md:hidden">
            {filteredEntries.map(({ order, invoice }) => {
              const key = `${order.id}:${invoice.id}`;
              return <li key={key} className="space-y-2.5 p-3">
                <div className="flex items-start justify-between gap-3"><div><span className={`inline-flex rounded-full px-2 py-1 text-[9px] font-black uppercase ${invoice.type === 'facture' ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>{invoice.type === 'facture' ? 'Facture' : 'Avoir'}</span><div className="mt-1 font-mono text-sm font-black text-slate-950">{invoice.number}</div><div className="mt-0.5 text-[10px] text-slate-500">{dateLabel(invoice.issueDate)}</div>{invoice.correctedByInvoiceId && <div className="mt-1 text-[10px] font-bold text-rose-700">Annulée · remplacée par {entries.find(({ invoice: candidate }) => candidate.id === invoice.correctedByInvoiceId)?.invoice.number || 'une facture corrigée'}</div>}</div><strong className="shrink-0 text-right text-sm tabular-nums text-slate-900">{money(invoice.totalTTC)}</strong></div>
                <div><p className="text-xs font-bold text-slate-900">{getFacilityDisplayName(order.customer)}</p><p className="mt-0.5 text-[10px] text-slate-500">Commande {invoice.orderReference || order.reference} · NB client {invoice.customerOrderNumber || order.customerOrderNumber || '—'}</p></div>
                <div className="flex gap-2"><button type="button" onClick={() => void downloadPdf({ order, invoice })} disabled={downloadingKey === key} className="inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-700 disabled:opacity-50"><Download className="h-3.5 w-3.5" />{downloadingKey === key ? 'Préparation…' : 'Télécharger PDF'}</button>{onOpenFinanceModal && <button type="button" onClick={() => onOpenFinanceModal(order)} className="min-h-9 rounded-lg bg-emerald-50 px-3 text-xs font-bold text-emerald-900">Commande</button>}</div>
              </li>;
            })}
          </ul>
        </>
      )}
    </section>
  );
};
