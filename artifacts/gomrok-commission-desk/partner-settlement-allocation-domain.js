export function calculateVehicleSettlementBalances(partner, vehicleProfits = [], transactions = [], excludedTransactionId = '') {
  const sharePercent = Number(partner?.share_percent) || 0;
  const totalProfit = vehicleProfits.reduce((sum, vehicle) => sum + (Number(vehicle.netProfit) || 0), 0);
  const totalEarnedCents = Math.round(Math.max(0, totalProfit) * sharePercent);
  const positiveProfitTotal = vehicleProfits.reduce(
    (sum, vehicle) => sum + Math.max(0, Number(vehicle.netProfit) || 0),
    0,
  );
  const shares = vehicleProfits.map((vehicle, index) => {
    const positiveProfit = Math.max(0, Number(vehicle.netProfit) || 0);
    const exactCents = positiveProfitTotal > 0
      ? totalEarnedCents * positiveProfit / positiveProfitTotal
      : 0;
    return {
      vehicle,
      index,
      earnedCents: Math.floor(exactCents),
      remainder: exactCents - Math.floor(exactCents),
    };
  });
  let remainingEarnedCents = totalEarnedCents -
    shares.reduce((sum, share) => sum + share.earnedCents, 0);
  for (const share of shares.slice().sort((left, right) =>
    right.remainder - left.remainder || left.index - right.index)) {
    if (remainingEarnedCents === 0) break;
    if (Number(share.vehicle.netProfit) > 0) {
      share.earnedCents += 1;
      remainingEarnedCents -= 1;
    }
  }

  const balances = shares.map(({ vehicle, earnedCents }) => {
    const profit = Number(vehicle.netProfit) || 0;
    const paidCents = transactions
      .filter((transaction) =>
        transaction.transaction_type === 'partner_settlement' &&
        String(transaction.partner_id) === String(partner?.id) &&
        String(transaction.id) !== String(excludedTransactionId))
      .reduce((sum, transaction) => {
        const allocations = getPartnerSettlementVehicleAllocations(transaction);
        const vehicleAmount = allocations
          .filter((allocation) => String(allocation.vehicleId) === String(vehicle.id))
          .reduce((total, allocation) => total + allocation.amount, 0);
        return sum + Math.round(vehicleAmount * 100);
      }, 0);
    const outstandingCents = Math.max(0, earnedCents - paidCents);
    return {
      vehicleId: vehicle.id,
      netProfit: profit,
      earned: earnedCents / 100,
      paid: paidCents / 100,
      outstanding: outstandingCents / 100,
    };
  });
  const drawnCents = transactions
    .filter((transaction) =>
      transaction.transaction_type === 'partner_draw' &&
      String(transaction.partner_id) === String(partner?.id) &&
      String(transaction.id) !== String(excludedTransactionId))
    .reduce((sum, transaction) => sum + Math.max(0, Math.round((Number(transaction.amount) || 0) * 100)), 0);
  const availableCents = balances.reduce(
    (sum, balance) => sum + Math.max(0, Math.round(balance.outstanding * 100)),
    0,
  );
  const appliedDrawCents = Math.min(drawnCents, availableCents);
  const drawAllocations = appliedDrawCents > 0
    ? allocatePartnerSettlementProportionally(appliedDrawCents / 100, balances)
    : [];
  const drawnByVehicle = new Map(drawAllocations.map((allocation) => [
    String(allocation.vehicleId),
    Math.round(allocation.amount * 100),
  ]));

  return balances.map((balance) => {
    const drawnForVehicleCents = drawnByVehicle.get(String(balance.vehicleId)) || 0;
    return {
      ...balance,
      drawn: drawnForVehicleCents / 100,
      outstanding: Math.max(0, Math.round(balance.outstanding * 100) - drawnForVehicleCents) / 100,
    };
  });
}

export function getPartnerSettlementVehicleAllocations(transaction) {
  if (Array.isArray(transaction?.vehicle_allocations) && transaction.vehicle_allocations.length) {
    return transaction.vehicle_allocations.map((allocation) => ({
      vehicleId: String(allocation?.vehicle_id ?? allocation?.vehicleId ?? ''),
      amount: Number(allocation?.amount) || 0,
    })).filter((allocation) => allocation.vehicleId && allocation.amount > 0);
  }
  if (transaction?.vehicle_id) {
    return [{ vehicleId: String(transaction.vehicle_id), amount: Number(transaction.amount) || 0 }];
  }
  return [];
}

