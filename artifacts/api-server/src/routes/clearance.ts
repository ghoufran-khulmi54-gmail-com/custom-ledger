import { getAuth } from "@clerk/express";
import {
  and,
  asc,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sum,
} from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { Router, type IRouter, type RequestHandler } from "express";
import { db, clearanceActivityTable, clearanceCasesTable } from "@workspace/db";
import {
  ArchiveClearanceCaseParams,
  ArchiveClearanceCaseResponse,
  CreateClearanceCaseBody,
  CreateClearanceCaseResponse,
  GetClearanceCaseParams,
  GetClearanceCaseResponse,
  GetClearanceDashboardResponse,
  GetClearanceFeesQueryParams,
  GetClearanceFeesResponse,
  GetPublicTrackingParams,
  GetPublicTrackingResponse,
  ListClearanceActivityQueryParams,
  ListClearanceActivityResponse,
  ListClearanceCasesQueryParams,
  ListClearanceCasesResponse,
  UpdateClearanceCaseBody,
  UpdateClearanceCaseParams,
  UpdateClearanceCaseResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

const requireAuth: RequestHandler = (req, res, next) => {
  const userId = getAuth(req).userId;
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  res.locals.userId = userId;
  next();
};

const currentUserId = (res: Parameters<RequestHandler>[1]): string =>
  String(res.locals.userId);

const caseParams = (req: Parameters<RequestHandler>[0]) => ({
  caseId: Array.isArray(req.params.caseId)
    ? req.params.caseId[0]
    : req.params.caseId,
});

const parseDateStart = (value: string) => new Date(`${value}T00:00:00.000Z`);
const parseDateEnd = (value: string) => new Date(`${value}T23:59:59.999Z`);
const today = () => new Date().toISOString().slice(0, 10);

router.use("/clearance", requireAuth);

router.get("/clearance/cases", async (req, res): Promise<void> => {
  const parsed = ListClearanceCasesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const filters = [eq(clearanceCasesTable.ownerUserId, currentUserId(res))];
  if (!parsed.data.includeArchived) {
    filters.push(eq(clearanceCasesTable.archived, false));
  }
  if (parsed.data.status) {
    filters.push(eq(clearanceCasesTable.status, parsed.data.status));
  }
  const search = parsed.data.search?.trim();
  if (search) {
    const pattern = `%${search}%`;
    filters.push(
      or(
        ilike(clearanceCasesTable.vehiclePlate, pattern),
        ilike(clearanceCasesTable.containerNumber, pattern),
        ilike(clearanceCasesTable.customerName, pattern),
        ilike(clearanceCasesTable.customerPhone, pattern),
      )!,
    );
  }

  const cases = await db
    .select()
    .from(clearanceCasesTable)
    .where(and(...filters))
    .orderBy(desc(clearanceCasesTable.updatedAt));
  res.json(ListClearanceCasesResponse.parse(cases));
});

router.post("/clearance/cases", async (req, res): Promise<void> => {
  const parsed = CreateClearanceCaseBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }

  const data = parsed.data;
  const status = data.status ?? "at_customs";
  const fee = data.serviceFeeAfn ?? null;
  const [created] = await db.transaction(async (tx) => {
    const [record] = await tx
      .insert(clearanceCasesTable)
      .values({
        ownerUserId: currentUserId(res),
        trackingCode: randomUUID().replaceAll("-", ""),
        vehiclePlate: data.vehiclePlate.trim(),
        customerName: data.customerName.trim(),
        containerNumber: data.containerNumber ?? null,
        customerPhone: data.customerPhone ?? null,
        carrierName: data.carrierName ?? null,
        status,
        delayReason: data.delayReason ?? null,
        missingDocuments: data.missingDocuments ?? [],
        nextAction: data.nextAction ?? null,
        assignedTo: data.assignedTo ?? null,
        targetDate: data.targetDate ?? null,
        serviceFeeAfn: fee,
        feeStatus: status === "cleared" && fee && fee > 0 ? "due" : "not_billable",
        clearedAt: status === "cleared" ? new Date() : null,
      })
      .returning();
    await tx.insert(clearanceActivityTable).values({
      ownerUserId: currentUserId(res),
      caseId: record.id,
      vehiclePlate: record.vehiclePlate,
      action: "case_created",
      note: null,
    });
    return [record];
  });

  res.status(201).json(CreateClearanceCaseResponse.parse(created));
});

