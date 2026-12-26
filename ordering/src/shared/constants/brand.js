export const BRAND = {
  name: 'ALTHAF FOOD COURT',
  shortTop: 'ALTHAF',
  shortBottom: 'FOOD COURT',
  tagline: 'Signature Wok, Charcoal Grill & Heritage Biriyani — Fresh at Your Table',
  defaultAddress: '42 Heritage Bazaar Road, Clock Tower Square, Chennai 600001',
  defaultPhone: '+91 98765 43210',
  defaultHours: '11:00 AM – 11:00 PM (All Days)',
  defaultRadiusKm: 2,
};

export function formatBrandDisplayName(rawName) {
  const clean = String(rawName || '').trim();
  if (!clean || /^altaf food court$/i.test(clean)) {
    return BRAND.name;
  }
  return clean;
}

export const DEMO_LOCALITIES = [
  { id: 'loc-1', name: 'Clock Tower Main Road', distanceKm: 0.4, area: 'Central Bazaar' },
  { id: 'loc-2', name: 'MG Market Cross Street', distanceKm: 1.2, area: 'South Commercial' },
  { id: 'loc-3', name: 'Metro Junction Residency', distanceKm: 1.8, area: 'East Avenue' },
  { id: 'loc-4', name: 'Riverside Tech Hub', distanceKm: 2.0, area: 'Boundary Zone' },
  { id: 'loc-5', name: 'Outer Bypass Highway', distanceKm: 3.6, area: 'Outside Radius' },
];
