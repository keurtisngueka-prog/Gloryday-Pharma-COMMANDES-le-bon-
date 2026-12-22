import React, { useEffect, useRef, useState } from 'react';
import { 
  Building2,
  Layers, 
  Sparkles, 
  ShoppingBag, 
  FileText, 
  ShieldCheck, 
  Package, 
  Users, 
  Image as ImageIcon, 
  Truck, 
  LogOut, 
  X, 
  ChevronRight,
  PhoneCall,
  MessageCircle,
  Smartphone,
  CheckCircle2,
  PlusCircle,
  UserCheck,
  Briefcase,
  Database,
  Bell,
  MapPin,
  Moon,
  Sun,
  UserRound,
  Zap,
  Volume2,
  VolumeX
} from 'lucide-react';
import { User, AppRole } from '../types';

interface AppSidebarProps {
  isOpen: boolean;
  onClose: () => void;
  activeTab: string;
  setActiveTab: (tab: any) => void;
  currentUser: User | null;
  cartCount: number;
  onLogout: () => void;
  onOpenAuth: () => void;
  onOpenCreateProduct?: () => void;
  onLogoClick?: () => void;
  onSwitchRole?: (role: AppRole) => void;
  onOpenDraftsModal?: () => void;
  onOpenClientProfile?: (section?: 'overview' | 'facility' | 'contacts' | 'address' | 'security') => void;
  onOpenClientDestination?: (view: 'messages' | 'orders' | 'payments' | 'invoices') => void;
  onOpenNotifications?: () => void;
  onOpenHelpCenter?: () => void;
  onToggleTheme?: () => void;
  onToggleSounds?: () => void;
  isDarkTheme?: boolean;
  areSoundsEnabled?: boolean;
  draftsCount?: number;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  isOpen,
  onClose,
  activeTab,
  setActiveTab,
  currentUser,
  cartCount,
  onLogout,
  onOpenAuth,
  onOpenCreateProduct,
  onLogoClick,
  onOpenClientProfile,
  onOpenClientDestination,
  onOpenNotifications,
  onOpenHelpCenter,
  onToggleTheme,
  onToggleSounds,
  isDarkTheme = false,
  areSoundsEnabled = true
}) => {
  const role: AppRole = currentUser?.role || 'client';
  const drawerContentRef = useRef<HTMLDivElement>(null);
  const hasPermission = (permission: string) => role === 'Super-Admin' || Boolean(currentUser?.permissions?.includes(permission as any));

  useEffect(() => {
    if (isOpen) drawerContentRef.current?.scrollTo({ top: 0 });
  }, [isOpen]);

  const handleNav = (tab: string) => {
    setActiveTab(tab);
    onClose();
    window.requestAnimationFrame(() => {
      document.scrollingElement?.scrollTo({ top: 0, behavior: 'smooth' });
    });
  };

  return (
    <>
      {/* Backdrop */}
      {isOpen && (
        <div 
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs transition-opacity"
        />
      )}

      {/* Lateral Drawer Container */}
      <aside
        data-workspace-role={role !== 'client' ? 'staff' : undefined}
        className={`admin-workspace-drawer fixed top-0 bottom-0 left-0 z-50 w-80 max-w-[85vw] bg-white text-slate-900 flex flex-col justify-between transition-transform duration-300 ease-in-out border-r border-slate-200 shadow-2xl ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div ref={drawerContentRef} className="overflow-y-auto flex-1">
          {/* 1. Header with Brand & Close Button */}
          {role === 'client' && currentUser ? (
            <div className="p-4 px-5 border-b border-slate-100 flex items-center justify-between bg-white">
              <h2 className="text-base font-extrabold text-slate-900">Mon compte</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer Mon compte"
                className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
          <div className="p-4 px-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
            <div 
              onClick={() => {
                if (onLogoClick) {
                  onLogoClick();
                } else {
                  handleNav('catalog');
                }
                onClose();
              }}
              className="flex items-center gap-2.5 cursor-pointer select-none group"
              title="GLORYDAY Pharma · Clic pour réinitialiser le panier à 0 et revenir à l'accueil"
            >
              <img
                src="/gloryday-emblem-transparent.png"
                alt="Emblème Gloryday"
                className="w-10 h-8 rounded-md object-contain shrink-0 group-hover:scale-105 transition-transform"
              />
              <div>
                <span className="font-extrabold text-base tracking-tight text-[#000000] block leading-none">
                  GLORYDAY
                </span>
                <span className="text-[10px] text-[#0d44e8] font-bold uppercase tracking-wider">
                  Pharma Gabon
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center transition-colors cursor-pointer"
              title="Fermer le menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          )}

          {/* 2. User & Facility Profile */}
          <div className="p-4 border-b border-slate-100">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center gap-3">
              <div className={`w-10 h-10 ${role === 'client' ? 'rounded-full' : 'rounded-xl'} bg-emerald-50 text-emerald-800 flex items-center justify-center font-black text-base shrink-0 overflow-hidden border border-emerald-100`}>
                {currentUser?.avatarUrl ? (
                  <img src={currentUser.avatarUrl} alt={currentUser.facilityName} className="w-full h-full object-cover" />
                ) : currentUser ? currentUser.facilityName.charAt(0).toUpperCase() : 'V'}
              </div>
              <div className="min-w-0 flex-1">
                <span className="font-bold text-xs text-slate-900 block truncate">
                  {currentUser ? (role === 'client' ? currentUser.contactName || currentUser.facilityName : currentUser.facilityName) : 'Mode Visiteur'}
                </span>
                <span className="text-[11px] text-[#6a6a6b] block truncate">
                  {currentUser ? (role === 'client' ? currentUser.facilityName : currentUser.contactName || currentUser.facilityType || 'Client') : 'Consultation libre'}
                </span>
              </div>
              {role !== 'client' && <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 text-[10px] font-bold text-slate-700 uppercase">{role}</span>}
            </div>
          </div>

          {/* Client destinations each open a dedicated page or panel. */}
          {role === 'client' && (
            <div className="p-4 space-y-1">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 block mb-1">Mes informations</span>
              {currentUser ? (
                <>
                  <button
                    type="button"
                    onClick={() => { onClose(); onOpenClientProfile?.('facility'); }}
                    className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5"><Building2 className="w-4 h-4 text-emerald-800" />Établissement</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button type="button" onClick={() => { onClose(); onOpenClientProfile?.('contacts'); }} className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2.5"><UserRound className="w-4 h-4 text-emerald-800" />Coordonnées</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button
                    type="button"
                    onClick={() => { onClose(); onOpenClientProfile?.('address'); }}
                    className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5"><MapPin className="w-4 h-4 text-emerald-800" />Adresses de livraison</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 block pt-4 pb-1">Mes achats</span>
                  <button type="button" onClick={() => { onClose(); onOpenClientDestination?.('orders'); }} className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2.5"><ShoppingBag className="w-4 h-4 text-emerald-800" />Commandes et suivi</span><ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button type="button" onClick={() => { onClose(); onOpenClientDestination?.('invoices'); }} className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2.5"><FileText className="w-4 h-4 text-emerald-800" />Factures et avoirs</span><ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button type="button" onClick={() => { onClose(); onOpenClientDestination?.('payments'); }} className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2.5"><Smartphone className="w-4 h-4 text-emerald-800" />Paiements</span><ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button type="button" onClick={() => { onClose(); onOpenClientDestination?.('messages'); }} className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2.5"><MessageCircle className="w-4 h-4 text-emerald-800" />Messages</span><ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 block pt-4 pb-1">Préférences</span>
                  <button
                    type="button"
                    onClick={() => { onClose(); onOpenNotifications?.(); }}
                    className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5"><Bell className="w-4 h-4 text-amber-600" />Notifications</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button type="button" onClick={onToggleSounds} aria-pressed={areSoundsEnabled} className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2.5">{areSoundsEnabled ? <Volume2 className="w-4 h-4 text-emerald-800" /> : <VolumeX className="w-4 h-4 text-slate-400" />}Sons de confirmation</span>
                    <span className={`relative h-5 w-9 rounded-full transition-colors ${areSoundsEnabled ? 'bg-emerald-800' : 'bg-slate-300'}`} aria-hidden="true"><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${areSoundsEnabled ? 'translate-x-4' : 'translate-x-0.5'}`} /></span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    aria-pressed={isDarkTheme}
                    className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">{isDarkTheme ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4 text-emerald-800" />}{isDarkTheme ? 'Apparence claire' : 'Apparence sombre'}</span>
                    <span className={`relative h-5 w-9 rounded-full transition-colors ${isDarkTheme ? 'bg-emerald-800' : 'bg-slate-300'}`} aria-hidden="true"><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${isDarkTheme ? 'translate-x-4' : 'translate-x-0.5'}`} /></span>
                  </button>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 px-2 block pt-4 pb-1">Compte et aide</span>
                  <button type="button" onClick={() => { onClose(); onOpenClientProfile?.('security'); }} className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2.5"><ShieldCheck className="w-4 h-4 text-emerald-800" />Sécurité du compte</span><ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button type="button" onClick={() => { onClose(); onOpenHelpCenter?.(); }} className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2.5"><MessageCircle className="w-4 h-4 text-emerald-600" />Aide et contact</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => { onOpenAuth(); onClose(); }} className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2.5"><UserCheck className="w-4 h-4 text-[#0d44e8]" />Se connecter pour ouvrir Mon espace</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  <button type="button" onClick={() => { onClose(); onOpenHelpCenter?.(); }} className="w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 cursor-pointer">
                    <span className="flex items-center gap-2.5"><MessageCircle className="w-4 h-4 text-emerald-600" />Aide et contact</span>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </>
              )}
            </div>
          )}

          {/* 4. Professional Back-Office Modules (STRICTLY HIDDEN FROM CLIENTS - ONLY VISIBLE WHEN AUTHENTICATED STAFF) */}
          {currentUser && role !== 'client' && (
            <div className="p-4 pt-1 space-y-1 border-t border-emerald-100 bg-emerald-50/30">
              <div className="px-2 mb-1">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-emerald-800">
                  Espace équipe
                </span>
              </div>

              {(hasPermission('quotes_view') || hasPermission('quotes_manage') || hasPermission('clients_view') || hasPermission('clients_manage') || hasPermission('clients_credit_manage')) && (
                <>
                  {(hasPermission('quotes_view') || hasPermission('quotes_manage')) && <>
                  <button
                    type="button"
                    onClick={() => handleNav('commercial-quotes')}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'commercial-quotes' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Briefcase className="w-4 h-4 text-emerald-600" />
                      <span>Devis & Remises Commerciales</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  </>}
                  {(hasPermission('clients_view') || hasPermission('clients_manage') || hasPermission('clients_credit_manage')) && <>
                  <button
                    type="button"
                    onClick={() => handleNav('clients-list')}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'clients-list' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Users className="w-4 h-4 text-emerald-600" />
                      <span>Clients Assignés & Relances 10j</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  </>}
                </>
              )}

              {role === 'Super-Admin' && (
                <>
                  <button
                    type="button"
                    onClick={() => handleNav('admin-catalog')}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'admin-catalog' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Package className="w-4 h-4 text-emerald-600" />
                      <span>Gestion Produits & Stocks</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNav('admin-orders')}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'admin-orders' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Truck className="w-4 h-4 text-emerald-600" />
                      <span>Colisage & Expéditions (RG6)</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNav('admin')}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'admin' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>Tableau de Bord Super-Admin</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNav('admin-staff')}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'admin-staff' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Users className="w-4 h-4 text-emerald-600" />
                      <span>Comptes employés & rôles</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleNav('admin-deploy')}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'admin-deploy' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Database className="w-4 h-4 text-emerald-600" />
                      <span>Sauvegardes & Déploiement</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                </>
              )}

              {role === 'Admin simple' && (hasPermission('stats_view') || hasPermission('settings_manage') || hasPermission('finance_view') || hasPermission('expenses_manage') || hasPermission('audit_view') || hasPermission('orders_view') || hasPermission('orders_confirm') || hasPermission('orders_cancel') || hasPermission('orders_status_manage') || hasPermission('logistics_view') || hasPermission('logistics_manage')) && (
                <>
                  {(hasPermission('stats_view') || hasPermission('settings_manage') || hasPermission('finance_view') || hasPermission('expenses_manage') || hasPermission('audit_view')) && (
                  <button
                    type="button"
                    onClick={() => handleNav('admin')}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'admin' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <ShieldCheck className="w-4 h-4 text-emerald-600" />
                      <span>Tableau de bord</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  )}
              {(hasPermission('orders_view') || hasPermission('orders_create_for_client') || hasPermission('orders_confirm') || hasPermission('orders_cancel') || hasPermission('orders_status_manage') || hasPermission('logistics_view') || hasPermission('logistics_manage')) && (
                  <button
                    type="button"
                    onClick={() => handleNav('admin-orders')}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      activeTab === 'admin-orders' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <Truck className="w-4 h-4 text-emerald-600" />
                      <span>Commandes & livraisons</span>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                  </button>
                  )}
                </>
              )}

              {role !== 'Super-Admin' && (hasPermission('catalog_view') || hasPermission('catalog_manage') || hasPermission('packs_manage') || hasPermission('stock_view') || hasPermission('stock_receive') || hasPermission('stock_adjust') || hasPermission('stock_availability_manage') || hasPermission('stock_costs_view') || hasPermission('stock_costs_manage') || hasPermission('stock_export') || hasPermission('catalog_stock')) && (
                <button type="button" onClick={() => handleNav('admin-catalog')} className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold ${activeTab === 'admin-catalog' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'}`}>
                  <span className="flex items-center gap-2.5"><Package className="w-4 h-4 text-emerald-600" /><span>Catalogue & stocks</span></span><ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}

              {role !== 'Super-Admin' && (hasPermission('orders_view') || hasPermission('orders_create_for_client') || hasPermission('orders_confirm') || hasPermission('orders_cancel') || hasPermission('orders_status_manage') || hasPermission('orders_finance_view') || hasPermission('orders_finance_manage') || hasPermission('payments_manage') || hasPermission('logistics_view') || hasPermission('logistics_manage') || hasPermission('receivables_view') || hasPermission('receivables_payments_manage') || hasPermission('receivables_reminders_manage')) && (
                <button
                  type="button"
                  onClick={() => handleNav('admin-orders')}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    activeTab === 'admin-orders' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center gap-2.5">
                    <Truck className="w-4 h-4 text-emerald-600" />
                    <span>Commandes & livraisons</span>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}

              {role !== 'Super-Admin' && (hasPermission('stats_view') || hasPermission('settings_manage') || hasPermission('finance_view') || hasPermission('expenses_manage') || hasPermission('audit_view') || hasPermission('campaigns_manage')) && (
                <button type="button" onClick={() => handleNav('admin')} className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs font-semibold ${activeTab === 'admin' ? 'bg-emerald-100 text-emerald-900 font-bold' : 'text-slate-700 hover:bg-white'}`}>
                  <span className="flex items-center gap-2.5"><ShieldCheck className="w-4 h-4 text-emerald-600" /><span>Tableau de bord</span></span><ChevronRight className="w-3.5 h-3.5 text-slate-400" />
                </button>
              )}
            </div>
          )}

          {/* 5. Verified Staff Session Badge (Strictly locked to backend credentials) */}
          {currentUser && role !== 'client' && (
            <div className="p-4 pt-2 space-y-2 border-t border-slate-200 bg-slate-50/70">
              <div className="flex items-center gap-2 p-2 rounded-xl bg-white border border-slate-200 text-xs shadow-2xs">
                <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                <div className="overflow-hidden">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block tracking-wider">
                    Session Collaborateur
                  </span>
                  <span className="font-bold text-slate-900 truncate block">
                    {currentUser.contactName || currentUser.facilityName}
                  </span>
                  <span className="inline-block mt-0.5 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                    {role}
                  </span>
                </div>
              </div>

              {onOpenCreateProduct && hasPermission('catalog_manage') && (
                <button
                  type="button"
                  onClick={() => { onOpenCreateProduct(); onClose(); }}
                  className="w-full py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                >
                  <PlusCircle className="w-4 h-4" />
                  <span>+ Créer un Nouveau Produit</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* 6. Footer Support & Session Action */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 space-y-2 shrink-0">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span className="flex items-center gap-1.5 font-medium">
              <PhoneCall className="w-3.5 h-3.5 text-[#0d44e8]" />
              +241 77 003 004
            </span>
            <a
              href="https://wa.me/24177003004"
              target="_blank"
              rel="noopener noreferrer"
              className="text-[#0d44e8] font-bold hover:underline flex items-center gap-1"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp
            </a>
          </div>

          {currentUser ? (
            <>
              {role !== 'client' && <button type="button" onClick={onToggleSounds} aria-pressed={areSoundsEnabled} className="w-full flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50">
                <span className="flex items-center gap-2">{areSoundsEnabled ? <Volume2 className="h-4 w-4 text-emerald-800" /> : <VolumeX className="h-4 w-4 text-slate-400" />}Sons de confirmation</span>
                <span className={`relative h-5 w-9 rounded-full transition-colors ${areSoundsEnabled ? 'bg-emerald-800' : 'bg-slate-300'}`} aria-hidden="true"><span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${areSoundsEnabled ? 'translate-x-4' : 'translate-x-0.5'}`} /></span>
              </button>}
              <button
                type="button"
                onClick={() => { onLogout(); onClose(); }}
                className="w-full py-2.5 px-3 rounded-xl bg-white hover:bg-rose-50 border border-slate-200 text-rose-600 text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Se déconnecter de l'établissement</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => { onOpenAuth(); onClose(); }}
              className="w-full py-2.5 px-3 rounded-xl bg-[#0d44e8] hover:bg-[#0b3ac7] text-white text-xs font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer shadow-sm"
              style={{
                boxShadow: 'rgba(4, 24, 85, 0.28) 0px 2px 6px -1px, rgba(66, 174, 247, 0.48) 0px 6px 14px 0px inset'
              }}
            >
              <UserCheck className="w-4 h-4" />
              <span>Se connecter / Créer un compte</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
};
