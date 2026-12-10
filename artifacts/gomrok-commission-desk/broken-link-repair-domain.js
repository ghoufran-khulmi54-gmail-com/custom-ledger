const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function normalizeBrokenLinkParentId(parentId) {
  const value = String(parentId ?? '');
  return UUID_PATTERN.test(value) ? value.toLowerCase() : value;
}

function addReference(groups, parentType, collection, row, field, allocationIndex = null) {
  const parentId = String(allocationIndex === null
    ? row?.[field] ?? ''
    : row?.[field]?.[allocationIndex]?.vehicle_id ?? '').trim();
  if (!parentId) return;
  const key = `${parentType}:${normalizeBrokenLinkParentId(parentId)}`;
  const group = groups.get(key) || { parentType, parentId, references: [] };
  group.references.push({ collection, row, field, allocationIndex });
  groups.set(key, group);
}

export function brokenLinkReferenceKey(reference) {
  const parentId = reference?.allocationIndex === null
    ? reference?.row?.[reference.field] ?? ''
    : reference?.row?.[reference.field]?.[reference.allocationIndex]?.vehicle_id ?? '';
  return JSON.stringify([
    reference?.collection,
    String(reference?.row?.id ?? ''),
    reference?.field,
    reference?.allocationIndex ?? null,
    normalizeBrokenLinkParentId(parentId),
  ]);
}

function isRepairableLedgerRow(row) {
  return !row?._sync_conflict;
}

export function findRepairableBrokenLinkReferences(state = {}) {
  const groups = new Map();

  for (const row of state.sarafTransactions || []) {
    if (!isRepairableLedgerRow(row)) continue;
    addReference(groups, 'vehicle', 'sarafTransactions', row, 'vehicle_id');
    addReference(groups, 'remittance', 'sarafTransactions', row, 'remittance_id');
  }
  for (const row of state.dailyTransactions || []) {
    if (!isRepairableLedgerRow(row)) continue;
    addReference(groups, 'vehicle', 'dailyTransactions', row, 'vehicle_id');
    addReference(groups, 'remittance', 'dailyTransactions', row, 'funding_remittance_id');
    if (row.transaction_type === 'customer_payment') {
      addReference(groups, 'customer_invoice', 'dailyTransactions', row, 'customer_invoice_id');
    }
    for (let index = 0; index < (row.vehicle_allocations || []).length; index += 1) {
      addReference(groups, 'vehicle', 'dailyTransactions', row, 'vehicle_allocations', index);
    }
  }

  const pendingParents = new Set([
    ...(state.records || []).filter((row) => row?._pending_sync === true || row?._sync_conflict)
      .map((row) => `vehicle:${String(row.id).toLowerCase()}`),
    ...(state.remittances || []).filter((row) => row?._pending_sync === true || row?._sync_conflict)
      .map((row) => `remittance:${String(row.id).toLowerCase()}`),
    ...(state.customerInvoices || []).filter((row) => row?._pending_sync === true || row?._sync_conflict)
      .map((row) => `customer_invoice:${String(row.id).toLowerCase()}`),
  ]);

  return [...groups.values()].filter((group) =>
    !pendingParents.has(`${group.parentType}:${group.parentId.toLowerCase()}`));
}

