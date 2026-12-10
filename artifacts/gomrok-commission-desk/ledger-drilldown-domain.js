const LEDGER_VIEWS = new Set(['daily', 'border', 'saraf', 'remittances']);
const FILTER_KEYS = [
  'allDates',
  'currency',
  'transactionType',
  'category',
  'date',
  'vehicleId',
  'remittanceId',
  'vehicleSearch',
];

export function buildLedgerDrilldownHref(view, filters = {}, hash = '') {
  if (!LEDGER_VIEWS.has(view)) throw new Error('Unsupported ledger view');
  const params = new URLSearchParams({ view });
  for (const key of FILTER_KEYS) {
    const value = filters[key];
    if (value == null || value === '' || value === false) continue;
    if (key === 'allDates') {
      if (value) params.set(key, '1');
      continue;
    }
    params.set(key, String(value));
  }
  return `./index.html?${params.toString()}${hash ? `#${encodeURIComponent(hash.replace(/^#/, ''))}` : ''}`;
}

function getVehicleIdsForRemittance(remittanceId, vehicles) {
  return new Set((vehicles || [])
    .filter((vehicle) => String(vehicle?.remittance_id ?? '') === String(remittanceId ?? ''))
    .map((vehicle) => String(vehicle.id)));
}

function matchesCurrency(row, currency) {
  if (!currency || currency === 'all') return true;
  return currency === 'USD' ? row?.currency === 'USD' : row?.currency !== 'USD';
}

function matchesVehicle(row, vehicleId) {
  return !vehicleId || String(row?.vehicle_id ?? '') === String(vehicleId) ||
    (Array.isArray(row?.vehicle_allocations) && row.vehicle_allocations.some((allocation) =>
      String(allocation?.vehicle_id ?? allocation?.vehicleId ?? '') === String(vehicleId)));
}

function matchesRemittance(row, remittanceId, vehicles) {
  if (!remittanceId) return true;
  if (String(row?.remittance_id ?? '') === String(remittanceId) ||
      String(row?.funding_remittance_id ?? '') === String(remittanceId)) return true;
  const linkedVehicles = getVehicleIdsForRemittance(remittanceId, vehicles);
  if (row?.vehicle_id && linkedVehicles.has(String(row.vehicle_id))) return true;
  return Array.isArray(row?.vehicle_allocations) && row.vehicle_allocations.some((allocation) =>
    linkedVehicles.has(String(allocation?.vehicle_id ?? allocation?.vehicleId ?? '')));
}

export function filterDailyLedgerRows(rows = [], filters = {}, vehicles = []) {
  return (Array.isArray(rows) ? rows : []).filter((row) => {
    if (!matchesCurrency(row, filters.currency)) return false;
    if (filters.transactionType && filters.transactionType !== 'all' &&
        row.transaction_type !== filters.transactionType) return false;
    if (filters.category && filters.category !== 'all' && row.category !== filters.category) return false;
    if (filters.date && row.transaction_date !== filters.date) return false;
    if (!matchesVehicle(row, filters.vehicleId)) return false;
    return matchesRemittance(row, filters.remittanceId, vehicles);
  });
}

export function filterSarafLedgerRows(rows = [], filters = {}, vehicles = []) {
  return (Array.isArray(rows) ? rows : []).filter((row) =>
    matchesCurrency(row, filters.currency) &&
    matchesVehicle(row, filters.vehicleId) &&
    matchesRemittance(row, filters.remittanceId, vehicles));
}

export function filterRemittanceRows(remittances = [], filters = {}, vehicles = []) {
  return (Array.isArray(remittances) ? remittances : []).filter((remittance) => {
    if (filters.remittanceId && String(remittance?.id ?? '') !== String(filters.remittanceId)) return false;
    if (!filters.vehicleId) return true;
    return (vehicles || []).some((vehicle) =>
      String(vehicle?.id ?? '') === String(filters.vehicleId) &&
      String(vehicle?.remittance_id ?? '') === String(remittance?.id ?? ''));
  });
}
