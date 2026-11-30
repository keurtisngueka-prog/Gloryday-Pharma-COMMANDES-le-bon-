import React, { useState, useEffect, useRef } from 'react';
import { Layers, Sparkles, Zap, ShoppingBag, FileText, Menu, CircleUserRound, LayoutDashboard, MessageCircle, Package, Users, Briefcase, Receipt } from 'lucide-react';

export interface AdminMobileTabOption {
  route: string;
  label: string;
  icon: 'home' | 'orders' | 'messages' | 'products' | 'clients' | 'quotes' | 'finance';
}

interface MobileBottomNavProps {
  activeTab: string;
  setActiveTab: (tab: any) => void;
  cartCount: number;
  onOpenSidebar: () => void;
  isClientSpace?: boolean;
  isAdminSpace?: boolean;
  adminTabs?: AdminMobileTabOption[];
  onSelectClientSpace?: () => void;
  draftsCount?: number;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  setActiveTab,
  cartCount,
  onOpenSidebar,
  isClientSpace = false,
  isAdminSpace = false,
  adminTabs = [],
  onSelectClientSpace,
  draftsCount
}) => {
  const [isBumping, setIsBumping] = useState(false);
  const prevCountRef = useRef(cartCount);

  useEffect(() => {
    if (cartCount > prevCountRef.current) {
      setIsBumping(true);
      const timer = setTimeout(() => setIsBumping(false), 650);
      prevCountRef.current = cartCount;
      return () => clearTimeout(timer);
    }
    prevCountRef.current = cartCount;
  }, [cartCount]);

  if (isAdminSpace) {
    const iconByName = {
      home: LayoutDashboard,
      orders: FileText,
      messages: MessageCircle,
      products: Package,
      clients: Users,
      quotes: Briefcase,
      finance: Receipt,
    } as const;
    const visibleTabs = adminTabs.slice(0, 4);

    return (
      <nav
        aria-label="Navigation de l’équipe"
        data-admin-space="true"
        className="admin-mobile-bottom-nav md:hidden fixed bottom-0 inset-x-0 z-40 border-t border-slate-200 bg-white/95 shadow-[0_-4px_20px_rgba(22,22,24,0.06)] backdrop-blur-md"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
      >
        <div className="grid h-16 max-w-md mx-auto px-1" style={{ gridTemplateColumns: `repeat(${Math.max(visibleTabs.length, 1)}, minmax(0, 1fr))` }}>
          {visibleTabs.map(tab => {
            const Icon = iconByName[tab.icon];
            const isCurrent = activeTab === tab.route;
            return (
              <button
                key={tab.route}
                type="button"
                onClick={() => setActiveTab(tab.route)}
                aria-current={isCurrent ? 'page' : undefined}
                className={`flex min-h-[44px] h-full flex-col items-center justify-center transition-colors ${isCurrent ? 'font-bold text-[#176645]' : 'font-medium text-slate-500 hover:text-slate-900'}`}
              >
                <Icon className="h-5 w-5 stroke-[2.2]" aria-hidden="true" />
                <span className="mt-1 max-w-full truncate px-1 text-[10px] leading-none tracking-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    );
  }

  return (
    <nav 
      aria-label={isAdminSpace ? 'Navigation de l’équipe' : 'Navigation principale mobile'}
      data-admin-space={isAdminSpace ? 'true' : undefined}
      className={`md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_20px_rgba(22,22,24,0.06)] ${isAdminSpace ? 'admin-mobile-bottom-nav' : ''}`}
      style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
    >
      <div className={`grid ${isClientSpace || isAdminSpace ? 'grid-cols-4' : 'grid-cols-5'} items-center h-16 max-w-md mx-auto px-1`}>
        {/* Tab 1: Catalogue */}
        <button
          type="button"
          onClick={() => setActiveTab(isAdminSpace ? 'admin' : 'catalog')}
          aria-current={isAdminSpace ? (activeTab === 'admin' ? 'page' : undefined) : (activeTab === 'catalog' ? 'page' : undefined)}
          className={`flex flex-col items-center justify-center h-full min-h-[44px] transition-colors cursor-pointer ${
            (isAdminSpace ? activeTab === 'admin' : activeTab === 'catalog')
              ? (isClientSpace || isAdminSpace ? 'text-[#176645] font-bold' : 'text-[#0d44e8] font-bold')
              : 'text-slate-500 hover:text-slate-900 font-medium'
          }`}
        >
          <div className="relative">
            {isAdminSpace ? <LayoutDashboard className="w-5 h-5 stroke-[2.2]" /> : <Layers className="w-5 h-5 stroke-[2.2]" />}
            {(isAdminSpace ? activeTab === 'admin' : activeTab === 'catalog') && (
              <span className={`absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full ${isClientSpace || isAdminSpace ? 'bg-[#176645]' : 'bg-[#0d44e8]'}`}></span>
            )}
          </div>
          <span className="text-[10px] tracking-tight mt-1 leading-none">
            {isAdminSpace ? 'Accueil' : 'Catalogue'}
          </span>
        </button>

        {/* Tab 2: quick order for clients; packs remain reachable from the catalogue */}
        <button
          type="button"
          onClick={() => setActiveTab(isClientSpace ? 'bulk-order' : isAdminSpace ? 'admin-orders' : 'packs')}
          aria-current={isAdminSpace ? (activeTab === 'admin-orders' ? 'page' : undefined) : (activeTab === (isClientSpace ? 'bulk-order' : 'packs') ? 'page' : undefined)}
          className={`flex flex-col items-center justify-center h-full min-h-[44px] transition-colors cursor-pointer ${
            activeTab === (isClientSpace ? 'bulk-order' : isAdminSpace ? 'admin-orders' : 'packs')
              ? (isClientSpace || isAdminSpace ? 'text-[#176645] font-bold' : 'text-[#0d44e8] font-bold')
              : 'text-slate-500 hover:text-slate-900 font-medium'
          }`}
        >
          <div className="relative">
            {isClientSpace ? <Zap className="w-5 h-5 stroke-[2.2]" /> : isAdminSpace ? <FileText className="w-5 h-5 stroke-[2.2]" /> : <Sparkles className="w-5 h-5 stroke-[2.2]" />}
            {activeTab === (isClientSpace ? 'bulk-order' : isAdminSpace ? 'admin-orders' : 'packs') && (
              <span className={`absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full ${isClientSpace || isAdminSpace ? 'bg-[#176645]' : 'bg-[#0d44e8]'}`}></span>
            )}
          </div>
          <span className="text-[10px] tracking-tight mt-1 leading-none">
            {isClientSpace ? 'Saisie rapide' : isAdminSpace ? 'Commandes' : 'Packs'}
          </span>
        </button>

        {/* Tab 3: Panier */}
        {isAdminSpace ? (
          <button
            type="button"
            onClick={() => setActiveTab('admin-messages')}
            aria-current={activeTab === 'admin-messages' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center h-full min-h-[44px] transition-colors cursor-pointer ${activeTab === 'admin-messages' ? 'text-[#176645] font-bold' : 'text-slate-500 hover:text-slate-900 font-medium'}`}
          >
            <MessageCircle className="w-5 h-5 stroke-[2.2]" />
            <span className="text-[10px] tracking-tight mt-1 leading-none">Messages</span>
          </button>
        ) : <button
          type="button"
          onClick={() => setActiveTab('cart')}
          className={`flex flex-col items-center justify-center h-full min-h-[44px] transition-all duration-300 cursor-pointer relative ${
            isBumping ? 'scale-110' : ''
          } ${
            activeTab === 'cart'
              ? (isClientSpace ? 'text-[#176645] font-bold' : 'text-[#0d44e8] font-bold')
              : 'text-slate-500 hover:text-slate-900 font-medium'
          }`}
        >
          <div className="relative">
            <ShoppingBag className={`w-5 h-5 stroke-[2.2] transition-transform duration-300 ${
              isBumping ? 'scale-125 -rotate-12 text-[#0d44e8]' : ''
            }`} />
            {cartCount > 0 && (
              <span className={`absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] px-1 rounded-full text-white text-[10px] font-black flex items-center justify-center shadow-xs transition-all duration-300 ${
                isBumping 
                  ? 'bg-emerald-600 scale-125 ring-4 ring-[#0d44e8]/40 animate-pulse' 
                  : 'bg-[#0d44e8]'
              }`}>
                {cartCount > 99 ? '99+' : cartCount}
              </span>
            )}
            {activeTab === 'cart' && (
              <span className={`absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full ${isClientSpace ? 'bg-[#176645]' : 'bg-[#0d44e8]'}`}></span>
            )}
          </div>
          <span className="text-[10px] tracking-tight mt-1 leading-none">
            Panier
          </span>
        </button>}

        {isClientSpace ? (
          <button
            type="button"
            onClick={() => onSelectClientSpace ? onSelectClientSpace() : setActiveTab('dashboard')}
            aria-current={activeTab === 'dashboard' ? 'page' : undefined}
            className={`flex flex-col items-center justify-center h-full min-h-[44px] transition-colors cursor-pointer ${
              activeTab === 'dashboard'
                ? 'text-[#176645] font-bold'
                : 'text-slate-500 hover:text-slate-900 font-medium'
            }`}
          >
            <div className="relative">
              <CircleUserRound className="w-5 h-5 stroke-[2.2]" />
              {activeTab === 'dashboard' && (
                <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#176645]"></span>
              )}
            </div>
            <span className="text-[10px] tracking-tight mt-1 leading-none">Mon espace</span>
          </button>
        ) : isAdminSpace ? (
          <button
            type="button"
            onClick={onOpenSidebar}
            aria-label="Ouvrir le menu de l’équipe"
            className="flex flex-col items-center justify-center h-full min-h-[44px] text-slate-500 hover:text-slate-900 font-medium transition-colors cursor-pointer relative"
          >
            <Menu className="w-5 h-5 stroke-[2.2]" />
            <span className="text-[10px] tracking-tight mt-1 leading-none">Menu</span>
          </button>
        ) : (
          <>
            {/* Staff tab 4: Commandes */}
            <button
              type="button"
              onClick={() => setActiveTab('dashboard')}
              className={`flex flex-col items-center justify-center h-full min-h-[44px] transition-colors cursor-pointer ${
                activeTab === 'dashboard'
                  ? 'text-[#0d44e8] font-bold'
                  : 'text-slate-500 hover:text-slate-900 font-medium'
              }`}
            >
              <div className="relative">
                <FileText className="w-5 h-5 stroke-[2.2]" />
                {activeTab === 'dashboard' && (
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-[#0d44e8]"></span>
                )}
              </div>
              <span className="text-[10px] tracking-tight mt-1 leading-none">Commandes</span>
            </button>

            {/* Staff tab 5: Menu */}
            <button
              type="button"
              onClick={onOpenSidebar}
              className="flex flex-col items-center justify-center h-full min-h-[44px] text-slate-500 hover:text-slate-900 font-medium transition-colors cursor-pointer relative"
            >
              <div className="relative">
                <Menu className="w-5 h-5 stroke-[2.2]" />
                {draftsCount !== undefined && draftsCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-white" title={`${draftsCount} brouillon(s) hors-ligne`}></span>
                )}
              </div>
              <span className="text-[10px] tracking-tight mt-1 leading-none">Menu</span>
            </button>
          </>
        )}
      </div>
    </nav>
  );
};
