import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, CalendarClock, Camera, Check, ChevronRight, Clock3, MapPin, MessageCircle, Phone, Plus, RefreshCw, Search, Send, Trash2, Users, X } from 'lucide-react';
import type { ProspectActivity, ProspectContactChannel, ProspectSource, ProspectStage, SalesProspect, User } from '../types';
import { api } from '../api';
import { GABON_LOCALITIES, getGabonLocality, getNeighborhoodLocality } from '../data/gabonLocations';
import { ALL_LIBREVILLE_NEIGHBORHOODS } from '../data/librevilleZones';
import { PhoneNumberInput } from './PhoneNumberInput';
import { getFacilityDisplayName, getFacilitySearchText } from '../utils/facilityDisplay';

const STAGE_LABELS: Record<ProspectStage, string> = {
  a_contacter: 'À contacter',
  contacte: 'Contacté',
  a_relancer: 'À relancer',
  interesse: 'Intéressé',
  client: 'Fiche client créée',
  non_interesse: 'Sans suite',
};

const CHANNEL_LABELS: Record<ProspectContactChannel, string> = {
  telephone: 'Téléphone',
  visite: 'Visite',
  whatsapp: 'WhatsApp',
  email: 'E-mail',
  autre: 'Autre',
};

const FACILITY_TYPE_SUGGESTIONS = ['CHU', 'Clinique', 'Clinique médicale', 'Polyclinique', 'Hôpital', 'Centre médical', 'Centre de santé', 'PMI', 'Pharmacie', 'Laboratoire', 'Cabinet médical'];
const CONTACT_ROLE_SUGGESTIONS = ['Directeur général', 'Directeur / responsable', 'Médecin responsable', 'Pharmacien titulaire', 'Responsable des achats', 'Responsable administratif', 'Secrétaire'];
const NEXT_ACTION_SUGGESTIONS = ['Appeler le responsable', 'Envoyer le catalogue', 'Envoyer une proforma', 'Planifier une visite', 'Confirmer les besoins en produits', 'Relancer après la décision interne'];
const OTHER_CHOICE = '__autre__';
const cleanSuggestedValue = (value: string) => value === OTHER_CHOICE ? '' : value.trim();
const SOURCE_LABELS: Record<ProspectSource, string> = {
  a_preciser: 'À préciser',
  visite_terrain: 'Visite terrain',
  appel_entrant: 'Appel entrant',
  recommandation: 'Recommandation',
  reseaux: 'Réseaux sociaux',
  autre: 'Autre',
};

const STAGE_STYLES: Record<ProspectStage, string> = {
  a_contacter: 'bg-slate-100 text-slate-700',
  contacte: 'bg-blue-50 text-blue-800',
  a_relancer: 'bg-amber-100 text-amber-900',
  interesse: 'bg-emerald-100 text-emerald-900',
  client: 'bg-blue-700 text-white',
  non_interesse: 'bg-slate-100 text-slate-500',
};

function gabonToday(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Libreville', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function formatDate(value?: string): string {
  if (!value) return 'Non planifiée';
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' });
}