router.get("/clearance/cases/:caseId", async (req, res): Promise<void> => {
  const params = GetClearanceCaseParams.safeParse(caseParams(req));
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [record] = await db
    .select()
    .from(clearanceCasesTable)
    .where(
      and(
        eq(clearanceCasesTable.id, params.data.caseId),
        eq(clearanceCasesTable.ownerUserId, currentUserId(res)),
      ),
    )
    .limit(1);
  if (!record) {
    res.status(404).json({ error: "Case not found" });
    return;
  }
  res.json(GetClearanceCaseResponse.parse(record));
});

router.patch("/clearance/cases/:caseId", async (req, res): Promise<void> => {
  const params = UpdateClearanceCaseParams.safeParse(caseParams(req));
  const parsed = UpdateClearanceCaseBody.safeParse(req.body);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.message,
    });
    return;
  }
  const where = and(
    eq(clearanceCasesTable.id, params.data.caseId),
    eq(clearanceCasesTable.ownerUserId, currentUserId(res)),
  );
  const [previous] = await db
    .select()
    .from(clearanceCasesTable)
    .where(where)
    .limit(1);
  if (!previous) {
    res.status(404).json({ error: "Case not found" });
    return;
  }

  const data = parsed.data;
  const update: Partial<typeof clearanceCasesTable.$inferInsert> = {
    ...data,
    updatedAt: new Date(),
  };
  const nextStatus = data.status ?? previous.status;
  const nextFee = data.serviceFeeAfn ?? previous.serviceFeeAfn;

  if (data.status === "cleared" && !previous.clearedAt) {
    update.clearedAt = new Date();
  } else if (data.status && data.status !== "cleared") {
    update.clearedAt = null;
  }
  if (data.feeStatus === undefined && (data.status || "serviceFeeAfn" in data)) {
    if (nextStatus === "cleared") {
      update.feeStatus = nextFee && nextFee > 0 ? "due" : "not_billable";
    } else if (previous.feeStatus !== "paid") {
      update.feeStatus = "not_billable";
    }
  }

  const [updated] = await db.transaction(async (tx) => {
    const [record] = await tx
      .update(clearanceCasesTable)
      .set(update)
      .where(where)
      .returning();
    const statusChanged = data.status && data.status !== previous.status;
    const feeChanged = data.feeStatus && data.feeStatus !== previous.feeStatus;
    const action = statusChanged
      ? "status_changed"
      : feeChanged
        ? "fee_status_changed"
        : "case_updated";
    const note = statusChanged
      ? `${previous.status} → ${data.status}`
      : feeChanged
        ? `${previous.feeStatus} → ${data.feeStatus}`
        : null;
    await tx.insert(clearanceActivityTable).values({
      ownerUserId: currentUserId(res),
      caseId: record.id,
      vehiclePlate: record.vehiclePlate,
      action,
      note,
    });
    return [record];
  });
  res.json(UpdateClearanceCaseResponse.parse(updated));
});

router.post(
  "/clearance/cases/:caseId/archive",
  async (req, res): Promise<void> => {
    const params = ArchiveClearanceCaseParams.safeParse(caseParams(req));
    if (!params.success) {
      res.status(400).json({ error: params.error.message });
      return;
    }
    const where = and(
      eq(clearanceCasesTable.id, params.data.caseId),
      eq(clearanceCasesTable.ownerUserId, currentUserId(res)),
    );
    const [record] = await db.transaction(async (tx) => {
      const [caseRecord] = await tx
        .update(clearanceCasesTable)
        .set({ archived: true, updatedAt: new Date() })
        .where(where)
        .returning();
      if (caseRecord) {
        await tx.insert(clearanceActivityTable).values({
          ownerUserId: currentUserId(res),
          caseId: caseRecord.id,
          vehiclePlate: caseRecord.vehiclePlate,
          action: "case_archived",
          note: null,
        });
      }
      return [caseRecord];
    });
    if (!record) {
      res.status(404).json({ error: "Case not found" });
      return;
    }
    res.json(ArchiveClearanceCaseResponse.parse(record));
  },
);