export function findApprovedBrokenLinkCandidates(state = {}, {
  missingVehicleIds = [],
  missingRemittanceIds = [],
  missingCustomerInvoiceIds = [],
} = {}) {
  const missingVehicles = new Set(missingVehicleIds.map((id) => String(id).toLowerCase()));
  const missingRemittances = new Set(missingRemittanceIds.map((id) => String(id).toLowerCase()));
  const missingCustomerInvoices = new Set(missingCustomerInvoiceIds.map((id) => String(id).toLowerCase()));
  const groups = findRepairableBrokenLinkReferences(state).filter((group) =>
    (group.parentType === 'vehicle' ? missingVehicles
      : group.parentType === 'remittance' ? missingRemittances
        : missingCustomerInvoices)
      .has(group.parentId.toLowerCase()));

  const dailyVehicleLinks = groups
    .filter((group) => group.parentType === 'vehicle')
    .flatMap((group) => group.references
      .filter((reference) => reference.collection === 'dailyTransactions')
      .map((reference) => ({ ...reference, parentId: group.parentId, group })));
  const sarafRemittanceLinks = groups
    .filter((group) => group.parentType === 'remittance')
    .flatMap((group) => group.references
      .filter((reference) => reference.collection === 'sarafTransactions')
      .map((reference) => ({ ...reference, parentId: group.parentId, group })));
  const invoicePaymentLinks = groups
    .filter((group) => group.parentType === 'customer_invoice')
    .flatMap((group) => group.references
      .filter((reference) => reference.collection === 'dailyTransactions')
      .map((reference) => ({ ...reference, parentId: group.parentId, group })));

  return {
    groups,
    dailyVehicleLinks,
    sarafRemittanceLinks,
    invoicePaymentLinks,
    total: groups.length,
    unlinkableTotal: groups.reduce((count, group) =>
      count + (group.parentType !== 'customer_invoice' &&
        group.references.some((reference) => reference.allocationIndex === null) ? 1 : 0), 0),
  };
}

function setReferenceParent(reference, parentId) {
  if (reference.allocationIndex === null) {
    reference.row[reference.field] = parentId;
    return;
  }
  const allocations = reference.row[reference.field];
  if (!Array.isArray(allocations) || !allocations[reference.allocationIndex]) return;
  allocations[reference.allocationIndex] = {
    ...allocations[reference.allocationIndex],
    vehicle_id: parentId,
  };
}

function markRowsPending(rows, updatedAt) {
  for (const row of rows) {
    row.updated_at = updatedAt;
    row._pending_sync = true;
  }
}

export function unlinkApprovedBrokenLinks(state, options = {}, updatedAt = new Date().toISOString()) {
  const candidates = findApprovedBrokenLinkCandidates(state, options);
  const approvedReferenceKeys = options.approvedReferenceKeys;
  const approvedCandidates = approvedReferenceKeys
    ? {
      ...candidates,
      groups: candidates.groups.map((group) => ({
        ...group,
        references: group.references.filter((reference) =>
          approvedReferenceKeys.has(brokenLinkReferenceKey(reference))),
      })).filter((group) => group.references.length),
    }
    : candidates;
  const changedGroups = approvedCandidates.groups.filter((group) => group.parentType !== 'customer_invoice' &&
    group.references.some((reference) => reference.allocationIndex === null));
  const changedRows = new Set();
  for (const group of changedGroups) {
    for (const reference of group.references) {
      if (reference.allocationIndex !== null) continue;
      setReferenceParent(reference, null);
      changedRows.add(reference.row);
    }
  }
  markRowsPending(changedRows, updatedAt);
  return { ...approvedCandidates, groups: changedGroups, total: changedGroups.length };
}

export function relinkApprovedBrokenLinkGroup(
  state,
  group,
  replacementId,
  updatedAt = new Date().toISOString(),
  approvedReferenceKeys = null,
) {
  const parents = group?.parentType === 'vehicle' ? state.records
    : group?.parentType === 'remittance' ? state.remittances : state.customerInvoices;
  const replacement = (parents || []).find((parent) =>
    String(parent?.id) === String(replacementId) &&
    parent?._pending_sync !== true &&
    !parent?._sync_conflict &&
    UUID_PATTERN.test(String(parent?.id ?? '')));
  if (!group || !replacement || String(group.parentId) === String(replacement.id)) {
    return { rows: [], replacement: null };
  }

  const references = findRepairableBrokenLinkReferences(state)
    .find((candidate) => candidate.parentType === group.parentType &&
      normalizeBrokenLinkParentId(candidate.parentId) ===
        normalizeBrokenLinkParentId(group.parentId))?.references
    .filter((reference) => !approvedReferenceKeys ||
      approvedReferenceKeys.has(brokenLinkReferenceKey(reference))) || [];
  const rows = new Set();
  for (const reference of references) {
    setReferenceParent(reference, replacement.id);
    rows.add(reference.row);
  }
  markRowsPending(rows, updatedAt);
  return { rows: [...rows], references, replacement };
}
