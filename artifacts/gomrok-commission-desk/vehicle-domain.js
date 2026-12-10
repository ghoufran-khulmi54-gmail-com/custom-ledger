export const VEHICLE_AMOUNT_FIELDS = Object.freeze([
  'truck_commission', 'license_fee', 'driver_balance', 'loading_cost',
  'border_expense', 'staff_expense', 'unloading_expense',
]);

// Shared by local loads, edits and spreadsheet imports. Historical field names
// are handled by the importer, not counted again in the current profit formula.
export function computeVehicleValues(data, remittanceEntity = null) {
  const { permit_fee, clearance_amount, clearance_cost, driver_hold, driver_hold_included, ...recordData } = data;
  const amounts = Object.fromEntries(VEHICLE_AMOUNT_FIELDS.map((key) => [key, Number(data[key]) || 0]));
  const remittance_date = remittanceEntity?.remittance_date || data.remittance_date || '';
  const remittance_number = remittanceEntity?.remittance_number || data.remittance_number || '';
  const remittance = amounts.truck_commission + amounts.license_fee + amounts.driver_balance + amounts.loading_cost;
  const total_expenses = amounts.border_expense + amounts.staff_expense + amounts.unloading_expense;
  let stage = 'پیش‌ورودی';
  if (String(remittance_date).trim()) stage = 'حواله شد';
  else if (String(data.clearance_date || '').trim()) stage = 'ترخیص';
  else if (String(data.customs_entry_date || '').trim()) stage = 'ورود به گمرک';
  else if (String(data.border_date || '').trim()) stage = 'سرحد';
  return {
    ...recordData,
    ...amounts,
    remittance_id: remittanceEntity?.id || data.remittance_id || null,
    remittance_number,
    remittance_date,
    container_number: String(data.container_number ?? ''),
    remittance,
    total_expenses,
    net_profit: remittance - total_expenses,
    stage,
  };
}

export function prepareVehicleEdit(data, previous, newId, now = new Date().toISOString()) {
  if (data.id && !previous) throw new Error('این موتر دیگر موجود نیست؛ فهرست را تازه و دوباره انتخاب کنید.');
  if (!String(data.plate_number || '').trim() || !String(data.customer_name || '').trim()) {
    throw new Error('لطفاً شماره موتر و اسم مشتری را وارد نمایید.');
  }
  for (const key of VEHICLE_AMOUNT_FIELDS) {
    const value = Number(data[key] ?? 0);
    if (!Number.isFinite(value) || value < 0) {
      throw new Error('مبالغ درآمد و مصرف باید عدد معتبر و صفر یا مثبت باشند.');
    }
  }
  return {
    ...previous,
    ...data,
    id: previous?.id || newId,
    created_at: previous?.created_at || now,
    updated_at: now,
    _pending_sync: true,
  };
}
