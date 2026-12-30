import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Layers, Plus, Edit, Trash2, CheckCircle2, Eye, EyeOff, Search, ImagePlus, LoaderCircle, X } from 'lucide-react';
import { Pack, PackItem, Product, User } from '../types';
import { logAuditEvent } from '../utils/auditLogger';
import { api } from '../api';
import { formatProductNameWithVariant } from '../utils/productDisplay';
import { formatPromotionEndDate } from '../utils/productPromotions';
import { PackPosterArtwork } from './PackPosterArtwork';

async function compressPackPhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Le format de la photo n’a pas pu être lu. Choisissez un fichier JPG, PNG ou WebP.');
  }
  try {
    const maxDimension = 1000;
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Impossible de préparer la photo du pack.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const toBlob = (type: string, quality: number) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality));
    const webp = await toBlob('image/webp', 0.82);
    const optimized = webp?.type === 'image/webp' ? webp : await toBlob('image/jpeg', 0.82);
    if (!optimized) throw new Error('La compression de la photo a échoué.');
    if (optimized.size > 6 * 1024 * 1024) {
      const smaller = await toBlob(optimized.type, 0.68);
      if (!smaller || smaller.size > 6 * 1024 * 1024) throw new Error('La photo reste trop volumineuse après optimisation (maximum 6 Mo).');
      return smaller;
    }
    return optimized;
  } finally {
    bitmap.close();
  }
}

interface AdminPacksModuleProps {
  packs: Pack[];
  products: Product[];
  currentUser: User;
  onCreatePack: (pack: Omit<Pack, 'id'>) => Promise<void>;
  onUpdatePack: (id: string, pack: Partial<Pack>) => Promise<void>;
  onDeletePack: (id: string) => Promise<void>;
}

