export const POLICY_KEYS = ['shipping','returns','cancellation','custom-printing','payments','privacy','terms'];
export const POLICY_FIELDS = ['titleEn','titleAr','contentEn','contentAr'];

export function publishedPolicy(settings,key) {
  if (!POLICY_KEYS.includes(key)) return null;
  const edition=settings?.policyPages?.[key]?.published;
  return edition && Number.isFinite(Date.parse(edition.updatedAt))
    && POLICY_FIELDS.every(field=>typeof edition[field]==='string' && edition[field].trim()) ? edition : null;
}

export function isPublicGalleryItem(item) {
  return item?.status==='approved' && item.consent===true && item.active===true;
}
