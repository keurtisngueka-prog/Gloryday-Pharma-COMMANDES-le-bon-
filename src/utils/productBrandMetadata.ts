import type { Product } from '../types';

export const NEUTRAL_PRODUCT_IMAGE_URL = '/images/products/illustration-neutre.svg';

export interface CuratedProductImage {
  imageUrl: string;
  sourceUrl: string;
  fallbackImageUrls?: string[];
}

export interface CuratedProductNotice {
  pdfUrl: string;
  pdfName: string;
}

const BRAND_MARKERS: Array<[RegExp, string]> = [
  [/\bPROMED\b/i, 'Promed'],
  [/\bMONLABTEST\b/i, 'MonlabTest'],
  [/\bMONLAB\b/i, 'Monlab'],
  [/\bALL\s*TEST\b/i, 'AllTest'],
  [/\bBIOLINE\b/i, 'Bioline'],
  [/\bABBOTT\b/i, 'Abbott'],
  [/\bBIOLAB\b/i, 'Biolab'],
  [/\bBIOMEDICS\b/i, 'Biomedics'],
  [/\bHIGHTOP\b/i, 'Hightop'],
  [/\bMERISCREEN\b/i, 'MeriScreen'],
  [/\bSD\s*BIOSENSOR\b/i, 'SD Biosensor'],
  [/\bJUSCHEK\b/i, 'JusChek'],
  [/\bMML\b/i, 'MML'],
  [/\bVICRYL\b/i, 'Vicryl'],
  [/\bSONY\b/i, 'Sony'],
  [/\bMOUNTAINMED\b/i, 'MountainMed'],
  [/\bSWE[- ]?CHECK\b/i, 'SWE-CHECK'],
  [/\bPRIMED\b/i, 'Primed'],
];

function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleUpperCase('fr');
}

/** Reads a brand written in the product name without guessing the product's photo. */
export function inferProductBrand(name: string): string | undefined {
  const foldedName = fold(name);
  if (/SICKLE\s*SCAN/.test(foldedName)) return 'Sickle SCAN';
  if (/\bDETERMINE\b/.test(foldedName)) return 'Determine';
  if (/\bBIOLINE\b/.test(foldedName) || (/\bABBOTT\b/.test(foldedName) && /MALARIA/.test(foldedName))) return 'Bioline';
  return BRAND_MARKERS.find(([marker]) => marker.test(name))?.[1];
}

/** Manufacturer names support internal matching; client cards show only the brand. */
export function inferProductManufacturer(name: string, brand?: string): string | undefined {
  const foldedName = fold(name);
  const foldedBrand = fold(brand || inferProductBrand(name) || '');

  if (foldedBrand === 'PROMED') {
    const confirmedEgensProduct =
      /BANDELETTE\s+GLYCEMIE/.test(foldedName) ||
      /BANDELETTE\s+HEMOGLOBINE/.test(foldedName) ||
      /CHLAMYDIAE?/.test(foldedName) ||
      /HEPATITE\s+[BC]|HBS\s*AG|HBSAG|\bHCV\b/.test(foldedName) ||
      /MALARIA.*P\.?\s*F.*PAN/.test(foldedName) ||
      /TOXO/.test(foldedName);
    return confirmedEgensProduct ? 'Nantong Egens Biotechnology Co., Ltd.' : undefined;
  }

  if (foldedBrand === 'DETERMINE' || foldedBrand === 'ABBOTT') return 'Abbott Diagnostics Medical Co., Ltd.';
  if (foldedBrand === 'SICKLE SCAN') return 'BioMedomics, Inc.';
  if (foldedBrand === 'BIOLINE') return 'Abbott Diagnostics Korea Inc.';
  if (foldedBrand === 'ALLTEST' || foldedBrand === 'JUSCHEK') return 'Hangzhou AllTest Biotech Co., Ltd.';
  if (foldedBrand === 'MONLAB' || foldedBrand === 'MONLABTEST') return 'Monlab S.L.';
  if (foldedBrand === 'BIOLAB') return 'Biolab Diagnostics (I) Pvt. Ltd.';
  if (foldedBrand === 'HIGHTOP') return 'Qingdao Hightop Biotech Co., Ltd.';
  if (foldedBrand === 'MERISCREEN') return 'Meril Diagnostics Private Limited';
  if (foldedBrand === 'SD BIOSENSOR') return 'SD Biosensor, Inc.';
  if (foldedBrand === 'VICRYL') return 'Ethicon';
  if (foldedBrand === 'SONY') return 'Sony';
  return undefined;
}

export function getProductBrand(product: Pick<Product, 'name' | 'brand'>): string | undefined {
  return product.brand?.trim() || inferProductBrand(product.name);
}

type ProductImageRule = {
  pattern: RegExp;
  image: string;
  source: string;
};

const image = (file: string, source: string): CuratedProductImage => ({
  imageUrl: `/images/products/${file}`,
  sourceUrl: source,
});

