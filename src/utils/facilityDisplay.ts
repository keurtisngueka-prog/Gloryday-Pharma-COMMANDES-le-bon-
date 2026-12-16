type FacilityDisplaySource = {
  facilityName?: string | null;
  facilityType?: string | null;
  facilityTypeOther?: string | null;
};

const normalizeFacilityLabel = (value: string) => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLocaleLowerCase('fr')
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

/** Keeps the saved facility name intact while making same-named structures distinguishable in lists. */
export const getFacilityDisplayName = (source: FacilityDisplaySource | null | undefined): string => {
  const name = String(source?.facilityName || '').trim();
  if (!name) return 'Établissement';

  const type = String(source?.facilityType || '').trim();
  const resolvedType = type.toLocaleLowerCase('fr') === 'autre'
    ? String(source?.facilityTypeOther || '').trim()
    : type;
  if (!resolvedType) return name;

  const normalizedName = normalizeFacilityLabel(name);
  const normalizedType = normalizeFacilityLabel(resolvedType);
  if (!normalizedType || normalizedName === normalizedType || normalizedName.startsWith(`${normalizedType} `)) return name;
  return `${resolvedType} ${name}`;
};

export const getFacilitySearchText = (source: FacilityDisplaySource | null | undefined): string => [
  source?.facilityName,
  source?.facilityType,
  source?.facilityTypeOther,
  getFacilityDisplayName(source),
].filter(Boolean).join(' ');
