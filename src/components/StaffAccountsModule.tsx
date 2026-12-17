import React, { FormEvent, useEffect, useState } from 'react';
import { ArrowLeft, Check, ChevronRight, Edit, Eye, EyeOff, LoaderCircle, Plus, Search, ShieldCheck, UserRoundX, Users, Activity, Clock } from 'lucide-react';
import { api, type StaffAccountSummary, type StaffRole } from '../api';
import { StaffPermission } from '../types';
import { STAFF_PERMISSION_GROUPS, getDefaultStaffPermissions, normalizeStaffPermissions } from '../permissions';

const ROLE_DETAILS: Record<StaffRole, string> = {
  'Admin simple': 'Tableau de bord, commandes et clients ; sans réglages système ni export SQL',
  Secrétaire: 'Proformas, suivi des commandes et enregistrement des quantités livrées',
  Commercial: 'Clients attribués, commandes et devis',
  'Gestionnaire Catalogue': 'Produits, tarifs dégressifs et stock',
  Logistique: 'Préparation et suivi des livraisons',
};

const LEGACY_PERMISSION_LABELS: { id: StaffPermission; label: string; desc: string }[] = [
  { id: 'catalog_view', label: 'Consulter le catalogue', desc: 'Voir les fiches produits sans pouvoir les modifier' },
  { id: 'catalog_manage', label: 'Modifier le catalogue', desc: 'Créer, modifier ou retirer un produit, gérer les packs et les remises' },
  { id: 'stock_view', label: 'Consulter les stocks', desc: 'Voir les quantités internes, les mouvements et les alertes' },
  { id: 'stock_receive', label: 'Réceptionner du stock', desc: 'Ajouter une réception fournisseur avec lot, date et justificatif' },
  { id: 'stock_adjust', label: 'Corriger le stock', desc: 'Enregistrer un inventaire ou corriger une quantité avec un motif' },
  { id: 'stock_batches_manage', label: 'Ancien droit stock (compatibilité)', desc: 'Ancien réglage conservé pour convertir les droits déjà attribués.' },
  { id: 'stock_costs_view', label: 'Voir coûts & marges', desc: 'Accéder aux prix d’achat, prix de revient et marges confidentiels' },
  { id: 'stock_export', label: 'Exporter les données de stock', desc: 'Télécharger produits, lots, mouvements et inventaires' },
  { id: 'catalog_stock', label: 'Accès global historique catalogue & stock', desc: 'Droit global conservé pour les anciens comptes ; active toutes les fonctions catalogue et stock' },
  { id: 'orders_view', label: 'Voir Commandes', desc: 'Consulter les bons de commande reçus' },
  { id: 'orders_status_manage', label: 'Ancien droit commandes (compatibilité)', desc: 'Ancien accès combiné conservé pour convertir les droits déjà attribués.' },
  { id: 'orders_manage', label: 'Valider Commandes & Paiements', desc: 'Confirmer, annuler ou pointer les paiements' },
  { id: 'quotes_manage', label: 'Gérer les Devis / Proforma', desc: 'Traiter les demandes de devis et articles stock 0' },
  { id: 'clients_manage', label: 'Cliniques & Relances', desc: 'Voir le répertoire clients et envoyer des messages' },
  { id: 'logistics_manage', label: 'Logistique & Livreurs', desc: 'Affecter les coursiers et suivre les livraisons GPS' },
  { id: 'stats_view', label: 'Statistiques & KPIs', desc: 'Accéder aux chiffres d’affaires et statistiques achats' },
  { id: 'settings_manage', label: 'Paramètres Système', desc: 'Configurer Mobile Money et seuils de remise' },
];

const PERMISSION_LABELS = STAFF_PERMISSION_GROUPS.flatMap(group => group.permissions.map(permission => ({
  id: permission.id,
  label: permission.label,
  desc: permission.description,
  group: group.title,
})));

