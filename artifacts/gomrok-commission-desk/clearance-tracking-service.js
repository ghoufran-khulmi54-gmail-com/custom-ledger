import {
  fetchAllRows,
  hasSyncedParent,
  markSyncConflict,
  mergeSyncedRows,
  normalizeSyncRevision,
  uploadQueuedRow,
} from './sync-utils.js';

export const CLEARANCE_TRACKING_TABLE = 'clearance_tracking_cases';
export const CLEARANCE_TRACKING_ACTIVITY_TABLE = 'clearance_tracking_activity';
const ALLOWED_STATUSES = new Set([
  'waiting_documents',
  'in_progress',
  'at_customs',
  'action_required',
  'cleared',
]);

function normalizeRemoteCase(row) {
  const normalized = { ...row, _pending_sync: false };
  const revision = normalizeSyncRevision(row?.sync_revision);
  if (revision === null) delete normalized._sync_base_revision;
  else normalized._sync_base_revision = revision;
  return normalized;
}

function isValidUuid(value) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));
}

function nextTimestamp(previous, getNow) {
  const value = getNow();
  const currentMs = Date.parse(value);
  const previousMs = Date.parse(previous || '');
  return Number.isFinite(previousMs) && (!Number.isFinite(currentMs) || currentMs <= previousMs)
    ? new Date(previousMs + 1).toISOString()
    : value;
}

function errorMessage(error) {
  const text = String(error?.message || error?.details || '').toLowerCase();
  if (error?.code === 'PGRST205' || /could not find the table|does not exist|schema cache/.test(text)) {
    return 'جدول پیگیری در Supabase آماده نیست؛ پس از پشتیبان، migration را اجرا کنید.';
  }
  if (error?.code === '42501' || /permission denied|row-level security|not authorized/.test(text)) {
    return 'دسترسی پیگیری در Supabase تأیید نشد؛ نقش مجاز کاربر را بررسی کنید.';
  }
  return error?.message || 'اتصال پیگیری به سرور کامل نشد.';
}