export function allocatePartnerSettlementProportionally(amount, vehicleBalances) {
  const amountCents = Math.round(Number(amount) * 100);
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) {
    throw new Error('Settlement amount must be a positive amount in cents.');
  }

  const balances = Array.isArray(vehicleBalances) ? vehicleBalances : [];
  const seen = new Set();
  const eligible = balances.map((balance, index) => {
    const vehicleId = String(balance?.vehicleId ?? '');
    const outstandingCents = Math.round((Number(balance?.outstanding) || 0) * 100);
    if (!vehicleId || seen.has(vehicleId)) {
      throw new Error('Settlement vehicles must have unique IDs.');
    }
    seen.add(vehicleId);
    return { vehicleId, outstandingCents, index };
  }).filter((balance) => balance.outstandingCents > 0);

  const totalOutstandingCents = eligible.reduce((sum, balance) => sum + balance.outstandingCents, 0);
  if (eligible.length === 0 || amountCents > totalOutstandingCents) {
    throw new Error('Settlement amount exceeds the selected vehicles’ outstanding shares.');
  }

  const allocations = eligible.map((balance) => {
    const exactCents = amountCents * balance.outstandingCents / totalOutstandingCents;
    const allocatedCents = Math.floor(exactCents);
    return {
      vehicleId: balance.vehicleId,
      outstandingCents: balance.outstandingCents,
      allocatedCents,
      remainder: exactCents - allocatedCents,
      index: balance.index,
    };
  });

  let remainingCents = amountCents - allocations.reduce((sum, item) => sum + item.allocatedCents, 0);
  const remainderOrder = allocations.slice().sort((left, right) =>
    right.remainder - left.remainder || left.index - right.index);
  for (const allocation of remainderOrder) {
    if (remainingCents === 0) break;
    if (allocation.allocatedCents >= allocation.outstandingCents) continue;
    allocation.allocatedCents += 1;
    remainingCents -= 1;
  }
  if (remainingCents !== 0) {
    throw new Error('Could not distribute the settlement without exceeding a vehicle share.');
  }

  return allocations
    .filter((allocation) => allocation.allocatedCents > 0)
    .sort((left, right) => left.index - right.index)
    .map(({ vehicleId, allocatedCents }) => ({
      vehicleId,
      amount: allocatedCents / 100,
    }));
}

export function buildFullPartnerSettlementPlan(partnerRows = []) {
  const rows = Array.isArray(partnerRows) ? partnerRows : [];
  const seenPartnerIds = new Set();
  const settlements = [];
  const issues = [];
  let totalCents = 0;

  for (const row of rows) {
    const partnerId = String(row?.partner?.id ?? row?.partnerId ?? '');
    const partnerName = String(row?.partner?.name ?? row?.partnerName ?? 'شریک');
    if (!partnerId || seenPartnerIds.has(partnerId)) {
      issues.push({ partnerId, partnerName, code: 'INVALID_PARTNER' });
      continue;
    }
    seenPartnerIds.add(partnerId);

    const rawOutstanding = Number(row?.outstanding) || 0;
    const outstandingCents = Math.round(rawOutstanding * 100);
    const vehicleBalances = Array.isArray(row?.vehicleBalances) ? row.vehicleBalances : [];
    const vehicleOutstandingCents = vehicleBalances.reduce(
      (sum, balance) => sum + Math.max(0, Math.round((Number(balance?.outstanding) || 0) * 100)),
      0,
    );

    if (outstandingCents < 0) {
      const drawn = Number(row?.drawn) || 0;
      issues.push({
        partnerId,
        partnerName,
        code: drawn > 0 ? 'ADVANCE_EXCEEDS_SHARE' : 'OVERPAID_PARTNER',
        partnerOutstanding: outstandingCents / 100,
        vehicleOutstanding: vehicleOutstandingCents / 100,
        ...(drawn > 0 ? { drawn } : {}),
      });
      continue;
    }
    if (outstandingCents !== vehicleOutstandingCents) {
      issues.push({
        partnerId,
        partnerName,
        code: 'BALANCE_MISMATCH',
        partnerOutstanding: outstandingCents / 100,
        vehicleOutstanding: vehicleOutstandingCents / 100,
      });
      continue;
    }
    if (outstandingCents === 0) continue;

    try {
      const allocations = allocatePartnerSettlementProportionally(
        outstandingCents / 100,
        vehicleBalances,
      );
      const allocatedCents = allocations.reduce(
        (sum, allocation) => sum + Math.round(allocation.amount * 100),
        0,
      );
      if (allocatedCents !== outstandingCents) {
        issues.push({ partnerId, partnerName, code: 'ALLOCATION_MISMATCH' });
        continue;
      }
      settlements.push({
        partnerId,
        partnerName,
        amount: outstandingCents / 100,
        vehicleAllocations: allocations,
      });
      totalCents += outstandingCents;
    } catch {
      issues.push({
        partnerId,
        partnerName,
        code: 'ALLOCATION_FAILED',
        partnerOutstanding: outstandingCents / 100,
        vehicleOutstanding: vehicleOutstandingCents / 100,
      });
    }
  }

  return {
    settlements,
    issues,
    total: totalCents / 100,
    ready: issues.length === 0 && settlements.length > 0,
  };
}
