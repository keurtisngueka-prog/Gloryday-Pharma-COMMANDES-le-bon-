import React, { useEffect, useRef, useState } from 'react';
import { 
  X, 
  Building2, 
  Lock, 
  KeyRound, 
  ArrowRight, 
  UserCheck, 
  CheckCircle2, 
  AlertCircle,
  MapPin,
  Compass,
  Eye,
  EyeOff,
  Camera,
  ImagePlus
} from 'lucide-react';
import { api } from '../api';
import { User, FacilityType, Coordinates, JobTitle } from '../types';
import { processAvatarFile } from '../utils/avatarImage';
import { PhoneNumberInput } from './PhoneNumberInput';
import { GabonLocationPicker } from './GabonLocationPicker';
import { getNeighborhoodById } from '../data/librevilleZones';
import { buildGabonDeliveryAddress, isGrandLibrevilleLocality } from '../data/gabonLocations';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (user: User) => void;
  initialMode?: 'guest_choice' | 'login' | 'register' | 'admin' | 'google_complete';
}

const GoogleIcon = ({ className = "w-4 h-4" }: { className?: string }) => (
  <svg className={className} viewBox="0 0 24 24">
    <path
      fill="#4285F4"
      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
    />
    <path
      fill="#34A853"
      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
    />
    <path
      fill="#FBBC05"
      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
    />
    <path
      fill="#EA4335"
      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
    />
  </svg>
);

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialMode = 'guest_choice'
}) => {
  const [mode, setMode] = useState<'guest_choice' | 'login' | 'register' | 'admin' | 'google_complete' | 'recover'>(initialMode);
  const [registrationStep, setRegistrationStep] = useState<1 | 2 | 3>(1);
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [invoiceName, setInvoiceName] = useState('');
  const [directorName, setDirectorName] = useState('');
  const [contactName, setContactName] = useState('');
  const [jobTitle, setJobTitle] = useState<JobTitle | ''>('');
  const [facilityName, setFacilityName] = useState('');
  const [facilityType, setFacilityType] = useState<FacilityType>('Clinique');
  const [city, setCity] = useState('Libreville');
  const [neighborhoodId, setNeighborhoodId] = useState('');
  const [neighborhoodName, setNeighborhoodName] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [coordinates, setCoordinates] = useState<Coordinates | null>(null);
  const [locating, setLocating] = useState(false);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [adminIdentifier, setAdminIdentifier] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [staffAccessCode, setStaffAccessCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [showAdminPassword, setShowAdminPassword] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recoverySubmitted, setRecoverySubmitted] = useState(false);
  const [registrationAvatarUrl, setRegistrationAvatarUrl] = useState<string | undefined>();
  const [processingAvatar, setProcessingAvatar] = useState(false);
  const galleryAvatarInputRef = useRef<HTMLInputElement>(null);
  const cameraAvatarInputRef = useRef<HTMLInputElement>(null);

  const hasValidRegistrationLocation = () => isGrandLibrevilleLocality(city)
    ? Boolean(getNeighborhoodById(neighborhoodId))
    : Boolean(city.trim() && neighborhoodName.trim());
  const registrationNeighborhoodName = isGrandLibrevilleLocality(city)
    ? getNeighborhoodById(neighborhoodId)?.name || ''
    : neighborhoodName.trim();
  const registrationDeliveryAddress = () => buildGabonDeliveryAddress(
    city,
    registrationNeighborhoodName,
    deliveryAddress,
    isGrandLibrevilleLocality(city) ? neighborhoodId : undefined
  );

  // Google Sign-In state & profile
  const [googleProfile, setGoogleProfile] = useState<{
    email: string;
    name: string;
    avatarUrl?: string;
  }>({
    email: '',
    name: '',
    avatarUrl: undefined
  });
  const [googleCustomEmail, setGoogleCustomEmail] = useState('');
  const [showCustomGoogleInput, setShowCustomGoogleInput] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setMode(initialMode);
      setError(null);
      setRecoverySubmitted(false);
      setShowPassword(false);
      setShowConfirmPassword(false);
      setShowAdminPassword(false);
      setRegistrationAvatarUrl(undefined);
      return;
    }

    setPassword('');
    setConfirmPassword('');
    setEmail('');
    setAdminPassword('');
    setStaffAccessCode('');
    setShowPassword(false);
    setShowConfirmPassword(false);
    setShowAdminPassword(false);
    setError(null);
    setRecoverySubmitted(false);
  }, [isOpen, initialMode]);

  useEffect(() => {
    if (!isOpen) return;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const frame = window.requestAnimationFrame(() => {
      const dialog = dialogRef.current;
      const focusable = dialog?.querySelectorAll<HTMLElement>(
        'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'
      );
      const firstVisible = Array.from(focusable || []).find((element) => element.getClientRects().length > 0);
      firstVisible?.focus();
    });

    return () => {
      window.cancelAnimationFrame(frame);
      if (previouslyFocused?.isConnected) previouslyFocused.focus();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDetectGps = () => {
    if (!navigator.geolocation) {
      setError('La géolocalisation n est pas supportée par votre navigateur.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoordinates({ lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError('Impossible d accéder aux coordonnées GPS. Veuillez préciser votre quartier manuellement.');
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
    );
  };

  const handleGoogleSignIn = async (customEmail?: string) => {
    setError(null);
    setLoading(true);
    const targetEmail = (customEmail || (showCustomGoogleInput && googleCustomEmail.trim()) || googleProfile.email).trim().toLowerCase();
    const targetName = googleProfile.name || 'Responsable Pharmacie';
    const profile = {
      email: targetEmail,
      name: targetName,
      avatarUrl: googleProfile.avatarUrl
    };

    try {
      const res = await api.loginWithGoogle(profile);
      if (res.isNewUser) {
        // Needs clinical establishment completion
        setGoogleProfile(profile);
        setMode('google_complete');
      } else if (res.user) {
        onSuccess(res.user);
        onClose();
      }
    } catch (err: any) {
      setError(err.message || 'Erreur lors de la connexion avec Google.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteGoogleProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!facilityName.trim()) {
      setError('Veuillez renseigner le nom de votre établissement de santé.');
      return;
    }
    if (!phone.trim()) {
      setError('Veuillez renseigner votre numéro de téléphone gabonais (+241).');
      return;
    }
    if (!hasValidRegistrationLocation()) {
      setError('Choisissez la ville et le quartier de votre établissement.');
      return;
    }

    try {
      setLoading(true);
      const res = await api.completeGoogleRegistration({
        email: googleProfile.email,
        name: contactName.trim() || googleProfile.name,
        avatarUrl: googleProfile.avatarUrl,
        facilityName: facilityName.trim(),
        phone: phone.trim(),
        companyPhone: companyPhone.trim() || undefined,
        invoiceName: invoiceName.trim() || undefined,
        directorName: directorName.trim() || undefined,
        contactName: contactName.trim() || googleProfile.name,
        facilityType,
        city: city.trim(),
        neighborhoodId: isGrandLibrevilleLocality(city) ? neighborhoodId : undefined,
        neighborhoodName: registrationNeighborhoodName,
        deliveryInstructions: deliveryAddress.trim() || undefined,
        deliveryAddress: registrationDeliveryAddress(),
        coordinates: coordinates || undefined
      });
      onSuccess(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Erreur lors de l enregistrement de votre profil clinique.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!contactName.trim() || !jobTitle || !phone || !facilityName || !password) {
      setError('Veuillez remplir tous les champs obligatoires.');
      return;
    }
    if (!hasValidRegistrationLocation()) {
      setError('Choisissez la ville et le quartier de votre établissement.');
      return;
    }
    if (password.length < 8 || password.length > 85) {
      setError('Le mot de passe doit comporter entre 8 et 85 caractères.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    try {
      setLoading(true);
      const res = await api.register({
        phone,
        email: email.trim().toLowerCase() || undefined,
        companyPhone: companyPhone.trim() || undefined,
        invoiceName: invoiceName.trim() || undefined,
        directorName: directorName.trim() || undefined,
        jobTitle: jobTitle || undefined,
        facilityName,
        contactName,
        facilityType,
        password,
        city: city.trim(),
        neighborhoodId: isGrandLibrevilleLocality(city) ? neighborhoodId : undefined,
        neighborhoodName: registrationNeighborhoodName,
        deliveryInstructions: deliveryAddress.trim() || undefined,
        deliveryAddress: registrationDeliveryAddress(),
        coordinates: coordinates || undefined,
        avatarUrl: registrationAvatarUrl,
      });
      onSuccess(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Erreur lors de l inscription.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegistrationContinue = () => {
    setError(null);
    if (registrationStep === 1) {
      if (!contactName.trim() || !jobTitle || !phone.trim()) {
        setError('Indiquez le nom, la fonction du responsable et son téléphone de connexion.');
        return;
      }
      setRegistrationStep(2);
      return;
    }
    if (registrationStep === 2) {
      if (!facilityName.trim()) {
        setError('Indiquez le nom de votre établissement.');
        return;
      }
      if (!hasValidRegistrationLocation()) {
        setError('Choisissez la ville et le quartier de votre établissement.');
        return;
      }
      setRegistrationStep(3);
    }
  };

  const handleRegistrationAvatarChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setProcessingAvatar(true);
    setError(null);
    try {
      setRegistrationAvatarUrl(await processAvatarFile(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de préparer cette photo.');
    } finally {
      setProcessingAvatar(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!phone || !password) {
      setError('Veuillez renseigner votre téléphone et mot de passe.');
      return;
    }
    if (password.length < 8 || password.length > 85) {
      setError('Le mot de passe doit comporter entre 8 et 85 caractères.');
      return;
    }
    try {
      setLoading(true);
      const res = await api.login(phone, password);
      onSuccess(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Échec de connexion. Vérifiez vos identifiants.');
    } finally {
      setLoading(false);
    }
  };

  const handleRecoveryRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!phone.trim()) {
      setError('Veuillez renseigner le téléphone associé à votre compte.');
      return;
    }
    try {
      setLoading(true);
      await api.requestPasswordRecovery(phone.trim());
      setRecoverySubmitted(true);
    } catch (err: any) {
      setError(err.message || 'Impossible d’envoyer la demande pour le moment.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!adminIdentifier.trim() || !adminPassword) {
      setError('Veuillez renseigner votre identifiant et mot de passe administrateur.');
      return;
    }
    if (!/^\d{4}$/.test(staffAccessCode)) {
      setError('Saisissez le code équipe à 4 chiffres communiqué par la direction.');
      return;
    }
    try {
      setLoading(true);
      const res = await api.adminLogin(adminIdentifier, adminPassword, staffAccessCode);
      onSuccess(res.user);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Identifiants administrateur incorrects.');
    } finally {
      setLoading(false);
    }
  };

  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key !== 'Tab') return;

    const dialog = dialogRef.current;
    if (!dialog) return;
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href], [tabindex]:not([tabindex="-1"])'
    )).filter((element) => element.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) {
      event.preventDefault();
      return;
    }
    if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  };

  const isBrandedEntryScreen = mode === 'login' || mode === 'register' || mode === 'google_complete' || mode === 'admin';

  return (
    <div className={isBrandedEntryScreen
      ? 'fixed inset-0 z-50 flex min-h-[100dvh] items-stretch justify-center bg-slate-100 p-0 sm:items-center sm:p-6 animate-in fade-in duration-200'
      : 'fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-xs p-0 sm:p-4 animate-in fade-in duration-200'}>
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        aria-describedby="auth-modal-description"
        onKeyDown={handleDialogKeyDown}
        className={isBrandedEntryScreen
          ? 'relative flex min-h-[100dvh] w-full max-w-[30rem] flex-col overflow-hidden bg-white sm:min-h-[38rem] sm:max-h-[calc(100dvh-3rem)] sm:rounded-[2rem] sm:border sm:border-slate-200 sm:shadow-xl'
          : 'w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden relative max-h-[90vh] flex flex-col'}
      >
        {isBrandedEntryScreen ? (
          <header className="relative shrink-0 px-6 pb-2 pt-[calc(env(safe-area-inset-top)+1.25rem)] sm:px-10 sm:pt-8">
            <button
              type="button"
              onClick={onClose}
              aria-label={mode === 'admin' ? 'Fermer l’accès équipe' : mode === 'register' ? 'Fermer la création de compte et revenir au catalogue' : 'Fermer la connexion et revenir au catalogue'}
              className="absolute right-5 top-[calc(env(safe-area-inset-top)+1rem)] flex h-10 w-10 items-center justify-center rounded-full bg-[#f6f4ea] text-slate-700 transition hover:bg-[#efe8c9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#176645]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="mx-auto flex max-w-sm flex-col items-center px-2 pt-3 text-center">
              <img
                src="/gloryday-logo-transparent.png"
                alt="Logo Gloryday"
                className="h-36 w-36 object-contain sm:h-40 sm:w-40"
                decoding="async"
              />
              <span className="-mt-1 text-[11px] font-black uppercase tracking-[0.24em] text-[#176645]">Pharma</span>
              <h2 id="auth-modal-title" className="mt-7 text-2xl font-extrabold tracking-tight text-slate-950 sm:text-[1.75rem]">
                {mode === 'admin'
                  ? 'Espace équipe Gloryday'
                  : mode === 'register'
                    ? 'Créer votre compte'
                    : mode === 'google_complete'
                      ? 'Finaliser votre espace'
                      : 'Bienvenue chez vous'}
              </h2>
              <p id="auth-modal-description" className="mt-2 max-w-xs text-sm leading-relaxed text-slate-600">
                {mode === 'admin'
                  ? 'Connectez-vous pour accéder aux commandes, aux clients et aux opérations de l’équipe.'
                  : mode === 'register'
                    ? 'Renseignez les coordonnées de votre établissement pour suivre vos commandes et factures.'
                    : mode === 'google_complete'
                      ? 'Ajoutez les coordonnées de votre établissement pour terminer la création de votre espace.'
                      : 'Votre partenaire en matériel médical au Gabon.'}
              </p>
            </div>
          </header>
        ) : (
          <div className="bg-[#0f0f12] text-white p-5 relative shrink-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la fenêtre de connexion"
              className="absolute top-4 right-4 w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-3 pr-8">
              <img
                src="/gloryday-logo-transparent.png"
                alt="Logo Gloryday Pharma"
                className="h-16 w-16 shrink-0 rounded-xl bg-white object-contain p-1"
                decoding="async"
              />
              <div className="min-w-0">
                <h2 id="auth-modal-title" className="text-base sm:text-lg font-bold tracking-tight">Gloryday Pharma Gabon</h2>
                <p id="auth-modal-description" className="text-xs text-slate-400 mt-0.5">
                  Commandes médicales pour cliniques, hôpitaux & officines
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Content Body */}
        <div className={isBrandedEntryScreen
          ? 'min-h-0 flex-1 overflow-y-auto px-6 pb-[calc(env(safe-area-inset-bottom)+1.5rem)] pt-4 sm:px-10'
          : 'p-5 overflow-y-auto flex-1'}>
          {error && (
            <div role="alert" aria-live="assertive" className="mb-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* GUEST CHOICE */}
          {mode === 'guest_choice' && (
            <div className="space-y-3">
              <p className="text-xs text-slate-600 mb-1">
                Accédez à vos commandes et approvisionnements médicaux :
              </p>

              <div className="p-3 rounded-2xl border border-slate-200 bg-slate-50 text-xs text-slate-600">
                La connexion Google est désactivée tant que le fournisseur OAuth n’est pas configuré et vérifié.
              </div>
              <div className="hidden">
                <button
                  type="button"
                  onClick={() => handleGoogleSignIn()}
                  disabled={loading}
                  className="w-full py-3 px-4 rounded-xl border border-slate-300 hover:border-slate-400 bg-white hover:bg-slate-50 text-slate-800 font-bold text-xs sm:text-sm shadow-xs transition-all flex items-center justify-center gap-2.5 cursor-pointer relative"
                >
                  <GoogleIcon className="w-5 h-5 shrink-0" />
                  <span>Continuer avec Google</span>
                  {googleProfile.email && (
                    <span className="hidden sm:inline-block text-[11px] text-slate-400 font-normal">
                      ({googleProfile.email})
                    </span>
                  )}
                </button>

                <div className="flex items-center justify-between text-[11px] px-1 text-slate-500">
                  <span>⚡ Authentification rapide & sécurisée</span>
                  {googleProfile.email && (
                    <button
                      type="button"
                      onClick={() => setShowCustomGoogleInput(!showCustomGoogleInput)}
                      className="text-emerald-800 hover:underline font-semibold"
                    >
                      {showCustomGoogleInput ? 'Masquer' : 'Changer de compte Google'}
                    </button>
                  )}
                </div>

                {(showCustomGoogleInput || !googleProfile.email) && (
                  <div className="pt-2 border-t border-emerald-100 flex gap-2">
                    <input
                      type="email"
                      placeholder="Saisissez votre adresse Gmail professionnelle..."
                      value={googleCustomEmail}
                      onChange={(e) => setGoogleCustomEmail(e.target.value)}
                      className="flex-1 p-2 rounded-lg border border-slate-300 text-xs bg-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleGoogleSignIn(googleCustomEmail)}
                      disabled={!googleCustomEmail.trim()}
                      className="px-3 py-2 rounded-lg bg-emerald-800 hover:bg-emerald-900 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                    >
                      Continuer
                    </button>
                  </div>
                )}
              </div>

              {/* GUEST ACCESS */}
              <button
                type="button"
                onClick={onClose}
                className="w-full p-3 rounded-xl border border-slate-200 bg-slate-50/70 hover:bg-slate-100 text-left transition-all flex items-center justify-between cursor-pointer"
              >
                <div>
                  <h4 className="font-bold text-slate-800 text-xs sm:text-sm flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    Parcourir comme invité
                  </h4>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Consultez le catalogue et préparez votre panier. Un compte client est requis pour enregistrer une commande.
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400" />
              </button>

              <div className="relative py-1 flex items-center justify-center">
                <span className="h-px bg-slate-200 w-full absolute"></span>
                <span className="bg-white px-3 text-[10px] font-bold text-slate-400 relative uppercase">
                  Ou compte classique par mot de passe
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => { setMode('login'); setError(null); }}
                  className="py-2.5 px-3 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <UserCheck className="w-4 h-4 text-slate-500" />
                  Se connecter
                </button>
                <button
                  type="button"
                  onClick={() => { setMode('register'); setRegistrationStep(1); setError(null); }}
                  className="py-2.5 px-3 rounded-xl bg-slate-900 hover:bg-black text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  Créer un compte
                </button>
              </div>

              <div className="pt-2 text-center border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => { setMode('admin'); setError(null); }}
                  className="text-[11px] text-slate-400 hover:text-slate-600 transition-colors inline-flex items-center gap-1 cursor-pointer"
                >
                  <Lock className="w-3 h-3" />
                  <span>Espace Collaborateur & Direction Gloryday</span>
                </button>
              </div>
            </div>
          )}

          {/* GOOGLE PROFILE COMPLETION (FOR NEW GOOGLE USERS) */}
          {mode === 'google_complete' && (
            <form onSubmit={handleCompleteGoogleProfile} className="space-y-3.5 text-xs">
              <div className="p-3.5 rounded-2xl bg-gradient-to-r from-emerald-50 to-amber-50 border border-emerald-200 flex items-center gap-3">
                <div className="w-11 h-11 rounded-full bg-white border border-emerald-200 flex items-center justify-center shrink-0 shadow-2xs">
                  <GoogleIcon className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="font-bold text-slate-900 text-sm">{googleProfile.name}</span>
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                      Google non configuré
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600">{googleProfile.email}</div>
                </div>
              </div>

              <div className="p-2.5 bg-slate-50 rounded-xl border border-slate-200 text-slate-600 text-[11px]">
                Pour préparer vos devis et bons de commande, veuillez préciser votre établissement de santé :
              </div>

              <div>
                <label htmlFor="google-facility-name" className="block font-bold text-slate-700 uppercase mb-1">
                  Nom de l'établissement de santé *
                </label>
                <div className="relative">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    id="google-facility-name"
                    type="text"
                    required
                    placeholder="Ex: Clinique Ste-Marie, Pharmacie du Bord de Mer, Polyclinique..."
                    value={facilityName}
                    onChange={(e) => setFacilityName(e.target.value)}
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-xs focus:ring-2 focus:ring-emerald-700 bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor="google-facility-type" className="block font-bold text-slate-700 uppercase mb-1">
                    Type d'établissement
                  </label>
                  <select
                    id="google-facility-type"
                    value={facilityType}
                    onChange={(e: any) => setFacilityType(e.target.value)}
                    className="w-full p-2 rounded-xl border border-slate-300 font-semibold bg-white text-xs"
                  >
                    <option value="CHU">CHU</option>
                    <option value="Clinique">Clinique</option>
                    <option value="Clinique médicale">Clinique médicale</option>
                    <option value="Polyclinique">Polyclinique</option>
                    <option value="Hôpital">Hôpital</option>
                    <option value="Centre de santé">Centre de santé</option>
                    <option value="PMI">PMI</option>
                    <option value="Laboratoire">Laboratoire</option>
                    <option value="Pharmacie">Pharmacie</option>
                    <option value="Cabinet médical">Cabinet médical</option>
                    <option value="Autre">Autre structure</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="google-phone" className="block font-bold text-slate-700 uppercase mb-1">
                    Téléphone de connexion *
                  </label>
                  <PhoneNumberInput id="google-phone" required value={phone} onChange={setPhone} className="text-xs" />
                </div>
              </div>

              <div>
                <label htmlFor="google-contact-name" className="block font-bold text-slate-700 uppercase mb-1">
                  Contact opérationnel
                </label>
                <input
                  id="google-contact-name"
                  type="text"
                  placeholder="Ex: Dr. Mengue / Major de Bloc"
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-300 text-xs bg-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label htmlFor="google-director-name" className="block font-bold text-slate-700 uppercase mb-1">Propriétaire / directeur général</label>
                  <input id="google-director-name" type="text" maxLength={120} value={directorName} onChange={(e) => setDirectorName(e.target.value)} className="w-full p-2 rounded-xl border border-slate-300 text-xs bg-white" />
                </div>
                <div>
                  <label htmlFor="google-invoice-name" className="block font-bold text-slate-700 uppercase mb-1">Nom court sur facture</label>
                  <input id="google-invoice-name" type="text" maxLength={120} value={invoiceName} onChange={(e) => setInvoiceName(e.target.value)} className="w-full p-2 rounded-xl border border-slate-300 text-xs bg-white" />
                </div>
              </div>
              <div>
                <label htmlFor="google-company-phone" className="block font-bold text-slate-700 uppercase mb-1">Téléphone de l’entreprise / WhatsApp</label>
                <PhoneNumberInput id="google-company-phone" value={companyPhone} onChange={setCompanyPhone} className="text-xs" />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-bold text-slate-700 uppercase">Ville et quartier de l’établissement *</span>
                  <button
                    type="button"
                    onClick={handleDetectGps}
                    disabled={locating}
                    className="text-emerald-800 font-bold flex items-center gap-1 cursor-pointer text-[11px]"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    {locating ? 'GPS...' : 'Détecter GPS'}
                  </button>
                </div>
                <div className="space-y-2">
                  <GabonLocationPicker
                    idPrefix="google-registration"
                    city={city}
                    neighborhoodName={neighborhoodName}
                    neighborhoodId={neighborhoodId}
                    onCityChange={setCity}
                    onNeighborhoodNameChange={setNeighborhoodName}
                    onNeighborhoodIdChange={setNeighborhoodId}
                    compact
                  />
                  <input
                    id="google-delivery-address"
                    type="text"
                    maxLength={240}
                    placeholder="Adresse précise, rue ou repère (facultatif)"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
                {coordinates && (
                  <p className="text-[11px] text-emerald-700 mt-1 flex items-center gap-1 font-semibold">
                    <MapPin className="w-3 h-3" />
                    GPS capturé : {coordinates.lat.toFixed(4)}, {coordinates.lng.toFixed(4)}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-xs sm:text-sm shadow-md cursor-pointer flex items-center justify-center gap-2 mt-2"
              >
                <span>{loading ? 'Création du profil...' : 'Valider & Ouvrir mon Espace Client'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => { setMode('guest_choice'); setError(null); }}
                  className="text-slate-500 hover:text-slate-700 text-xs"
                >
                  Annuler et revenir au choix
                </button>
              </div>
            </form>
          )}

          {/* LOGIN */}
          {mode === 'login' && (
            <div className="flex h-full min-h-[25rem] flex-col">
            <form onSubmit={handleLogin} className="space-y-5">
              <div>
                <label htmlFor="login-phone" className="mb-2 block text-sm font-semibold text-slate-900">
                  Téléphone de connexion
                </label>
                <PhoneNumberInput id="login-phone" required value={phone} onChange={setPhone} placeholder="Votre numéro" className="auth-login-phone" compactCountryCode />
              </div>

              <div>
                <label htmlFor="login-password" className="mb-2 block text-sm font-semibold text-slate-900">
                  Mot de passe
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={85}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="min-h-[3.25rem] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-[#176645] focus:ring-4 focus:ring-emerald-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-[#176645]"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div className="text-right">
                <button
                  type="button"
                  onClick={() => { setMode('recover'); setError(null); setRecoverySubmitted(false); }}
                  className="text-sm font-semibold text-[#176645] hover:underline"
                >
                  Mot de passe oublié ?
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="min-h-[3.25rem] w-full rounded-2xl bg-[#176645] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#145a3d] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-100 disabled:cursor-wait disabled:opacity-70"
              >
                {loading ? 'Connexion...' : 'Se connecter'}
              </button>
            </form>

              <p className="mt-6 text-center text-sm text-slate-600">
                Vous découvrez Gloryday ?{' '}
                <button
                  type="button"
                  onClick={() => { setMode('register'); setRegistrationStep(1); setError(null); }}
                  className="font-bold text-[#176645] hover:underline"
                >
                  Créer un compte
                </button>
              </p>
              <a href="https://wa.me/24177003004" target="_blank" rel="noreferrer" className="mt-auto block pt-9 text-center text-sm text-slate-500 underline-offset-4 hover:text-[#176645] hover:underline">
                Besoin d’aide ? Nous sommes là pour vous.
              </a>
              <button
                type="button"
                onClick={() => { setMode('admin'); setError(null); }}
                className="mx-auto mt-3 text-xs font-semibold text-slate-500 underline-offset-4 hover:text-[#176645] hover:underline"
              >
                Accès équipe Gloryday
              </button>
            </div>
          )}

          {/* PASSWORD RECOVERY REQUEST */}
          {mode === 'recover' && (
            <form onSubmit={handleRecoveryRequest} className="space-y-3.5 text-xs">
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-950 leading-relaxed">
                Indiquez le téléphone de votre compte. Si le compte existe, une demande sera envoyée à l’administrateur dans la cloche de notifications. Il vous contactera après vérification de votre identité.
              </div>

              <div>
                <label htmlFor="recovery-phone" className="block text-xs font-bold text-slate-700 uppercase mb-1">
                  Téléphone du compte
                </label>
                <PhoneNumberInput id="recovery-phone" required value={phone} onChange={setPhone} placeholder="77 00 30 04" />
              </div>

              {recoverySubmitted && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800" role="status">
                  Si un compte correspond à ce numéro, l’administrateur a reçu votre demande. Ne communiquez jamais votre ancien mot de passe.
                </div>
              )}

              <button
                type="submit"
                disabled={loading || recoverySubmitted}
                className="w-full py-2.5 rounded-xl bg-emerald-800 hover:bg-emerald-900 text-white font-bold text-xs shadow-md disabled:opacity-60"
              >
                {loading ? 'Envoi...' : recoverySubmitted ? 'Demande envoyée' : 'Envoyer la demande'}
              </button>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => { setMode('login'); setRecoverySubmitted(false); setError(null); }}
                  className="text-slate-500 hover:text-slate-700"
                >
                  Retour à la connexion
                </button>
              </div>
            </form>
          )}

          {/* REGISTER */}
          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3 text-xs">
              <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-[0.16em] text-emerald-800">Création du compte</p>
                    <h3 className="mt-1 text-sm font-extrabold text-slate-900">{registrationStep === 1 ? 'Le responsable' : registrationStep === 2 ? 'L’établissement' : 'Sécuriser le compte'}</h3>
                  </div>
                  <span className="shrink-0 rounded-full bg-white px-3 py-1 text-[10px] font-bold text-emerald-900">Étape {registrationStep} sur 3</span>
                </div>
                <div className="mt-3 grid grid-cols-3 gap-1.5" aria-hidden="true">
                  {[1, 2, 3].map((step) => <span key={step} className={`h-1.5 rounded-full ${registrationStep >= step ? 'bg-emerald-800' : 'bg-emerald-100'}`} />)}
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
                  {registrationStep === 1 ? 'Vos coordonnées personnelles servent à vous connecter et à vous joindre.' : registrationStep === 2 ? 'Ajoutez les informations de la structure et son adresse de livraison.' : 'Choisissez un mot de passe pour protéger votre espace client.'}
                </p>
              </div>

              {registrationStep === 2 && <div className="space-y-3">
              <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white flex items-center justify-center text-emerald-800">
                  {registrationAvatarUrl ? <img src={registrationAvatarUrl} alt="Aperçu du logo" className="h-full w-full object-cover" /> : <Building2 className="h-6 w-6" />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="font-bold text-slate-800">Logo ou photo de l’établissement <span className="font-normal text-slate-500">(facultatif)</span></p>
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    <button type="button" onClick={() => galleryAvatarInputRef.current?.click()} disabled={processingAvatar} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 disabled:opacity-50">
                      <ImagePlus className="h-3.5 w-3.5" /> Galerie
                    </button>
                    <button type="button" onClick={() => cameraAvatarInputRef.current?.click()} disabled={processingAvatar} className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700 disabled:opacity-50">
                      <Camera className="h-3.5 w-3.5" /> Caméra
                    </button>
                    {registrationAvatarUrl && <button type="button" onClick={() => setRegistrationAvatarUrl(undefined)} className="px-1.5 py-1 font-semibold text-rose-700">Retirer</button>}
                  </div>
                  <p className="mt-1 text-[10px] text-slate-500">JPG, PNG ou WEBP · photo compressée automatiquement</p>
                  {processingAvatar && <p className="mt-1 text-[10px] font-semibold text-emerald-800">Préparation de la photo…</p>}
                </div>
                <input ref={galleryAvatarInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handleRegistrationAvatarChange} />
                <input ref={cameraAvatarInputRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" className="hidden" onChange={handleRegistrationAvatarChange} />
              </div>
              <div>
                <label htmlFor="register-facility-name" className="block font-bold text-slate-700 uppercase mb-0.5">
                  Nom de l'établissement *
                </label>
                <input
                  id="register-facility-name"
                  type="text"
                  required
                  placeholder="Ex: Clinique Ste Marie, Polyclinique..."
                  value={facilityName}
                  onChange={(e) => setFacilityName(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <label htmlFor="register-facility-type" className="block font-bold text-slate-700 uppercase mb-0.5">
                  Type d'établissement
                </label>
                <select
                  id="register-facility-type"
                  value={facilityType}
                  onChange={(e: any) => setFacilityType(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-300 font-semibold"
                >
                  <option value="CHU">CHU</option>
                  <option value="Clinique">Clinique</option>
                  <option value="Clinique médicale">Clinique médicale</option>
                  <option value="Polyclinique">Polyclinique</option>
                  <option value="Hôpital">Hôpital</option>
                  <option value="Centre de santé">Centre de santé</option>
                  <option value="PMI">PMI</option>
                  <option value="Laboratoire">Laboratoire d'analyses</option>
                  <option value="Pharmacie">Pharmacie</option>
                  <option value="Cabinet médical">Cabinet médical</option>
                  <option value="Autre">Autre structure</option>
                </select>
              </div>
              </div>}

              {registrationStep === 1 && <div className="space-y-3">
              <div>
                <label htmlFor="register-contact-name" className="block font-bold text-slate-700 uppercase mb-0.5">
                  Nom du responsable / contact principal *
                </label>
                <input
                  id="register-contact-name"
                  type="text"
                  required
                  placeholder="Dr. / Mme / M."
                  value={contactName}
                  onChange={(e) => setContactName(e.target.value)}
                  className="w-full p-2 rounded-xl border border-slate-300"
                />
              </div>

              <div>
                <div>
                  <label htmlFor="register-director-name" className="block font-bold text-slate-700 uppercase mb-0.5">
                    Propriétaire / directeur général
                  </label>
                  <input
                    id="register-director-name"
                    type="text"
                    maxLength={120}
                    value={directorName}
                    onChange={(e) => setDirectorName(e.target.value)}
                    className="w-full p-2 rounded-xl border border-slate-300"
                  />
                </div>
              </div>

              <label htmlFor="register-job-title" className="block font-bold text-slate-700 uppercase mb-0.5">
                Fonction du responsable *
                <select id="register-job-title" required value={jobTitle} onChange={(event) => setJobTitle(event.target.value as JobTitle | '')} className="mt-1 block w-full rounded-xl border border-slate-300 bg-white p-2.5 font-normal normal-case text-slate-900">
                  <option value="">Choisir une fonction…</option>
                  <option value="directeur">Directeur / Directrice</option>
                  <option value="docteur">Docteur</option>
                  <option value="charge_commandes">Responsable des commandes</option>
                  <option value="pharmacien">Pharmacien / Pharmacienne</option>
                  <option value="autre">Autre fonction</option>
                </select>
              </label>

              <div>
                <label htmlFor="register-phone" className="block font-bold text-slate-700 uppercase mb-0.5">
                  Téléphone de connexion au compte *
                </label>
                <PhoneNumberInput id="register-phone" required value={phone} onChange={setPhone} placeholder="77 00 30 04" />
              </div>
              <div>
                <label htmlFor="register-email" className="block font-bold text-slate-700 uppercase mb-0.5">
                  Adresse e-mail <span className="font-normal normal-case text-slate-500">(facultatif)</span>
                </label>
                <input
                  id="register-email"
                  type="email"
                  autoComplete="email"
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="nom@structure.ga"
                  className="w-full p-2 rounded-xl border border-slate-300"
                />
              </div>
              </div>}
              {registrationStep === 2 && <div className="space-y-3">
              <div>
                <label htmlFor="register-invoice-name" className="block font-bold text-slate-700 uppercase mb-0.5">
                  Nom court sur facture <span className="font-normal normal-case text-slate-500">(facultatif)</span>
                </label>
                <input id="register-invoice-name" type="text" maxLength={120} value={invoiceName} onChange={(e) => setInvoiceName(e.target.value)} className="w-full p-2 rounded-xl border border-slate-300" />
              </div>
              <div>
                <label htmlFor="register-company-phone" className="block font-bold text-slate-700 uppercase mb-0.5">
                  Téléphone de l’entreprise / WhatsApp
                </label>
                <PhoneNumberInput id="register-company-phone" value={companyPhone} onChange={setCompanyPhone} placeholder="Numéro public de la structure" />
                <p className="mt-1 text-[10px] text-slate-500">Ce numéro apparaîtra sur les commandes et les factures. Il peut être différent du téléphone de connexion.</p>
              </div>
              <div>
                <div className="flex items-center justify-between mb-0.5">
                  <span className="font-bold text-slate-700 uppercase">Ville et quartier de l’établissement *</span>
                  <button
                    type="button"
                    onClick={handleDetectGps}
                    disabled={locating}
                    className="text-emerald-800 font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    {locating ? 'GPS...' : 'Détecter GPS'}
                  </button>
                </div>
                <div className="space-y-2">
                  <GabonLocationPicker
                    idPrefix="register"
                    city={city}
                    neighborhoodName={neighborhoodName}
                    neighborhoodId={neighborhoodId}
                    onCityChange={setCity}
                    onNeighborhoodNameChange={setNeighborhoodName}
                    onNeighborhoodIdChange={setNeighborhoodId}
                  />
                  <input
                    id="register-delivery-address"
                    type="text"
                    maxLength={240}
                    placeholder="Adresse précise, rue ou repère (facultatif)"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white p-2"
                  />
                </div>
                {coordinates && (
                  <p className="text-[11px] text-emerald-700 mt-1 flex items-center gap-1 font-semibold">
                    <MapPin className="w-3 h-3" />
                    GPS capturé : {coordinates.lat.toFixed(4)}, {coordinates.lng.toFixed(4)}
                  </p>
                )}
              </div>
              </div>}

              {registrationStep === 3 && <div className="space-y-3">
              <div>
                  <label htmlFor="register-password" className="block font-bold text-slate-700 uppercase mb-0.5">
                  Mot de passe (8 caractères minimum) *
                </label>
                <div className="relative">
                  <input
                    id="register-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    maxLength={85}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full p-2 pr-12 rounded-xl border border-slate-300"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
                <p className="mt-1 text-[10px] text-slate-500" aria-live="polite">{password.length}/85 caractères · 8 minimum</p>
              </div>

              <div>
                <label htmlFor="register-password-confirm" className="block font-bold text-slate-700 uppercase mb-0.5">
                  Confirmer le mot de passe *
                </label>
                <div className="relative">
                <input
                  id="register-password-confirm"
                  type={showConfirmPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  maxLength={85}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full p-2 pr-12 rounded-xl border border-slate-300"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((visible) => !visible)}
                  aria-label={showConfirmPassword ? 'Masquer le mot de passe de confirmation' : 'Afficher le mot de passe de confirmation'}
                  aria-pressed={showConfirmPassword}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-500 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-700"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                </button>
                </div>
                <p className="mt-1 text-[10px] text-slate-500" aria-live="polite">{confirmPassword.length}/85 caractères saisis</p>
              </div>
              </div>}

              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
                {registrationStep > 1 && <button type="button" onClick={() => { setRegistrationStep((step) => (step - 1) as 1 | 2 | 3); setError(null); }} disabled={loading} className="min-h-11 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Étape précédente</button>}
                {registrationStep < 3 ? (
                  <button type="button" onClick={handleRegistrationContinue} disabled={loading || processingAvatar} className="min-h-11 w-full rounded-xl bg-[#176645] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#145a3d] disabled:cursor-wait disabled:opacity-70 sm:ml-auto sm:w-auto">Continuer</button>
                ) : (
                  <button type="submit" disabled={loading || processingAvatar} className="min-h-11 w-full rounded-xl bg-[#176645] px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-[#145a3d] disabled:cursor-wait disabled:opacity-70 sm:ml-auto sm:w-auto">{loading ? 'Création…' : 'Créer mon compte'}</button>
                )}
              </div>

              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => { setMode('login'); setError(null); }}
                  className="text-emerald-800 hover:underline font-bold"
                >
                  Déjà un compte ? Se connecter
                </button>
              </div>
            </form>
          )}

          {/* ADMIN & STAFF LOGIN */}
          {mode === 'admin' && (
            <form onSubmit={handleAdminLogin} className="mx-auto flex min-h-[25rem] max-w-sm flex-col gap-4 text-sm">
              <div className="rounded-2xl border border-[#dce9df] bg-[#f4f8f4] p-4 text-sm leading-relaxed text-slate-700">
                <div className="mb-1 flex items-center gap-2 font-bold text-[#145d3f]">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  Accès réservé aux collaborateurs et à la direction
                </div>
                Vos identifiants personnels déterminent les opérations auxquelles vous avez accès.
              </div>

              <div>
                <label htmlFor="admin-identifier" className="mb-2 block text-sm font-semibold text-slate-900">
                  E-mail ou identifiant
                </label>
                <input
                  id="admin-identifier"
                  type="text"
                  required
                  autoComplete="username"
                  placeholder="direction@glorydaypharma.ga"
                  value={adminIdentifier}
                  onChange={(e) => setAdminIdentifier(e.target.value)}
                  className="min-h-[3.25rem] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium text-slate-900 outline-none transition focus:border-[#176645] focus:ring-4 focus:ring-emerald-50"
                />
              </div>

              <div>
                <label htmlFor="admin-password" className="mb-2 block text-sm font-semibold text-slate-900">
                  Mot de passe
                </label>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={showAdminPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    placeholder="••••••••••••"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    className="min-h-[3.25rem] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 pr-12 text-sm font-medium text-slate-900 outline-none transition focus:border-[#176645] focus:ring-4 focus:ring-emerald-50"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPassword((visible) => !visible)}
                    aria-label={showAdminPassword ? 'Masquer le mot de passe administrateur' : 'Afficher le mot de passe administrateur'}
                    aria-pressed={showAdminPassword}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-slate-500 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-[#176645]"
                  >
                    {showAdminPassword ? <EyeOff className="h-4 w-4" aria-hidden="true" /> : <Eye className="h-4 w-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="staff-access-code" className="mb-2 block text-sm font-semibold text-slate-900">
                  Code équipe <span className="font-normal text-slate-500">(4 chiffres)</span>
                </label>
                <input
                  id="staff-access-code"
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={4}
                  pattern="[0-9]{4}"
                  placeholder="Code communiqué à l’équipe"
                  value={staffAccessCode}
                  onChange={(event) => setStaffAccessCode(event.target.value.replace(/\D/g, '').slice(0, 4))}
                  required
                  className="min-h-[3.25rem] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 font-mono text-sm tracking-[0.4em] outline-none transition focus:border-[#176645] focus:ring-4 focus:ring-emerald-50"
                />
                <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                  Pour un compte secrétaire ou employé, il faut l’identifiant attribué, le mot de passe et ce code. Le code ne remplace pas les droits du compte.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="mt-1 min-h-[3.25rem] w-full rounded-2xl bg-[#176645] px-4 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-[#145a3d] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-100 disabled:cursor-wait disabled:opacity-70"
              >
                {loading ? 'Connexion…' : 'Se connecter à l’espace équipe'}
              </button>

              <div className="mt-auto pt-2 text-center">
                <button
                  type="button"
                  onClick={() => { setMode('guest_choice'); setError(null); }}
                  className="rounded-lg px-3 py-2 text-sm font-semibold text-[#176645] hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#176645]"
                >
                  Retour à l’accueil
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