export function createClearanceTrackingService({
  state,
  getSupabase = () => state?.supabaseClient,
  getVehicles = () => state?.records || [],
  getUser = () => state?.user,
  saveLocal = () => {},
  render = () => {},
  createId = () => crypto.randomUUID(),
  now = () => new Date().toISOString(),
  canManage = () => true,
}) {
  if (!state) throw new TypeError('state is required');
  if (!Array.isArray(state.clearanceTrackingCases)) state.clearanceTrackingCases = [];
  let lastSyncError = '';
  let syncInFlight = null;

  function persist() {
    saveLocal();
    render();
  }

  function makeCase(vehicle, fields = {}) {
    const timestamp = now();
    const userId = getUser()?.id || null;
    return {
      id: createId(),
      vehicle_id: vehicle.id,
      vehicle_plate: String(vehicle.plate_number || vehicle.plate || vehicle.container_number || ''),
      container_number: String(vehicle.container_number || ''),
      status: ALLOWED_STATUSES.has(fields.status) ? fields.status : 'at_customs',
      delay_reason: String(fields.delay_reason || ''),
      missing_documents: String(fields.missing_documents || ''),
      next_action: String(fields.next_action || ''),
      assigned_to: String(fields.assigned_to || ''),
      target_date: String(fields.target_date || ''),
      tracking_code: createId(),
      archived: false,
      created_by: userId,
      updated_by: userId,
      created_at: timestamp,
      updated_at: timestamp,
      sync_revision: 1,
      _sync_base_revision: null,
      _pending_sync: true,
    };
  }

  function updateVehicleSnapshot(row, vehicle) {
    const plate = String(vehicle.plate_number || vehicle.plate || vehicle.container_number || '');
    const container = String(vehicle.container_number || '');
    if (row.vehicle_plate === plate && String(row.container_number || '') === container) return false;
    row.vehicle_plate = plate;
    row.container_number = container;
    row.updated_at = nextTimestamp(row.updated_at, now);
    row.updated_by = getUser()?.id || row.updated_by || null;
    row._pending_sync = true;
    return true;
  }

  function prepareRowsForSync() {
    let changed = false;
    const vehicles = getVehicles();
    const vehicleById = new Map(vehicles.map((vehicle) => [String(vehicle.id), vehicle]));
    for (const row of state.clearanceTrackingCases) {
      if (row._sync_conflict) continue;
      if (row.vehicle_id) {
        const vehicle = vehicleById.get(String(row.vehicle_id));
        if (!vehicle) {
          row.vehicle_id = null;
          row.archived = true;
          row.updated_at = nextTimestamp(row.updated_at, now);
          row.updated_by = getUser()?.id || row.updated_by || null;
          row._pending_sync = true;
          changed = true;
        } else {
          changed = updateVehicleSnapshot(row, vehicle) || changed;
        }
      }
    }
    if (changed) saveLocal();
  }

  function toPayload(row) {
    const userId = getUser()?.id || null;
    return {
      id: row.id,
      vehicle_id: row.vehicle_id || null,
      vehicle_plate: String(row.vehicle_plate || ''),
      container_number: String(row.container_number || ''),
      status: ALLOWED_STATUSES.has(row.status) ? row.status : 'at_customs',
      delay_reason: String(row.delay_reason || ''),
      missing_documents: String(row.missing_documents || ''),
      next_action: String(row.next_action || ''),
      assigned_to: String(row.assigned_to || ''),
      target_date: String(row.target_date || ''),
      tracking_code: row.tracking_code,
      archived: Boolean(row.archived),
      created_by: row.created_by || userId,
      updated_by: userId,
      created_at: row.created_at || now(),
      updated_at: row.updated_at || now(),
      ...(normalizeSyncRevision(row._sync_base_revision) === null
        ? { sync_revision: 1 }
        : {}),
    };
  }

  async function performSync({ force = false } = {}) {
    const cases = state.clearanceTrackingCases;
    if (!force && cases.length === 0) {
      lastSyncError = '';
      return { ok: true, skipped: true, pending: 0, conflicts: 0 };
    }
    if (globalThis.navigator?.onLine === false) {
      return { ok: false, offline: true, pending: cases.filter((row) => row._pending_sync !== false).length, error: 'آفلاین؛ پرونده‌ها در این دستگاه محفوظ‌اند.' };
    }
    const client = getSupabase();
    if (!client || !getUser()) {
      lastSyncError = 'نشست مجاز برای پیگیری در دسترس نیست.';
      return { ok: false, pending: cases.length, error: lastSyncError };
    }

    try {
      prepareRowsForSync();
      const remoteRows = await fetchAllRows(client, CLEARANCE_TRACKING_TABLE);
      const remoteById = new Map(remoteRows.map((row) => [String(row.id), row]));
      const remoteByVehicle = new Map(remoteRows.filter((row) => row.vehicle_id).map((row) => [String(row.vehicle_id), row]));
      const protectedLocal = state.clearanceTrackingCases
        .filter((row) => row._pending_sync === false)
        .filter((row) => !remoteById.has(String(row.id)) &&
          !(row.vehicle_id && remoteByVehicle.has(String(row.vehicle_id))))
        .map((row) => {
          const copy = { ...row };
          markSyncConflict(copy, null, 'remote_deleted');
          return copy;
        });
      const locals = [
        ...state.clearanceTrackingCases.filter((row) => row._pending_sync !== false),
        ...protectedLocal,
      ];
      state.clearanceTrackingCases = mergeSyncedRows(remoteRows, locals, [], {
        matches: (remote, local) =>
          String(remote.id) === String(local.id) ||
          Boolean(remote.vehicle_id && local.vehicle_id &&
            String(remote.vehicle_id) === String(local.vehicle_id)),
      }).map((row) => normalizeSyncRevision(row.sync_revision) === null && row._pending_sync === false
        ? normalizeRemoteCase(row)
        : row);
      saveLocal();

      let firstError = '';
      for (const row of state.clearanceTrackingCases) {
        if (row._pending_sync === false || row._sync_conflict) continue;
        if (row.vehicle_id && !hasSyncedParent(getVehicles(), row.vehicle_id)) continue;
        if (!isValidUuid(row.id) || !isValidUuid(row.tracking_code)) {
          firstError ||= 'شناسهٔ محلی پرونده معتبر نیست؛ دادهٔ دستگاه محفوظ مانده است.';
          continue;
        }
        const payload = toPayload(row);
        const result = await uploadQueuedRow(client, CLEARANCE_TRACKING_TABLE, payload, row, {
          normalize: normalizeRemoteCase,
          persist: saveLocal,
        });
        if (result.error) {
          firstError ||= errorMessage(result.error);
          continue;
        }
      }
      persist();
      const pending = state.clearanceTrackingCases.filter((row) => row._pending_sync !== false).length;
      const conflicts = state.clearanceTrackingCases.filter((row) => row._sync_conflict).length;
      lastSyncError = firstError;
      return {
        ok: !firstError && pending === 0 && conflicts === 0,
        pending,
        conflicts,
        error: firstError || (conflicts ? 'برخی پرونده‌ها با نسخهٔ دیگری تغییر کرده‌اند؛ هر دو نسخه محفوظ‌اند.' : ''),
      };
    } catch (error) {
      lastSyncError = errorMessage(error);
      return {
        ok: false,
        pending: state.clearanceTrackingCases.filter((row) => row._pending_sync !== false).length,
        conflicts: state.clearanceTrackingCases.filter((row) => row._sync_conflict).length,
        error: lastSyncError,
      };
    }
  }

  function sync(options = {}) {
    if (syncInFlight) return syncInFlight;
    syncInFlight = performSync(options).finally(() => {
      syncInFlight = null;
    });
    return syncInFlight;
  }

  async function saveCase(vehicleId, fields = {}) {
    if (!canManage()) return { ok: false, error: 'برای ویرایش پرونده دسترسی کافی ندارید.' };
    const vehicle = getVehicles().find((item) => String(item.id) === String(vehicleId));
    if (!vehicle) return { ok: false, error: 'موتر انتخاب‌شده در این دستگاه پیدا نشد.' };
    const caseIndex = state.clearanceTrackingCases.findIndex((item) => String(item.vehicle_id) === String(vehicleId));
    if (caseIndex < 0) {
      state.clearanceTrackingCases.push(makeCase(vehicle, fields));
    } else {
      const row = state.clearanceTrackingCases[caseIndex];
      if (row._sync_conflict) return { ok: false, error: 'پیش از ویرایش، تعارض این پرونده را حل کنید.' };
      Object.assign(row, {
        status: ALLOWED_STATUSES.has(fields.status) ? fields.status : row.status,
        delay_reason: String(fields.delay_reason || ''),
        missing_documents: String(fields.missing_documents || ''),
        next_action: String(fields.next_action || ''),
        assigned_to: String(fields.assigned_to || ''),
        target_date: String(fields.target_date || ''),
        vehicle_plate: String(vehicle.plate_number || vehicle.plate || vehicle.container_number || ''),
        container_number: String(vehicle.container_number || ''),
        updated_by: getUser()?.id || row.updated_by || null,
        updated_at: nextTimestamp(row.updated_at, now),
        _pending_sync: true,
      });
    }
    persist();
    const result = await sync({ force: true });
    return { ok: true, pending: !result.ok, sync: result };
  }

  async function enablePublicTracking(vehicleId) {
    if (!canManage()) return { ok: false, error: 'برای فعال‌کردن پیگیری عمومی دسترسی کافی ندارید.' };
    const vehicle = getVehicles().find((item) => String(item.id) === String(vehicleId));
    if (!vehicle) return { ok: false, error: 'موتر انتخاب‌شده پیدا نشد.' };
    let row = state.clearanceTrackingCases.find((item) => String(item.vehicle_id) === String(vehicleId));
    if (!row) {
      row = makeCase(vehicle);
      state.clearanceTrackingCases.push(row);
    } else if (!row.tracking_code) {
      row.tracking_code = createId();
      row.updated_at = nextTimestamp(row.updated_at, now);
      row.updated_by = getUser()?.id || null;
      row._pending_sync = true;
    }
    persist();
    const result = await sync({ force: true });
    return { ok: true, trackingCode: row.tracking_code, pending: !result.ok, sync: result };
  }

  async function getActivity(caseId) {
    const client = getSupabase();
    if (!client || !globalThis.navigator?.onLine || !getUser()) {
      return { ok: false, error: 'تاریخچهٔ آنلاین نیست؛ اطلاعات پروندهٔ محلی محفوظ است.', rows: [] };
    }
    const { data, error } = await client.from('clearance_tracking_activity')
      .select('id, action, status_before, status_after, changed_fields, occurred_at')
      .eq('case_id', caseId)
      .order('occurred_at', { ascending: false })
      .limit(25);
    if (error) return { ok: false, error: errorMessage(error), rows: [] };
    return { ok: true, rows: data || [] };
  }

  async function resolveConflict(caseId, choice) {
    if (syncInFlight) await syncInFlight;
    const row = state.clearanceTrackingCases.find((item) => String(item.id) === String(caseId));
    if (!row?._sync_conflict) return { ok: false, error: 'تعارض این پرونده دیگر موجود نیست.' };
    if (globalThis.navigator?.onLine === false) return { ok: false, error: 'برای حل تعارض، اینترنت را وصل کنید.' };
    if (choice === 'server') {
      const remote = row._sync_conflict.remoteRow;
      if (!remote) return { ok: false, error: 'نسخهٔ سرور حذف شده؛ برای حفظ اطلاعات، نسخهٔ این دستگاه را بررسی کنید.' };
      const client = getSupabase();
      if (!client || !getUser()) {
        return {
          ok: false,
          message: 'نسخهٔ تازهٔ سرور خوانده نشد؛ هر دو نسخه محفوظ‌اند.',
          error: 'نسخهٔ تازهٔ سرور خوانده نشد؛ هر دو نسخه محفوظ‌اند.',
        };
      }

      let data;
      let error;
      try {
        ({ data, error } = await client.from(CLEARANCE_TRACKING_TABLE)
          .select('*')
          .eq('id', row.id)
          .maybeSingle());
      } catch (readError) {
        console.error('Fresh clearance conflict read failed', readError);
        return {
          ok: false,
          message: 'نسخهٔ تازهٔ سرور خوانده نشد؛ هر دو نسخه محفوظ‌اند.',
          error: 'نسخهٔ تازهٔ سرور خوانده نشد؛ هر دو نسخه محفوظ‌اند.',
        };
      }
      if (error) {
        return {
          ok: false,
          message: 'نسخهٔ تازهٔ سرور خوانده نشد؛ هر دو نسخه محفوظ‌اند.',
          error: 'نسخهٔ تازهٔ سرور خوانده نشد؛ هر دو نسخه محفوظ‌اند.',
        };
      }

      const expectedRevision = normalizeSyncRevision(remote.sync_revision);
      const currentRevision = normalizeSyncRevision(data?.sync_revision);
      if (Boolean(data) !== (expectedRevision !== null) || currentRevision !== expectedRevision) {
        const latest = data ? normalizeRemoteCase(data) : null;
        markSyncConflict(row, latest, latest ? 'remote_changed' : 'remote_deleted');
        persist();
        return {
          ok: false,
          message: 'نسخهٔ سرور دوباره تغییر کرده است؛ نسخهٔ تازه را با نسخهٔ این دستگاه مقایسه کنید.',
        };
      }

      Object.assign(row, normalizeRemoteCase(data));
      delete row._sync_conflict;
      try {
        saveLocal();
      } catch (storageError) {
        console.error('Failed to save the selected clearance server version locally', storageError);
        return {
          ok: false,
          message: 'ذخیرهٔ نسخهٔ سرور در این دستگاه تأیید نشد؛ فرض نکنید انتخاب همگام شده است. صفحه را نبندید، پشتیبان بگیرید و فضای دستگاه را خالی کنید؛ سپس تعارض را دوباره بررسی کنید.',
        };
      }
      render();
      return { ok: true };
    }
    if (choice !== 'local') return { ok: false, error: 'انتخاب تعارض معتبر نیست.' };
    const remote = row._sync_conflict.remoteRow;
    row._sync_base_revision = normalizeSyncRevision(remote?.sync_revision);
    delete row._sync_conflict;
    row._pending_sync = true;
    try {
      saveLocal();
    } catch (storageError) {
      console.error('Failed to save the selected local clearance version', storageError);
      return {
        ok: false,
        message: 'ذخیرهٔ انتخاب در این دستگاه تأیید نشد؛ فرض نکنید انتخاب در صف ارسال است یا با سرور همگام شده. صفحه را نبندید، پشتیبان بگیرید و فضای دستگاه را خالی کنید؛ سپس تعارض را دوباره بررسی کنید.',
      };
    }
    const result = await sync({ force: true });
    const current = state.clearanceTrackingCases.find((item) => String(item.id) === String(caseId));
    if (current?._pending_sync === false && !current._sync_conflict) {
      return { ok: true, message: 'نسخهٔ این دستگاه با سرور همگام شد.' };
    }
    const message = 'نسخهٔ این دستگاه در دستگاه محفوظ است، اما هنوز به سرور همگام نشده؛ اتصال را بررسی کنید و دوباره تلاش کنید.';
    return { ok: false, message, error: result.error || message };
  }

  return {
    sync,
    saveCase,
    enablePublicTracking,
    getActivity,
    resolveConflict,
    getLastSyncError: () => lastSyncError,
  };
}
