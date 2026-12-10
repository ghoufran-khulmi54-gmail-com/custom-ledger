export const REMITTANCE_FIELDS = Object.freeze([
  "remittance_number",
  "remittance_date",
  "sender_name",
  "receiver_name",
  "total_amount",
  "notes",
]);

export function normalizeRemittanceNumber(value) {
  return String(value ?? "").trim().toLocaleLowerCase();
}

export function createRemittanceSummaryIndex(records = [], dailyTransactions = []) {
  const recordsByRemittance = new Map();
  const dailyExpensesByVehicle = new Map();
  const summariesByRemittance = new Map();

  for (const record of records) {
    const key = String(record.remittance_id);
    const linked = recordsByRemittance.get(key) || [];
    linked.push(record);
    recordsByRemittance.set(key, linked);
  }

  for (const transaction of dailyTransactions) {
    if (transaction.transaction_type !== "expense") continue;
    const key = String(transaction.vehicle_id || "");
    dailyExpensesByVehicle.set(
      key,
      (dailyExpensesByVehicle.get(key) || 0) + (Number(transaction.amount) || 0),
    );
  }

  function recordsFor(remittanceId) {
    return recordsByRemittance.get(String(remittanceId)) || [];
  }

  function get(remittance) {
    const key = String(remittance.id);
    if (summariesByRemittance.has(key)) return summariesByRemittance.get(key);

    const baseRecords = recordsFor(remittance.id);
    const linkedRecords = baseRecords.map((record) => {
      const dailyExpenseDeduction = dailyExpensesByVehicle.get(String(record.id)) || 0;
      return {
        ...record,
        base_net_profit: Number(record.net_profit) || 0,
        dailyExpenseDeduction,
        net_profit: (Number(record.net_profit) || 0) - dailyExpenseDeduction,
      };
    });
    const totalAmount = linkedRecords.reduce(
      (sum, record) => sum + (Number(record.remittance) || 0),
      0,
    );
    const totalExpenses = baseRecords.reduce(
      (sum, record) => sum + (Number(record.total_expenses) || 0),
      0,
    );
    const dailyExpenseDeduction = linkedRecords.reduce(
      (sum, record) => sum + record.dailyExpenseDeduction,
      0,
    );
    const summary = {
      remittance,
      records: linkedRecords,
      truckCount: linkedRecords.length,
      totalAmount,
      totalExpenses,
      dailyExpenseDeduction,
      netProfit: totalAmount - totalExpenses - dailyExpenseDeduction,
    };
    summariesByRemittance.set(key, summary);
    return summary;
  }

  return { get, recordsFor };
}

export function calculateRemittanceSummary(remittance, records = [], dailyTransactions = []) {
  return createRemittanceSummaryIndex(records, dailyTransactions).get(remittance);
}

export function calculateRemittanceTotals(
  remittances = [],
  records = [],
  dailyTransactions = [],
) {
  const summaryIndex = createRemittanceSummaryIndex(records, dailyTransactions);
  return remittances.reduce(
    (totals, remittance) => {
      const summary = summaryIndex.get(remittance);
      totals.totalAmount += summary.totalAmount;
      totals.totalExpenses += summary.totalExpenses;
      totals.dailyExpenseDeduction += summary.dailyExpenseDeduction;
      totals.netProfit += summary.netProfit;
      return totals;
    },
    { totalAmount: 0, totalExpenses: 0, dailyExpenseDeduction: 0, netProfit: 0 },
  );
}
