import React, { useEffect, useState } from 'react';
import type { Product } from '../types';
import { getProductBrand, NEUTRAL_PRODUCT_IMAGE_URL } from '../utils/productBrandMetadata';

export function hasKnownProductBrand(product: Product): boolean {
  return Boolean(getProductBrand(product));
}

type IllustrationKind = 'test' | 'reagent' | 'suture' | 'paper' | 'microscope' | 'centrifuge' | 'monitor' | 'imaging' | 'furniture' | 'pressure' | 'stethoscope' | 'syringe' | 'glove' | 'mask' | 'oxygen' | 'supply';

function getIllustrationKind(product: Product): IllustrationKind {
  const text = `${product.name} ${product.category} ${product.subcategory || ''}`.toLocaleLowerCase('fr');
  if (/cassette|test rapide|\btdr\b|hiv|hbs|hepat|hépat|malaria|palud|rub[eé]ole|toxoplas|sickle|syphilis|hcg|chlamyd|pylori/.test(text)) return 'test';
  if (/r[eé]actif|latex|calibr|contr[oô]le|colorant|solution|diluant|lyse|g[eé]lose|milieu de culture|flacon|javel|d[eé]sinfect|antisept/.test(text)) return 'reagent';
  if (/vicryl|suture|catgut|polyglactin|fil de/.test(text)) return 'suture';
  if (/papier thermique|film [eé]chograph|upp-110|rouleau thermique/.test(text)) return 'paper';
  if (/seringue|aiguille|canule|cath[eé]ter|perfusion|inject/.test(text)) return 'syringe';
  if (/gant|glove/.test(text)) return 'glove';
  if (/masque|mask|bavette/.test(text)) return 'mask';
  if (/oxyg[eè]ne|oxyg[eè]n|lunette nasale|canule nasale|bouteille d'oxyg/.test(text)) return 'oxygen';
  if (/tensiom[eè]tre|sphygmomanom[eè]tre|brassard/.test(text)) return 'pressure';
  if (/st[eé]thoscope/.test(text)) return 'stethoscope';
  if (/microscope/.test(text)) return 'microscope';
  if (/centrifuge/.test(text)) return 'centrifuge';
  if (/lit m[eé]dical|table d'examen|brancard|fauteuil|mobilier/.test(text)) return 'furniture';
  if (/[eé]chograph|doppler/.test(text)) return 'imaging';
  if (/moniteur|analyseur|[eé]lectrocardiographe|\becg\b|d[eé]fibrill|incubateur|automate|appareil|[eé]quipement/.test(text)) return 'monitor';
  return 'supply';
}

function NeutralIllustration({ kind }: { kind: ReturnType<typeof getIllustrationKind> }) {
  const accent = kind === 'test' ? '#0d44e8' : kind === 'reagent' ? '#0f9f86' : kind === 'suture' ? '#8b5cf6' : '#0d44e8';

  return (
    <svg viewBox="0 0 240 180" role="img" aria-label="Illustration neutre du type de produit" className="h-full w-full">
      <rect x="0" y="0" width="240" height="180" rx="18" fill="#f8fafc" />
      <circle cx="120" cy="78" r="54" fill={accent} opacity="0.07" />
      {kind === 'test' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round">
          <rect x="57" y="43" width="82" height="77" rx="8" fill="white" />
          <path d="M57 60h82" stroke={accent} />
          <rect x="72" y="73" width="53" height="20" rx="3" fill="#f1f5f9" />
          <path d="M89 78v10m15-10v10" stroke={accent} strokeWidth="4" />
          <rect x="125" y="91" width="63" height="31" rx="9" fill="white" />
          <rect x="139" y="99" width="25" height="10" rx="2" fill="#e2e8f0" />
          <circle cx="177" cy="106" r="4" fill={accent} stroke="none" />
        </g>
      )}
      {kind === 'reagent' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round">
          <path d="M102 42h36v16l10 11v46a9 9 0 0 1-9 9h-38a9 9 0 0 1-9-9V69l10-11z" fill="white" />
          <path d="M102 53h36m-42 27h48" stroke={accent} />
          <rect x="105" y="83" width="30" height="22" rx="3" fill="#f1f5f9" />
          <path d="M112 91h16m-16 7h12" stroke={accent} strokeWidth="2" />
        </g>
      )}
      {kind === 'suture' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round" fill="white">
          <rect x="73" y="42" width="94" height="85" rx="10" />
          <path d="M73 61h94" stroke={accent} />
          <circle cx="120" cy="91" r="20" fill="#f8fafc" />
          <path d="M120 71v40m-20-20h40m-34-14 28 28m0-28-28 28" stroke={accent} strokeWidth="2" />
          <path d="M138 107c18 9 18 19 34 16" fill="none" stroke={accent} strokeWidth="2" />
        </g>
      )}
      {kind === 'paper' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round">
          <path d="M70 67h82a10 10 0 0 1 10 10v35H80a10 10 0 0 1-10-10z" fill="white" />
          <path d="M70 67a22 22 0 0 1 44 0v45" fill="#e2e8f0" />
          <ellipse cx="92" cy="67" rx="22" ry="10" fill="white" />
          <path d="M95 113h72v14H95a7 7 0 0 1 0-14z" fill="white" />
          <path d="M108 117h18m-18 6h38" stroke={accent} strokeWidth="2" />
        </g>
      )}
      {kind === 'microscope' && (
        <g stroke="#64748b" strokeWidth="4" strokeLinejoin="round" fill="white">
          <path d="M98 42l20-9 16 35-20 9z" />
          <path d="M122 75c17 6 22 17 16 33-6 12-18 18-31 18" fill="none" stroke={accent} />
          <path d="M101 87h42m-49 16h54M91 128h68m-47-20v20" />
          <rect x="79" y="128" width="92" height="9" rx="4" fill="#e2e8f0" />
        </g>
      )}
      {kind === 'centrifuge' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round">
          <path d="M67 82a53 53 0 0 1 106 0v34a13 13 0 0 1-13 13H80a13 13 0 0 1-13-13z" fill="white" />
          <path d="M76 80a44 30 0 0 1 88 0" fill="#eff6ff" />
          <circle cx="120" cy="80" r="19" fill="white" />
          <path d="M120 61v38m-18-19h36" stroke={accent} strokeWidth="2" />
          <rect x="89" y="104" width="39" height="14" rx="3" fill="#e2e8f0" />
          <circle cx="145" cy="111" r="5" fill={accent} stroke="none" />
        </g>
      )}
      {kind === 'imaging' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round">
          <rect x="67" y="39" width="99" height="70" rx="7" fill="white" />
          <rect x="77" y="49" width="79" height="48" rx="3" fill="#eff6ff" />
          <path d="M86 79c14-19 22 14 34-2s20-5 29-17" fill="none" stroke={accent} strokeWidth="4" />
          <path d="M116 109v18m-23 0h46" />
          <path d="M173 63c10 4 11 17 5 25l-7 11" fill="none" stroke={accent} strokeWidth="4" />
          <circle cx="169" cy="103" r="5" fill="white" stroke={accent} />
        </g>
      )}
      {kind === 'furniture' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round" fill="white">
          <path d="M63 88h112v32H63z" />
          <path d="M63 86V70h26a15 15 0 0 1 15 15v3m71 0V73" />
          <path d="M73 120v17m92-17v17m-99 0h13m78 0h13" />
          <path d="M105 90h46v27h-46z" fill="#eff6ff" />
          <circle cx="69" cy="140" r="5" fill="#e2e8f0" /><circle cx="169" cy="140" r="5" fill="#e2e8f0" />
        </g>
      )}
      {kind === 'pressure' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round">
          <rect x="109" y="48" width="70" height="63" rx="10" fill="white" />
          <rect x="120" y="58" width="48" height="28" rx="4" fill="#eff6ff" />
          <path d="M128 76h7l5-10 7 16 5-8h8" fill="none" stroke={accent} strokeWidth="2" />
          <circle cx="143" cy="98" r="5" fill={accent} stroke="none" />
          <path d="M108 83H83a17 17 0 0 0 0 34h20a14 14 0 0 0 14-14" fill="#e2e8f0" />
        </g>
      )}
      {kind === 'stethoscope' && (
        <g stroke="#64748b" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M77 50v34a35 35 0 0 0 70 0V50" />
          <path d="M112 119v5a22 22 0 0 0 44 0v-13" stroke={accent} />
          <circle cx="157" cy="105" r="10" fill="white" stroke={accent} />
          <path d="M70 45h14m-14 0v11m77-11h14m-14 0v11" />
        </g>
      )}
      {kind === 'syringe' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
          <path d="m79 119 62-62 25 25-62 62z" fill="white" />
          <path d="m101 118 39-39m-49 29 13 13m10-39 15 15m-6-26 15 15" stroke={accent} />
          <path d="m166 82 14 14m-103 45-15 15" />
        </g>
      )}
      {kind === 'glove' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round">
          <path d="M88 128c-8-4-12-12-12-24V76c0-7 10-8 12-1l4 15V58c0-8 12-8 12 0v29V51c0-8 12-8 12 0v36V56c0-8 12-8 12 0v39l4-18c2-8 13-5 11 3l-8 35c-3 12-12 18-26 18H98z" fill="white" />
          <path d="M153 122c10-7 15-17 15-29V74c0-7 10-8 12-1l2 13V57c0-8 12-8 12 0v28V50c0-8 12-8 12 0v37V55c0-8 12-8 12 0v43l4-17c2-8 13-5 11 3l-8 34c-3 12-12 18-26 18h-17" transform="translate(-20 0) scale(.85 1)" fill="#eff6ff" stroke={accent} />
        </g>
      )}
      {kind === 'mask' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round" fill="white">
          <path d="M76 64h88v58H76z" />
          <path d="M76 76h88m-88 14h88m-88 14h88" stroke={accent} strokeWidth="2" />
          <path d="M76 73c-17-1-17 37 0 38m88-38c17-1 17 37 0 38" fill="none" />
        </g>
      )}
      {kind === 'oxygen' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round">
          <path d="M95 49h49v82a12 12 0 0 1-12 12h-25a12 12 0 0 1-12-12z" fill="white" />
          <path d="M108 49V39h24v10m-30 29h36" stroke={accent} />
          <path d="M120 78v37m-15-20h30" stroke={accent} strokeWidth="2" />
          <path d="M144 62h23v21" fill="none" />
        </g>
      )}
      {kind === 'monitor' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round">
          <rect x="60" y="42" width="120" height="72" rx="9" fill="white" />
          <rect x="73" y="54" width="94" height="46" rx="4" fill="#eff6ff" />
          <path d="M86 84c10-21 19 15 29-3s16-10 24-15 12 2 18-5" fill="none" stroke={accent} strokeWidth="4" />
          <path d="M120 114v17m-27 0h54" />
        </g>
      )}
      {kind === 'supply' && (
        <g stroke="#64748b" strokeWidth="3" strokeLinejoin="round">
          <path d="m76 67 44-23 44 23v49l-44 23-44-23z" fill="white" />
          <path d="m76 67 44 24 44-24m-44 24v48" fill="none" />
          <path d="M106 61h28" stroke={accent} strokeWidth="5" />
        </g>
      )}
      <text x="120" y="162" textAnchor="middle" fill="#64748b" fontSize="10" fontFamily="sans-serif" fontWeight="700" letterSpacing="1.2">
        ILLUSTRATION INDICATIVE
      </text>
    </svg>
  );
}

