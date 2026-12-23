import React, { useEffect, useMemo, useState } from 'react';
import { Building2, LoaderCircle, X } from 'lucide-react';
import type { ClientRecord, FacilityType } from '../types';
import { api, type StaffAccountSummary } from '../api';
import { GabonLocationPicker } from './GabonLocationPicker';
import { PhoneNumberInput } from './PhoneNumberInput';
import { buildGabonDeliveryAddress, isGrandLibrevilleLocality } from '../data/gabonLocations';
import { getNeighborhoodById } from '../data/librevilleZones';
import { getFacilityDisplayName } from '../utils/facilityDisplay';

interface AdminClientRecordModalProps {
  record?: (ClientRecord & { linkedUserId?: string }) | null;
  clients: any[];
  canAssignCommercial?: boolean;
  onClose: () => void;
  onSaved: () => void;
}

const facilityTypes: FacilityType[] = ['CHU', 'Clinique', 'Clinique médicale', 'Polyclinique', 'Hôpital', 'Centre de santé', 'PMI', 'Laboratoire', 'Pharmacie', 'Cabinet médical', 'Autre'];

export const AdminClientRecordModal: React.FC<AdminClientRecordModalProps> = ({ record, clients, canAssignCommercial = false, onClose, onSaved }) => {
  const accountOptions = useMemo(() => clients
    .filter((client) => client.hasAccount && client.linkedUserId)
    .sort((left, right) => String(left.facilityName || '').localeCompare(String(right.facilityName || ''), 'fr')),
  [clients]);
  const [commercialOptions, setCommercialOptions] = useState<StaffAccountSummary[]>([]);
  const [assignedToCommercialId, setAssignedToCommercialId] = useState(record?.assignedToCommercialId || '');
  const [originType, setOriginType] = useState<'staff' | 'company' | 'unknown'>(record?.originType || (record ? 'unknown' : 'company'));
  const [originatedByStaffId, setOriginatedByStaffId] = useState(record?.originatedByStaffId || '');
  const [savedRecordId, setSavedRecordId] = useState(record?.id || '');
  const [savedAssignmentId, setSavedAssignmentId] = useState(record?.assignedToCommercialId || '');
  const [savedOriginType, setSavedOriginType] = useState(record?.originType || (record ? 'unknown' : 'company'));
  const [savedOriginStaffId, setSavedOriginStaffId] = useState(record?.originatedByStaffId || '');
  const [commercialOptionsError, setCommercialOptionsError] = useState('');
  useEffect(() => {
    if (!canAssignCommercial) return;
    let active = true;
    void api.getStaffAccounts()
      .then((accounts) => {
        if (active) setCommercialOptions(accounts.filter((account) => account.active));
      })
      .catch(() => {
        if (active) setCommercialOptionsError('La liste des membres de l’équipe est indisponible. Réessayez avant d’attribuer ce client.');
      });
    return () => { active = false; };
  }, [canAssignCommercial]);
  const [facilityName, setFacilityName] = useState(record?.facilityName || '');
  const [invoiceName, setInvoiceName] = useState(record?.invoiceName || '');
  const [facilityType, setFacilityType] = useState<FacilityType>(record?.facilityType || 'Clinique');
  const [contactName, setContactName] = useState(record?.contactName || '');
  const [directorName, setDirectorName] = useState(record?.directorName || '');
  const [companyPhone, setCompanyPhone] = useState(record?.companyPhone || '');
  const [secondaryPhone, setSecondaryPhone] = useState(record?.secondaryPhone || '');
  const [city, setCity] = useState(record?.city || '');
  const [neighborhoodId, setNeighborhoodId] = useState('');
  const [neighborhoodName, setNeighborhoodName] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState(record?.deliveryAddress || '');
  const [deliveryInstructions, setDeliveryInstructions] = useState(record?.deliveryInstructions || '');
  const [linkedUserId, setLinkedUserId] = useState(record?.linkedUserId || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (!facilityName.trim() || !companyPhone.trim()) {
      setError('Renseignez le nom de l’établissement et son téléphone de contact.');
      return;
    }
    const hasValidLocation = isGrandLibrevilleLocality(city)
      ? Boolean(getNeighborhoodById(neighborhoodId))
      : Boolean(city.trim() && neighborhoodName.trim());
    if (!hasValidLocation) {
      setError('Choisissez une ville et un quartier pour cette fiche client.');
      return;
    }
    if (canAssignCommercial && originType === 'staff' && !originatedByStaffId) {
      setError('Choisissez le membre de l’équipe qui a apporté ce client.');
      return;
    }
    setSaving(true);
    try {
      const data = {
        facilityName: facilityName.trim(),
        invoiceName: invoiceName.trim() || undefined,
        facilityType,
        contactName: contactName.trim() || 'Contact achats',
        directorName: directorName.trim() || undefined,
        companyPhone: companyPhone.trim(),
        secondaryPhone: secondaryPhone.trim() || undefined,
        city: city.trim() || undefined,
        deliveryAddress: buildGabonDeliveryAddress(city, neighborhoodName, deliveryAddress, isGrandLibrevilleLocality(city) ? neighborhoodId : undefined) || undefined,
        deliveryInstructions: deliveryInstructions.trim() || undefined,
      };
      const existingRecordId = record?.id || savedRecordId;
      const saved = existingRecordId
        ? await api.updateClientRecord(existingRecordId, data)
        : await api.createClientRecord(data);
      setSavedRecordId(saved.id);
      const assignmentChanged = (assignedToCommercialId || '') !== savedAssignmentId;
      const originChanged = originType !== savedOriginType || (originType === 'staff' ? originatedByStaffId : '') !== (savedOriginType === 'staff' ? savedOriginStaffId : '');
      if (canAssignCommercial && (assignmentChanged || originChanged)) {
        await api.assignClientToCommercial(saved.id, assignedToCommercialId, {
          originType,
          originatedByStaffId: originType === 'staff' ? originatedByStaffId : '',
        });
        setSavedAssignmentId(assignedToCommercialId);
        setSavedOriginType(originType);
        setSavedOriginStaffId(originType === 'staff' ? originatedByStaffId : '');
      }
      if (linkedUserId && linkedUserId !== record?.linkedUserId) {
        await api.linkClientRecordToAccount(saved.id, linkedUserId);
      }
      onSaved();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La fiche client n’a pas pu être enregistrée.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/55 p-3 sm:p-6" role="presentation">
      <section role="dialog" aria-modal="true" aria-labelledby="client-record-title" className="flex max-h-[94dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50 px-5 py-4">
          <div className="flex items-start gap-3">
            <span className="rounded-xl bg-blue-100 p-2 text-blue-800"><Building2 className="h-5 w-5" /></span>
            <div>
              <h2 id="client-record-title" className="text-lg font-black text-slate-950">{record || savedRecordId ? 'Modifier la fiche client' : 'Ajouter un client'}</h2>
              <p className="mt-1 text-xs text-slate-600">Créez la fiche maintenant. Le client pourra créer son compte plus tard et vous pourrez le rattacher ici.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-xl p-2 text-slate-500 hover:bg-white" aria-label="Fermer"><X className="h-5 w-5" /></button>
        </header>

        <form onSubmit={handleSubmit} className="min-h-0 space-y-4 overflow-y-auto overscroll-contain p-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="text-xs font-bold text-slate-700 sm:col-span-2">Nom de l’entreprise ou structure *
              <input required maxLength={120} value={facilityName} onChange={(event) => setFacilityName(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium" />
            </label>
            <label className="text-xs font-bold text-slate-700">Nom court sur facture
              <input maxLength={120} value={invoiceName} onChange={(event) => setInvoiceName(event.target.value)} placeholder="Facultatif, pour éviter les noms trop longs" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium" />
            </label>
            <label className="text-xs font-bold text-slate-700">Type d’établissement
              <select value={facilityType} onChange={(event) => setFacilityType(event.target.value as FacilityType)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold">
                {facilityTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-slate-700">Contact opérationnel
              <input maxLength={120} value={contactName} onChange={(event) => setContactName(event.target.value)} placeholder="Responsable achats / pharmacie" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium" />
            </label>
            <label className="text-xs font-bold text-slate-700">Propriétaire / directeur général
              <input maxLength={120} value={directorName} onChange={(event) => setDirectorName(event.target.value)} className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium" />
            </label>
            <label className="text-xs font-bold text-slate-700">Téléphone de l’entreprise *
              <PhoneNumberInput id="client-record-company-phone" required value={companyPhone} onChange={setCompanyPhone} placeholder="77 00 30 04" className="mt-1 text-sm" />
            </label>
            <label className="text-xs font-bold text-slate-700">Téléphone secondaire
              <PhoneNumberInput id="client-record-secondary-phone" value={secondaryPhone} onChange={setSecondaryPhone} placeholder="Numéro secondaire" className="mt-1 text-sm" />
            </label>
            <div className="sm:col-span-2">
              <GabonLocationPicker
                idPrefix="client-record"
                city={city}
                neighborhoodName={neighborhoodName}
                neighborhoodId={neighborhoodId}
                onCityChange={setCity}
                onNeighborhoodNameChange={setNeighborhoodName}
                onNeighborhoodIdChange={setNeighborhoodId}
                compact
              />
            </div>
            <label className="text-xs font-bold text-slate-700 sm:col-span-2">Adresse / rue / repère
              <input maxLength={300} value={deliveryAddress} onChange={(event) => setDeliveryAddress(event.target.value)} placeholder="Rue, avenue ou indication utile" className="mt-1 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium" />
            </label>
            <label className="text-xs font-bold text-slate-700 sm:col-span-2">Complément d’accès pour la livraison
              <textarea maxLength={250} rows={2} value={deliveryInstructions} onChange={(event) => setDeliveryInstructions(event.target.value)} placeholder="Entrée, étage, bâtiment ou consigne utile au livreur" className="mt-1 w-full resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-medium" />
            </label>
          </div>

          <div className="rounded-2xl border border-blue-100 bg-blue-50/70 p-3">
            <label className="block text-xs font-bold text-slate-700">Compte de connexion à rattacher
              <select value={linkedUserId} onChange={(event) => setLinkedUserId(event.target.value)} disabled={Boolean(record?.linkedUserId)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold disabled:bg-slate-100">
                <option value="">Aucun pour le moment</option>
                {accountOptions.map((account) => <option key={account.linkedUserId} value={account.linkedUserId}>{getFacilityDisplayName(account)} — connexion {account.loginPhone || account.phone}</option>)}
              </select>
            </label>
            <p className="mt-1.5 text-[11px] text-slate-600">Le téléphone de connexion reste distinct du numéro de l’entreprise. Le rattachement donne accès à l’historique de ce dossier.</p>
          </div>

          {canAssignCommercial && <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-3">
            <h3 className="text-xs font-extrabold text-slate-800">Attribution commerciale</h3>
            <div className="mt-2 grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-bold text-slate-700">Apporté par · origine conservée
                <select value={originType === 'staff' ? `staff:${originatedByStaffId}` : originType} onChange={(event) => {
                  const value = event.target.value;
                  if (value.startsWith('staff:')) { setOriginType('staff'); setOriginatedByStaffId(value.slice(6)); }
                  else { setOriginType(value as 'company' | 'unknown'); setOriginatedByStaffId(''); }
                }} disabled={Boolean(commercialOptionsError)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold disabled:bg-slate-100">
                  <option value="company">Gloryday Pharma · équipe/entreprise</option>
                  <option value="unknown">À préciser · dossier historique</option>
                  {commercialOptions.map((account) => <option key={`origin-${account.id}`} value={`staff:${account.id}`}>{account.name} · {account.role}</option>)}
                </select>
              </label>
              <label className="block text-xs font-bold text-slate-700">Responsable actuel
                <select value={assignedToCommercialId} onChange={(event) => setAssignedToCommercialId(event.target.value)} disabled={Boolean(commercialOptionsError)} className="mt-1 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold disabled:bg-slate-100">
                  <option value="">Équipe Gloryday · non attribué</option>
                  {commercialOptions.map((account) => <option key={`owner-${account.id}`} value={account.id}>{account.name} · {account.role}</option>)}
                </select>
              </label>
            </div>
            <p className="mt-1.5 text-[11px] text-slate-600">L’origine sert à mesurer les clients apportés. Le responsable actuel organise le suivi. Les anciennes fiches restent « à préciser » tant que leur origine n’est pas confirmée.</p>
            {commercialOptionsError && <p role="alert" className="mt-2 text-[11px] font-semibold text-rose-700">{commercialOptionsError}</p>}
          </div>}

          {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-900">{error}</p>}
          <div className="sticky bottom-0 z-10 flex flex-col-reverse justify-end gap-2 border-t border-slate-100 bg-white/95 pt-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] backdrop-blur sm:flex-row">
            <button type="button" onClick={onClose} className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700">Annuler</button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-4 py-2.5 text-sm font-bold text-white disabled:opacity-60">
              {saving && <LoaderCircle className="h-4 w-4 animate-spin" />}{saving ? 'Enregistrement…' : record || savedRecordId ? 'Enregistrer la fiche' : 'Créer la fiche client'}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