export const AdminPacksModule: React.FC<AdminPacksModuleProps> = ({
  packs,
  products,
  currentUser,
  onCreatePack,
  onUpdatePack,
  onDeletePack
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingPack, setEditingPack] = useState<Pack | null>(null);

  // Form states
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [endDate, setEndDate] = useState('');
  const [price, setPrice] = useState('50000');
  const [image, setImage] = useState('');
  const [posterLayout, setPosterLayout] = useState<1 | 2 | 4>(4);
  const [productSearch, setProductSearch] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [savingPack, setSavingPack] = useState(false);
  const [packSaveError, setPackSaveError] = useState('');
  const savingPackRef = useRef(false);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<PackItem[]>([]);

  const productForPackItem = (item: Pick<PackItem, 'productId' | 'productName'>) =>
    products.find(product => item.productId && product.id === item.productId)
      || products.find(product => product.name === item.productName);

  const matchingProducts = useMemo(() => {
    const query = productSearch.trim().toLocaleLowerCase('fr');
    if (!query) return [];
    return products.filter(product => [product.name, product.category, ...product.variants.map(variant => variant.label)]
      .some(value => String(value || '').toLocaleLowerCase('fr').includes(query))).slice(0, 8);
  }, [products, productSearch]);
  const packCatalogValue = useMemo(() => items.reduce((total, item) => {
    const product = products.find(candidate => item.productId && candidate.id === item.productId)
      || products.find(candidate => candidate.name === item.productName);
    const variant = product?.variants.find(candidate => candidate.label === item.variant) || product?.variants[0];
    return total + Math.max(0, variant?.originalPrice ?? variant?.price ?? 0) * Math.max(0, Number(item.quantity) || 0);
  }, 0), [items, products]);
  const unpricedItemCount = items.filter(item => {
    const product = products.find(candidate => item.productId && candidate.id === item.productId)
      || products.find(candidate => candidate.name === item.productName);
    const variant = product?.variants.find(candidate => candidate.label === item.variant) || product?.variants[0];
    return !variant || (variant.originalPrice ?? variant.price) <= 0;
  }).length;

  const addProductToPack = (product: Product) => {
    const variant = product.variants[0]?.label;
    setItems(current => {
      const existingIndex = current.findIndex(item => (item.productId === product.id || (!item.productId && item.productName === product.name)) && item.variant === variant);
      if (existingIndex >= 0) return current.map((item, index) => index === existingIndex ? { ...item, quantity: item.quantity + 1 } : item);
      return [...current, { productId: product.id, productName: product.name, variant, quantity: 1 }];
    });
    setProductSearch('');
  };

  const handlePhotoSelected = async (file?: File) => {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setPhotoError('Choisissez une photo JPG, PNG ou WebP.');
      return;
    }
    setPhotoBusy(true);
    setPhotoError('');
    try {
      const optimized = await compressPackPhoto(file);
      const publicUrl = await api.uploadProductMedia(optimized, 'image', 'pack');
      setImage(publicUrl);
    } catch (error) {
      setPhotoError(error instanceof Error ? error.message : 'La photo n’a pas pu être envoyée.');
    } finally {
      setPhotoBusy(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const handleOpenCreate = () => {
    setEditingPack(null);
    setTitle('');
    setDescription('');
    setEndDate('');
    setPrice('45000');
    setImage('');
    setPosterLayout(4);
    setProductSearch('');
    setPhotoError('');
    setPackSaveError('');
    setItems([]);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (pack: Pack) => {
    setEditingPack(pack);
    setTitle(pack.title);
    setDescription(pack.description);
    setEndDate(pack.endDate || '');
    setPrice(String(pack.price));
    setImage(pack.image);
    setPosterLayout(pack.posterLayout === 1 || pack.posterLayout === 2 ? pack.posterLayout : 4);
    setProductSearch('');
    setPhotoError('');
    setPackSaveError('');
    setItems(pack.items.length > 0
      ? pack.items.map(item => ({ ...item, productId: item.productId || products.find(product => product.name === item.productName)?.id }))
      : []);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    if (photoBusy) return;
    const cleanItems = items.filter(item => item.productName.trim() && Number.isSafeInteger(item.quantity) && item.quantity > 0);
    if (cleanItems.length === 0) {
      setPhotoError('Ajoutez au moins un article avec une quantité valide.');
      return;
    }

    if (savingPackRef.current) return;
    const normalizedItems = cleanItems.map(item => {
      const product = productForPackItem(item);
      return product ? { ...item, productId: product.id, productName: product.name } : item;
    });
    if (normalizedItems.some(item => !productForPackItem(item))) {
      setPackSaveError('Un produit du pack n’existe plus dans le catalogue. Remplace-le avant d’enregistrer.');
      return;
    }

    savingPackRef.current = true;
    setSavingPack(true);
    setPackSaveError('');
    try {
    if (editingPack) {
      await onUpdatePack(editingPack.id, {
        title: title.trim(),
        description: description.trim(),
        endDate,
        price: Number(price),
        image: image.trim() || 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&q=80&w=400',
        items: normalizedItems,
        posterLayout
      });
      logAuditEvent(
        currentUser,
        'creation_pack',
        'Pack Dotation',
        editingPack.id,
        `Modification du pack ${title} (${Number(price).toLocaleString('fr-FR')} FCFA)`
      );
    } else {
      await onCreatePack({
        title: title.trim(),
        description: description.trim(),
        endDate: endDate || undefined,
        price: Number(price),
        image: image.trim() || 'https://images.unsplash.com/photo-1584308666744-24d5c474f2ae?auto=format&fit=crop&q=80&w=400',
        items: normalizedItems,
        posterLayout,
        active: true
      });
      logAuditEvent(
        currentUser,
        'creation_pack',
        'Pack Dotation',
        'NEW_PACK',
        `Création du pack promotionnel ${title} (${Number(price).toLocaleString('fr-FR')} FCFA)`
      );
    }

    setIsModalOpen(false);
    } catch (error) {
      setPackSaveError(error instanceof Error ? error.message : 'Le pack n’a pas pu être enregistré.');
    } finally {
      savingPackRef.current = false;
      setSavingPack(false);
    }
  };

  const handleToggleActive = async (pack: Pack) => {
    await onUpdatePack(pack.id, { active: !pack.active });
  };

  const handleDelete = async (pack: Pack) => {
    if (window.confirm(`Supprimer définitivement le pack "${pack.title}" ?`)) {
      await onDeletePack(pack.id);
      logAuditEvent(
        currentUser,
        'suppression_pack',
        'Pack Dotation',
        pack.id,
        `Suppression du pack ${pack.title}`
      );
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 shadow-2xs overflow-hidden">
      {/* Header */}
      <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/50">
        <div>
          <div className="flex items-center gap-2">
            <Layers className="w-5 h-5 text-emerald-700" />
            <h2 className="text-sm font-bold text-slate-900">
              Packs et composition
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Consultez le contenu, le prix et la visibilité client de chaque pack.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenCreate}
          className="py-2 px-3 bg-emerald-800 hover:bg-emerald-900 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-xs"
        >
          <Plus className="w-4 h-4" />
          <span>Créer un Pack</span>
        </button>
      </div>

      {/* Packs Grid */}
      <div className="p-4 grid grid-cols-1 xl:grid-cols-2 gap-4 text-xs">
        {packs.length === 0 && <div className="col-span-full rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-8 text-center"><Layers className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-2 text-sm font-bold text-slate-700">Aucun pack créé</p><p className="mt-1 text-xs text-slate-500">Créez un pack pour le rendre consultable depuis le catalogue client.</p></div>}
        {packs.map((pack) => (
          <div
            key={pack.id}
            className={`p-4 border rounded-2xl flex flex-col justify-between gap-3 transition-all ${
              pack.active ? 'border-emerald-100 bg-white shadow-sm' : 'border-slate-200/60 bg-slate-50/70 opacity-70'
            }`}
          >
            <div>
              <PackPosterArtwork pack={pack} products={products} className="mb-3" />
              <div className="flex items-center justify-between mb-1.5 gap-2">
                <span className="min-w-0 pr-2 font-bold text-slate-900 text-sm">{pack.title}</span>
                <span className="shrink-0 rounded-lg bg-emerald-50 px-2.5 py-1 font-mono font-bold text-emerald-800">
                  {pack.price.toLocaleString('fr-FR')} FCFA
                </span>
              </div>
              <p className="text-slate-500 text-xs line-clamp-2 mb-2">{pack.description}</p>
              <p className="mb-3 text-[10px] font-semibold text-amber-800">
                {pack.endDate ? `Valable jusqu’au ${formatPromotionEndDate(pack.endDate) || pack.endDate}` : 'Sélection Gloryday Pharma'}
              </p>
              
              <div className="rounded-xl border border-slate-100 bg-slate-50/80 p-3">
                <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px] font-bold uppercase tracking-wide text-slate-500"><span>Composition</span><span>{pack.items.length} référence(s)</span></div>
                <div className="divide-y divide-slate-200/70">
                  {pack.items.map((it, i) => (
                    <div key={i} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-2 gap-y-0.5 py-1.5 text-slate-700 first:pt-0 last:pb-0">
                      <span className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-800">×{it.quantity}</span>
                      <span className="min-w-0 font-semibold leading-snug">{it.productName}{it.variant && <small className="mt-0.5 block font-medium text-slate-500">Conditionnement : {it.variant}</small>}</span>
                    </div>
                  ))}
                  {pack.items.length === 0 && <p className="py-2 text-[11px] text-slate-500">Contenu non renseigné.</p>}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-slate-100 pt-2">
              <button
                type="button"
                onClick={() => handleToggleActive(pack)}
                className={`flex items-center gap-1 text-[11px] font-semibold cursor-pointer ${
                  pack.active ? 'text-emerald-700' : 'text-slate-400'
                }`}
              >
                {pack.active ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                <span>{pack.active ? 'Actif sur le catalogue' : 'Désactivé'}</span>
              </button>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleOpenEdit(pack)}
                  className="p-1.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                >
                  <Edit className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(pack)}
                  className="p-1.5 text-rose-600 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Modal Create / Edit */}
      {isModalOpen && createPortal((
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-2 pt-[calc(env(safe-area-inset-top)+1rem)] sm:items-center sm:p-4">
          <div role="dialog" aria-modal="true" className="max-h-[calc(100dvh-2rem)] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6">
            <h3 className="font-bold text-sm text-slate-900">
              {editingPack ? 'Modifier le Pack' : 'Créer un Nouveau Pack'}
            </h3>

            <form onSubmit={handleSubmit} className="space-y-3">
              {packSaveError && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-800">{packSaveError}</p>}
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Titre du Pack</label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Pack Césarienne & Maternité"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Description et conditions de l’offre</label>
                <textarea
                  rows={2}
                  required
                  maxLength={500}
                  placeholder="Contenu du pack, conditions de vente, disponibilité…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-xl"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Offre valable jusqu’au</label>
                <input
                  type="date"
                  value={endDate}
                  onChange={event => setEndDate(event.target.value)}
                  className="w-full rounded-xl border border-slate-300 p-2 text-sm"
                />
                <p className="mt-1 text-[10px] text-slate-500">Sans date, l’offre reste affichée jusqu’à sa désactivation par l’équipe.</p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white">
                    {image ? <img src={image} alt="Aperçu du pack" className="h-full w-full object-cover" /> : <ImagePlus className="h-6 w-6 text-slate-400" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold text-slate-800">Photo du pack</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">Optimisée automatiquement, maximum 1000 px.</div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <input ref={photoInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={event => void handlePhotoSelected(event.target.files?.[0])} />
                      <button type="button" onClick={() => photoInputRef.current?.click()} disabled={photoBusy} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                        {photoBusy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                        {photoBusy ? 'Envoi…' : image ? 'Remplacer la photo' : 'Choisir dans la galerie'}
                      </button>
                      {image && <button type="button" onClick={() => setImage('')} disabled={photoBusy} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-rose-700 hover:bg-rose-50"><X className="h-3 w-3" />Retirer</button>}
                    </div>
                  </div>
                </div>
                {photoError && <p role="alert" className="mt-2 text-[11px] font-semibold text-rose-700">{photoError}</p>}
              </div>

              <fieldset className="rounded-xl border border-slate-200 bg-white p-3">
                <legend className="px-1 text-xs font-bold text-slate-800">Présentation de l’affiche</legend>
                <p className="mb-2 text-[11px] text-slate-500">Choisissez combien de photos de produits apparaîtront sur la carte du pack.</p>
                <div className="grid grid-cols-3 gap-2">
                  {([1, 2, 4] as const).map(layout => (
                    <button key={layout} type="button" aria-pressed={posterLayout === layout} onClick={() => setPosterLayout(layout)} className={`rounded-lg border px-2 py-2 text-xs font-bold transition-colors ${posterLayout === layout ? 'border-emerald-700 bg-emerald-50 text-emerald-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                      {layout === 1 ? '1 grande photo' : `${layout} photos`}
                    </button>
                  ))}
                </div>
              </fieldset>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Articles inclus dans le kit</label>
                <div className="relative mb-2">
                  <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input type="search" value={productSearch} onChange={event => setProductSearch(event.target.value)} placeholder="Rechercher un produit par nom, catégorie ou variante" className="w-full rounded-xl border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-100" />
                </div>
                {matchingProducts.length > 0 && (
                  <div className="mb-3 max-h-32 overflow-y-auto rounded-xl border border-slate-200 bg-white">
                    {matchingProducts.map(product => (
                      <button key={product.id} type="button" onClick={() => addProductToPack(product)} className="flex w-full items-center justify-between gap-3 border-b border-slate-100 px-3 py-2 text-left last:border-b-0 hover:bg-emerald-50">
                        <span className="min-w-0"><span className="block truncate font-semibold text-slate-800">{formatProductNameWithVariant(product.name, product.variants[0]?.label)}</span><span className="text-[10px] text-slate-500">{product.category}</span></span>
                        <span className="shrink-0 font-mono text-[10px] font-bold text-emerald-700">{(product.variants[0]?.originalPrice ?? product.variants[0]?.price ?? 0).toLocaleString('fr-FR')} FCFA</span>
                      </button>
                    ))}
                  </div>
                )}
                {items.length === 0 && <p className="mb-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-3 text-xs text-slate-600">Aucun article ajouté. Recherchez un produit ci-dessus, puis sélectionnez-le pour composer le pack.</p>}
                {items.map((it, idx) => (
                  <div key={`${it.productName}-${it.variant || ''}-${idx}`} className="mb-1.5 flex flex-wrap items-center gap-2">
                    <select
                      value={productForPackItem(it)?.id || ''}
                      onChange={(e) => {
                        const selectedProduct = products.find(product => product.id === e.target.value);
                        setItems(current => current.map((item, index) => index === idx ? {
                          ...item,
                          productId: selectedProduct?.id,
                          productName: selectedProduct?.name || '',
                          variant: selectedProduct?.variants[0]?.label,
                        } : item));
                      }}
                      className="min-w-[180px] flex-1 rounded-lg border border-slate-300 bg-white p-1.5"
                    >
                      {!productForPackItem(it) && <option value="" disabled>Produit absent du catalogue · choisissez-en un</option>}
                      {products.map(p => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                    </select>
                    {(productForPackItem(it)?.variants.length || 0) > 1 && <select value={it.variant || ''} onChange={event => setItems(current => current.map((item, index) => index === idx ? { ...item, variant: event.target.value } : item))} className="max-w-36 rounded-lg border border-slate-300 bg-white p-1.5 text-[11px]">
                      {productForPackItem(it)?.variants.map(variant => <option key={variant.label} value={variant.label}>{variant.label}</option>)}
                    </select>}
                    <input
                      type="number"
                      min="1"
                      step="1"
                      value={it.quantity || ''}
                      onChange={(e) => {
                        const newItems = [...items];
                        newItems[idx].quantity = Number(e.target.value);
                        setItems(newItems);
                      }}
                      className="w-16 p-1.5 border border-slate-300 rounded-lg text-center font-mono"
                    />
                    {items.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setItems(items.filter((_, i) => i !== idx))}
                        className="p-1 text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>

              <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 p-3">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-semibold text-emerald-950">Valeur des articles au catalogue</span>
                  <strong className="font-mono text-emerald-900">{packCatalogValue.toLocaleString('fr-FR')} FCFA</strong>
                </div>
                {unpricedItemCount > 0 && <p className="mt-1 text-[10px] text-amber-800">{unpricedItemCount} ligne(s) sont sans prix catalogue ; le total calculé est incomplet.</p>}
                <label className="mt-3 block font-semibold text-slate-700">Prix final du pack (FCFA)
                  <input type="number" min="0" step="1" required value={price} onChange={event => setPrice(event.target.value)} className="mt-1 w-full rounded-xl border border-emerald-200 bg-white p-2.5 font-mono text-sm font-bold text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100" />
                </label>
                {packCatalogValue > 0 && Number(price) < packCatalogValue && <p className="mt-1 text-[10px] font-semibold text-emerald-700">Économie client : {(packCatalogValue - Number(price)).toLocaleString('fr-FR')} FCFA par rapport à la valeur catalogue.</p>}
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  disabled={savingPack}
                  className="px-3 py-1.5 border border-slate-200 text-slate-600 rounded-xl cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={photoBusy || savingPack || items.length === 0}
                  className="px-4 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl cursor-pointer shadow-xs disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingPack ? 'Enregistrement…' : 'Enregistrer'}
                </button>
              </div>
            </form>
          </div>
        </div>
      ), document.body)}
    </div>
  );
};