const STAFF_ACCESS_MATRIX: { label: string; view: StaffPermission[]; act: StaffPermission[] }[] = [
  { label: 'Commandes & suivi', view: ['orders_view'], act: ['orders_create_for_client', 'orders_confirm', 'orders_cancel'] },
  { label: 'Livraisons & colisage', view: ['logistics_view'], act: ['logistics_manage'] },
  { label: 'Clients & coordonnées', view: ['clients_view'], act: ['clients_manage', 'clients_credit_manage'] },
  { label: 'Devis / proformas', view: ['quotes_view'], act: ['quotes_manage'] },
  { label: 'Factures & paiements', view: ['orders_finance_view'], act: ['orders_finance_manage', 'orders_invoice_correct', 'payments_manage'] },
  { label: 'Conversations', view: ['messages_view'], act: ['messages_send'] },
  { label: 'Catalogue & stock', view: ['catalog_view', 'stock_view'], act: ['catalog_manage', 'packs_manage', 'stock_receive', 'stock_adjust', 'stock_batches_manage', 'stock_availability_manage', 'stock_costs_view', 'stock_costs_manage', 'stock_export'] },
  { label: 'Prospection', view: [], act: [] },
  { label: 'Journal d’audit', view: ['audit_view'], act: [] },
  { label: 'Paramètres opérationnels', view: [], act: ['settings_manage'] },
];

function getDefaultPermissionsForRole(role: StaffRole): StaffPermission[] {
  return getDefaultStaffPermissions(role);
}