interface ProductImageProps {
  product: Product;
  src?: string;
  fallbackSrcs?: string[];
  className?: string;
  imageClassName?: string;
}

/** Shows the product photo, or an honestly labelled neutral illustration until one is added. */
export function ProductImage({ product, src, fallbackSrcs = [], className = '', imageClassName = '' }: ProductImageProps) {
  const imageCandidates = Array.from(new Set([
    src,
    product.image,
    product.thumbnailUrl,
    ...fallbackSrcs,
    ...(product.galleryImages || [])
  ].filter((candidate): candidate is string => typeof candidate === 'string' && candidate.length > 0 &&
    candidate.split(/[?#]/, 1)[0] !== NEUTRAL_PRODUCT_IMAGE_URL &&
    !candidate.split(/[?#]/, 1)[0].endsWith(NEUTRAL_PRODUCT_IMAGE_URL))));
  const candidatesKey = imageCandidates.join('\u0000');
  const [failedSources, setFailedSources] = useState<string[]>([]);
  const [loadedSource, setLoadedSource] = useState('');

  useEffect(() => {
    setFailedSources([]);
    setLoadedSource('');
  }, [candidatesKey]);

  const selectedSrc = imageCandidates.find(candidate => !failedSources.includes(candidate));
  const hasWorkingImage = Boolean(selectedSrc);
  const imageIsLoaded = Boolean(selectedSrc && selectedSrc === loadedSource);
  const branded = hasKnownProductBrand(product);
  const illustrationKind = getIllustrationKind(product);

  return (
    <div className={`flex items-center justify-center overflow-hidden ${className || 'h-full w-full'}`}>
      <div className="relative flex h-full w-full items-center justify-center overflow-hidden bg-slate-50">
        {hasWorkingImage ? (
          <>
            {!imageIsLoaded && <NeutralIllustration kind={illustrationKind} />}
            <img
              src={selectedSrc}
              alt={product.name}
              loading="lazy"
              decoding="async"
              onLoad={() => selectedSrc && setLoadedSource(selectedSrc)}
              onError={() => selectedSrc && setFailedSources(current => current.includes(selectedSrc) ? current : [...current, selectedSrc])}
              className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-200 ${imageIsLoaded ? 'opacity-100' : 'opacity-0'} ${imageClassName}`}
            />
          </>
        ) : (
          <>
            <NeutralIllustration kind={illustrationKind} />
            {branded && (
              <span className="absolute bottom-1 left-1 right-1 rounded bg-white/95 px-1 py-0.5 text-center text-[8px] font-bold text-amber-800 shadow-sm">
                Photo fabricant à confirmer
              </span>
            )}
          </>
        )}
      </div>
    </div>
  );
}
