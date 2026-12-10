import React, { useEffect } from 'react';
import { HelpCircle, MessageCircle, Phone, X } from 'lucide-react';
import type { AppRole } from '../types';

interface HelpCenterModalProps {
  isOpen: boolean;
  role?: AppRole;
  onClose: () => void;
}

export const HelpCenterModal: React.FC<HelpCenterModalProps> = ({ isOpen, role = 'client', onClose }) => {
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
        ['Créer un produit', 'Espace équipe → Produits et stock → Nouveau produit. Le bouton ouvre la fiche; vérifiez le nom, la référence, les variantes et le prix avant d’enregistrer.'],
        ['Créer un compte employé', 'Employés et rôles → Nouveau compte. Renseignez le nom, un identifiant de connexion unique, la fonction, les droits nécessaires, puis le mot de passe et sa confirmation. Enregistrer crée le compte et le fait apparaître dans la liste.'],
        ['Retrouver une facture', 'Factures et paiements → recherchez par numéro ou client, ouvrez la pièce pour la télécharger ou l’imprimer.'],
        ['Suivre une commande', 'Commandes → ouvrez la commande concernée pour vérifier les articles, la disponibilité, les échanges et les documents.'],
        ['Suivre un établissement prospecté', 'Créez une fiche, consignez chaque appel ou visite dans « Enregistrer un compte rendu », puis indiquez une date seulement si une relance est convenue. Le stade « Devenu client » classe actuellement le prospect, mais ne crée pas automatiquement une fiche client ou un compte et ne prévient pas l’établissement. La fiche client et son éventuel compte doivent encore être créés ou reliés dans « Clients & structures ».'],
        ['Traiter une commande avec stock manquant', '1. La commande du client est enregistrée « À confirmer » ; le détail du stock manquant reste interne. 2. Ouvrez la commande et vérifiez chaque ligne. Si tout est disponible, confirmez puis préparez le retrait ou la livraison. 3. Pour les articles manquants, utilisez « Saisir la réception pour cette commande » afin d’affecter le réapprovisionnement à cette commande ; la réception générale sert au stock non réservé. 4. Si la réception ne couvre qu’une partie, vous pouvez livrer les unités disponibles et laisser le reste en reliquat. Si le client accepte de ne recevoir que la quantité disponible, consignez son accord dans « Gérer la remise et le reliquat » : la quantité et la proforma sont ajustées. 5. À la remise, enregistrez les quantités réellement livrées ; la facture finale porte sur ces quantités.'],
      ]
    : [
        ['Passer une commande', 'Dans Catalogue, choisissez le produit et son conditionnement, ajoutez-le au panier puis confirmez la demande. L’équipe peut confirmer le stock ensuite.'],
        ['Suivre une commande ou une facture', 'Ouvrez Mon espace, puis Commandes ou Factures et paiements pour consulter les détails et documents.'],
        ['Demander une modification', 'Ouvrez la commande concernée et envoyez votre demande. L’équipe vous répondra dans la conversation liée à cette commande.'],
        ['Mettre à jour mon profil', 'Ouvrez Mon espace puis le menu du compte pour modifier les coordonnées, l’adresse, le téléphone ou le mot de passe.'],
      ];

  return (
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-slate-950/50 p-0 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="gloryday-help-title" className="max-h-[88dvh] w-full max-w-xl overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-5 shadow-2xl sm:rounded-3xl sm:p-6">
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

        <div className="mt-5 space-y-2.5">
          {topics.map(([title, description]) => <article key={title} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
            <h3 className="text-xs font-extrabold text-slate-900">{title}</h3>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-600">{description}</p>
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