function formatLastSeen(iso?: string): string {
  if (!iso) return 'Jamais connecté';
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'Récemment';
  const diffMin = Math.floor((Date.now() - ms) / 60000);
  if (diffMin < 1) return 'À l’instant';
  if (diffMin < 60) return `Il y a ${diffMin} min`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Il y a ${diffHours} h`;
  return new Date(ms).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const EMPTY_FORM = {
  identifier: '',
  name: '',
  role: 'Commercial' as StaffRole,
  permissions: getDefaultPermissionsForRole('Commercial'),
};

export const StaffAccountsModule: React.FC = () => {
  const [accounts, setAccounts] = useState<StaffAccountSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordConfirmation, setShowPasswordConfirmation] = useState(false);
  const [editing, setEditing] = useState<StaffAccountSummary | null>(null);
  const [staffSearch, setStaffSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | StaffRole>('all');
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [copiedSql, setCopiedSql] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      const loadedAccounts = await api.getStaffAccounts();
      setAccounts(loadedAccounts);
      if (!editing && loadedAccounts[0]) startEditing(loadedAccounts[0]);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de charger les comptes employés.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      api.getStaffAccounts().then(setAccounts).catch(() => {});
    }, 25000);
    return () => clearInterval(timer);
  }, []);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setPassword('');
    setPasswordConfirmation('');
    setShowPassword(false);
    setShowPasswordConfirmation(false);
    setEditing(null);
  };

  const startEditing = (account: StaffAccountSummary) => {
    setEditing(account);
    setForm({
      identifier: account.identifier,
      name: account.name,
      role: account.role,
      permissions: normalizeStaffPermissions(account.permissions, account.role),
    });
    setPassword('');
    setPasswordConfirmation('');
    setShowPassword(false);
    setShowPasswordConfirmation(false);
    setError('');
    setSuccess('');
  };

  const filteredAccounts = accounts.filter(account => {
    const query = staffSearch.trim().toLocaleLowerCase('fr');
    const matchesRole = roleFilter === 'all' || account.role === roleFilter;
    const matchesQuery = !query || `${account.name} ${account.identifier} ${account.role}`.toLocaleLowerCase('fr').includes(query);
    return matchesRole && matchesQuery;
  });

  useEffect(() => {
    if (editing && !filteredAccounts.some(account => account.id === editing.id)) {
      resetForm();
      setMobileDetailOpen(false);
    }
  }, [filteredAccounts, editing]);

  const handleRoleChange = (nextRole: StaffRole) => {
    setForm(prev => ({
      ...prev,
      role: nextRole,
      permissions: getDefaultPermissionsForRole(nextRole),
    }));
  };

  const togglePermission = (perm: StaffPermission) => {
    setForm(prev => {
      const exists = prev.permissions.includes(perm);
      const next = exists
        ? prev.permissions.filter(p => p !== perm)
        : [...prev.permissions, perm];
      return { ...prev, permissions: normalizeStaffPermissions(next, prev.role) };
    });
  };

  const togglePermissionGroup = (permissions: StaffPermission[], enable: boolean) => {
    setForm(prev => {
      const next = new Set(prev.permissions);
      permissions.forEach(permission => enable ? next.add(permission) : next.delete(permission));
      return { ...prev, permissions: Array.from(next) };
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (password !== passwordConfirmation) {
      setError('Les deux mots de passe ne sont pas identiques.');
      return;
    }
    if (!editing && (password.length < 8 || password.length > 85)) {
      setError('Le mot de passe doit contenir entre 8 et 85 caractères.');
      return;
    }
    if (password && (password.length < 8 || password.length > 85)) {
      setError('Le nouveau mot de passe doit contenir entre 8 et 85 caractères.');
      return;
    }
    if (form.permissions.length === 0 && !editing) {
      setError('Sélectionnez au moins un droit d’accès pour ce collaborateur.');
      return;
    }

    setSaving(true);
    try {
      if (editing) {
        await api.updateStaffAccount(editing.id, {
          identifier: form.identifier,
          name: form.name,
          role: form.role,
          permissions: form.permissions,
          ...(password ? { password } : {}),
        });
        setSuccess('Les informations et droits d’accès du collaborateur ont été mis à jour.');
      } else {
        await api.createStaffAccount({
          identifier: form.identifier,
          name: form.name,
          role: form.role,
          permissions: form.permissions,
          password,
        });
        setSuccess('Le compte collaborateur a été créé avec ses droits personnalisés.');
      }
      resetForm();
      setMobileDetailOpen(false);
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible d’enregistrer ce compte.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (account: StaffAccountSummary) => {
    const nextActive = !account.active;
    setError('');
    setSuccess('');
    try {
      await api.updateStaffAccount(account.id, { active: nextActive });
      setSuccess(nextActive ? 'Le compte a été réactivé.' : 'Le compte a été désactivé.');
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Impossible de modifier l’état du compte.');
    }
  };

  const copySql = async () => {
    try {
      const sql = await api.getLatestMigrationSql();
      await navigator.clipboard.writeText(sql);
      setCopiedSql(true);
      setTimeout(() => setCopiedSql(false), 3000);
    } catch {
      setError('Le SQL n’a pas pu être copié. Ouvre « Sauvegardes & Déploiement » pour récupérer la mise à jour Supabase.');
    }
  };

  const migrationNeeded = /app_staff_accounts|PGRST205|42P01|schema cache|mise à jour des comptes employés/i.test(error);

  return (
    <section className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(17rem,.82fr)_minmax(0,1.18fr)] xl:gap-5">
      <div className={`${mobileDetailOpen ? 'block' : 'hidden'} order-2 rounded-3xl border border-slate-200 bg-white p-4 shadow-2xs sm:p-5 xl:col-start-2 xl:row-start-1 xl:block`}>
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <Users className="w-5 h-5" />
          </div>
          <div>
            <h2 className="flex items-center gap-2 text-lg font-black text-slate-900"><button type="button" onClick={() => setMobileDetailOpen(false)} className="inline-flex items-center gap-1 rounded-md py-1 pr-1 text-xs font-bold text-slate-600 xl:hidden"><ArrowLeft className="h-4 w-4" />Retour</button>{editing ? `Accès de ${editing.name}` : 'Ajouter un collaborateur'}</h2>
            <p className="text-sm text-slate-600 mt-1">
              {editing ? `Identifiant : ${editing.identifier} · rôle actuel : ${editing.role}` : 'Identité, identifiant professionnel, rôle de départ et droits personnalisés.'}
            </p>
          </div>
          {editing && <span className={`ml-auto shrink-0 rounded-full px-2.5 py-1 text-[9px] font-black ${editing.active ? 'bg-emerald-100 text-emerald-900' : 'bg-rose-100 text-rose-800'}`}>{editing.active ? 'Compte actif' : 'Désactivé'}</span>}
        </div>

        <button type="button" onClick={() => { resetForm(); setError(''); setSuccess(''); }} className="mt-4 inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-emerald-800 px-3.5 text-[11px] font-bold text-white hover:bg-emerald-900">
          <Plus className="h-3.5 w-3.5" />Ajouter un employé
        </button>

        {error && (
          <div role="alert" className="mt-4 rounded-2xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
            <p>{migrationNeeded ? 'La base Supabase doit recevoir la mise à jour des comptes employés avant leur création.' : error}</p>
            {migrationNeeded && (
              <button type="button" onClick={copySql} className="mt-3 rounded-xl bg-rose-800 px-3 py-2 text-xs font-bold text-white hover:bg-rose-900">
                {copiedSql ? 'SQL copié' : 'Copier le SQL de mise à jour'}
              </button>
            )}
          </div>
        )}
        {success && <div role="status" className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{success}</div>}

        <form onSubmit={handleSubmit} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="text-xs font-bold text-slate-700">
            Nom du collaborateur
            <input
              required
              maxLength={100}
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="Ex. Aline Mba"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
            />
          </label>
          <label className="text-xs font-bold text-slate-700">
            Identifiant de connexion
            <input
              required
              minLength={3}
              maxLength={64}
              pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,63}"
              value={form.identifier}
              onChange={(event) => setForm({ ...form, identifier: event.target.value.toLowerCase() })}
              placeholder="Ex. aline.commercial"
              autoComplete="username"
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
            />
          </label>
          <label className="text-xs font-bold text-slate-700 sm:col-span-2">
            Fonction principale (pré-remplit les droits par défaut)
            <select
              value={form.role}
              onChange={(event) => handleRoleChange(event.target.value as StaffRole)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
            >
              {(Object.keys(ROLE_DETAILS) as StaffRole[]).map((role) => (
                <option key={role} value={role}>{role} — {ROLE_DETAILS[role]}</option>
              ))}
            </select>
            <span className="mt-1.5 block rounded-lg border border-emerald-100 bg-emerald-50/70 px-3 py-2 text-[11px] font-medium leading-relaxed text-emerald-950">{ROLE_DETAILS[form.role]}</span>
          </label>

          {/* Granular Permissions Selector */}
          <div className="sm:col-span-2 rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-center justify-between mb-2.5">
              <div>
                <span className="text-xs font-black text-slate-900 uppercase tracking-wider block">
                  Droits par espace
                </span>
                <span className="text-[11px] text-slate-500">
                  « Voir » ouvre le module ; « Agir » autorise les opérations correspondantes.
                </span>
              </div>
              <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 px-2.5 py-0.5 rounded-lg border border-emerald-200">
                {form.permissions.length} droit(s) actif(s)
              </span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full min-w-[24rem] text-left text-[10px]">
                <thead><tr className="border-b border-slate-200 bg-slate-50 text-[9px] font-black uppercase tracking-wide text-slate-500"><th className="px-3 py-2.5">Espace</th><th className="w-16 px-2 py-2.5 text-center">Voir</th><th className="w-16 px-2 py-2.5 text-center">Agir</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {STAFF_ACCESS_MATRIX.map(access => {
                    const canView = access.view.length > 0 && access.view.every(permission => form.permissions.includes(permission));
                    const canAct = access.act.length > 0 && access.act.every(permission => form.permissions.includes(permission));
                    return <tr key={access.label}>
                      <th scope="row" className="px-3 py-2.5 text-left font-bold text-slate-800">{access.label}</th>
                      <td className="px-2 py-2.5 text-center">{access.view.length ? <input type="checkbox" aria-label={`Voir : ${access.label}`} checked={canView} onChange={() => togglePermissionGroup(access.view, !canView)} className="h-4 w-4 accent-emerald-800" /> : <span className="text-slate-400" aria-label="Aucun droit disponible">—</span>}</td>
                      <td className="px-2 py-2.5 text-center">{access.act.length ? <input type="checkbox" aria-label={`Agir : ${access.label}`} checked={canAct} onChange={() => togglePermissionGroup(access.act, !canAct)} className="h-4 w-4 accent-emerald-800" /> : <span className="text-slate-400" aria-label="Aucun droit disponible">—</span>}</td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
            <details className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
              <summary className="cursor-pointer text-[10px] font-bold text-emerald-900">Ajuster les droits détaillés</summary>
              <div className="mt-3 space-y-3">
              {STAFF_PERMISSION_GROUPS.map((group) => {
                const groupPermissions = group.permissions.map(permission => permission.id);
                const enabledCount = groupPermissions.filter(permission => form.permissions.includes(permission)).length;
                const allEnabled = enabledCount === groupPermissions.length;
                return (
                  <section key={group.id} className="rounded-xl border border-slate-200 bg-white p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-black text-slate-800">
                        {group.title} <span className="ml-1 font-semibold text-slate-400">{enabledCount}/{groupPermissions.length}</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() => togglePermissionGroup(groupPermissions, !allEnabled)}
                        className="rounded-lg px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-50"
                      >
                        {allEnabled ? 'Tout retirer' : 'Tout activer'}
                      </button>
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {group.permissions.map((item) => {
                        const checked = form.permissions.includes(item.id);
                        return (
                          <label
                            key={item.id}
                            className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 text-xs transition-all ${
                              checked
                                ? 'border-emerald-400 bg-emerald-50/50 shadow-2xs'
                                : 'border-slate-200 bg-white opacity-80 hover:opacity-100'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => togglePermission(item.id)}
                              className="mt-0.5 rounded text-emerald-700 focus:ring-emerald-500"
                            />
                            <div className="min-w-0">
                              <span className="block font-bold text-slate-900">{item.label}</span>
                              <span className="block text-[11px] leading-snug text-slate-500">{item.description}</span>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
              </div>
            </details>
          </div>

          <label className="text-xs font-bold text-slate-700">
            {editing ? 'Nouveau mot de passe (facultatif)' : 'Mot de passe'}
            <span className="relative mt-1.5 block">
              <input
                required={!editing}
                minLength={8}
                maxLength={85}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                placeholder={editing ? 'Laisser vide pour ne pas le changer' : '8 à 85 caractères'}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 pr-11 text-sm font-medium outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              />
              <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'} aria-pressed={showPassword} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500">
                {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </span>
          </label>
          <label className="text-xs font-bold text-slate-700">
            Confirmer le mot de passe
            <span className="relative mt-1.5 block">
              <input
                required={!editing || Boolean(password)}
                minLength={8}
                maxLength={85}
                type={showPasswordConfirmation ? 'text' : 'password'}
                value={passwordConfirmation}
                onChange={(event) => setPasswordConfirmation(event.target.value)}
                autoComplete="new-password"
                placeholder={editing ? 'À remplir avec un nouveau mot de passe' : 'Saisir le même mot de passe'}
                className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 pr-11 text-sm font-medium outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              />
              <button type="button" onClick={() => setShowPasswordConfirmation((visible) => !visible)} aria-label={showPasswordConfirmation ? 'Masquer la confirmation du mot de passe' : 'Afficher la confirmation du mot de passe'} aria-pressed={showPasswordConfirmation} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500">
                {showPasswordConfirmation ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
              </button>
            </span>
          </label>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button disabled={saving} type="submit" className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-60 cursor-pointer">
              {saving ? <LoaderCircle className="h-4 w-4 animate-spin" /> : editing ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {saving ? 'Enregistrement…' : editing ? 'Enregistrer les changements' : 'Créer le compte collaborateur'}
            </button>
            {editing && <button type="button" onClick={resetForm} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">Annuler</button>}
          </div>
        </form>
      </div>

      {/* Staff List with Online Status & Activity Statistics */}
      <div className={`${mobileDetailOpen ? 'hidden' : 'block'} order-1 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xs xl:col-start-1 xl:row-start-1 xl:block`}>
        <div className="flex items-center justify-between border-b border-slate-100 p-4 sm:px-5">
          <div>
            <h3 className="font-black text-slate-900">Collaborateurs</h3>
            <p className="mt-0.5 text-xs text-slate-500">{filteredAccounts.length} affiché(s) sur {accounts.length} · aucun identifiant secret n’est montré.</p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button type="button" onClick={() => { resetForm(); setMobileDetailOpen(true); setError(''); setSuccess(''); }} className="inline-flex items-center gap-1 rounded-xl bg-emerald-800 px-3 py-2 text-[10px] font-bold text-white hover:bg-emerald-900"><Plus className="h-3.5 w-3.5" /><span className="hidden sm:inline">Nouveau compte</span><span className="sm:hidden">Nouveau</span></button>
            <button type="button" onClick={() => void refresh()} className="rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer">Actualiser</button>
          </div>
        </div>

        <div className="space-y-3 border-b border-slate-100 p-3">
          <label className="relative block">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={staffSearch} onChange={event => setStaffSearch(event.target.value)} placeholder="Rechercher un collaborateur…" className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-xs outline-none focus:border-emerald-600 focus:bg-white" />
          </label>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filtrer par rôle">
            <button type="button" aria-pressed={roleFilter === 'all'} onClick={() => setRoleFilter('all')} className={`min-h-8 rounded-full px-2.5 text-[9px] font-bold ${roleFilter === 'all' ? 'bg-emerald-100 text-emerald-950' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>Tous · {accounts.length}</button>
            {(Object.keys(ROLE_DETAILS) as StaffRole[]).map(role => <button key={role} type="button" aria-pressed={roleFilter === role} onClick={() => setRoleFilter(role)} className={`min-h-8 rounded-full px-2.5 text-[9px] font-bold ${roleFilter === role ? 'bg-emerald-100 text-emerald-950' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}`}>{role} · {accounts.filter(account => account.role === role).length}</button>)}
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-sm text-slate-500">
            <LoaderCircle className="h-4 w-4 animate-spin" />Chargement des collaborateurs…
          </div>
        ) : accounts.length === 0 ? (
          <div className="p-10 text-center">
            <ShieldCheck className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-3 text-sm font-bold text-slate-700">Aucun compte employé pour le moment</p>
            <p className="mt-1 text-xs text-slate-500">Utilisez « Nouveau » pour créer le premier accès.</p>
          </div>
        ) : filteredAccounts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Aucun collaborateur ne correspond à cette recherche ou à ce rôle.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredAccounts.map((account) => {
              const perms = account.permissions && account.permissions.length > 0
                ? account.permissions
                : getDefaultPermissionsForRole(account.role);
              return (
                <div key={account.id} className={`p-3 sm:px-4 flex flex-col gap-2 transition-colors ${editing?.id === account.id ? 'bg-emerald-50/80' : 'hover:bg-slate-50/60'}`}>
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-slate-900 text-sm">{account.name}</span>

                        {/* Online / Offline Badge */}
                        <span className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-0.5 text-[10px] font-extrabold border ${
                          account.isOnline
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                          <span className={`h-2 w-2 rounded-full ${account.isOnline ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
                          {account.isOnline ? 'En ligne' : 'Hors ligne'}
                        </span>

                        <span className={`rounded-lg px-2 py-0.5 text-[10px] font-black uppercase ${
                          account.active ? 'bg-blue-50 text-blue-800' : 'bg-rose-50 text-rose-700'
                        }`}>
                          {account.active ? account.role : 'Compte Désactivé'}
                        </span>

                        {account.source === 'environment' && (
                          <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-600">
                            Réglages serveur
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
                        <span>Identifiant : <strong className="text-slate-700">{account.identifier}</strong></span>
                        <span className="flex items-center gap-1 text-[11px] text-slate-400">
                          <Clock className="w-3 h-3" />
                          Dernière activité : {formatLastSeen(account.lastSeenAt || account.lastLoginAt)}
                        </span>
                      </div>

                      {/* Granular Permission Badges */}
                      <div className="hidden flex-wrap gap-1 pt-1">
                        {perms.map((pId) => {
                          const found = PERMISSION_LABELS.find(item => item.id === pId) || LEGACY_PERMISSION_LABELS.find(item => item.id === pId);
                          return (
                            <span
                              key={pId}
                              className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/80 text-[10px] font-bold"
                            >
                              ✓ {found ? found.label : pId}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    {/* Action buttons */}
                    {account.source === 'managed' ? (
                      <div className="flex shrink-0 gap-2 self-start">
                        <button
                          type="button"
                          onClick={() => { startEditing(account); setMobileDetailOpen(true); }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                        >
                          <ChevronRight className="h-4 w-4" />Ouvrir la fiche
                        </button>
                        <button
                          type="button"
                          onClick={() => void toggleActive(account)}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold cursor-pointer ${
                            account.active ? 'bg-rose-50 text-rose-700 hover:bg-rose-100' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          }`}
                        >
                          {account.active ? <UserRoundX className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                          {account.active ? 'Désactiver' : 'Réactiver'}
                        </button>
                      </div>
                    ) : (
                      <p className="shrink-0 text-xs text-slate-400">Compte système</p>
                    )}
                  </div>

                  {/* Collaborator Activity Statistics Bar */}
                  <div className="hidden grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div className="rounded-xl bg-slate-50 px-3 py-2 border border-slate-200/60 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500 flex items-center gap-1">
                        <Activity className="w-3 h-3 text-blue-600" />
                        Commandes suivies
                      </span>
                      <strong className="font-black text-slate-900 tabular-nums">
                        {account.stats?.ordersProcessed ?? 0}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2 border border-slate-200/60 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500">Devis traités</span>
                      <strong className="font-black text-slate-900 tabular-nums">
                        {account.stats?.quotesManaged ?? 0}
                      </strong>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2 border border-slate-200/60 flex items-center justify-between">
                      <span className="text-[11px] text-slate-500">Livraisons effectuées</span>
                      <strong className="font-black text-emerald-700 tabular-nums">
                        {account.stats?.deliveriesHandled ?? 0}
                      </strong>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
};
