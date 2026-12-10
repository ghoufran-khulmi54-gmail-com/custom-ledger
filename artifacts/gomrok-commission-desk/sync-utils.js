import { storedDateToISO } from './shamsi-calendar-domain.js';

// Supabase's Data API caps a single response; do not mistake a page for all rows.
export async function fetchAllRows(client, table) {
  const rows = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await client.from(table).select('*').order('id', { ascending: true }).range(offset, offset + size - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < size) return rows;
  }
}

export function normalizeSyncDate(value) {
  const isoDate = storedDateToISO(value);
  if (isoDate) return isoDate;
  const error = new TypeError('Transaction date is not a valid ISO or Shamsi date.');
  error.code = 'INVALID_DATE';
  throw error;
}

export function normalizeSyncRevision(value) {
  const revision = Number(value);
  return Number.isSafeInteger(revision) && revision > 0 ? revision : null;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function hasSyncedParent(rows, parentId) {
  const id = String(parentId ?? '');
  if (!UUID_PATTERN.test(id)) return false;
  return (rows || []).some((row) =>
    String(row?.id ?? '').toLowerCase() === id.toLowerCase() &&
    row?._pending_sync === false &&
    !row?._sync_conflict,
  );
}

export function markSyncConflict(row, remoteRow, reason = 'remote_changed') {
  const previous = row._sync_conflict;
  const previousRevision = normalizeSyncRevision(previous?.remoteRow?.sync_revision);
  const nextRevision = normalizeSyncRevision(remoteRow?.sync_revision);
  const unchangedSnapshot = Boolean(previous) &&
    Boolean(previous.remoteRow) === Boolean(remoteRow) &&
    previousRevision === nextRevision;
  row._sync_conflict = {
    remoteRow: remoteRow ? { ...remoteRow } : null,
    reason,
    detectedAt: unchangedSnapshot ? previous.detectedAt : new Date().toISOString(),
  };
  row._pending_sync = true;
  return row;
}

export function mergeSyncedRows(remote = [], local = [], deletedIds = [], {
  matches = (remoteRow, localRow) => remoteRow.id === localRow.id,
} = {}) {
  const deleted = new Set(deletedIds);
  const merged = remote
    .filter((row) => !deleted.has(row.id))
    .map((row) => {
      const mergedRow = { ...row, _pending_sync: false };
      const revision = normalizeSyncRevision(row.sync_revision);
      if (revision === null) delete mergedRow._sync_base_revision;
      else mergedRow._sync_base_revision = revision;
      return mergedRow;
    });

  for (const row of local) {
    if (deleted.has(row.id)) continue;
    const existingIndex = merged.findIndex((item) => matches(item, row));
    const hasLocalChanges = row._pending_sync !== false;

    if (existingIndex !== -1) {
      if (!hasLocalChanges) continue;

      const existing = merged[existingIndex];
      const localBase = normalizeSyncRevision(row._sync_base_revision);
      const remoteRevision = normalizeSyncRevision(existing.sync_revision);
      const combined = {
        ...existing,
        ...row,
        id: existing.id,
        sync_revision: existing.sync_revision,
        _sync_base_revision: localBase,
        _pending_sync: true,
      };

      if (row._sync_conflict) {
        markSyncConflict(combined, existing, 'remote_changed');
      } else if (localBase === null || remoteRevision === null || localBase !== remoteRevision) {
        markSyncConflict(combined, existing, localBase === null ? 'unknown_base' : 'remote_changed');
      } else {
        delete combined._sync_conflict;
      }
      merged[existingIndex] = combined;
      continue;
    }

    if (hasLocalChanges) {
      if (row._sync_conflict || normalizeSyncRevision(row._sync_base_revision) !== null) {
        const conflictRow = { ...row };
        markSyncConflict(conflictRow, null, 'remote_deleted');
        merged.push(conflictRow);
      } else {
        merged.push({ ...row, _pending_sync: true });
      }
    }
  }
  return merged;
}

export function mergeSyncedRowsPreservingLocal(remote = [], local = [], deletedIds = [], preserveLocal = () => false) {
  const deleted = new Set(deletedIds.map(String));
  const preservedLocal = local.filter((row) =>
    !deleted.has(String(row.id)) && preserveLocal(row));
  const preservedIds = new Set(preservedLocal.map((row) => String(row.id)));
  const merged = mergeSyncedRows(
    remote.filter((row) => !preservedIds.has(String(row.id))),
    local.filter((row) => !preservedIds.has(String(row.id))),
    deletedIds,
  );

  return [
    ...merged,
    ...preservedLocal.map((row) => ({ ...row, _pending_sync: true })),
  ];
}

// Apply a single-row compare-and-set. Existing rows are updated only when the
// server revision still matches the version this device last read; new rows use
// INSERT so a duplicate can never silently become an overwrite.
export async function uploadQueuedRow(client, table, payload, row, {
  normalize = (data) => data,
  expectedRevision = row._sync_base_revision,
  persist = () => {},
} = {}) {
  if (row._sync_conflict) {
    return { data: row._sync_conflict.remoteRow, error: null, conflict: true };
  }

  const revision = normalizeSyncRevision(expectedRevision);
  const rowId = payload.id || row.id;
  const localUpdatedAt = row.updated_at;
  let data;
  let error;

  if (revision !== null) {
    const { id: _id, ...fields } = payload;
    ({ data, error } = await client.from(table)
      .update({ ...fields, sync_revision: revision + 1 })
      .eq('id', rowId)
      .eq('sync_revision', revision)
      .select('*')
      .maybeSingle());
    if (error) return { data, error };
    if (!data) {
      return loadConflictSnapshot(client, table, rowId, row, normalize, persist);
    }
  } else {
    ({ data, error } = await client.from(table).insert(payload).select('*').single());
    if (error) {
      if (!rowId || !isDuplicateKeyError(error)) return { data, error };
      const conflict = await loadConflictSnapshot(client, table, rowId, row, normalize, persist);
      return conflict.error ? { ...conflict, error } : conflict;
    }
    if (!data) return { data: null, error: new Error(`No row returned from ${table} insert`) };
  }

  if (!data || typeof data !== 'object' || Array.isArray(data) || data.id == null) {
    return {
      data: null,
      error: new Error(`Expected a single saved row from ${table}; local data remains queued`),
    };
  }
  const normalized = normalize(data);
  if (!normalized || typeof normalized !== 'object' || Array.isArray(normalized)) {
    return {
      data: null,
      error: new Error(`Could not normalize the saved row from ${table}; local data remains queued`),
    };
  }
  if (row.updated_at !== localUpdatedAt) {
    // A second local edit happened while this request was in flight. The saved
    // snapshot is now the base for the newer queued edit.
    row.sync_revision = data.sync_revision;
    row._sync_base_revision = normalizeSyncRevision(data.sync_revision);
    row._pending_sync = true;
    persist();
    return { data, error: null, localChangedDuringUpload: true };
  }

  Object.assign(row, data, normalized, {
    _sync_base_revision: normalizeSyncRevision(data.sync_revision),
    _pending_sync: false,
  });
  delete row._sync_conflict;
  persist();
  return { data, error: null };
}

async function loadConflictSnapshot(client, table, rowId, row, normalize, persist) {
  const { data, error } = await client.from(table).select('*').eq('id', rowId).maybeSingle();
  if (error) return { data: null, error };
  const remoteRow = data
    ? {
      ...data,
      ...(normalize(data) || {}),
      _sync_base_revision: normalizeSyncRevision(data.sync_revision),
      _pending_sync: false,
    }
    : null;
  markSyncConflict(row, remoteRow, remoteRow ? 'remote_changed' : 'remote_deleted');
  persist();
  return { data: remoteRow, error: null, conflict: true };
}

function isDuplicateKeyError(error) {
  return error?.code === '23505' || /duplicate key|unique constraint/i.test(String(error?.message || ''));
}
