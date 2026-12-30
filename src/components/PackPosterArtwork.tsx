import React from 'react';
import { PackageOpen } from 'lucide-react';
import type { Pack, Product } from '../types';

interface PackPosterArtworkProps {
  pack: Pack;
  products: Product[];
  className?: string;
}

function resolveProduct(packItem: Pack['items'][number], products: Product[]): Product | undefined {
  return products.find(product => packItem.productId && product.id === packItem.productId)
    || products.find(product => product.name === packItem.productName);
}

export const PackPosterArtwork: React.FC<PackPosterArtworkProps> = ({ pack, products, className = '' }) => {
  const [area, detail] = pack.title.split('·').map(value => value.trim());
  const layout = pack.posterLayout === 1 || pack.posterLayout === 2 ? pack.posterLayout : 4;
  const posterItems = pack.items.slice(0, layout);

  return (
    <div
      className={`relative isolate flex min-h-[218px] flex-col overflow-hidden rounded-[1.35rem] border border-[#d9e6dd] bg-[#f7f8f2] p-3 text-left sm:min-h-[232px] sm:p-3.5 ${className}`}
      aria-label={`Affiche du pack ${pack.title}, ${layout} photo${layout > 1 ? 's' : ''} présentée${layout > 1 ? 's' : ''}`}
    >
      <div aria-hidden="true" className="pointer-events-none absolute -right-12 -top-16 -z-10 h-40 w-40 rounded-full bg-[#f2d783]/45 blur-2xl" />
      <div aria-hidden="true" className="pointer-events-none absolute -bottom-16 -left-12 -z-10 h-40 w-40 rounded-full bg-[#b9d9c6]/55 blur-2xl" />

      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-col items-center">
          <img
            src="/gloryday-logo-transparent.png"
            alt="Logo Gloryday"
            className="h-8 w-8 object-contain sm:h-9 sm:w-9"
            loading="lazy"
            decoding="async"
          />
          <span className="-mt-0.5 text-[7px] font-extrabold tracking-[0.2em] text-[#176544] sm:text-[8px]">PHARMA</span>
        </div>
        <span className="shrink-0 rounded-full border border-[#c8dfd1] bg-white/85 px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.13em] text-[#176544]">
          Sélection Gloryday
        </span>
      </div>

      <div className="mt-2">
        <p className="text-[9px] font-extrabold uppercase tracking-[0.19em] text-[#176544]">
          Pack médical · {area || 'Gloryday'}
        </p>
        <h3 className="mt-1 line-clamp-2 text-[18px] font-extrabold leading-[1.08] tracking-[-0.025em] text-[#152920] sm:text-[20px]">
          {detail || pack.title}
        </h3>
      </div>

      <div className={`mt-3 grid flex-1 gap-2 ${layout === 1 ? 'grid-cols-1' : 'grid-cols-2'}`} aria-hidden="true">
        {posterItems.map((item, index) => {
          const product = resolveProduct(item, products);
          const image = index === 0 && pack.image ? pack.image : product?.image || product?.thumbnailUrl;
          return (
            <div
              key={`${item.productId || item.productName}-${index}`}
              className={`relative flex items-center justify-center overflow-hidden rounded-xl border border-white bg-white/90 p-1.5 shadow-[0_2px_10px_rgba(21,41,32,0.045)] ${layout === 1 ? 'min-h-[118px] sm:min-h-[132px]' : 'min-h-[66px] sm:min-h-[72px]'}`}
            >
              <span className="absolute left-1.5 top-1.5 z-10 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#176544] px-1 text-[8px] font-extrabold text-white">
                {String(index + 1).padStart(2, '0')}
              </span>
              {image ? (
                <img
                  src={image}
                  alt=""
                  className={`${layout === 1 ? 'h-[104px] sm:h-[118px]' : 'h-[56px] sm:h-[62px]'} w-full object-contain`}
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <PackageOpen className="h-7 w-7 text-[#a6b9ad]" strokeWidth={1.5} />
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#dce8df] pt-2">
        <span className="text-[10px] font-bold text-[#3f5649]">{pack.items.length} articles dans la sélection</span>
        <span className="text-[9px] font-extrabold uppercase tracking-[0.15em] text-[#9a781d]">Gloryday Pharma · Gabon</span>
      </div>
    </div>
  );
};