const BRAND_IMAGE_RULES: Array<ProductImageRule & { brand: string }> = [
  // Visuel neutre de la cassette combinée IgG/IgM (aucune marque imprimée sur la cassette).
  { brand: 'PROMED', pattern: /CHLAMYDIAE?.*IG\s*G.*IG\s*M/, image: 'chlamydia-igg-igm-cassette-neutre.png', source: 'https://orthomedical237.com/produits/test-rapide-chlamydia-igg-igm/' },
  { brand: 'PROMED', pattern: /HBS\s*AG|HBSAG|HEPATITE\s*B/, image: 'promed-hbsag-local.jpg', source: 'https://global.egens-bio.com/' },
  { brand: 'PROMED', pattern: /HEPATITE\s*C|\bHCV\b/, image: 'promed-hcv-local.webp', source: 'https://global.egens-bio.com/' },
  { brand: 'ALLTEST', pattern: /HBS\s*AG|HBSAG|HEPATITE\s*B/, image: 'alltest-hbsag-local.png', source: 'https://alltest.com.sg/products/alltest-hbsag-rapid-test-cassette-5-tests' },
  { brand: 'ALLTEST', pattern: /HEPATITE\s*C|\bHCV\b/, image: 'alltest-hcv-local.png', source: 'https://alltest.com.sg/products/alltest-hcv-rapid-test-cassette-5-tests' },
  { brand: 'ALLTEST', pattern: /HIV.*P24|P24.*HIV/, image: 'alltest-hiv-p24-local.jpg', source: 'https://en.alltests.com.cn/Home/ProductInfo/773' },
  { brand: 'ALLTEST', pattern: /RUBEOLE/, image: 'alltest-rubella-local.jpg', source: 'https://www.alltests.com.cn/Mobile/ProductInfo/976' },
  { brand: 'ALLTEST', pattern: /SYPHILIS/, image: 'alltest-syphilis-local.png', source: 'https://alltest.com.sg/products/alltest-syphilis-rapid-test-cassette-5-tests' },
  { brand: 'ALLTEST', pattern: /TOXO|TOXOPLASMA/, image: 'alltest-toxo-local.jpg', source: 'https://www.alltests.com.cn/Home/ProductInfo/18' },
  { brand: 'BIOLAB', pattern: /HBS\s*AG|HBSAG|HEPATITE\s*B/, image: 'biolab-hbsag-local.png', source: 'https://www.biolabdiagnostics.net/hepatitis.html' },
  { brand: 'BIOLAB', pattern: /HEPATITE\s*C|\bHCV\b/, image: 'biolab-hcv-local.png', source: 'https://biolabdiagnostics.com/rapid-hcv-kit' },
  { brand: 'BIOLAB', pattern: /CREATININE/, image: 'biolab-creatinine-kit-local.png', source: 'https://www.biolabdiagnostics.net/test-kit.html' },
  { brand: 'BIOLAB', pattern: /SICKLE|DR\.?EPANOCYTOSE/, image: 'biolab-sickle-local.png', source: 'https://www.biolabdiagnostics.net/sickle-cell-anemia.html' },
  { brand: 'BIOLAB', pattern: /WIDAL|FELIX|FELIX/, image: 'biolab-widal-local.png', source: 'https://biolabdiagnostics.com/immuno-serology-reagents' },
  { brand: 'BIOLINE', pattern: /MALARIA/, image: 'bioline-malaria-pf-pan-local.webp', source: 'https://www.globalpointofcare.abbott/my/en/product-details/bioline-malaria-ag-p-f-pan.html' },
  { brand: 'ABBOTT', pattern: /DETERMINE.*EARLY|EARLY.*DETECT/, image: 'determine-hiv-early-detect-local.jpg', source: 'https://www.globalpointofcare.abbott/en/product-details/determine-hiv-early-detect.html' },
  { brand: 'DETERMINE', pattern: /EARLY|DETECT/, image: 'determine-hiv-early-detect-local.jpg', source: 'https://www.globalpointofcare.abbott/en/product-details/determine-hiv-early-detect.html' },
  { brand: 'ABBOTT', pattern: /HIV/, image: 'determine-hiv-1-2-set-local.jpg', source: 'https://www.globalpointofcare.abbott/en/product-details/determine-hiv-1-2.html' },
  { brand: 'DETERMINE', pattern: /HIV/, image: 'determine-hiv-1-2-set-local.jpg', source: 'https://www.globalpointofcare.abbott/en/product-details/determine-hiv-1-2.html' },
  { brand: 'HIGHTOP', pattern: /HEPATITE\s*C|\bHCV\b/, image: 'hightop-hcv-rapid-test.png', source: 'https://www.hightopbio.com/productlist_92/183.html' },
  { brand: 'JUSCHEK', pattern: /PYLORI|HELICOBACTER/, image: 'juschek-h-pylori-local.jpg', source: 'https://metzecare.com/es/products/test-rapide-helicobacter-pylori' },
  { brand: 'MERISCREEN', pattern: /HIV/, image: 'meriscreen-hiv-1-2-wb.png', source: 'https://www.merillife.com/our-products/who-pq-products/who-meriscreen-hiv-1-2-wb' },
  { brand: 'MERISCREEN', pattern: /SICKLE|SICKLE\s*CELL|HBS/, image: 'meriscreen-sickle-cell-local.png', source: 'https://agilehealthcare.shop/products/sickleceii-25t' },
  { brand: 'SICKLE SCAN', pattern: /SICKLE\s*SCAN/, image: 'biomedomics-sickle-scan-local.png', source: 'https://www.biomedomics.com/products/hematology/sicklescan-2-2/' },
  { brand: 'SD BIOSENSOR', pattern: /MALARIA/, image: 'sd-biosensor-malaria-25t-local.jpg', source: 'https://www.sdbiosensor.com/product/product_view?product_no=227' },
  { brand: 'VICRYL', pattern: /POLYGLACTIN|VICRYL/, image: 'vicryl-polyglactin-local.jpg', source: 'https://www.jnjmedtech.com/en-US/product/vicryl-absorbable-suture' },
  { brand: 'SONY', pattern: /UPP[-\s]*110[-\s]*HG\b/, image: 'sony-upp-110hg-local.jpg', source: 'https://pro.sony/en_GB/products/medical-printers/upp-110hg' },
  { brand: 'SONY', pattern: /UPP[-\s]*110[-\s]*S\b/, image: 'sony-upp-110s-local.jpg', source: 'https://pro.sony/en_GB/products/medical-printers/upp-110s' },
  { brand: 'MONLAB', pattern: /ASO\s*LATEX/, image: 'monlab-aso-latex-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLABTEST', pattern: /ASO\s*LATEX/, image: 'monlab-aso-latex-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLAB', pattern: /ANTIGEN\s*BACTERIEN/, image: 'monlab-bacterial-antigens-local.png', source: 'https://monlabdiagnostica.com/en/products/microbiology/' },
  { brand: 'MONLABTEST', pattern: /ANTIGEN\s*BACTERIEN/, image: 'monlab-bacterial-antigens-local.png', source: 'https://monlabdiagnostica.com/en/products/microbiology/' },
  { brand: 'MONLAB', pattern: /CALCIUM\s*ARSENAZO/, image: 'monlab-calcium-arsenazo-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLABTEST', pattern: /CALCIUM\s*ARSENAZO/, image: 'monlab-calcium-arsenazo-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLAB', pattern: /CFAS|MULTICALIBATOR|MULTICALIBRATOR/, image: 'monlab-cfas-local.png', source: 'https://monlab.com/document/Bioquimica/Calibradores/IFU%20Multicalibrador%20CFAS%20monlabtest%20EN.pdf' },
  { brand: 'MONLABTEST', pattern: /CFAS|MULTICALIBATOR|MULTICALIBRATOR/, image: 'monlab-cfas-local.png', source: 'https://monlab.com/document/Bioquimica/Calibradores/IFU%20Multicalibrador%20CFAS%20monlabtest%20EN.pdf' },
  { brand: 'MONLAB', pattern: /CREATININE/, image: 'monlab-creatinine-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLABTEST', pattern: /CREATININE/, image: 'monlab-creatinine-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLAB', pattern: /CRP\s*LATEX/, image: 'monlab-crp-latex-local.jpeg', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLABTEST', pattern: /CRP\s*LATEX/, image: 'monlab-crp-latex-local.jpeg', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLABTEST', pattern: /FR.?LATEX/, image: 'flacons-reactifs-neutres.webp', source: 'https://www.monlab.com/document/Microbiologia/Serologia%20reumatica/IFU%20RF%20latex%20monlabtest%20EN.pdf' },
  { brand: 'MONLAB', pattern: /GGT|G[-\s]*GT|GAMMA\s*GT/, image: 'monlab-ggt-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLABTEST', pattern: /GGT|G[-\s]*GT|GAMMA\s*GT/, image: 'monlab-ggt-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLAB', pattern: /HCG/, image: 'monlab-hcg-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLABTEST', pattern: /HCG/, image: 'monlab-hcg-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLAB', pattern: /CHOLESTEROL\s*(HDL|LDL)|HDL|LDL/, image: 'monlab-hdl-ldl-catalog.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLABTEST', pattern: /CHOLESTEROL\s*(HDL|LDL)|HDL|LDL/, image: 'monlab-hdl-ldl-catalog.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLAB', pattern: /CONTROLE\s*NORMAL|CONTROL\s*NORMAL/, image: 'monlab-normal-control-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLABTEST', pattern: /CONTROLE\s*NORMAL|CONTROL\s*NORMAL/, image: 'monlab-normal-control-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLAB', pattern: /CONTROLE\s*PATHOLOGIQUE|CONTROL\s*PATHOLOGICAL/, image: 'monlab-pathological-control-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLABTEST', pattern: /CONTROLE\s*PATHOLOGIQUE|CONTROL\s*PATHOLOGICAL/, image: 'monlab-pathological-control-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { brand: 'MONLAB', pattern: /UREE|UREA/, image: 'monlab-urea-catalog.png', source: 'https://monlab.com/document/Bioquimica/Bioquimica%20rutina/Substratos/IFU%20Urea%20monlabtest.pdf' },
  { brand: 'MONLABTEST', pattern: /UREE|UREA/, image: 'monlab-urea-catalog.png', source: 'https://monlab.com/document/Bioquimica/Bioquimica%20rutina/Substratos/IFU%20Urea%20monlabtest.pdf' },
  { brand: 'MONLAB', pattern: /WAALER|WR\s*ROSE/, image: 'monlab-wr-rose-local.jpg', source: 'https://monlab.com/index.php/es/productos-monlab/bioquimica/sobrecargas-orales/56-productos/microbiologia/227-wr-rose.html' },
  { brand: 'MONLABTEST', pattern: /WAALER|WR\s*ROSE/, image: 'monlab-wr-rose-local.jpg', source: 'https://monlab.com/index.php/es/productos-monlab/bioquimica/sobrecargas-orales/56-productos/microbiologia/227-wr-rose.html' },
];

const LEGACY_PRODUCT_IMAGE_RULES: ProductImageRule[] = [
  { pattern: /ABAISE.?LANGUE|SPATULE\s+D.?AYRE/, image: 'abaisses-langue-generic.jpg', source: 'https://premierssoinsgm.ca/products/abaisse-langue-medical-bois' },
  { pattern: /PONCTION\s+LOMBAIRE/, image: 'aiguilles-prelevement-papillon-generiques.webp', source: 'https://www.mekonmd.com/syringe-and-needles-16037649694022861.html' },
  { pattern: /AIGUILLE|LANCETTE/, image: 'seringues-tailles-assortiment.jpg', source: 'https://www.mekonmd.com/syringe-and-needles-16037649694022861.html' },
  { pattern: /ANSE\s+D.?INOCULATION|OSES\s*\(/, image: 'cannule-nasale-oxygene-generic.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /BANDE\s*CREPE|VELPEAU/, image: 'bande-crepe-neutre.png', source: 'https://www.weroswiss.com/universal-bandages/3915' },
  { pattern: /BRACELET\s+D.?IDENTIFICATION/, image: 'bracelet-identification-neutre.webp', source: 'https://fr.made-in-china.com/co_hopemedical/product_Cheap-Hospital-Patients-Identification-Band-ID-Bracelet_ysoiiiesyg.html' },
  { pattern: /PETRI|GEOSE/, image: 'boites-petri-generiques.jpg', source: 'https://www.joom.com/tr/products/64d5557b3fed9d018db8865e' },
  { pattern: /BLOUSE|CASAQUE|PYJAMA|TABLIER|CHARLOTTE|SUR.?CHAUSSURES/, image: 'blouse-chirurgicale-generique.jpg', source: 'https://www.master-frank.com/' },
  { pattern: /CANULE\s+DE\s+GUEDEL/, image: 'canules-guedel-generiques.jpg', source: 'https://www.consomed.fr/materiel-de-secours-oxygenotherapie-accessoire-d-oxygenotherapie/1505-canules-de-guedel' },
  { pattern: /CATHLON|CANULES?\s+IV|CATHETER\s*IV/, image: 'canules-iv-generiques.jpg', source: 'https://www.orientmedicare.com/' },
  { pattern: /CUPILE\s*ECHANTILLON|POT\s*A\s*URINE|POT\s*A\s*COPROLOGIE|SPECIMEN\s*CUP/, image: 'pot-prelevement-neutre-plain.jpg', source: 'https://cnwtc2.en.made-in-china.com/product/eZgGrSPxgtcb/China-Disposable-Urine-Sample-Cups-Urine-Container-60ml-Urine-Specimen-Cup-for-Medical-Diagnosis.html' },
  { pattern: /CYTO.?BROSSE/, image: 'cytobrosse-endocervicale-neutre.jpg', source: 'https://us.edm-imaging.com/products/sterile-single-use-endocervical-brush-with-detachable-end' },
  { pattern: /DOIGTIER|GANT\s+D.?EXAMEN/, image: 'gant-examen-generic.jpg', source: 'https://www.medicalexpo.com/cat/gloves-medical-devices-L-782.html' },
  { pattern: /ECOUVILLON/, image: 'ecouvillon-tube-neutre.png', source: 'https://metzecare.com/products/ecouvillon-sterile-en-tube-unitaire' },
  { pattern: /ELECTRODE/, image: 'electrodes-ecg-neutres.png', source: 'https://www.innoqmed.com/id/en/product-detail/disposable-ecg-electrode' },
  { pattern: /EPICRANIEN|PRELEVEUR|PAPILLON/, image: 'aiguilles-prelevement-papillon-generiques.webp', source: 'https://www.mekonmd.com/syringe-and-needles-16037649694022861.html' },
  { pattern: /FIL\s*A\s*PEAU|NYLON/, image: 'vicryl-polyglactin-local.jpg', source: 'https://www.jnjmedtech.com/en-US/product/vicryl-absorbable-suture' },
  { pattern: /VICRYL|POLYGLACTIN/, image: 'vicryl-polyglactin-local.jpg', source: 'https://www.jnjmedtech.com/en-US/product/vicryl-absorbable-suture' },
  { pattern: /GANT\s*CHIRURGICAL|GANT\s+GYNECOLOGIQUE/, image: 'gant-chirurgical-sterile-generic.jpg', source: 'https://www.ansell.com/us/en/medical' },
  { pattern: /GANT.*NITRILE/, image: 'gant-examen-nitrile-generic.jpg', source: 'https://www.ansell.com/us/en/medical' },
  { pattern: /GANT/, image: 'gant-examen-generic.jpg', source: 'https://www.ansell.com/us/en/medical' },
  { pattern: /GARROT/, image: 'garrot-clip-neutre.webp', source: 'https://m.made-in-china.com/product/Allows-for-Easy-Operation-Plastic-Buckle-Tourniquet-Strap-with-Plastic-Clip-2005619125.html' },
  { pattern: /GAZE|COMPRESSE/, image: 'compresses-gaze-carrees-neutres.png', source: 'https://www.lcyw.com/product/medical-dressings/cotton-gauze-pads.html' },
  { pattern: /COTON.*BOULES|BOULES.*COTON/, image: 'coton-hydrophile-boules-neutre.png', source: 'https://www.surqui.com/producto/27/torunda-de-algodon' },
  { pattern: /COTON|GAZE.*ROULEAU/, image: 'coton-hydrophile-roll-neutre.webp', source: 'https://ajhdmedical.en.made-in-china.com/product/pdIfFTxJJckl/China-100-Cotton-Medical-Absorbent-Cotton-Wool-Surgical-Cotton-Rolls.html' },
  { pattern: /GEL\s+ECHOGRAPHIE/, image: 'gel-echographie-neutre.png', source: 'https://www.alibaba.com/showroom/ultrasound-gel.html' },
  { pattern: /GEL\s+HYDRO|ALCOOLIQUE/, image: 'gel-echographie-neutre.png', source: 'https://www.alibaba.com/showroom/ultrasound-gel.html' },
  { pattern: /LAME\s+BISTOURI/, image: 'lames-bistouri-generiques.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Scalpel_Blades.html' },
  { pattern: /LAME|LAMELLE|PLAQUE\s+OPAINE|CELLULE.*KOVAC/, image: 'lames-microscope-generiques.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Microscope_Slides.html' },
  { pattern: /LUNETTE\s*A\s*OXYGENE|CANULE\s*NASALE/, image: 'cannule-nasale-oxygene-generic.webp', source: 'https://isolationgown.en.made-in-china.com/product/eFRQyDgdAPWY/China-Hospital-Medical-Adult-Pediatric-Infant-Neonate-Soft-Tip-Nasal-Oxygen-Cannula.html' },
  { pattern: /MASQUE\s*A\s*OXYGENE/, image: 'masque-oxygene-generique.jpg', source: 'https://www.orientmedicare.com/oxygen-mask.html' },
  { pattern: /MASQUE\s*CHIRURGICAL/, image: 'masque-chirurgical-generic.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Disposable_Medical_Mask.html' },
  { pattern: /MICROTUBULE|EPPENDORF|EPPERNDORF/, image: 'tubes-prelevement-sanguin.webp', source: 'https://caremaxmedical.en.made-in-china.com/product/XBhxTAlLOIRk/China-Blood-Test-Tube-Hospital-Vacuum-Blood-Collection-Tube.html' },
  { pattern: /PAPIER\s*THERMIQUE\s*SONY.*UPP\s*110\s*HG/, image: 'sony-upp-110hg-local.jpg', source: 'https://pro.sony/en_GB/products/medical-printers/upp-110hg' },
  { pattern: /PAPIER\s*THERMIQUE\s*SONY.*UPP\s*110\s*S/, image: 'sony-upp-110s-local.jpg', source: 'https://pro.sony/en_GB/products/medical-printers/upp-110s' },
  { pattern: /PAPIER\s*THERMIQUE/, image: 'sony-upp-110s-local.jpg', source: 'https://pro.sony/en_GB/products/medical-printers/upp-110s' },
  { pattern: /PERFUSEUR|TRANSFUSEUR/, image: 'perfuseur-generique.jpg', source: 'https://www.orientmedicare.com/infusion-set.html' },
  { pattern: /PIPETTE\s*PASTEUR|PIPETTE/, image: 'cones-pipette-generiques.jpg', source: 'https://geb-bio.en.made-in-china.com/product/lOvGywrJnDkt/China-Clear-Yellow-Medical-Disposable-Pipette-Tips.html' },
  { pattern: /PLAQUE\s*MICROTITRATION|96\s*PUITS/, image: 'boites-petri-generiques.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/96_Well_Microplate.html' },
  { pattern: /POCHE\s*A\s*URINE/, image: 'pot-prelevement-neutre-plain.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Urine_Bag.html' },
  { pattern: /SPÉCULUM|SPECULUM/, image: 'speculum-vaginal-generique.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Vaginal_Speculum.html' },
  { pattern: /SERINGUE/, image: 'seringues-tailles-assortiment.jpg', source: 'https://www.mekonmd.com/syringe-and-needles-16037649694022861.html' },
  { pattern: /SONDE.*(ASPIRATION|TRACHEALE)|FOLEY|SONDE.*INTUBATION|SONDE.*NASOGASTRIQUE/, image: 'perfuseur-generique.jpg', source: 'https://www.orientmedicare.com/' },
  { pattern: /SONDE\s*VESICALE/, image: 'perfuseur-generique.jpg', source: 'https://www.orientmedicare.com/' },
  { pattern: /SPARADRAP|PANSEMENT/, image: 'gaze-medicale-generic.webp', source: 'https://www.mes-epi.fr/trousses-de-secours-et-soins/soins/compresses-bandes-et-sparadraps-c-2000.html' },
  { pattern: /DRAP\s+D.?EXAMEN/, image: 'table-examen-papier-neutre.webp', source: 'https://m.made-in-china.com/product/Wholesale-Disposable-Exam-Couch-Paper-Sheet-Roll-Hospital-Examination-Paper-Roll-2108061605.html' },
  { pattern: /CHAMP\s*OPERATOIRE|DRAP\s*CHIRURGICAL/, image: 'drap-chirurgical-kit-generique.webp', source: 'https://www.china-disposable.com/id/products/Medical-Disposable-Sterile-Surgical-Drape-Set-Universal-pack-General-Ki.html' },
  { pattern: /TUBE.*(VACUUM|EDTA|HEMOLYSE|CITRATE|HEPARINE|FLUORURE|ESR|VS)|TUBE\s*SEC/, image: 'tubes-prelevement-sanguin.webp', source: 'https://caremaxmedical.en.made-in-china.com/product/XBhxTAlLOIRk/China-Blood-Test-Tube-Hospital-Vacuum-Blood-Collection-Tube.html' },
  { pattern: /BANDELETTE.*(URINAIRE|URINE)/, image: 'cassette-test-generique.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Urine_Test_Strips.html' },
  { pattern: /BANDELETTE.*GLYCEMIE|GLUCOMETRE|GLUCOMETER/, image: 'cassette-test-generique.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Blood_Glucose_Test_Strips.html' },
  { pattern: /BANDELETTE.*HEMOGLOBINE|HEMOGLOBINOMETRE/, image: 'cassette-test-generique.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Hemoglobin_Test_Strips.html' },
  { pattern: /RUBEOLE|TOXO|HEPATITE|HBS\s*AG|HBSAG|HCV|SYPHILIS|CHLAMYD|MALARIA|HIV|HCG|HBA1C|D.?DIMER|PSA|FILARIASIS|SICKLE|TYPHO|WIDAL|GROUPAGE|OVULATION/, image: 'cassette-test-generique.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Rapid_Diagnostic_Test_Cassette.html' },
  { pattern: /REAGENT|REACTIF|CONTROLE|CALIBRATOR|CALIBRATEUR|ALAT|ASAT|GOT|GPT|ALBUMINE|AMYLASE|BILIRUBINE|CHOLESTEROL|CREATININE|CREATININE|GLUCOSE|UREE|URIC|LDH|LIPASE|MAGNESIUM|PROTEINE|SODIUM|TRIGLYCERIDE|CHLORURE|CK\b|APTT|PROTHROMBIN|PT\b|TCA/, image: 'monlab-creatinine-local.png', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { pattern: /GELOSE/, image: 'boites-petri-generiques.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Agar_Plate.html' },
  { pattern: /COTON/, image: 'coton-hydrophile-roll-neutre.webp', source: 'https://ajhdmedical.en.made-in-china.com/product/pdIfFTxJJckl/China-100-Cotton-Medical-Absorbent-Cotton-Wool-Surgical-Cotton-Rolls.html' },
  { pattern: /GAZE|COMPRESSE/, image: 'compresses-gaze-carrees-neutres.png', source: 'https://www.lcyw.com/product/medical-dressings/cotton-gauze-pads.html' },
  { pattern: /DOFF|INSTRUMENT|BOITE.*CHIRURGIE|BOITE.*ACCOUCHEMENT/, image: 'chariot-instruments-generique.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /TENSIOMETRE|BRASSARD/, image: 'tensiometre-numerique-generique.jpg', source: 'https://nbnouman.en.made-in-china.com/product/RZhtBqmJvAiU/China-Low-Price-Promotion-Digital-Blood-Pressure-Monitor-for-Clinical-Hospital.html' },
  { pattern: /CANNE|COLLIER\s*CERVICAL/, image: 'fauteuil-roulant-generique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /BASSIN\s*DE\s*LIT|PLATEAU\s*HARICOT|PLATEAU\s*RENIFORME/, image: 'plateau-reniforme-inox-generic.png', source: 'https://www.made-in-china.com/products-search/hot-china-products/Kidney_Dish.html' },
  { pattern: /OXYMETRE|SATUROMETRE/, image: 'oxymetre-pouls-generic.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Pulse_Oximeter.html' },
  { pattern: /STHETOSCOPE|STETHOSCOPE/, image: 'stethoscope-generique.jpg', source: 'https://greenlifemedical.en.made-in-china.com/product/KAiYxzavTfVn/China-Top-Sale-Kt-120-Medical-Stethoscope-Manual-Stethoscope.html' },
  { pattern: /THERMOMETRE|HYGROMETRE/, image: 'thermometre-digital-generique.webp', source: 'https://ullwin.en.made-in-china.com/product/sEgRVPxAOXhc/China-Home-Health-Digital-Thermometer-with-CE-FDA-Approved.html' },
  { pattern: /P E S E|PESE|TOISE|GRAVIDOMETRE/, image: 'pese-personne-electronique-generique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /OTOSCOPE/, image: 'otoscope-neutre.webp', source: 'https://mic.en.made-in-china.com/product/' },
  { pattern: /NEBULISEUR/, image: 'nebuliseur-compresseur-neutre.jpg', source: 'https://mic.en.made-in-china.com/product/' },
  { pattern: /DOPPLER/, image: 'doppler-foetal-generique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /MICROPIPETTE/, image: 'micropipette-variable-neutre.webp', source: 'https://image.made-in-china.com/365f3j00PpqBmJEWLMbl/Mechanical-Variable-Micropipettes-Adjustable-Fixed-Volume-Pipettes-Laboratory-Digital-Single-Channel-Pipette.webp' },
  { pattern: /MICROSCOPE/, image: 'microscope-binoculaire-neutre.webp', source: 'https://wincom.en.made-in-china.com/product/FKqEQlIZArYy/China-Xsp-207-Medical-Laboratory-Binocular-Microscope.html' },
  { pattern: /INCUBATEUR/, image: 'incubateur-laboratoire-generique.webp', source: 'https://lianhuakeji-2021.en.made-in-china.com/product/cwDavXMGAApC/China-Digital-Bench-Top-Compact-Constant-Temperature-Laboratory-Incubator-18L-0-63-Cu-FT-Rt-5-65-ordm-C-180W-220V-180W-220V.html' },
  { pattern: /CENTRIFUGEUSE/, image: 'centrifugeuse-6-tubes-generique.webp', source: 'https://wincom.en.made-in-china.com/product/SCHJYrsUCRWN/China-Laboratory-Equipment-Low-Speed-Centrifuge-with-6-Tubes-Rotor-C-801b.html' },
  { pattern: /ANALYSEUR|ANALYZER|HEMATOLOGIE|BIOCHIMIE|LAVEUR\s*ELISA/, image: 'ecg-generique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /IRM/, image: 'irm-generique.webp', source: 'https://fr.made-in-china.com/co_gz-medequipment/product_China-1-5t-Hospital-Imaging-Machine-Medical-MRI-Scanner_yuuhhnnogn.html' },
  { pattern: /C.?ARM/, image: 'c-arm-generique.webp', source: 'https://forevermed.en.made-in-china.com/product/NZFTPXrVLuav/China-High-Frequency-40-kHz-Fluoroscopy-Tube-C-Arm-X-Ray.html' },
  { pattern: /DEFRIBILLATEUR|DEFIBRILLATEUR/, image: 'defibrillateur-aed-generique.webp', source: 'https://sa.made-in-china.com/co_foinoe/product_Handheld-Automatic-Heart-Pacemaker-Cheap-External-Defibrillator-Aed-Defibrillator-Aed-Machine-Defibrillator-Monitor_yssniygesg.html' },
  { pattern: /MONITEUR\s*F(O|Œ)ETAL/, image: 'moniteur-foetal-generique.jpg', source: 'https://gfmed.ru/product/fetalnyy-monitor-mediana-fm-20' },
  { pattern: /MONITEUR\s*DE\s*SURVEILLANCE/, image: 'moniteur-surveillance-generique.jpg', source: 'https://www.sinoheromed.com/?a=index&aid=146&c=View&lang=cn&m=home' },
  { pattern: /ECG/, image: 'ecg-generique.jpg', source: 'https://getwellue.com/' },
  { pattern: /FAUTEUIL\s*ROULANT/, image: 'fauteuil-roulant-generique.jpg', source: 'https://www.pomocedlaseniora.pl/wozek-reczny-standardowy-ze-stali-precyzyjnej-708-delight-44-cm-nfz-i407786' },
  { pattern: /CHAISE|TABOURET/, image: 'chariot-instruments-generique.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /LIT\s*D.?HOSPITALISATION|LIT\s*HOSPITALIER/, image: 'lit-hospitalier-manuel-neutre.jpg', source: 'https://jdmed1984.en.made-in-china.com/product/dGqUlaOkrCpX/China-Two-Function-Manual-Hospital-Bed-with-Collapsible-Aluminum-Side-Rails.html' },
  { pattern: /SCIALYTIQUE|LAMPE\s*SCIALYTIQUE|LAMPE\s*OPERATOIRE/, image: 'lampe-surgicale-mobile-neutre.jpg', source: 'https://www.medicalexpo.es/prod/shanghai-zhenghua-medical-equipment/product-80916-1100944.html' },
  { pattern: /TABLE\s*D.?ACCOUCHEMENT/, image: 'table-accouchement-generique.webp', source: 'https://yueshen.en.made-in-china.com/product/MjfnqTEcOeVt/China-Medical-Equipment-Hospital-Electric-Integrated-Delivery-Table-Obstetric-Delivery-Bed.html' },
  { pattern: /CHARIOT|GUERIDON/, image: 'chariot-instruments-generique.webp', source: 'https://wincom.en.made-in-china.com/product/dKhEliScMjVI/China-Stainless-Steel-Two-Shelves-Hospital-Medical-Instrument-Trolley.html' },
  { pattern: /BRANCARD|LIT\s*BERCEAU|TABLE\s*OPERATOIRE/, image: 'lit-hospitalier-manuel-neutre.jpg', source: 'https://jdmed1984.en.made-in-china.com/product/dGqUlaOkrCpX/China-Two-Function-Manual-Hospital-Bed-with-Collapsible-Aluminum-Side-Rails.html' },
  { pattern: /IRM|RADIOGRAPHIE|ECHOGRAPHE/, image: 'irm-generique.webp', source: 'https://fr.made-in-china.com/co_gz-medequipment/product_China-1-5t-Hospital-Imaging-Machine-Medical-MRI-Scanner_yuuhhnnogn.html' },
];

const CURATED_PRODUCT_IMAGE_RULES: ProductImageRule[] = [
  // Corrections de priorité : ces produits partageaient autrefois une image de famille voisine.
  { pattern: /CHARIOT.*(?:URGENCE|REANIMATION)|(?:URGENCE|REANIMATION).*CHARIOT/, image: 'chariot-urgence-neutre.jpg', source: 'https://metateel.com/products/m-et-05-all-aluminum-medical-crash-cart-with-emergency-accessories' },
  { pattern: /CHARIOT.*ANESTHESIE/, image: 'chariot-anesthesie-neutre.jpg', source: 'https://www.medicalexpo.es/prod/medige-international-industries/product-4580891-1174625.html' },
  { pattern: /CHARIOT.*MEDICAMENT/, image: 'chariot-medicaments-neutre.webp', source: 'https://jdmed1984.en.made-in-china.com/product/BmkrqOvonUpH/China-Pharmacy-Practical-Medical-Medication-Cart-Hospital-Medicine-Trolley.html' },
  { pattern: /GUERIDON.*3.*PLATEAUX/, image: 'gueridon-3-plateaux-neutre.jpg', source: 'https://www.mediksurgical.com/instrument-trolley/surgical-instrument-trolley.html' },
  { pattern: /PLAQUE.*OPA[L]?INE.*(?:LISSE|SANS.*PUITS)/, image: 'plaque-opaline-lisse-neutre.jpg', source: 'https://unicat.msf.org/fr/cat/product/13183?page=664' },
  { pattern: /PLAQUE.*OPA[L]?INE.*PUITS/, image: 'plaque-opaline-puits-neutre.jpg', source: 'https://grupotest.net/stati/101-ploshchyna-dlia-reaktsii-ahliutynatsii-vyroby-polimerni-dlia-vyznachennia-hrup-krovi-hrupotest-planshet-odnorazovyi.html' },
  { pattern: /TENSIOMETRE.*BRASSARD/, image: 'tensiometre-manuel-aneroide-neutre.jpg', source: 'https://www.provimed.com.bo/48-tensiometro-aneroide-adulto.html' },
  { pattern: /GAZE.*(?:CARRE|CARREE)|(?:CARRE|CARREE).*GAZE/, image: 'compresses-gaze-carrees-neutres.png', source: 'https://www.lcyw.com/product/medical-dressings/cotton-gauze-pads.html' },
  { pattern: /TOXO.*(?:CASSETTE|RAPID)|(?:CASSETTE|RAPID).*TOXO/, image: 'toxo-igg-igm-cassette-neutre.png', source: 'https://www.hysentech.com/toxo-igg-igm-rapid-test-kit/' },
  { pattern: /RUBEOLE.*(?:CASSETTE|RAPID)|(?:CASSETTE|RAPID).*RUBEOLE/, image: 'rubella-igg-igm-cassette-neutre.webp', source: 'https://www.bosurebio.com/rapid-tests/infectious-disease-tests/rubella-igg-igm-rapid-test.html' },
  { pattern: /FILARIASIS/, image: 'filariasis-igg-igm-cassette-neutre.jpg', source: 'https://www.boenmedical.com/?products=filariasis-rapid-test-kit' },
  { pattern: /MALARIA.*P\.?\s*F.*PAN/, image: 'malaria-pf-pan-cassette-neutre.webp', source: 'https://www.bosurebio.com/rapid-tests/infectious-disease-tests/malaria-p-f-rapid-test.html' },
  { pattern: /TYPHO[I]?DE|TYPHOID/, image: 'typhoid-igg-igm-cassette-neutre.webp', source: 'https://www.bosurebio.com/rapid-tests/infectious-disease-tests/typhoid-igg-igm-rapid-test.html' },
  { pattern: /CENTRIFUGEUSE.*12\s*TUBES/, image: 'centrifugeuse-12-tubes-neutre.jpg', source: 'https://toplabindia.com/pdf/new_pdf/toplab-top-Spin6_12_centrifugeatalogue.pdf#page=2' },
  { pattern: /CENTRIFUGEUSE.*8\s*TUBES/, image: 'centrifugeuse-8-tubes-neutre.jpg', source: 'https://www.mkecentrifuge.com/doc/51089999/low-speed-tabletop-centrifuge-8-12-tubes-for-laboratory-applications.pdf' },
  { pattern: /ASPIRATEUR.*(?:2\s*BOCAUX|DEUX\s*BOCAUX)/, image: 'aspirateur-mucosites-2-bocaux-neutre.webp', source: 'https://chaoyangmedical.en.made-in-china.com/product/qxPYbmdrunhE/China-Electric-Medical-Surgical-Portable-Mobile-Suction-Machine-with-2-Bottles.html' },
  { pattern: /LIT.*SEMI.?ELECTRIQUE/, image: 'lit-hospitalier-semi-electrique-neutre.webp', source: 'https://www.made-in-china.com/product/Semi-Electric-Homecare-Bed-with-Mesh-Deck-BES-HB027A-FMvEVRoOyZYW.html' },
  { pattern: /MASQUE.*(?:HAUTE\s*CONCENTRATION|HIGH\s*CONCENTRATION)|NON.?REBREATH/, image: 'masque-oxygene-haute-concentration-neutre.webp', source: 'https://m.made-in-china.com/product/Hospital-Disposable-Oxygen-Mask-with-Reservoir-Bag-1959106835.html' },
  { pattern: /PYJAMA.*(?:NON.?TISSE|NONTISSE)/, image: 'pyjama-bloc-nontisse-neutre.webp', source: 'https://topwinhubei.en.made-in-china.com/product/tYIUsjXMAuhk/China-V-Neck-Doctor-Nonwoven-PP-SMS-Disposable-Scrubs-Suit.html' },
  { pattern: /PYJAMA.*TISSU/, image: 'pyjama-bloc-tissu-neutre.png', source: 'https://www.bimedica.com/pt-pt/catalogo-de-produtos/vesturio-cirrgico' },
  { pattern: /LAMPE\s*STYLO/, image: 'lampe-stylo-medicale-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /ECOUVILLON/, image: 'ecouvillon-tube-neutre.png', source: 'https://metzecare.com/products/ecouvillon-sterile-en-tube-unitaire' },
  { pattern: /SWE[-\s]?CHECK.*TOXO|TOXO.*SWE[-\s]?CHECK/, image: 'toxo-igg-igm-cassette-neutre.png', source: 'https://www.hysentech.com/toxo-igg-igm-rapid-test-kit/' },
  { pattern: /TUBE.*HEMOLYSE.*SANS\s*BOUCHON/, image: 'tube-hemolyse-sans-bouchon-neutre.jpg', source: 'https://www.medicalmega.com/globe-scientific-110440-test-tube-plain-5-ml-without-closure-polypropylene-tube/' },
  { pattern: /TUBE.*HEMOLYSE/, image: 'tube-hemolyse-avec-bouchon-neutre.webp', source: 'https://www.revvity.com/product/5-ml-tubes-with-snap-caps-500-pk-19-6605-500' },
  { pattern: /TUBE.*(?:VACUUM|EDTA|CITRATE|FLUORURE|HEPARINE|ESR|VS)|TUBE\s*SEC/, image: 'tubes-prelevement-sanguin.webp', source: 'https://caremaxmedical.en.made-in-china.com/product/XBhxTAlLOIRk/China-Blood-Test-Tube-Hospital-Vacuum-Blood-Collection-Tube.html' },
  { pattern: /GAZE.*ROULEAU|ROULEAU.*GAZE/, image: 'gaze-hydrophile-roll-neutre.jpg', source: 'https://es.made-in-china.com/co_forlongmedical/product_OEM-Medical-Non-Sterile-Absorbent-Cotton-Gauze-Roll-Gauze-Bandage-Gauze-Swab-with-CE-ISO13485-and-CE_eryuyeygg.html' },
  { pattern: /TABLIER.*(?:PLASTIC|PLASTIQUE|ACCOUCHEMENT)/, image: 'tablier-plastique-accouchement-neutre.jpg', source: 'https://yingmed.en.made-in-china.com/product/GFdfRcoAAiVs/China-Waterproof-Medical-Hospital-Dental-PP-Nonwoven-Poly-HDPE-LDPE-Plastic-Disposable-PE-Apron-for-Food-Processing-Industry-Service-Hotel-Restaurant-Cooking-Safety.html' },
  { pattern: /LAMELLE.*COUVRE.?OBJET/, image: 'lames-microscope-generiques.jpg', source: 'https://carefocusmed.en.made-in-china.com/product/rnfRHjouTxpP/China-Ultra-Clear-Blank-Plain-Microscope-Slides-Cover-Slips-Cover-Glasses.html' },
  { pattern: /LAME.*PORTE.?OBJET/, image: 'lames-porte-objet-neutres.jpg', source: 'https://cnwtc2.en.made-in-china.com/product/FdVtqWpPnUTv/China-Laboratory-Consumable-7101-7102-7105-7107-7109-Glass-Microscope-Slides.html' },
  { pattern: /SPATULE\s+D.?AYRE/, image: 'spatule-ayre-neutre.jpg', source: 'https://www.kaltek.it/en/products/histology/cytology-instrumentation-and-disposable/ayre-scraper-for-cervical-cancer-screening' },
  { pattern: /ABAI[S]?SE.?LANGUE.*PLASTIQUE/, image: 'abaisse-langue-plastique-neutre.jpg', source: 'https://laboratoriosaries.com.mx/abatelenguas/2-abatelenguas-plastico-adult-est-c-100-todoparalaboratorios-11012.html' },
  { pattern: /ABAI[S]?SE.?LANGUE/, image: 'abaisses-langue-generic.jpg', source: 'https://premierssoinsgm.ca/products/abaisse-langue-medical-bois' },
  { pattern: /O[EÉ]?SES|INOCULATEUR|ANSE\s+D.?INOCULATION/, image: 'anse-inoculation-detail-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /SERINGUE/, image: 'seringues-tailles-assortiment.jpg', source: 'https://www.mekonmd.com/syringe-and-needles-16037649694022861.html' },
  { pattern: /ECOUVILLON/, image: 'ecouvillon-tube-neutre.png', source: 'https://metzecare.com/products/ecouvillon-sterile-en-tube-unitaire' },
  { pattern: /GELOSE\s*SALMONELLE.?SHIGELLA/, image: 'gelose-ss-plaque-neutre.png', source: 'https://documents.thermofisher.com/TFS-Assets/MBD/brochures/Media-Comparison-Guide-LT2638A-EU.pdf' },
  { pattern: /GELOSE/, image: 'gelose-agar-plaque-neutre.png', source: 'https://www.kairosafe.it/en/culture-media-in-plates-bottles-tubes/2888-triple-sugar-iron-agar-tsi-90-mm.html' },
  { pattern: /ANALYSEUR.*HEMATOLOGIE/, image: 'analyseur-hematologie-neutre.webp', source: 'https://gzumymedical.en.made-in-china.com/product/jAzrVGyuhXRW/China-2026-Hematology-Analyzer-Blood-Analysis-Automatic-Cbc-Blood-Test-Machine-Hematology-Analyzer-3-Part-for-Hospital-Lab.html' },
  { pattern: /ANALYSEUR.*COAGULATION/, image: 'analyseur-coagulation-neutre.jpg', source: 'https://www.mayamedequipment.com/Portable-Semi-Auto-Coagulation-Analyzer-for-Human-Vet-Use-Biochemical-Analysis-System-for-Clinic-Laboratory-Use-pd545749048.html' },
  { pattern: /ANALYSEUR.*SEMI.?AUTOMATIQUE/, image: 'analyseur-biochimie-semi-automatique-neutre.jpg', source: 'https://www.tradeindia.com/products/semi-automatic-model-biochemistry-analyzer-for-laboratory-use-7955356.html' },
  { pattern: /ANALYSEUR.*AUTOMATIQUE.*BIOCHIMIE/, image: 'analyseur-biochimie-automatique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /LAVEUR\s*ELISA/, image: 'laveur-elisa-generique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /ANALYSEUR|ANALYZER/, image: 'analyseur-biochimie-automatique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /RAL\s*555|ALCALINE\s*PHOSPHATASE|ALKALINE\s*PHOSPHATASE/, image: 'flacons-reactifs-neutres.webp', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { pattern: /96\s*TESTS/, image: 'elisa-kit-96-tests-neutre.jpg', source: 'https://www.ankkcares.co.in/elisa-kits.html' },
  { pattern: /HCG\s*ONE\s*STEP|ONE\s*STEP.*HCG/, image: 'hcg-pregnancy-test-strip-neutre.jpg', source: 'https://diagnos.en.made-in-china.com/product/FBzQMLRdMyrO/China-Medical-Device-of-in-Vitro-Pregnancy-Test-Urine-HCG-Test-Strips.html' },
  { pattern: /LH\s*ONE\s*STEP|OVULATION.*BANDELETTE/, image: 'lh-ovulation-test-strip-neutre.jpg', source: 'https://diagnos.en.made-in-china.com/product/sfiYMzBFXlUG/China-Home-Test-Urine-One-Step-Lh-Ovulation-Test-Strip.html' },
  { pattern: /BANDELETTE.*GLYCEMIE\s*PROMED/, image: 'glucose-test-strips-promed.jpg', source: 'https://promed.de/media/a6/dd/49/1729504963/Promed_Katalog_2024_FR.pdf?ts=1729504963#page=92' },
  { pattern: /GLUCOMETRE.*BANDELETTE|BANDELETTE.*GLYCEMIE/, image: 'bandelettes-glycemie-neutres.jpg', source: 'https://image.made-in-china.com/2f0j00nkuosMhcEUqg/Diabetic-Test-Strips-Blood-Sugar-Glucose-Golden-Electrode-Test-Strips.jpg' },
  { pattern: /HEMOGLOBINOMETRE.*BANDELETTE|BANDELETTE.*HEMOGLOBINE/, image: 'hemoglobinometer-strips-neutres.jpg', source: 'https://www.homemed.co.za/our-products/point-of-care/hemoglobin/mission-hemoglobin-hemopro-microcuvette/174/user-manuals-and-software/' },
  { pattern: /PAPIER\s*THERMIQUE.*ECG|PAPIER.*ECG.*(PISTE|CANAL)/, image: 'papier-ecg-thermique-neutre.jpg', source: 'https://getwellue.com/products/biocare-ie300-ecg-thermal-paper' },
  { pattern: /PAPIER\s*THERMIQUE/, image: 'papier-thermique-imprimante-neutre.jpg', source: 'https://karachistationers.com/products/pack-of-6-pos-thermal-printer-roll-57mm-white' },
  { pattern: /CHARLOTTE/, image: 'charlotte-bouffante-neutre.jpg', source: 'https://www.medilivescare.com/product-details/id/P01022/product/bouffant-cap' },
  { pattern: /ECHOGRAPHE.*CHARIOT/, image: 'echographe-avec-chariot-neutre.jpg', source: 'https://www.keebomed.com/products/trolleys-carts-for-sonoscape-ultrasounds' },
  { pattern: /BASSIN\s*DE\s*LIT.*SANS\s*COUVERCLE/, image: 'bassin-de-lit-sans-couvercle-neutre.jpg', source: 'https://advinhealthcare.com/wp-content/uploads/Catalogue/Advin-Hospital-Holloware.pdf#page=12' },
  { pattern: /BASSIN\s*DE\s*LIT.*AVEC\s*COUVERCLE/, image: 'bassin-de-lit-avec-couvercle-neutre.jpg', source: 'https://advinhealthcare.com/wp-content/uploads/Catalogue/Advin-Hospital-Holloware.pdf#page=12' },
  { pattern: /BRASSARD\s*TENSIOMETRE/, image: 'brassard-tensiometre-neutre.jpg', source: 'https://www.medicaleshop.com/medline-single-tube-range-finder-blood-pressure-cuff-with-pvc-bladder' },
  { pattern: /THERMOMETRE.?HYGROMETRE.*MECANIQUE.*FRIGO|THERMOMETRE.*MECANIQUE.*FRIGO/, image: 'thermometre-frigo-mecanique-neutre.jpg', source: 'https://shop.herringtons.com/taylor-5924-fridge-freezer-thermometer-20-to-80-deg-f-analog-display-white--3' },
  { pattern: /THERMOMETRE.?HYGROMETRE.*DIGITAL.*FRIGO/, image: 'thermometre-hygrometre-frigo-neutre.jpg', source: 'https://media.s-bol.com/g069kgpkNBzk/58kpjPR/550x579.jpg' },
  { pattern: /FAUTEUIL\s*ROULANT.*ELECTRIQUE/, image: 'fauteuil-roulant-electrique-neutre.png', source: 'https://shop.ajmchoice.com/collections/powered-wheelchairs-low-complexity' },
  { pattern: /COLLIER\s*CERVICAL.*GONF(?:L)?ABLE|COLLIER\s*GONF(?:L)?ABLE/, image: 'collier-cervical-gonflable-neutre.webp', source: 'https://es.made-in-china.com/co_mywellsafety/product_M-Cc01-Top-Product-Adjust-Cervical-Collar-Air-Neck-Brace-Collar_rghiserhg.html' },
  { pattern: /LAMPE\s*SCIALYTIQUE\s*FIXE|SCIALYTIQUE\s*FIXE/, image: 'lampe-scialytique-fixe-neutre.webp', source: 'https://www.gpcmedical.com/1271/GSL451.01/ceiling-mounted-surgical-operating-light.html' },
  { pattern: /MONITEUR\s*F(?:O|Œ)TAL/, image: 'moniteur-foetal-generique.jpg', source: 'https://gfmed.ru/product/fetalnyy-monitor-mediana-fm-20' },
  { pattern: /DOPPLER\s*F(?:O|Œ)TAL/, image: 'doppler-foetal-generique.jpg', source: 'https://www.medicalexpo.com/' },
  // Matériel courant : une photo par famille, sans mélanger consommables voisins.
  { pattern: /ABAISE.?LANGUE|SPATULE\s+D.?AYRE/, image: 'abaisses-langue-generic.jpg', source: 'https://premierssoinsgm.ca/products/abaisse-langue-medical-bois' },
  { pattern: /PONCTION\s+LOMBAIRE/, image: 'aiguille-ponction-lombaire-neutre.jpg', source: 'https://www.mekonmd.com/syringe-and-needles-16037649694022861.html' },
  { pattern: /AIGUILLE.*(PRELEVEMENT\s+SOUS\s+VIDE|VACUUM)|VACUTAINER/, image: 'aiguille-vacutainer-neutre.jpg', source: 'https://adventhealthlabcentralfl.com/product-category/blood-collection-supplies/' },
  { pattern: /LANCETTE/, image: 'lancettes-steriles-neutres.jpg', source: 'https://www.farrislabs.com/products/advocate-sterile-safety-lancets' },
  { pattern: /EPICRANIEN|PRELEVEUR|PAPILLON/, image: 'aiguilles-prelevement-papillon-generiques.webp', source: 'https://www.mekonmd.com/syringe-and-needles-16037649694022861.html' },
  { pattern: /AIGUILLE/, image: 'aiguilles-prelevement-papillon-generiques.webp', source: 'https://www.mekonmd.com/syringe-and-needles-16037649694022861.html' },
  { pattern: /SERINGUE/, image: 'seringues-tailles-assortiment.jpg', source: 'https://www.mekonmd.com/syringe-and-needles-16037649694022861.html' },
  { pattern: /ANSE\s+D.?INOCULATION|OSES\s*\(/, image: 'anse-inoculation-detail-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /CONE\s*\(|EMBOUT\s*\).*PIPETTE|CONE\s*\(\s*EMBOUT/, image: 'cones-pipette-generiques.jpg', source: 'https://geb-bio.en.made-in-china.com/product/lOvGywrJnDkt/China-Clear-Yellow-Medical-Disposable-Pipette-Tips.html' },
  { pattern: /BOITE\s+DE\s+PETRI|PETRI/, image: 'boites-petri-generiques.jpg', source: 'https://www.joom.com/tr/products/64d5557b3fed9d018db8865e' },
  { pattern: /KOVAC|KOVA|CELLULE.*NUM[EÉ]RATION/, image: 'cellule-kova-10-puits-neutre.jpg', source: 'https://www.fishersci.fr/shop/products/kova-international-kova-glasstic-slide-10-slide-ii-2/11917967' },
  { pattern: /PLAQUE\s*(MICROTITRATION|MICROTITRATION)|96\s*PUITS/, image: 'microplaque-96-puits-neutre.jpg', source: 'https://www.sainingsci.com/product/96-well-elisa-microplate-undetachable/96-well-elisa-plate-and-lid-white-clear-flat-undetachable-high-binding-nonsterile-invidually-paper-plastic-wrapped-1-pk-100-cs.html' },
  { pattern: /PLAQUE\s*GROUPAGE|GROUPAGE\s*SANGUIN.*PLAQUE/, image: 'plaques-groupage-10-puits-neutre.jpg', source: 'https://www.deltalab.es/en/producto/blood-group-test-plate/' },
  { pattern: /G[EÉ]LOSE\s*SALMONELLE.?SHIGELLA/, image: 'gelose-ss-plaque-neutre.png', source: 'https://documents.thermofisher.com/TFS-Assets/MBD/brochures/Media-Comparison-Guide-LT2638A-EU.pdf' },
  { pattern: /G[EÉ]LOSE/, image: 'boites-petri-generiques.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Agar_Plate.html' },
  { pattern: /MICROTUBULE|EPPENDORF|EPPERNDORF/, image: 'microtubes-15ml-neutre.jpg', source: 'https://www.labfriend.com/microtubes-15ml' },
  { pattern: /PIPETTE\s*PASTEUR/, image: 'pipette-pasteur-neutre.jpg', source: 'https://labbuddy.co.za/products/pipettes-pasteur-plastic-1ml-500' },
  { pattern: /POTOIR.*MICROPIPETTE/, image: 'support-micropipettes-neutre.jpg', source: 'https://www.fishersci.com/shop/products/micropipette-carousel-stand/13679770' },
  { pattern: /MICROPIPETTE/, image: 'micropipette-variable-neutre.webp', source: 'https://image.made-in-china.com/365f3j00PpqBmJEWLMbl/Mechanical-Variable-Micropipettes-Adjustable-Fixed-Volume-Pipettes-Laboratory-Digital-Single-Channel-Pipette.webp' },
  { pattern: /POTOIR\s*VS/, image: 'potoir-vs-westergren-neutre.png', source: 'https://www.medicalexpo.com/' },
  { pattern: /BANDELETTE.*H[CG]G|H[CG]G.*BANDELETTE|BANDELETTE.*OVULATION|LH.*BANDELETTE/, image: 'hcg-pregnancy-test-strip-neutre.webp', source: 'https://diagnos.en.made-in-china.com/product/FBzQMLRdMyrO/China-Medical-Device-of-in-Vitro-Pregnancy-Test-Urine-HCG-Test-Strips.html' },
  { pattern: /BANDELETTE.*GLYCEMIE\s*PROMED/, image: 'glucose-test-strips-promed.jpg', source: 'https://www.medisana.com/en/Health-Control/Blood-Glucose-Monitors/' },
  { pattern: /BANDELETTE.*HEMOGLOBINE|HEMOGLOBINOMETRE.*BANDELETTE/, image: 'hemoglobinometer-strips-neutres.jpg', source: 'https://hemocuepacific.com/products/hb-201-microcuvettes-4x50-vial' },
  { pattern: /BANDELETTE.*(URINAIRE|URINE)/, image: 'bandelette-urinaire-neutre.webp', source: 'https://www.made-in-china.com/products-search/hot-china-products/Urine_Test_Strips.html' },
  { pattern: /GLUCOMETRE.*BANDELETTE|BANDELETTE.*GLYCEMIE/, image: 'glucose-test-strips-promed.jpg', source: 'https://www.medisana.com/en/Health-Control/Blood-Glucose-Monitors/' },
  { pattern: /GLUCOMETRE|GLUCOMETER/, image: 'glucose-meter-kit-neutre.webp', source: 'https://hihealth.en.made-in-china.com/product/AmuRjQVEmrUS/China-Cms10A-Diabetes-Monitor-Digital-Medical-Glucometer-Blood-Glucose-Meter.html' },
  { pattern: /HEMOGLOBINOMETRE\s+KIT/, image: 'hemoglobinometer-kit-neutre.jpg', source: 'https://www.hospitalstore.com/hemocue-hb-301-microcuvettes-hemoglobin-test-strips-200-test-pack/' },
  { pattern: /H[CG]G\s+ONE\s+STEP|H[CG]G.*BANDELETTE/, image: 'hcg-pregnancy-test-strip-neutre.webp', source: 'https://diagnos.en.made-in-china.com/product/FBzQMLRdMyrO/China-Medical-Device-of-in-Vitro-Pregnancy-Test-Urine-HCG-Test-Strips.html' },
  { pattern: /PLAQUE\s*OPAINE/, image: 'plaques-groupage-10-puits-neutre.jpg', source: 'https://www.deltalab.es/en/producto/blood-group-test-plate/' },
  { pattern: /BOITE\s+DE\s+RANGEMENT\s+POUR\s+LAME/, image: 'boite-rangement-lames-microscope-neutre.jpg', source: 'https://maplelabsystems.com/shop/Globe_Scientific_513079R' },
  { pattern: /LAME\s+BISTOURI/, image: 'lames-bistouri-generiques.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Scalpel_Blades.html' },
  { pattern: /LAMELLE|COUVRE.?OBJET|CELLULE.*KOVAC/, image: 'lames-microscope-generiques.jpg', source: 'https://carefocusmed.en.made-in-china.com/product/rnfRHjouTxpP/China-Ultra-Clear-Blank-Plain-Microscope-Slides-Cover-Slips-Cover-Glasses.html' },
  { pattern: /CUPILE\s*ECHANTILLON|POT\s*A\s*URINE|POT\s*A\s*COPROLOGIE|SPECIMEN\s*CUP/, image: 'pot-prelevement-neutre-plain.jpg', source: 'https://cnwtc2.en.made-in-china.com/product/eZgGrSPxgtcb/China-Disposable-Urine-Sample-Cups-Urine-Container-60ml-Urine-Specimen-Cup-for-Medical-Diagnosis.html' },
  { pattern: /POCHE\s*A\s*URINE/, image: 'poche-urine-drainage-neutre.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Urine_Bag.html' },
  { pattern: /SONDE.*ASPIRATION|CATHETER\s*ASPIRATION/, image: 'cathéter-aspiration-neutre.webp', source: 'https://www.orientmedicare.com/' },
  { pattern: /FOLEY|SONDE\s*VESICALE/, image: 'sonde-foley-neutre.webp', source: 'https://sunton-medical.en.made-in-china.com/product/pdmtjxyHHbRD/China-Sunton-High-Quality-6fr-8fr-10fr-12fr-14fr-16fr-18fr-20fr-or-Custom-Disposable-Latex-Urinary-Catheter-OEM-Customized-China-Latex-Urinary-Catheter-Manufacturers.html' },
  { pattern: /SONDE.*(INTUBATION|ENDOTRACHEALE)/, image: 'tube-endotracheal-neutre.webp', source: 'https://medmount.en.made-in-china.com/product/gnIRQFpLmAYH/China-Medmount-Medical-Disposable-All-Sizes-Oral-Nasal-Cuffed-Uncuffed-Transparent-Endotracheal-Tube-with-CE-ISO.html' },
  { pattern: /SONDE.*NASOGASTRIQUE/, image: 'sonde-nasogastrique-neutre.webp', source: 'https://fushanhz.en.made-in-china.com/product/HmqUbLvMndWr/China-Fushan-Disposable-Silicone-Nasogastric-Tube-Feeding-Catheter-Enteral-Stomach.html' },
  { pattern: /PERFUSEUR|TRANSFUSEUR/, image: 'perfuseur-generique.jpg', source: 'https://www.orientmedicare.com/infusion-set.html' },
  { pattern: /ELECTRODE/, image: 'electrodes-ecg-neutres.jpg', source: 'https://www.innoqmed.com/id/en/product-detail/disposable-ecg-electrode' },
  { pattern: /FIL\s*A\s*PEAU|NYLON/, image: 'suture-nylon-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /VICRYL|POLYGLACTIN/, image: 'vicryl-polyglactin-local.jpg', source: 'https://www.jnjmedtech.com/en-US/product/vicryl-absorbable-suture' },
  { pattern: /GANT\s*CHIRURGICAL|GANT\s+GYNECOLOGIQUE|GANT\s+D.?EXAMEN\s*GYNECOLOGIQUE/, image: 'gant-chirurgical-sterile-generic.jpg', source: 'https://www.ansell.com/us/en/medical' },
  { pattern: /GANT.*NITRILE/, image: 'gant-examen-nitrile-generic.jpg', source: 'https://www.ansell.com/us/en/medical' },
  { pattern: /DOIGTIER|GANT\s+D.?EXAMEN|GANT/, image: 'gant-examen-generic.jpg', source: 'https://www.medicalexpo.com/cat/gloves-medical-devices-L-782.html' },
  { pattern: /SURSCHAUSSURES/, image: 'surchaussures-jetables-neutres.jpg', source: 'https://serflam.com/catalogue/5575-surchaussures-avec-semelle-plastifiee-etanche-couleur-bleu-blanc-.html' },
  { pattern: /PANSEMENT.*BLACK\s*SKIN|PEAU\s*NOIRE/, image: 'pansement-peau-noire-neutre.jpg', source: 'https://www.healincolour.ca/products/bandages' },
  { pattern: /SPARADRAP|MICROPORE/, image: 'sparadrap-medical-neutre.jpg', source: 'https://www.axel-gl.com/en/asone/d/0-5200-02/' },
  { pattern: /BLOUSE|CASAQUE|PYJAMA|TABLIER|CHARLOTTE/, image: 'blouse-chirurgicale-generique.jpg', source: 'https://www.master-frank.com/' },
  { pattern: /SUR.?CHAUSSURES/, image: 'surchaussures-jetables-neutres.jpg', source: 'https://serflam.com/catalogue/5575-surchaussures-avec-semelle-plastifiee-etanche-couleur-bleu-blanc-.html' },
  { pattern: /COTON\s*.*BOULES|BOULES\s*.*COTON/, image: 'coton-hydrophile-boules-neutre.png', source: 'https://www.surqui.com/producto/27/torunda-de-algodon' },
  { pattern: /COTON/, image: 'coton-hydrophile-roll-neutre.webp', source: 'https://ajhdmedical.en.made-in-china.com/product/pdIfFTxJJckl/China-100-Cotton-Medical-Absorbent-Cotton-Wool-Surgical-Cotton-Rolls.html' },
  { pattern: /COMPRESSE|GAZE/, image: 'compresses-gaze-carrees-neutres.png', source: 'https://www.lcyw.com/product/medical-dressings/cotton-gauze-pads.html' },
  { pattern: /BAND[E]?\s*CREPE|VELPEAU/, image: 'bande-crepe-neutre.png', source: 'https://www.weroswiss.com/universal-bandages/3915' },
  { pattern: /GEL\s*HYDRO|ALCOOLIQUE/, image: 'gel-hydroalcoolique-neutre-photo.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /GEL\s*ECHOGRAPHIE/, image: 'gel-echographie-neutre.png', source: 'https://www.alibaba.com/showroom/ultrasound-gel.html' },
  { pattern: /POUPINEL/, image: 'poupinel-neutre.webp', source: 'https://www.socimed.com/1115-poupinel-sterilisateur-chaleur' },
  { pattern: /STERILISATEUR|AUTOCLAVE/, image: 'autoclave-30l-neutre.png', source: 'https://www.medicalexpo.com/' },
  { pattern: /TAMBOUR\s*INOX/, image: 'tambour-sterilisation-neutre.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /BOITE\s*D.?ACCOUCHEMENT|PARTUS/, image: 'boite-partus-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /BOITE.*CHIRURGIE|BOITE\s+D.?INSTRUMENTS/, image: 'boite-cesarienne-neutre.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /CHAMP\s*OPERATOIRE|DRAP\s*CHIRURGICAL/, image: 'drap-chirurgical-kit-generique.webp', source: 'https://www.china-disposable.com/id/products/Medical-Disposable-Sterile-Surgical-Drape-Set-Universal-pack-General-Ki.html' },
  { pattern: /BASSIN\s*DE\s*LIT/, image: 'bassin-de-lit-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /PLATEAU\s*HARICOT|PLATEAU\s*RENIFORME/, image: 'plateau-reniforme-inox-generic.png', source: 'https://www.made-in-china.com/products-search/hot-china-products/Kidney_Dish.html' },
  { pattern: /PLATEAU\s*RECTANGULAIRE/, image: 'plateau-rectangulaire-medical-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /CONTENEUR.*DECHET|RECUPERATEUR/, image: 'conteneur-dechets-piquants-neutre.png', source: 'https://www.medicalexpo.com/' },
  { pattern: /DIAPASON/, image: 'diapason-medical-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /DETECTEUR\s*DES\s*VEINES/, image: 'detecteur-veines-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /HYSTEROMETRE/, image: 'hysterometre-neutre.jpg', source: 'https://www.hospeq.com/MILTEX-30-6000-Uterine-Sound-Sterile-p/mt306000.htm' },
  { pattern: /LAMPE\s*STYLO/, image: 'lampe-stylo-medicale-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /LAMPE\s*EXAMEN/, image: 'lampe-examen-neutre.jpg', source: 'https://www.bedfordmed.com/Hospital-Examination-Lamp-Mobile-Medical-Surgical-LED-Examination-Light-pd47185391.html' },
  { pattern: /SCIALYTIQUE|LAMPE\s*OPERATOIRE/, image: 'lampe-surgicale-mobile-neutre.jpg', source: 'https://www.medicalexpo.es/prod/shanghai-zhenghua-medical-equipment/product-80916-1100944.html' },
  { pattern: /LARYNGOSCOPE/, image: 'laryngoscope-kit-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /MARTEAU.*REFLEXE|BABINSKY/, image: 'marteau-reflexe-babinski-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /MONITEUR\s*F(O|Œ)ETAL/, image: 'moniteur-foetal-generique.jpg', source: 'https://gfmed.ru/product/fetalnyy-monitor-mediana-fm-20' },
  { pattern: /MONTRE\s*TROTTEUSE/, image: 'montre-trotteuse-neutre.png', source: 'https://iryouzairyou.sunmedix.co.jp/shop/g/g321430-7/' },
  { pattern: /TEST\s*D.?ACUITE\s*VISUELLE/, image: 'vue-acuite-chart-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /URINOIR/, image: 'urinal-homme-femme-neutre.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /VESSIE\s*A\s*GLACE/, image: 'vessie-glace-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /AGITATEUR\s*MAGNETIQUE/, image: 'agitateur-magnetique-chauffant-neutre.png', source: 'https://heidolph.com/america/en/magnetic-stirrer~c139' },
  { pattern: /BAIN\s*MARIE/, image: 'bain-marie-laboratoire-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /MINUTEUR/, image: 'minuteur-laboratoire-neutre.jpg', source: 'https://www.wardsci.com/us/en/product/4540858/vwr-traceable-three-line-alarm-timer' },
  { pattern: /ALCOOL|DILUANT|EAU\s*DISTILLEE|DETERGENT|CLEANING\s*SOLUTION|STAIN\s*KIT|GRAM\s*STAIN|HUILE\s*A\s*IMMERSION|LYSE|TAMPON\s*ELECTROPHORESE|PROBE\s*CLEANING/, image: 'flacons-reactifs-neutres.webp', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { pattern: /RAPID\s*RA|FR.?LATEX|CRP\s*LATEX/, image: 'flacons-reactifs-neutres.webp', source: 'https://www.monlab.com/index.php/en/products-monlab/serology/rheumatic-serology/pcr-latex.html' },
  { pattern: /96\s*TESTS/, image: 'flacons-reactifs-neutres.webp', source: 'https://www.monlab.com/' },
  { pattern: /REAGENT|REACTIF|CONTROLE|CALIBRATOR|CALIBRATEUR|ALAT|ASAT|GOT|GPT|ALBUMINE|AMYLASE|BILIRUBINE|CHOLESTEROL|CREATININE|GLUCOSE|UREE|URIC|LDH|LIPASE|MAGNESIUM|PROTEINE|SODIUM|TRIGLYCERIDE|CHLORIDE|CHLORURE|CK\b|APTT|PROTHROMBIN|PT\b|TCA|FIBRINOGENE|LIPIDES\s*TOTAUX|ALKALINE\s*PHOSPHATASE/, image: 'flacons-reactifs-neutres.webp', source: 'https://www.monlab.com/catalogos/int-eng-v11/7/' },
  { pattern: /GROUPAGE\s*SANGUIN|HBV\s*COMBO/, image: 'flacons-reactifs-neutres.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /HCG.*BANDELETTE|LH\s*ONE\s*STEP/, image: 'hcg-pregnancy-test-strip-neutre.webp', source: 'https://diagnos.en.made-in-china.com/product/FBzQMLRdMyrO/China-Medical-Device-of-in-Vitro-Pregnancy-Test-Urine-HCG-Test-Strips.html' },
  { pattern: /RUBEOLE|TOXO|HEPATITE|HBS\s*AG|HBSAG|HCV|SYPHILIS|CHLAMYD|MALARIA|HIV|HBA1C|D.?DIMER|PSA|FILARIASIS|SICKLE|TYPHO|WIDAL|OVULATION/, image: 'cassette-test-generique.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Rapid_Diagnostic_Test_Cassette.html' },
  { pattern: /CATHLON|CANULES?\s+IV|CATHETER\s*IV/, image: 'canules-iv-generiques.jpg', source: 'https://www.orientmedicare.com/' },
  { pattern: /CANULE\s+DE\s+GUEDEL/, image: 'canules-guedel-generiques.jpg', source: 'https://www.consomed.fr/materiel-de-secours-oxygenotherapie-accessoire-d-oxygenotherapie/1505-canules-de-guedel' },
  { pattern: /CYTO.?BROSSE/, image: 'cytobrosse-endocervicale-neutre.jpg', source: 'https://us.edm-imaging.com/products/sterile-single-use-endocervical-brush-with-detachable-end' },
  { pattern: /ECOUVILLON/, image: 'ecouvillon-tube-neutre.png', source: 'https://metzecare.com/products/ecouvillon-sterile-en-tube-unitaire' },
  { pattern: /LUNETTE\s*A\s*OXYGENE|CANULE\s*NASALE/, image: 'cannule-nasale-oxygene-generic.webp', source: 'https://isolationgown.en.made-in-china.com/product/eFRQyDgdAPWY/China-Hospital-Medical-Adult-Pediatric-Infant-Neonate-Soft-Tip-Nasal-Oxygen-Cannula.html' },
  { pattern: /MASQUE\s*A\s*OXYGENE/, image: 'masque-oxygene-generique.jpg', source: 'https://www.orientmedicare.com/oxygen-mask.html' },
  { pattern: /MASQUE\s*CHIRURGICAL/, image: 'masque-chirurgical-generic.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Disposable_Medical_Mask.html' },
  { pattern: /DRA[P]?\s*D.?EXAMEN/, image: 'table-examen-papier-neutre.webp', source: 'https://m.made-in-china.com/product/Wholesale-Disposable-Exam-Couch-Paper-Sheet-Roll-Hospital-Examination-Paper-Roll-2108061605.html' },
  { pattern: /SPECULUM/, image: 'speculum-vaginal-generique.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Vaginal_Speculum.html' },
  { pattern: /POT\s*PRELEVEMENT|POT\s*COPROLOGIE/, image: 'pot-prelevement-neutre-plain.jpg', source: 'https://cnwtc2.en.made-in-china.com/product/eZgGrSPxgtcb/China-Disposable-Urine-Sample-Cups-Urine-Container-60ml-Urine-Specimen-Cup-for-Medical-Diagnosis.html' },
  { pattern: /BRACELET\s+D.?IDENTIFICATION/, image: 'bracelet-identification-neutre.webp', source: 'https://fr.made-in-china.com/co_hopemedical/product_Cheap-Hospital-Patients-Identification-Band-ID-Bracelet_ysoiiiesyg.html' },
  { pattern: /GARROT/, image: 'garrot-clip-neutre.webp', source: 'https://m.made-in-china.com/product/Allows-for-Easy-Operation-Plastic-Buckle-Tourniquet-Strap-with-Plastic-Clip-2005619125.html' },
  { pattern: /PLATEAU\s*HARICOT|PLATEAU\s*RENIFORME/, image: 'plateau-reniforme-inox-generic.png', source: 'https://www.made-in-china.com/products-search/hot-china-products/Kidney_Dish.html' },
  { pattern: /BASSIN\s*DE\s*LIT/, image: 'bassin-de-lit-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /CONTENEUR.*DECHET|RECUPERATEUR/, image: 'conteneur-dechets-piquants-neutre.png', source: 'https://www.medicalexpo.com/' },
  { pattern: /BARBOTEUR/, image: 'barboteur-oxygene-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /OXYMETRE|SATUROMETRE/, image: 'oxymetre-pouls-generic.jpg', source: 'https://www.made-in-china.com/products-search/hot-china-products/Pulse_Oximeter.html' },
  { pattern: /TENSIOMETRE.*POIGNET/, image: 'tensiometre-poignet-neutre.jpg', source: 'https://www.medisana.de/en/BW-355-Wrist-Blood-Pressure-Monitor/51078' },
  { pattern: /BRASSARD\s*TENSIOMETRE/, image: 'brassard-tensiometre-neutre.jpg', source: 'https://rescue-essentials.com/pvc-handheld-aneroid-sphygmomanometer-for-adults-bp-cuff/' },
  { pattern: /TENSIOMETRE|SPHYGMOMANOMETER|BRASSARD/, image: 'tensiometre-numerique-generique.jpg', source: 'https://nbnouman.en.made-in-china.com/product/RZhtBqmJvAiU/China-Low-Price-Promotion-Digital-Blood-Pressure-Monitor-for-Clinical-Hospital.html' },
  { pattern: /STHETOSCOPE|STETHOSCOPE/, image: 'stethoscope-generique.jpg', source: 'https://greenlifemedical.en.made-in-china.com/product/KAiYxzavTfVn/China-Top-Sale-Kt-120-Medical-Stethoscope-Manual-Stethoscope.html' },
  { pattern: /THERMOMETRE.*SANS\s*CONTACT|THERMOFLASH/, image: 'thermometre-digital-generique.webp', source: 'https://ullwin.en.made-in-china.com/product/sEgRVPxAOXhc/China-Home-Health-Digital-Thermometer-with-CE-FDA-Approved.html' },
  { pattern: /THERMOMETRE|HYGROMETRE/, image: 'thermometre-digital-generique.webp', source: 'https://ullwin.en.made-in-china.com/product/sEgRVPxAOXhc/China-Home-Health-Digital-Thermometer-with-CE-FDA-Approved.html' },
  { pattern: /GRAVIDOMETRE|GESTOGRAMME|DISQUE\s*DE\s*GROSSESSE/, image: 'gestogramme-neutre.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /PESE\s*BEBE|BALANCE\s*BEBE/, image: 'pese-bebe-generique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /PESE\s*PERSONNE.*MECANIQUE|BALANCE.*MECANIQUE/, image: 'pese-personne-mecanique-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /PESE\s*PERSONNE|BALANCE\s*ADULTE/, image: 'pese-personne-electronique-generique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /TOISE.*MURAL/, image: 'toise-murale-electronique-neutre.jpg', source: 'https://www.chardermedical.com/mounted-height-stadiometer/HM210D.html' },
  { pattern: /TOISE.*PEDIATRIQUE|INFANTOMETRE/, image: 'infantometre-neutre.jpg', source: 'https://www.tradeindia.com/products/otica-infantometer-c7910635.html' },
  { pattern: /TOISE|STADIOMETRE/, image: 'toise-adulte-neutre.jpg', source: 'https://www.topgim.com/pt/fitness/estadiometro-para-medicao-da-altura_p1575.html' },
  { pattern: /FAUTEUIL\s*ROULANT/, image: 'fauteuil-roulant-generique.jpg', source: 'https://www.pomocedlaseniora.pl/wozek-reczny-standardowy-ze-stali-precyzyjnej-708-delight-44-cm-nfz-i407786' },
  { pattern: /CANNE\s*PLIABLE/, image: 'canne-pliable-neutre.jpg', source: 'https://www.walmart.ca/fr/ip/canne-pliante-robuste-lgre-rglable-avec-poigne-en-t-de-drive-medical-noire/6000194059087' },
  { pattern: /CANNE\s*ANGLAIS|BEQUILLE|B[EÉ]QUILLE/, image: 'cannes-anglaises-neutres.jpg', source: 'https://plusdesoins.com/products/bequille-canadienne' },
  { pattern: /COLLIER\s*CERVICAL.*GONFL|COLLIER\s*GONFLABLE/, image: 'collier-cervical-gonflable-neutre.webp', source: 'https://es.made-in-china.com/co_mywellsafety/product_M-Cc01-Top-Product-Adjust-Cervical-Collar-Air-Neck-Brace-Collar_rghiserhg.html' },
  { pattern: /COLLIER\s*CERVICAL/, image: 'collier-cervical-rigide-neutre.jpg', source: 'https://www.medicalexpo.it/prod/elmaslar/product-68345-997121.html' },
  { pattern: /PEN\s*LIGHT|LAMPE\s*STYLO/, image: 'lampe-stylo-medicale-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /DIAPASON/, image: 'diapason-medical-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /DETECTEUR\s*DES\s*VEINES/, image: 'detecteur-veines-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /MARTEAU.*REFLEXE|BABINSKY/, image: 'marteau-reflexe-babinski-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /DOPPLER\s*F(O|Œ)ETAL/, image: 'doppler-foetal-generique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /NEBULISEUR/, image: 'nebuliseur-compresseur-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /O(T|P)OSCOPE/, image: 'otoscope-neutre.webp', source: 'https://mic.en.made-in-china.com/product/' },
  { pattern: /APPAREIL\s*D.?ANESTHESIE/, image: 'appareil-anesthesie-neutre.jpg', source: 'https://sa.made-in-china.com/co_gzysenmed/product_Ysav01b2-Advance-Anesthesia-Machine-Hospital-Operation-Equipment-Anesthesia-Machine-Medical-Equipment_uognhseoeg.html' },
  { pattern: /ASPIRATEUR.*MUCOSITES/, image: 'aspirateur-mucosites-neutre.webp', source: 'https://www.jnyelltech.com/suction-machine/' },
  { pattern: /DEFRIBILLATEUR|DEFIBRILLATEUR/, image: 'defibrillateur-aed-generique.webp', source: 'https://sa.made-in-china.com/co_foinoe/product_Handheld-Automatic-Heart-Pacemaker-Cheap-External-Defibrillator-Aed-Defibrillator-Aed-Machine-Defibrillator-Monitor_yssniygesg.html' },
  { pattern: /MONITEUR\s*DE\s*SURVEILLANCE/, image: 'moniteur-surveillance-generique.jpg', source: 'https://www.sinoheromed.com/?a=index&aid=146&c=View&lang=cn&m=home' },
  { pattern: /MONITEUR\s*F(O|Œ)ETAL/, image: 'moniteur-foetal-generique.jpg', source: 'https://gfmed.ru/product/fetalnyy-monitor-mediana-fm-20' },
  { pattern: /ECG/, image: 'ecg-generique.jpg', source: 'https://getwellue.com/' },
  { pattern: /ANALYSEUR.*HEMATOLOGIE|HEMATOLOGIE/, image: 'analyseur-hematologie-erba-h360.jpg', source: 'https://www.medicalexpo.de/prod/erba-diagnostics-mannheim/product-68387-936901.html' },
  { pattern: /ANALYSEUR.*COAGULATION|COAGULATION/, image: 'analyseur-coagulation-erba-ecl760.jpg', source: 'https://www.erbalachema.com/en/products-and-solutions/coagulation/ecl-760/' },
  { pattern: /ANALYSEUR.*SEMI.?AUTOMATIQUE|SEMI.?AUTOMATIQUE.*BIOCHIMIE/, image: 'analyseur-biochimie-semi-automatique-neutre.jpg', source: 'https://www.tradeindia.com/products/semi-automatic-model-biochemistry-analyzer-for-laboratory-use-7955356.html' },
  { pattern: /ANALYSEUR.*AUTOMATIQUE.*BIOCHIMIE/, image: 'analyseur-biochimie-automatique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /LAVEUR\s*ELISA/, image: 'laveur-elisa-generique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /ANALYSEUR|ANALYZER|BIOCHIMIE/, image: 'analyseur-biochimie-automatique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /CENTRIFUGEUSE/, image: 'centrifugeuse-6-tubes-generique.webp', source: 'https://wincom.en.made-in-china.com/product/SCHJYrsUCRWN/China-Laboratory-Equipment-Low-Speed-Centrifuge-with-6-Tubes-Rotor-C-801b.html' },
  { pattern: /INCUBATEUR/, image: 'incubateur-laboratoire-generique.webp', source: 'https://lianhuakeji-2021.en.made-in-china.com/product/cwDavXMGAApC/China-Digital-Bench-Top-Compact-Constant-Temperature-Laboratory-Incubator-18L-0-63-Cu-FT-Rt-5-65-ordm-C-180W-220V-180W-220V.html' },
  { pattern: /MICROSCOPE/, image: 'microscope-binoculaire-neutre.webp', source: 'https://wincom.en.made-in-china.com/product/FKqEQlIZArYy/China-Xsp-207-Medical-Laboratory-Binocular-Microscope.html' },
  { pattern: /VORTEX/, image: 'vortex-mixer-laboratoire-neutre.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /BAIN\s*MARIE/, image: 'bain-marie-laboratoire-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /AGITATEUR\s*MAGNETIQUE/, image: 'agitateur-magnetique-chauffant-neutre.png', source: 'https://heidolph.com/america/en/magnetic-stirrer~c139' },
  { pattern: /POUPINEL/, image: 'poupinel-neutre.webp', source: 'https://www.socimed.com/1115-poupinel-sterilisateur-chaleur' },
  { pattern: /AUTOCLAVE|STERILISATEUR/, image: 'autoclave-30l-neutre.png', source: 'https://www.medicalexpo.com/' },
  { pattern: /TABLE\s*OPERATOIRE/, image: 'table-operatoire-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /BRANCARD/, image: 'brancard-pliant-neutre.jpg', source: 'https://www.folding-stretchers.com/sale-29361277-patient-transfer-portable-manual-ambulance-folding-stretcher.html' },
  { pattern: /LIT\s*BERCEAU/, image: 'lit-berceau-neutre.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /LIT\s*D.?HOSPITALISATION|LIT\s*HOSPITALIER/, image: 'lit-hospitalier-manuel-neutre.jpg', source: 'https://jdmed1984.en.made-in-china.com/product/dGqUlaOkrCpX/China-Two-Function-Manual-Hospital-Bed-with-Collapsible-Aluminum-Side-Rails.html' },
  { pattern: /TABLE\s*D.?ACCOUCHEMENT/, image: 'table-accouchement-generique.webp', source: 'https://yueshen.en.made-in-china.com/product/MjfnqTEcOeVt/China-Medical-Equipment-Hospital-Electric-Integrated-Delivery-Table-Obstetric-Delivery-Bed.html' },
  { pattern: /TABLE\s*DE\s*CONSULTATION|TABLE\s*CONSULTATION/, image: 'table-consultation-medicale-neutre.jpg', source: 'https://medwish.com/ag-ecc01-examination-couch/' },
  { pattern: /TABLE\s*DE\s*MAYO|TABLE\s*MAYO/, image: 'table-mayo-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /TABLE\s*DE\s*CHEVET|TABLE\s*CHEVET/, image: 'table-chevet-neutre.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /ESCABOT|MARCHEPIED/, image: 'escabot-medical-neutre.jpg', source: 'https://img.medicalexpo.es/images_me/photo-mg/125865-15980820.jpg' },
  { pattern: /PARAVENT/, image: 'paravent-medical-generique.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /POTENCE/, image: 'perfusion-potence-neutre.webp', source: 'https://www.medicalexpo.com/' },
  { pattern: /TABOURET|CHAISE/, image: 'tabouret-laboratoire-neutre.jpg', source: 'https://medmebel-msk.com/products/taburet-laboratornyi-ns-140v' },
  { pattern: /GUERIDON|CHARIOT|CHARIOT\s*DE\s*SOINS/, image: 'chariot-instruments-generique.webp', source: 'https://wincom.en.made-in-china.com/product/dKhEliScMjVI/China-Stainless-Steel-Two-Shelves-Hospital-Medical-Instrument-Trolley.html' },
  { pattern: /SCIALYTIQUE|LAMPE\s*OPERATOIRE/, image: 'lampe-surgicale-mobile-neutre.jpg', source: 'https://www.medicalexpo.es/prod/shanghai-zhenghua-medical-equipment/product-80916-1100944.html' },
  { pattern: /ECHOGRAPHE/, image: 'ultrasound-portable-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /IRM\b/, image: 'irm-generique.webp', source: 'https://fr.made-in-china.com/co_gz-medequipment/product_China-1-5t-Hospital-Imaging-Machine-Medical-MRI-Scanner_yuuhhnnogn.html' },
  { pattern: /RADIOGRAPHIE/, image: 'radiographie-mobile-neutre.jpg', source: 'https://www.medicalexpo.com/' },
  { pattern: /C.?ARM/, image: 'c-arm-generique.webp', source: 'https://forevermed.en.made-in-china.com/product/NZFTPXrVLuav/China-High-Frequency-40-kHz-Fluoroscopy-Tube-C-Arm-X-Ray.html' },
];

const PRODUCT_IMAGE_RULES: ProductImageRule[] = [...CURATED_PRODUCT_IMAGE_RULES, ...LEGACY_PRODUCT_IMAGE_RULES];

/** Selects an exact brand/product photo first, then a neutral photo of the matching product type. */
export function getCuratedProductImage(name: string, brand?: string, _manufacturer?: string): CuratedProductImage | undefined {
  const foldedName = fold(name);
  const foldedBrand = fold(brand || inferProductBrand(name) || '');
  const brandMatch = BRAND_IMAGE_RULES.find((rule) => rule.brand === foldedBrand && rule.pattern.test(foldedName));
  if (brandMatch) return image(brandMatch.image, brandMatch.source);

  const productMatch = PRODUCT_IMAGE_RULES.find((rule) => rule.pattern.test(foldedName));
  return productMatch ? image(productMatch.image, productMatch.source) : undefined;
}

/** Product notices are used only when explicitly attached to the product record. */
export function getCuratedProductNotice(_name: string, _brand?: string, _manufacturer?: string): CuratedProductNotice | undefined {
  return undefined;
}
