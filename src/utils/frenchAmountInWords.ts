const units = [
  'zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
  'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize',
];

function underHundred(value: number): string {
  if (value < 17) return units[value];
  if (value < 20) return `dix-${units[value - 10]}`;
  if (value < 70) {
    const tens = Math.floor(value / 10);
    const remainder = value % 10;
    const tensWords = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante'];
    if (remainder === 0) return tensWords[tens];
    if (remainder === 1) return `${tensWords[tens]} et un`;
    return `${tensWords[tens]}-${units[remainder]}`;
  }
  if (value < 80) {
    const remainder = value - 60;
    return remainder === 11 ? 'soixante et onze' : `soixante-${underHundred(remainder)}`;
  }
  const remainder = value - 80;
  return remainder === 0 ? 'quatre-vingts' : `quatre-vingt-${underHundred(remainder)}`;
}

function underThousand(value: number): string {
  if (value < 100) return underHundred(value);
  const hundreds = Math.floor(value / 100);
  const remainder = value % 100;
  const prefix = hundreds === 1 ? 'cent' : `${units[hundreds]} cent`;
  if (remainder === 0) return hundreds > 1 ? `${prefix}s` : prefix;
  return `${prefix} ${underHundred(remainder)}`;
}

function integerInFrench(value: number): string {
  if (value < 1000) return underThousand(value);
  const billions = Math.floor(value / 1_000_000_000);
  const millions = Math.floor((value % 1_000_000_000) / 1_000_000);
  const thousands = Math.floor((value % 1_000_000) / 1000);
  const remainder = value % 1000;
  const parts: string[] = [];

  if (billions) parts.push(`${billions === 1 ? 'un' : integerInFrench(billions)} milliard${billions > 1 ? 's' : ''}`);
  if (millions) parts.push(`${integerInFrench(millions)} million${millions > 1 ? 's' : ''}`);
  if (thousands) parts.push(thousands === 1 ? 'mille' : `${underThousand(thousands)} mille`);
  if (remainder) parts.push(underThousand(remainder));
  return parts.join(' ');
}

/** Converts a non-negative whole FCFA amount to French words. */
export function amountInFrenchWords(amount: number): string {
  const rounded = Number.isFinite(amount) ? Math.max(0, Math.trunc(Math.round(amount))) : 0;
  if (!Number.isSafeInteger(rounded)) return 'montant non disponible';
  return `${integerInFrench(rounded)} francs CFA`;
}