function ActivityLine({ activity, canDelete, onDelete }: { activity: ProspectActivity; canDelete: boolean; onDelete: () => void }) {
  const when = new Date(activity.contactedAt);
  return (
    <li className="relative border-l border-slate-200 pb-4 pl-4 last:border-l-transparent last:pb-0">
      <span className="absolute -left-[5px] top-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-blue-700 ring-1 ring-blue-200" />
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <strong className="text-xs text-slate-900">{activity.outcome}</strong>
        <span className="inline-flex items-center gap-2"><time className="text-[10px] text-slate-500" dateTime={activity.contactedAt}>
          {Number.isNaN(when.getTime()) ? activity.contactedAt : when.toLocaleString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
        </time>{canDelete && <button type="button" onClick={onDelete} title="Supprimer ce compte rendu" aria-label="Supprimer ce compte rendu" className="rounded-md p-1 text-rose-700 hover:bg-rose-50"><Trash2 className="h-3.5 w-3.5" /></button>}</span>
      </div>
      <p className="mt-1 text-[11px] text-slate-600">{CHANNEL_LABELS[activity.channel]}{activity.contactPerson ? ` · ${activity.contactPerson}` : ''} · {activity.createdByName}</p>
      {activity.note && <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{activity.note}</p>}
      {activity.nextAction && <p className="mt-1 text-[10px] font-semibold text-slate-700">À faire ensuite : {activity.nextAction}</p>}
      {activity.nextContactAt && <p className="mt-1 inline-flex items-center gap-1 text-[10px] font-bold text-amber-800"><CalendarClock className="h-3 w-3" /> Relance prévue le {formatDate(activity.nextContactAt)}</p>}
      {activity.coordinates && <a className="mt-1 block w-fit text-[10px] font-semibold text-blue-700 underline" href={`https://www.openstreetmap.org/?mlat=${activity.coordinates.lat}&mlon=${activity.coordinates.lng}#map=17/${activity.coordinates.lat}/${activity.coordinates.lng}`} target="_blank" rel="noreferrer">Voir le lieu sur OpenStreetMap</a>}
      {activity.sitePhotoUrl && <a href={activity.sitePhotoUrl} target="_blank" rel="noreferrer" className="mt-2 block w-fit"><img src={activity.sitePhotoUrl} alt="Photo du lieu prospecté" className="h-24 w-32 rounded-lg border border-slate-200 object-cover" loading="lazy" /></a>}
    </li>
  );
}

function SuggestedTextField({
  label,
  value,
  options,
  onChange,
  help,
  customPlaceholder,
  disabled = false,
  required = false,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  help?: string;
  customPlaceholder: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const isCustom = value === OTHER_CHOICE || Boolean(value && !options.includes(value));
  const selectValue = options.includes(value) ? value : value ? OTHER_CHOICE : '';
  return (
    <label className="block text-xs font-bold text-slate-700">
      {label}
      <select required={required} disabled={disabled} value={selectValue} onChange={event => onChange(event.target.value)} className="mt-1 block min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm disabled:bg-slate-100 disabled:text-slate-400">
        <option value="">Choisir…</option>
        {options.map(option => <option key={option} value={option}>{option}</option>)}
        <option value={OTHER_CHOICE}>Autre — saisir une valeur</option>
      </select>
      {isCustom && <input required={required} maxLength={240} value={value === OTHER_CHOICE ? '' : value} onChange={event => onChange(event.target.value)} className="mt-2 block w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder={customPlaceholder} />}
      {help && <span className="mt-1 block text-[10px] font-normal leading-relaxed text-slate-500">{help}</span>}
    </label>
  );
}

interface ProspectingModuleProps {
  currentUser: User;
  initialSelectedProspectId?: string;
  onInitialProspectConsumed?: () => void;
  onCreateQuote?: (prospect: SalesProspect) => void;
}

const prospectWhatsAppUrl = (phone: string, facilityName: string) => {
  const digits = phone.replace(/\D/g, '');
  const internationalNumber = digits.startsWith('0') ? `241${digits.slice(1)}` : digits;
  const message = `Bonjour, je vous contacte de Gloryday Pharma au sujet de ${facilityName}.`;
  return `https://wa.me/${internationalNumber}?text=${encodeURIComponent(message)}`;
};

const PROSPECT_STEPS = [
  { id: 'a_contacter', label: 'À contacter' },
  { id: 'contacte', label: 'Échange réalisé' },
  { id: 'interesse', label: 'Besoin confirmé' },
  { id: 'client', label: 'Client' },
] as const;

export const ProspectingModule: React.FC<ProspectingModuleProps> = ({ currentUser, initialSelectedProspectId, onInitialProspectConsumed, onCreateQuote }) => {
  const [prospects, setProspects] = useState<SalesProspect[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<'all' | ProspectStage>('all');
  const [ownerFilter, setOwnerFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [prospectsLoaded, setProspectsLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [showConversionConfirm, setShowConversionConfirm] = useState(false);
  const [conversionConfirmed, setConversionConfirmed] = useState(false);
  const [successMessage, setSuccessMessage] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState('');
  const [coordinates, setCoordinates] = useState<SalesProspect['activities'][number]['coordinates']>();
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const [draft, setDraft] = useState({
    facilityName: '', facilityType: '', contactName: '', contactRole: '', phone: '', secondaryPhone: '',
    city: '', neighborhood: '', address: '', source: 'a_preciser' as ProspectSource,
    interest: 'faible' as SalesProspect['interest'], nextContactAt: '', nextAction: '', notes: '',
  });
  const [activityDraft, setActivityDraft] = useState({
    channel: 'visite' as ProspectContactChannel, contactPerson: '', outcome: '', note: '', nextContactAt: '', nextAction: '',
  });
  const activityFormRef = useRef<HTMLFormElement | null>(null);
  const activityOutcomeRef = useRef<HTMLInputElement | null>(null);
  const handledInitialProspectId = useRef<string | null>(null);

  const refresh = async (keepId = selectedId) => {
    setLoading(true);
    setError('');
    try {
      const rows = await api.getProspects();
      setProspects(rows);
      setProspectsLoaded(true);
      setSelectedId(keepId && rows.some(row => row.id === keepId) ? keepId : rows[0]?.id || null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Le carnet de prospection ne peut pas être chargé.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(null); }, []);

  useEffect(() => {
    if (!initialSelectedProspectId || loading || !prospectsLoaded || handledInitialProspectId.current === initialSelectedProspectId) return;
    const matchingProspect = prospects.find(prospect => prospect.id === initialSelectedProspectId);
    if (matchingProspect) {
      handledInitialProspectId.current = initialSelectedProspectId;
      setSelectedId(matchingProspect.id);
      setMobileDetailOpen(true);
      onInitialProspectConsumed?.();
    } else if (!error) {
      handledInitialProspectId.current = initialSelectedProspectId;
      setError('La fiche de prospection liée à ce rappel est introuvable ou n’est plus accessible.');
      onInitialProspectConsumed?.();
    }
  }, [initialSelectedProspectId, loading, prospectsLoaded, prospects, error, onInitialProspectConsumed]);

  useEffect(() => {
    if (!showActivity || !selectedId) return;
    const frame = window.requestAnimationFrame(() => {
      activityFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      activityOutcomeRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [showActivity, selectedId]);

  const visibleProspects = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('fr');
    return prospects.filter(prospect => {
      if (stageFilter !== 'all' && prospect.stage !== stageFilter) return false;
      if (ownerFilter !== 'all' && prospect.ownerId !== ownerFilter) return false;
      if (!query) return true;
      return [getFacilitySearchText(prospect), prospect.contactName, prospect.phone, prospect.city, prospect.neighborhood]
        .some(value => value?.toLocaleLowerCase('fr').includes(query));
    }).sort((left, right) => {
      const leftDue = left.nextContactAt || '9999-12-31';
      const rightDue = right.nextContactAt || '9999-12-31';
      return leftDue.localeCompare(rightDue) || right.updatedAt.localeCompare(left.updatedAt);
    });
  }, [prospects, search, stageFilter, ownerFilter]);
  const selected = prospects.find(prospect => prospect.id === selectedId) || null;
  const today = gabonToday();
  const canConvertProspects = ['Super-Admin', 'Admin simple', 'Commercial'].includes(currentUser.role) || Boolean(currentUser.permissions?.includes('clients_manage'));
  const canCreateProspectQuote = ['Super-Admin', 'Admin simple', 'Commercial'].includes(currentUser.role) || Boolean(currentUser.permissions?.includes('quotes_manage'));
  const canDeleteProspects = currentUser.role === 'Super-Admin';
  const neighborhoodSuggestions = useMemo(() => {
    const fromLocality = getGabonLocality(draft.city)?.neighborhoods || [];
    const fromLibreville = ALL_LIBREVILLE_NEIGHBORHOODS
      .filter((neighborhood) => getNeighborhoodLocality(neighborhood.id) === draft.city)
      .map((neighborhood) => neighborhood.name);
    return [...new Set([...fromLocality, ...fromLibreville])].sort((a, b) => a.localeCompare(b, 'fr'));
  }, [draft.city]);
  const dueCount = prospects.filter(prospect => prospect.nextContactAt && prospect.nextContactAt <= today && prospect.stage !== 'client' && prospect.stage !== 'non_interesse').length;
  const activeCount = prospects.filter(prospect => prospect.stage !== 'client' && prospect.stage !== 'non_interesse').length;
  const convertedCount = prospects.filter(prospect => prospect.stage === 'client' && Boolean(prospect.clientRecordId)).length;
  const contactsLast30Days = prospects.reduce((sum, prospect) => sum + prospect.activities.filter(activity => {
    const date = new Date(activity.contactedAt).getTime();
    return Number.isFinite(date) && date >= Date.now() - 30 * 24 * 60 * 60 * 1000;
  }).length, 0);
  const prospectOwners = [...new Map(prospects.map(prospect => [prospect.ownerId, prospect.ownerName])).entries()]
    .sort((left, right) => left[1].localeCompare(right[1], 'fr'));

  const updateField = (field: keyof typeof draft, value: string) => setDraft(previous => ({ ...previous, [field]: value }));

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    if (draft.nextContactAt && !cleanSuggestedValue(draft.nextAction)) {
      setError('Précisez ce qu’il faudra faire à la date de relance.');
      return;
    }
    setSaving(true); setError('');
    try {
      const created = await api.createProspect({
        ...draft,
        stage: 'a_contacter',
        interest: draft.interest,
        nextContactAt: draft.nextContactAt || undefined,
        nextAction: draft.nextContactAt ? cleanSuggestedValue(draft.nextAction) : undefined,
        source: draft.source,
        facilityType: cleanSuggestedValue(draft.facilityType) || undefined,
        contactRole: cleanSuggestedValue(draft.contactRole) || undefined,
        secondaryPhone: draft.secondaryPhone || undefined,
        city: cleanSuggestedValue(draft.city) || undefined,
        neighborhood: cleanSuggestedValue(draft.neighborhood) || undefined,
        address: draft.address || undefined,
        notes: draft.notes || undefined,
      });
      setShowCreate(false);
      setDraft({ facilityName: '', facilityType: '', contactName: '', contactRole: '', phone: '', secondaryPhone: '', city: '', neighborhood: '', address: '', source: 'a_preciser', interest: 'faible', nextContactAt: '', nextAction: '', notes: '' });
      setSuccessMessage('Structure ajoutée au carnet partagé. Elle n’a pas été contactée automatiquement.');
      await refresh(created.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La fiche n’a pas pu être créée.');
    } finally { setSaving(false); }
  };

  const updateProspect = async (data: Parameters<typeof api.updateProspect>[1]) => {
    if (!selected) return;
    setSaving(true); setError('');
    try {
      const updated = await api.updateProspect(selected.id, data);
      setProspects(previous => previous.map(item => item.id === updated.id ? { ...item, ...updated } : item));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La fiche n’a pas pu être mise à jour.');
    } finally { setSaving(false); }
  };

  const deleteActivity = async (activity: ProspectActivity) => {
    if (!selected || !canDeleteProspects || saving) return;
    const when = formatDate(activity.contactedAt.slice(0, 10));
    if (!window.confirm(`Supprimer le compte rendu « ${activity.outcome} » du ${when} ? La date de prochaine relance sera recalculée à partir des autres échanges.`)) return;
    setSaving(true); setError(''); setSuccessMessage('');
    try {
      await api.deleteProspectActivity(selected.id, activity.id);
      setSuccessMessage('Compte rendu supprimé. La prochaine relance a été recalculée.');
      await refresh(selected.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Le compte rendu n’a pas pu être supprimé.');
    } finally { setSaving(false); }
  };

  const deleteSelectedProspect = async () => {
    if (!selected || !canDeleteProspects || saving) return;
    if (!window.confirm(`Supprimer « ${getFacilityDisplayName(selected)} » ainsi que ses ${selected.activities.length} compte(s) rendu(s) ? Cette action est réservée au Super Admin et ne pourra pas être annulée.`)) return;
    setSaving(true); setError(''); setSuccessMessage('');
    try {
      await api.deleteProspect(selected.id);
      setSelectedId(null);
      setMobileDetailOpen(false);
      setSuccessMessage('La fiche de prospection a été supprimée.');
      await refresh(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La fiche n’a pas pu être supprimée. Les dossiers liés à une proforma ou à un client sont conservés.');
    } finally { setSaving(false); }
  };

  const captureLocation = () => {
    setLocationMessage('');
    if (!navigator.geolocation) { setLocationMessage('La géolocalisation n’est pas disponible sur cet appareil.'); return; }
    setLocationBusy(true);
    navigator.geolocation.getCurrentPosition(
      position => {
        setCoordinates({ lat: position.coords.latitude, lng: position.coords.longitude, accuracy: position.coords.accuracy, source: 'prospecting' });
        setLocationMessage('Position ajoutée au compte rendu.');
        setLocationBusy(false);
      },
      () => { setLocationMessage('Position non obtenue. Vérifiez l’autorisation de localisation puis réessayez.'); setLocationBusy(false); },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  };

  const selectSitePhoto = (file: File | undefined) => {
    setPhotoError('');
    if (!file) {
      setPhoto(null);
      return;
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhoto(null);
      setPhotoError('Choisissez une photo JPG, PNG ou WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setPhoto(null);
      setPhotoError('La photo doit peser au maximum 5 Mo.');
      return;
    }
    setPhoto(file);
  };

  const recordActivity = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected || saving) return;
    if (activityDraft.nextContactAt && !cleanSuggestedValue(activityDraft.nextAction)) {
      setError('Précisez l’action à effectuer avant de planifier la relance.');
      return;
    }
    setSaving(true); setError('');
    try {
      const photoPath = photo ? await api.uploadProspectPhoto(photo, selected.id) : undefined;
      await api.addProspectActivity(selected.id, {
        ...activityDraft,
        nextContactAt: activityDraft.nextContactAt || undefined,
        nextAction: activityDraft.nextContactAt ? cleanSuggestedValue(activityDraft.nextAction) : undefined,
        contactPerson: activityDraft.contactPerson || undefined,
        note: activityDraft.note || undefined,
        sitePhotoPath: photoPath,
        coordinates,
      });
      setShowActivity(false);
      setPhoto(null); setPhotoError(''); setCoordinates(undefined); setLocationMessage('');
      setActivityDraft({ channel: 'visite', contactPerson: '', outcome: '', note: '', nextContactAt: '', nextAction: '' });
      setSuccessMessage('Compte rendu ajouté à l’historique de cette structure.');
      await refresh(selected.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Le compte rendu n’a pas pu être enregistré.');
    } finally { setSaving(false); }
  };

  const convertSelected = async () => {
    if (!selected || saving || !conversionConfirmed) return;
    setSaving(true); setError(''); setSuccessMessage('');
    try {
      await api.convertProspectToClient(selected.id);
      setShowConversionConfirm(false);
      setConversionConfirmed(false);
      setSuccessMessage('Fiche créée dans Clients & structures. Aucun identifiant de connexion n’a été créé ni envoyé.');
      await refresh(selected.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'La conversion en fiche client a échoué.');
    } finally { setSaving(false); }
  };

  return (
    <div className="dashboard-tab-enter space-y-4 pb-20">
      <header className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-5">
        <div className="min-w-0">
          <p className="admin-workspace-eyebrow">RELATION CLIENT · ÉQUIPE</p>
          <h1 className="mt-1 text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl">Prospection et relances</h1>
      <p className="mt-1 text-sm text-slate-600">Carnet interne partagé : consignez les échanges réellement effectués et l’action à reprendre. Aucun message n’est envoyé automatiquement à la structure.</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="rounded-xl bg-slate-50 px-3 py-2 text-center"><strong className="block text-base text-slate-900">{activeCount}</strong><span className="text-[10px] text-slate-500">en suivi</span></div>
          <div className={`rounded-xl px-3 py-2 text-center ${dueCount ? 'bg-amber-100 text-amber-950' : 'bg-slate-50 text-slate-700'}`}><strong className="block text-base">{dueCount}</strong><span className="text-[10px]">à relancer</span></div>
          <div className="rounded-xl bg-emerald-50 px-3 py-2 text-center"><strong className="block text-base text-emerald-900">{convertedCount}</strong><span className="text-[10px] text-emerald-800">devenues clientes</span></div>
          <div className="rounded-xl bg-blue-50 px-3 py-2 text-center"><strong className="block text-base text-blue-900">{contactsLast30Days}</strong><span className="text-[10px] text-blue-800">échanges · 30 j</span></div>
          <button type="button" onClick={() => setShowCreate(value => !value)} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-700 px-3.5 text-xs font-extrabold text-white hover:bg-blue-800"><Plus className="h-4 w-4" />Nouvel établissement</button>
        </div>
      </header>

      {error && <div role="alert" className="flex items-start justify-between gap-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs font-semibold text-rose-800"><span>{error}</span><button type="button" onClick={() => setError('')} aria-label="Fermer" className="rounded p-0.5 hover:bg-rose-100"><X className="h-4 w-4" /></button></div>}
      {successMessage && <div role="status" className="flex items-start justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs font-semibold text-emerald-900"><span>{successMessage}</span><button type="button" onClick={() => setSuccessMessage('')} aria-label="Fermer" className="rounded p-0.5 hover:bg-emerald-100"><X className="h-4 w-4" /></button></div>}

      {showCreate && <form onSubmit={create} className="space-y-4 rounded-2xl border border-blue-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex items-start justify-between gap-3"><div><h2 className="text-base font-extrabold text-slate-900">Ajouter une structure à prospecter</h2><p className="mt-0.5 text-xs text-slate-500">Cette fiche est partagée avec l’équipe; elle ne crée pas encore un compte client.</p></div><button type="button" onClick={() => setShowCreate(false)} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Fermer"><X className="h-4 w-4" /></button></div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-xs font-bold text-slate-700">Nom de la structure *<input required maxLength={180} value={draft.facilityName} onChange={event => updateField('facilityName', event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="Clinique, pharmacie, laboratoire…" /></label>
          <SuggestedTextField label="Type d’établissement" value={draft.facilityType} options={FACILITY_TYPE_SUGGESTIONS} onChange={value => updateField('facilityType', value)} customPlaceholder="Saisissez le type de structure" help="Choisissez CHU, clinique, pharmacie, centre de santé, PMI… ou précisez un autre type." />
          <label className="text-xs font-bold text-slate-700">Niveau d’intérêt observé<select value={draft.interest} onChange={event => updateField('interest', event.target.value)} className="mt-1 block min-h-10 w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm"><option value="faible">À découvrir · pas encore qualifié</option><option value="moyen">À suivre · intérêt exprimé</option><option value="fort">Intérêt marqué · besoin concret</option></select><span className="mt-1 block text-[10px] font-normal leading-relaxed text-slate-500">C’est une estimation commerciale, pas une interaction. Avant le premier échange, laissez « À découvrir ».</span></label>
          <label className="text-xs font-bold text-slate-700">Origine de la piste<select value={draft.source} onChange={event => updateField('source', event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm">{Object.entries(SOURCE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><span className="mt-1 block text-[10px] font-normal text-slate-500">Permet de savoir comment l’équipe a découvert la structure.</span></label>
          <label className="text-xs font-bold text-slate-700">Nom du contact *<input required maxLength={120} value={draft.contactName} onChange={event => updateField('contactName', event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="Responsable rencontré" /></label>
          <SuggestedTextField label="Fonction du contact" value={draft.contactRole} options={CONTACT_ROLE_SUGGESTIONS} onChange={value => updateField('contactRole', value)} customPlaceholder="Précisez la fonction" help="Exemples : direction, médecin, pharmacien, achats ou secrétariat." />
          <label className="text-xs font-bold text-slate-700">Téléphone principal *<PhoneNumberInput id="prospect-main-phone" required value={draft.phone} onChange={value => updateField('phone', value)} placeholder="77 00 30 04" className="mt-1 text-sm" /></label>
          <label className="text-xs font-bold text-slate-700">Deuxième numéro (facultatif)<PhoneNumberInput id="prospect-secondary-phone" value={draft.secondaryPhone} onChange={value => updateField('secondaryPhone', value)} placeholder="Autre contact" className="mt-1 text-sm" /></label>
          <SuggestedTextField label="Ville" value={draft.city} options={GABON_LOCALITIES.map(locality => locality.name)} onChange={value => { updateField('city', value); updateField('neighborhood', ''); }} customPlaceholder="Saisissez la ville ou la commune" help="Choisissez une ville du Gabon ou utilisez « Autre » si elle n’apparaît pas." />
          <SuggestedTextField label="Quartier" value={draft.neighborhood} options={neighborhoodSuggestions} onChange={value => updateField('neighborhood', value)} customPlaceholder="Saisissez le quartier" disabled={!draft.city || draft.city === OTHER_CHOICE} help={draft.city && draft.city !== OTHER_CHOICE ? 'Choisissez un quartier proposé ou indiquez-en un autre.' : 'Choisissez d’abord la ville.'} />
          <label className="text-xs font-bold text-slate-700 sm:col-span-2 lg:col-span-3">Adresse et repère d’accès<input maxLength={240} value={draft.address} onChange={event => updateField('address', event.target.value)} className="mt-1 block w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="Rue, carrefour, bâtiment voisin ou indication pour retrouver le lieu" /></label>
          <SuggestedTextField label="Prochaine action (facultatif)" value={draft.nextAction} options={NEXT_ACTION_SUGGESTIONS} onChange={value => updateField('nextAction', value)} customPlaceholder="Écrivez l’action à réaliser" required={Boolean(draft.nextContactAt)} help="Choisissez une action proposée ou sélectionnez « Autre » pour écrire la vôtre." />
          <label className="text-xs font-bold text-slate-700">Date de l’action ou de la relance<input type="date" min={today} value={draft.nextContactAt} onChange={event => updateField('nextContactAt', event.target.value)} className="mt-1 block min-h-10 w-full rounded-xl border border-slate-300 px-3 py-2.5 text-sm" /><span className="mt-1 block text-[10px] font-normal leading-relaxed text-slate-500">À cette date, une notification sera envoyée au responsable de la fiche.</span></label>
          <label className="text-xs font-bold text-slate-700 sm:col-span-2 lg:col-span-3">Note de repérage (facultative)<textarea maxLength={2000} rows={2} value={draft.notes} onChange={event => updateField('notes', event.target.value)} className="mt-1 block w-full resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-sm" placeholder="Besoin évoqué, produits recherchés, décisionnaire à joindre, objection, conditions d’accès…" /><span className="mt-1 block text-[10px] font-normal text-slate-500">Cette note donne le contexte. Après un appel ou une visite, ajoutez un compte rendu dans l’historique.</span></label>
        </div>
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><button type="button" onClick={() => setShowCreate(false)} className="min-h-10 rounded-xl border border-slate-300 px-4 text-xs font-bold text-slate-700">Fermer</button><button type="submit" disabled={saving} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white disabled:opacity-60">{saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{saving ? 'Enregistrement…' : 'Enregistrer la structure'}</button></div>
      </form>}

      <div className="grid gap-4 xl:grid-cols-[minmax(300px,0.85fr)_minmax(0,1.5fr)]">
        <section className={`${mobileDetailOpen ? 'hidden' : 'block'} min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm xl:block`}>
          <div className="space-y-3 border-b border-slate-100 p-3.5 sm:p-4">
            <div className="flex items-center justify-between gap-2"><h2 className="text-sm font-extrabold text-slate-900">Carnet partagé <span className="font-semibold text-slate-500">({visibleProspects.length})</span></h2><button type="button" onClick={() => void refresh()} aria-label="Actualiser" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /></button></div>
            <div className="relative"><Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" /><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Rechercher par nom ou type de structure, contact…" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs focus:border-blue-400 focus:bg-white focus:outline-none" /></div>
            <label className="block text-[10px] font-bold text-slate-600">Responsable<select value={ownerFilter} onChange={event => setOwnerFilter(event.target.value)} className="ml-2 min-h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-[10px] font-semibold"><option value="all">Toute l’équipe</option>{prospectOwners.map(([ownerId, ownerName]) => <option key={ownerId} value={ownerId}>{ownerName}</option>)}</select></label>
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">{([{ id: 'all', label: 'Toutes' }, ...Object.entries(STAGE_LABELS).map(([id, label]) => ({ id, label }))] as { id: 'all' | ProspectStage; label: string }[]).map(item => <button key={item.id} type="button" onClick={() => setStageFilter(item.id)} className={`shrink-0 rounded-full px-2.5 py-1.5 text-[10px] font-bold ${stageFilter === item.id ? 'bg-blue-700 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{item.label}</button>)}</div>
          </div>
          {loading && prospects.length === 0 ? <div className="p-8 text-center text-xs text-slate-500">Chargement du carnet…</div> : visibleProspects.length === 0 ? <div className="p-8 text-center"><Users className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-sm font-bold text-slate-800">Aucune structure dans cette sélection</p><p className="mt-1 text-xs text-slate-500">Ajoutez une première pharmacie, clinique ou laboratoire.</p></div> : <ul className="divide-y divide-slate-100">{visibleProspects.map(prospect => {
            const due = Boolean(prospect.nextContactAt && prospect.nextContactAt <= today && prospect.stage !== 'client' && prospect.stage !== 'non_interesse');
            return <li key={prospect.id}><button type="button" onClick={() => { setSelectedId(prospect.id); setMobileDetailOpen(true); }} className={`w-full px-3.5 py-3 text-left transition hover:bg-slate-50 sm:px-4 ${selectedId === prospect.id ? 'bg-blue-50/70' : ''}`}>
              <span className="flex min-w-0 items-start justify-between gap-2"><span className="min-w-0"><strong className="block truncate text-sm text-slate-900">{getFacilityDisplayName(prospect)}</strong><span className="mt-0.5 block truncate text-[11px] text-slate-600">{prospect.contactName}{prospect.contactRole ? ` · ${prospect.contactRole}` : ''}</span></span><ChevronRight className="mt-1 h-4 w-4 shrink-0 text-slate-400" /></span>
              <span className="mt-2 flex flex-wrap items-center gap-1.5"><span className={`rounded-full px-2 py-1 text-[10px] font-bold ${STAGE_STYLES[prospect.stage]}`}>{STAGE_LABELS[prospect.stage]}</span>{due && <span className="rounded-full bg-rose-100 px-2 py-1 text-[10px] font-bold text-rose-800">Relance à faire</span>}<span className="text-[10px] text-slate-500">{[prospect.neighborhood, prospect.city].filter(Boolean).join(', ') || prospect.phone}</span></span>
              <span className="mt-1.5 flex min-w-0 items-center gap-1 text-[10px] text-slate-500"><Clock3 className="h-3 w-3 shrink-0" /><span className="min-w-0 truncate">{prospect.nextContactAt ? `${prospect.nextAction || 'Action à préciser'} · ${formatDate(prospect.nextContactAt)}` : 'Aucune action planifiée'}</span><span className="ml-auto shrink-0">{prospect.ownerName}</span></span>
            </button></li>;
          })}</ul>}
        </section>

        <section className={`${mobileDetailOpen ? 'block' : 'hidden'} min-w-0 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5 xl:block`}>
          {!selected ? <div className="flex min-h-64 flex-col items-center justify-center text-center"><Activity className="h-10 w-10 text-slate-300" /><h2 className="mt-3 text-base font-bold text-slate-800">Le suivi d’un établissement apparaît ici</h2><p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500">Sélectionnez une fiche pour consulter les contacts, les comptes rendus et les prochaines relances.</p></div> : <>
            <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex min-w-0 items-start gap-2">
                <button type="button" onClick={() => setMobileDetailOpen(false)} className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 xl:hidden"><ChevronRight className="h-4 w-4 rotate-180" />Prospects</button>
                <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><h2 className="break-words text-lg font-extrabold text-slate-950">{getFacilityDisplayName(selected)}</h2><span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${STAGE_STYLES[selected.stage]}`}>{STAGE_LABELS[selected.stage]}</span></div><p className="mt-1 text-xs text-slate-500">Fiche créée par {selected.ownerName}</p></div>
              </div>
              <div className="grid w-full grid-cols-2 gap-2 sm:w-auto sm:flex sm:flex-wrap sm:justify-end">
                <a href={`tel:${selected.phone}`} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 text-xs font-extrabold text-blue-900 hover:bg-blue-100"><Phone className="h-4 w-4" />Appeler</a>
                <a href={prospectWhatsAppUrl(selected.phone, selected.facilityName)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-xs font-extrabold text-emerald-900 hover:bg-emerald-100"><MessageCircle className="h-4 w-4" />WhatsApp</a>
                {canCreateProspectQuote && onCreateQuote && selected.stage !== 'client' && <button type="button" disabled={selected.stage === 'non_interesse'} title={selected.stage === 'non_interesse' ? 'Réactivez la prospection avant de préparer une proforma.' : undefined} onClick={() => onCreateQuote(selected)} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 text-xs font-extrabold text-amber-950 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-50"><Plus className="h-4 w-4" />Créer une proforma</button>}
                <button type="button" onClick={() => setShowActivity(value => !value)} aria-expanded={showActivity} aria-controls="prospect-activity-form" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-blue-700 px-3 text-xs font-extrabold text-white hover:bg-blue-800"><Plus className="h-4 w-4" />Noter un échange</button>
                {canDeleteProspects && selected.stage !== 'client' && !selected.clientRecordId && <button type="button" disabled={saving} onClick={() => void deleteSelectedProspect()} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white px-3 text-xs font-extrabold text-rose-800 hover:bg-rose-50 disabled:opacity-50"><Trash2 className="h-4 w-4" />Supprimer la piste</button>}
              </div>
            </div>

            <section className="mt-4 rounded-xl border border-blue-100 bg-blue-50/50 p-3.5 sm:p-4" aria-label="Avancement de la prospection">
              <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-[10px] font-extrabold uppercase tracking-wider text-blue-800">Avancement du dossier</p><p className="mt-1 text-xs text-slate-600">Chaque étape s’appuie sur un échange ou un accord enregistré.</p></div><span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-extrabold text-slate-700">{selected.activities.length} échange{selected.activities.length === 1 ? '' : 's'} noté{selected.activities.length === 1 ? '' : 's'}</span></div>
              {selected.stage === 'non_interesse' ? <p className="mt-3 rounded-lg bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700">Dossier classé sans suite.</p> : <>
                <ol className="mt-4 grid grid-cols-4 gap-1.5 sm:gap-2">
                  {PROSPECT_STEPS.map((step, index) => {
                    const currentIndex = selected.stage === 'client' ? 3 : selected.stage === 'interesse' ? 2 : selected.stage === 'contacte' || selected.stage === 'a_relancer' ? 1 : 0;
                    const done = index <= currentIndex;
                    return <li key={step.id} className="min-w-0 text-center">
                      <span className={`mx-auto grid h-7 w-7 place-items-center rounded-full text-[10px] font-black ${done ? 'bg-blue-700 text-white' : 'bg-white text-slate-500 ring-1 ring-slate-200'}`}>{index < currentIndex ? <Check className="h-3.5 w-3.5" /> : index + 1}</span>
                      <span className={`mt-1.5 block text-[9px] font-bold leading-tight sm:text-[10px] ${done ? 'text-blue-900' : 'text-slate-500'}`}>{step.label}</span>
                    </li>;
                  })}
                </ol>
                {selected.nextContactAt ? <div className={`mt-3 flex items-start gap-2 rounded-lg px-3 py-2 ${selected.nextContactAt <= today ? 'bg-rose-100 text-rose-950' : 'bg-white text-slate-800'}`}><CalendarClock className="mt-0.5 h-4 w-4 shrink-0" /><p className="text-xs"><strong>{selected.nextContactAt <= today ? 'Relance à faire' : 'Prochaine relance'} · {formatDate(selected.nextContactAt)}</strong><span className="mt-0.5 block">{selected.nextAction || 'Action à préciser'}</span></p></div> : <p className="mt-3 rounded-lg bg-white px-3 py-2 text-xs text-slate-600">Aucune relance planifiée. Notez un échange pour enregistrer la prochaine action et sa date.</p>}
              </>}
            </section>

            <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(190px,0.7fr)]">
              <div className="space-y-3">
                <div className="rounded-xl border border-slate-200 p-3.5">
                  <h3 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Contact et adresse</h3>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="min-w-0 rounded-lg bg-slate-50 p-3"><span className="block text-[10px] font-semibold text-slate-500">Contact responsable</span><strong className="mt-0.5 block break-words text-sm text-slate-900">{selected.contactName}</strong>{selected.contactRole && <span className="mt-0.5 block text-xs text-slate-600">{selected.contactRole}</span>}</div>
                    {[{ label: 'Téléphone principal', phone: selected.phone }, ...(selected.secondaryPhone ? [{ label: 'Deuxième numéro', phone: selected.secondaryPhone }] : [])].map(item => <div key={`${item.label}-${item.phone}`} className="min-w-0 rounded-lg border border-slate-200 p-3"><span className="block text-[10px] font-semibold text-slate-500">{item.label}</span><strong className="mt-0.5 block break-all text-sm tabular-nums text-slate-950">{item.phone}</strong><div className="mt-2 grid grid-cols-2 gap-2"><a href={`tel:${item.phone}`} aria-label={`Appeler ${item.phone}`} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-blue-700 px-2 text-[11px] font-extrabold text-white hover:bg-blue-800"><Phone className="h-3.5 w-3.5" />Appeler</a><a href={prospectWhatsAppUrl(item.phone, selected.facilityName)} target="_blank" rel="noreferrer" aria-label={`Écrire sur WhatsApp à ${item.phone}`} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-2 text-[11px] font-extrabold text-white hover:bg-emerald-800"><MessageCircle className="h-3.5 w-3.5" />WhatsApp</a></div></div>)}
                    <div className="sm:col-span-2"><span className="block text-[10px] text-slate-500">Lieu</span><strong className="text-xs text-slate-900">{[selected.address, selected.neighborhood, selected.city].filter(Boolean).join(', ') || 'Adresse à compléter'}</strong></div>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Suivi commercial</h3>
                    {selected.stage === 'client'
                      ? <span className="rounded-full bg-emerald-100 px-2.5 py-1.5 text-[10px] font-bold text-emerald-900">{selected.clientRecordId ? 'Client rattaché à l’annuaire' : 'Ancien statut à vérifier'}</span>
                      : <label className="text-[10px] font-bold text-slate-600">Étape<select value={selected.stage} disabled={saving} onChange={event => void updateProspect({ stage: event.target.value as ProspectStage })} className="ml-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-bold"><option value="a_contacter">À contacter</option><option value="contacte" disabled>Contacté · compte rendu</option><option value="a_relancer" disabled>Relance planifiée · action datée</option><option value="interesse" disabled={!selected.activities.length}>Besoin confirmé après échange</option><option value="non_interesse">Sans suite</option></select><span className="mt-1 block text-[9px] font-normal text-slate-500">Contacté et relance sont mis à jour par l’historique.</span></label>}
                  </div>
                  {selected.stage === 'client' && selected.clientRecordId && <p className="mt-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[10px] leading-relaxed text-emerald-950">Fiche créée le {formatDate(selected.convertedAt)}{selected.convertedByName ? ` par ${selected.convertedByName}` : ''}. La structure figure dans « Clients & structures »; aucun accès de connexion ni message ne lui est envoyé automatiquement.</p>}
                  {selected.stage === 'client' && !selected.clientRecordId && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] leading-relaxed text-amber-950">Ce dossier porte un ancien statut « client », sans fiche liée. Utilisez la conversion pour rattacher ou créer la fiche dans « Clients & structures ».</p>}
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div><span className="block text-[10px] text-slate-500">Dernier échange réellement consigné</span><strong className="text-xs text-slate-900">{selected.lastContactAt ? formatDate(selected.lastContactAt) : 'Aucun échange enregistré'}</strong></div>
                    <div><span className="block text-[10px] text-slate-500">Origine de la piste</span><strong className="text-xs text-slate-900">{SOURCE_LABELS[selected.source || 'a_preciser']}</strong></div>
                    <label className="text-[10px] font-bold text-slate-600">Niveau d’intérêt<select disabled={saving} value={selected.interest} onChange={event => void updateProspect({ interest: event.target.value as SalesProspect['interest'] })} className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"><option value="faible">À découvrir</option><option value="moyen">À suivre</option><option value="fort">Intérêt marqué</option></select></label>
                    <div><span className="block text-[10px] text-slate-500">Responsable du dossier</span><strong className="text-xs text-slate-900">{selected.ownerName}</strong></div>
                  </div>
                  {selected.nextContactAt && <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2"><p className="text-[10px] font-bold text-amber-950">Prochaine action · {formatDate(selected.nextContactAt)}</p><p className="mt-0.5 text-xs text-amber-950">{selected.nextAction || 'Action à préciser dans le prochain compte rendu.'}</p><p className="mt-1 text-[10px] text-amber-800">Une notification est envoyée au responsable à la date prévue.</p></div>}
                  {selected.notes && <p className="mt-3 whitespace-pre-wrap border-t border-slate-100 pt-2.5 text-xs leading-relaxed text-slate-700"><span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-slate-500">Observation initiale</span>{selected.notes}</p>}
                </div>
              </div>
              <div className="rounded-xl bg-slate-50 p-3.5">
                <h3 className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">Récapitulatif</h3>
                <div className="mt-3 space-y-3 text-xs">
                  <div className="flex items-center justify-between gap-2"><span className="text-slate-600">Intérêt</span><strong className="capitalize text-slate-900">{selected.interest}</strong></div>
                  <div className="flex items-center justify-between gap-2"><span className="text-slate-600">Échanges consignés</span><strong className="text-slate-900">{selected.activities.length}</strong></div>
                  <div><span className="block text-slate-600">Prochaine action</span><strong className="mt-0.5 block text-slate-900">{selected.nextAction || 'Aucune action planifiée'}</strong>{selected.nextContactAt && <span className="mt-0.5 block text-[10px] text-slate-500">{formatDate(selected.nextContactAt)}</span>}</div>
                </div>
                {selected.stage !== 'client' || !selected.clientRecordId ? <div className="mt-4 border-t border-slate-200 pt-3">
                  {canConvertProspects
                    ? <button type="button" disabled={saving || !(selected.stage === 'interesse' || selected.stage === 'client')} onClick={() => { setConversionConfirmed(false); setShowConversionConfirm(true); }} className="inline-flex min-h-10 w-full items-center justify-center gap-2 rounded-lg bg-blue-700 px-3 text-[11px] font-extrabold text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"><Check className="h-3.5 w-3.5" />{selected.stage === 'client' ? 'Rattacher la fiche client' : 'Passer en client'}</button>
                    : <p className="text-[10px] leading-relaxed text-slate-600">La création d’une fiche client est réservée aux personnes ayant la permission « gérer les clients ».</p>}
                  <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">Disponible après confirmation du besoin. Le responsable doit aussi confirmer l’accord commercial dans l’étape suivante.</p>
                </div> : <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-[10px] font-semibold text-emerald-900">Fiche client liée · {selected.clientRecordId}</p>}
                <p className="mt-2 text-[10px] leading-relaxed text-slate-500">Les liens ouvrent l’application Téléphone ou WhatsApp avec le numéro choisi. Le message reste à vérifier et à envoyer par le commercial.</p>
              </div>
            </div>

            {showActivity && <form ref={activityFormRef} id="prospect-activity-form" onSubmit={recordActivity} className="mt-4 scroll-mt-24 space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3.5 sm:p-4">
              <div className="flex items-center justify-between gap-2"><div><h3 className="text-sm font-extrabold text-slate-900">Compte rendu de contact</h3><p className="mt-0.5 text-[10px] text-slate-500">Notez ce qui a été dit et quand reprendre contact.</p></div><button type="button" onClick={() => setShowActivity(false)} className="rounded-lg p-1.5 text-slate-500 hover:bg-white" aria-label="Fermer"><X className="h-4 w-4" /></button></div>
              <div className="grid gap-3 sm:grid-cols-2"><label className="text-xs font-bold text-slate-700">Canal<select value={activityDraft.channel} onChange={event => setActivityDraft(previous => ({ ...previous, channel: event.target.value as ProspectContactChannel }))} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm">{Object.entries(CHANNEL_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="text-xs font-bold text-slate-700">Personne rencontrée<input maxLength={120} value={activityDraft.contactPerson} onChange={event => setActivityDraft(previous => ({ ...previous, contactPerson: event.target.value }))} placeholder={selected.contactName} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label><label className="text-xs font-bold text-slate-700 sm:col-span-2">Résultat *<input ref={activityOutcomeRef} required maxLength={180} value={activityDraft.outcome} onChange={event => setActivityDraft(previous => ({ ...previous, outcome: event.target.value }))} placeholder="Demande de catalogue, rendez-vous fixé, absent…" className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label><label className="text-xs font-bold text-slate-700 sm:col-span-2">Compte rendu<textarea maxLength={2000} rows={3} value={activityDraft.note} onChange={event => setActivityDraft(previous => ({ ...previous, note: event.target.value }))} placeholder="Produits recherchés, besoin, objection, engagement…" className="mt-1 block w-full resize-y rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label><label className="text-xs font-bold text-slate-700">Relancer le<input type="date" min={today} value={activityDraft.nextContactAt} onChange={event => setActivityDraft(previous => ({ ...previous, nextContactAt: event.target.value }))} className="mt-1 block min-h-11 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label><div className="flex flex-wrap items-end gap-2"><label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 hover:bg-slate-50"><Camera className="h-4 w-4" />{photo ? photo.name : 'Ajouter une photo'}<input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="sr-only" onChange={event => { selectSitePhoto(event.target.files?.[0]); event.currentTarget.value = ''; }} /></label>{coordinates && <span className="text-xs text-slate-600">GPS prêt</span>}<button type="button" disabled={locationBusy} onClick={captureLocation} className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 text-xs font-bold text-slate-700 disabled:opacity-50"><MapPin className="h-4 w-4" />{locationBusy ? 'Localisation…' : coordinates ? 'Reprendre le GPS' : 'Ajouter le GPS'}</button></div></div>
              {activityDraft.nextContactAt && <SuggestedTextField label="Action à effectuer à cette date *" value={activityDraft.nextAction} options={NEXT_ACTION_SUGGESTIONS} onChange={value => setActivityDraft(previous => ({ ...previous, nextAction: value }))} customPlaceholder="Écrivez l’action à réaliser" required help="Une notification sera envoyée au responsable à la date prévue." />}
              {photoError && <p role="alert" className="text-[10px] font-semibold text-rose-700">{photoError}</p>}
              {locationMessage && <p role="status" className="text-[10px] text-slate-600">{locationMessage}</p>}
              {photo && <div className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 text-[10px] text-slate-700"><span className="truncate">{photo.name} · {(photo.size / 1024 / 1024).toFixed(1)} Mo</span><button type="button" onClick={() => { setPhoto(null); setPhotoError(''); }} className="font-bold text-rose-700">Retirer</button></div>}
              <div className="flex justify-end"><button type="submit" disabled={saving} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-extrabold text-white disabled:opacity-60">{saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}{saving ? 'Enregistrement…' : 'Enregistrer le compte rendu'}</button></div>
            </form>}

            <div className="mt-5 border-t border-slate-100 pt-4"><div className="mb-3 flex items-center gap-2"><Activity className="h-4 w-4 text-blue-700" /><h3 className="text-sm font-extrabold text-slate-900">Historique des échanges</h3></div>{selected.activities.length === 0 ? <div className="rounded-xl bg-slate-50 px-3 py-4 text-center text-xs text-slate-500">Aucun échange consigné. Après un appel ou une visite, ajoutez un compte rendu pour que l’équipe sache quoi faire ensuite.</div> : <ol className="space-y-0.5">{[...selected.activities].reverse().map(activity => <ActivityLine key={activity.id} activity={activity} canDelete={canDeleteProspects} onDelete={() => void deleteActivity(activity)} />)}</ol>}{canDeleteProspects && <p className="mt-2 text-[10px] text-slate-400">La suppression définitive est réservée au Super Admin. Une piste liée à un client ou à une proforma reste conservée pour l’historique.</p>}</div>
            <p className="mt-4 text-[10px] text-slate-400">Connecté comme {currentUser.contactName || currentUser.facilityName || currentUser.role}</p>
          </>}
        </section>
      </div>
      {showConversionConfirm && selected && <div className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/55 p-3 sm:p-6" role="presentation">
        <section role="dialog" aria-modal="true" aria-labelledby="prospect-convert-title" className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl">
          <h2 id="prospect-convert-title" className="text-lg font-extrabold text-slate-950">Confirmer le passage en client ?</h2>
          <p className="mt-1 text-sm text-slate-600">Cette action rattache la structure au répertoire Clients. Elle est séparée de la création d’une proforma.</p>
          <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-slate-50 p-3 text-xs">
            <div><dt className="text-slate-500">Structure</dt><dd className="mt-0.5 font-bold text-slate-900">{getFacilityDisplayName(selected)}</dd></div>
            <div><dt className="text-slate-500">Contact</dt><dd className="mt-0.5 font-bold text-slate-900">{selected.contactName}</dd></div>
            <div><dt className="text-slate-500">Téléphone</dt><dd className="mt-0.5 font-bold text-slate-900">{selected.phone}</dd></div>
            <div><dt className="text-slate-500">Lieu</dt><dd className="mt-0.5 font-bold text-slate-900">{[selected.neighborhood, selected.city].filter(Boolean).join(', ') || 'À compléter'}</dd></div>
          </dl>
          <div className="mt-3 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2.5 text-xs leading-relaxed text-blue-950">La fiche sera créée dans « Clients & structures » et reliée à cet historique de prospection. Aucun compte de connexion, invitation ou message à l’établissement ne sera créé.</div>
          <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200 p-3 text-xs leading-relaxed text-slate-800"><input type="checkbox" checked={conversionConfirmed} onChange={event => setConversionConfirmed(event.target.checked)} className="mt-0.5 h-4 w-4 accent-blue-700" /><span>Je confirme que la structure a accepté la relation commerciale ou a validé une première commande/proforma. Un simple contact ou intérêt ne suffit pas.</span></label>
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" onClick={() => { setShowConversionConfirm(false); setConversionConfirmed(false); }} className="min-h-10 rounded-xl border border-slate-300 px-4 text-xs font-bold text-slate-700">Vérifier encore</button>
            <button type="button" onClick={() => void convertSelected()} disabled={saving || !conversionConfirmed} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-bold text-white disabled:opacity-60">{saving ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}{saving ? 'Conversion…' : 'Passer en client et lier la fiche'}</button>
          </div>
        </section>
      </div>}
    </div>
  );
};