router.get("/clearance/dashboard", async (_req, res): Promise<void> => {
  const owner = eq(clearanceCasesTable.ownerUserId, currentUserId(res));
  const activeQuery = await db
    .select({ value: count() })
    .from(clearanceCasesTable)
    .where(and(owner, eq(clearanceCasesTable.archived, false), eq(clearanceCasesTable.status, "in_progress")));
  const activeAtCustoms = await db
    .select({ value: count() })
    .from(clearanceCasesTable)
    .where(and(owner, eq(clearanceCasesTable.archived, false), eq(clearanceCasesTable.status, "at_customs")));
  const awaitingQuery = await db
    .select({ value: count() })
    .from(clearanceCasesTable)
    .where(
      and(
        owner,
        eq(clearanceCasesTable.archived, false),
        inArray(clearanceCasesTable.status, ["waiting_documents", "action_required"]),
      ),
    );
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const clearedQuery = await db
    .select({ value: count() })
    .from(clearanceCasesTable)
    .where(and(owner, gte(clearanceCasesTable.clearedAt, monthStart)));
  const paidQuery = await db
    .select({ value: sum(clearanceCasesTable.serviceFeeAfn) })
    .from(clearanceCasesTable)
    .where(and(owner, eq(clearanceCasesTable.feeStatus, "paid")));
  const dueQuery = await db
    .select({ value: sum(clearanceCasesTable.serviceFeeAfn) })
    .from(clearanceCasesTable)
    .where(and(owner, eq(clearanceCasesTable.feeStatus, "due")));
  const actionQueue = await db
    .select()
    .from(clearanceCasesTable)
    .where(
      and(
        owner,
        eq(clearanceCasesTable.archived, false),
        inArray(clearanceCasesTable.status, ["waiting_documents", "action_required"]),
      ),
    )
    .orderBy(asc(clearanceCasesTable.targetDate))
    .limit(6);
  const response = {
    activeCases: Number(activeQuery[0]?.value ?? 0) + Number(activeAtCustoms[0]?.value ?? 0),
    awaitingAction: Number(awaitingQuery[0]?.value ?? 0),
    clearedThisMonth: Number(clearedQuery[0]?.value ?? 0),
    feesCollectedAfn: Number(paidQuery[0]?.value ?? 0),
    feesDueAfn: Number(dueQuery[0]?.value ?? 0),
    actionQueue,
  };
  res.json(GetClearanceDashboardResponse.parse(response));
});

router.get("/clearance/activity", async (req, res): Promise<void> => {
  const parsed = ListClearanceActivityQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const activity = await db
    .select()
    .from(clearanceActivityTable)
    .where(eq(clearanceActivityTable.ownerUserId, currentUserId(res)))
    .orderBy(desc(clearanceActivityTable.createdAt))
    .limit(parsed.data.limit ?? 12);
  res.json(ListClearanceActivityResponse.parse(activity));
});

router.get("/clearance/fees", async (req, res): Promise<void> => {
  const parsed = GetClearanceFeesQueryParams.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const dateNow = today();
  const from = parsed.data.from ?? `${dateNow.slice(0, 7)}-01`;
  const to = parsed.data.to ?? dateNow;
  const conditions = and(
    eq(clearanceCasesTable.ownerUserId, currentUserId(res)),
    eq(clearanceCasesTable.status, "cleared"),
    gte(clearanceCasesTable.clearedAt, parseDateStart(from)),
    lte(clearanceCasesTable.clearedAt, parseDateEnd(to)),
  );
  const fees = await db
    .select({
      feeStatus: clearanceCasesTable.feeStatus,
      amount: sum(clearanceCasesTable.serviceFeeAfn),
      cases: count(),
    })
    .from(clearanceCasesTable)
    .where(conditions)
    .groupBy(clearanceCasesTable.feeStatus);
  const totals = new Map(
    fees.map((row) => [
      row.feeStatus,
      { amount: Number(row.amount ?? 0), cases: Number(row.cases ?? 0) },
    ]),
  );
  const response = {
    from,
    to,
    clearedCases: Array.from(totals.values()).reduce((sumCases, row) => sumCases + row.cases, 0),
    collectedAfn: totals.get("paid")?.amount ?? 0,
    dueAfn: totals.get("due")?.amount ?? 0,
    waivedAfn: totals.get("waived")?.amount ?? 0,
  };
  res.json(GetClearanceFeesResponse.parse(response));
});

router.get("/public/track/:trackingCode", async (req, res): Promise<void> => {
  const trackingCode = Array.isArray(req.params.trackingCode)
    ? req.params.trackingCode[0]
    : req.params.trackingCode;
  const params = GetPublicTrackingParams.safeParse({ trackingCode });
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [record] = await db
    .select({
      vehiclePlate: clearanceCasesTable.vehiclePlate,
      containerNumber: clearanceCasesTable.containerNumber,
      status: clearanceCasesTable.status,
      missingDocuments: clearanceCasesTable.missingDocuments,
      nextAction: clearanceCasesTable.nextAction,
      lastUpdatedAt: clearanceCasesTable.updatedAt,
    })
    .from(clearanceCasesTable)
    .where(
      and(
        eq(clearanceCasesTable.trackingCode, params.data.trackingCode),
        eq(clearanceCasesTable.archived, false),
      ),
    )
    .limit(1);
  if (!record) {
    res.status(404).json({ error: "Tracking link not found" });
    return;
  }
  res.json(GetPublicTrackingResponse.parse(record));
});

export default router;
