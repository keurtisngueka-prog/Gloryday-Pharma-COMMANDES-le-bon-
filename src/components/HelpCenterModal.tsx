import React, { useEffect } from 'react';
import { ArrowRight, HelpCircle, MessageCircle, Phone, X } from 'lucide-react';
import type { AppRole } from '../types';

interface HelpCenterModalProps {
  isOpen: boolean;
  role?: AppRole;
  onClose: () => void;
  onNavigate?: (destination: string) => void;
}

export const HelpCenterModal: React.FC<HelpCenterModalProps> = ({ isOpen, role = 'client', onClose, onNavigate }) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;
  const isStaff = role !== 'client';
  const topics = isStaff
    ? [
        { title: 'Produits et stock', description: 'Retrouvez le catalogue, créez ou modifiez une fiche produit, puis gérez sa disponibilité et ses réceptions.', destination: 'admin-catalog' },
        { title: 'Comptes employés et rôles', description: 'Créez un compte, vérifiez le téléphone de connexion, attribuez les droits nécessaires et contrôlez son accès depuis la liste.', destination: 'admin-staff' },
        { title: 'Factures à rechercher ou exporter', description: 'Recherchez par numéro ou par client dans l’archive, ouvrez la pièce et téléchargez-la ou imprimez-la.', destination: 'admin-invoices' },
        { title: 'Commandes à traiter', description: 'Ouvrez une commande pour vérifier les articles, répondre aux demandes du client, préparer la remise et consulter les documents.', destination: 'admin-orders' },
        { title: 'Prospection et relances', description: 'Consignez les coordonnées de la structure, le contact, les échanges et la prochaine action. Une relance planifiée doit être attribuée à un responsable.', destination: 'clients-list' },
        { title: 'Commande avec stock manquant', description: 'Vérifiez chaque ligne. Réceptionnez les articles manquants depuis la commande pour les affecter à celle-ci. Si seule une partie peut être fournie, enregistrez la quantité remise et le reliquat; si le client accepte une quantité réduite, consignez son accord avant d’ajuster la proforma.', destination: 'admin-orders' },
      ]
    : [
        { title: 'Passer une commande', description: 'Dans le catalogue, choisissez les articles et ajoutez-les au panier. L’équipe confirme ensuite la commande et sa disponibilité.', destination: 'catalog' },
        { title: 'Suivre mes commandes', description: 'Consultez les étapes, les quantités remises, les reliquats et les échanges liés à chaque commande.', destination: 'client-orders' },
        { title: 'Factures et paiements', description: 'Retrouvez vos factures, avoirs, paiements enregistrés et soldes à régler.', destination: 'client-invoices' },
        { title: 'Modifier une commande', description: 'Ouvrez la commande concernée et envoyez votre demande. L’équipe vous répond dans la conversation liée à cette commande.', destination: 'client-orders' },
        { title: 'Profil et adresses', description: 'Gérez les coordonnées du responsable, celles de l’établissement et vos adresses de livraison.', destination: 'client-profile' },
      ];

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="gloryday-help-title" className="max-h-[90dvh] w-full max-w-2xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <header className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-emerald-800"><HelpCircle className="h-5 w-5" /></span>
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.14em] text-emerald-800">Gloryday Pharma</p>
              <h2 id="gloryday-help-title" className="mt-0.5 text-lg font-black text-slate-950">Centre d’aide</h2>
              <p className="mt-1 text-xs leading-relaxed text-slate-600">Choisissez un sujet ou contactez directement l’équipe.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Fermer l’aide" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"><X className="h-4 w-4" /></button>
        </header>

        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          {topics.map(({ title, description, destination }) => <article key={title} className="flex min-w-0 flex-col rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <h3 className="text-sm font-extrabold text-slate-900">{title}</h3>
            <p className="mt-1.5 flex-1 text-xs leading-relaxed text-slate-600">{description}</p>
            {destination && <button type="button" onClick={() => onNavigate?.(destination)} className="mt-3 inline-flex min-h-9 items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3 text-xs font-bold text-emerald-900 hover:bg-emerald-50">
              Ouvrir cette rubrique <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
            </button>}
          </article>)}
        </div>

        <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-3.5">
          <p className="text-xs font-extrabold text-emerald-950">Besoin d’une personne ?</p>
          <p className="mt-1 text-[11px] text-emerald-900">WhatsApp ou téléphone · +241 77 00 30 04</p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <a href="https://wa.me/24177003004" target="_blank" rel="noreferrer" className="inline-flex min-h-10 flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-800 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-900"><MessageCircle className="h-4 w-4" />Écrire sur WhatsApp</a>
            <a href="tel:+24177003004" className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-emerald-300 bg-white px-3 py-2 text-xs font-bold text-emerald-900 hover:bg-emerald-100"><Phone className="h-4 w-4" />Appeler</a>
          </div>
        </div>
      </section>
    </div>
  );
};
