import { createClient } from "@/lib/supabase/server";
import { formatDOP } from "@/lib/fare";
import { startOfWeek, endOfWeek, startOfMonth, formatISO } from "date-fns";
import DeliverCashButton from "@/components/admin/DeliverCashButton";
import ResetCashTrackingButton from "@/components/admin/ResetCashTrackingButton";
import CashEntryActions from "@/components/admin/CashEntryActions";
import { PAYMENT_METHODS, WITHDRAWAL_ACCOUNTS } from "@/lib/types";

interface PaymentTrip {
  advance_payment_amount: number | null;
  advance_payment_method: string | null;
  advance_payment_status: string | null;
  final_payment_amount: number | null;
  final_payment_method: string | null;
  final_payment_status: string | null;
}

/** Sums trip advance/final payments actually received, grouped by account/method (every account
 *  always present, $0 if untouched this period); also totals what's still pending. */
function accountBreakdown(trips: PaymentTrip[] | null) {
  const byAccount = new Map<string, number>(PAYMENT_METHODS.map((m) => [m, 0]));
  let pending = 0;
  for (const t of trips ?? []) {
    if (t.advance_payment_status === "received" && t.advance_payment_method) {
      byAccount.set(t.advance_payment_method, (byAccount.get(t.advance_payment_method) ?? 0) + (t.advance_payment_amount ?? 0));
    } else if (t.advance_payment_status === "pending") {
      pending += t.advance_payment_amount ?? 0;
    }
    if ((t.final_payment_status === "received" || t.final_payment_status === "collected") && t.final_payment_method) {
      byAccount.set(t.final_payment_method, (byAccount.get(t.final_payment_method) ?? 0) + (t.final_payment_amount ?? 0));
    } else if (t.final_payment_status === "pending") {
      pending += t.final_payment_amount ?? 0;
    }
  }
  return { byAccount, pending };
}

interface CashSource {
  date: string | null;
  clientName: string | null;
  amount: number;
}
interface CashSpend {
  id: string;
  date: string | null;
  description: string | null;
  category: string | null;
  vehicleId: string | null;
  amount: number;
}
interface CashHandoffItem {
  id: string;
  date: string | null;
  label: string;
  notes: string | null;
  amount: number;
}

/** Renders the "Cash came from" / "Cash was used for" two-block breakdown shared by the open
 *  (current) cash cycle and by each collapsed, closed historical cycle. */
function CashBreakdown({
  sources,
  spends,
  handoffs,
  vehicleNameById,
  editable,
}: {
  sources: CashSource[];
  spends: CashSpend[];
  handoffs: CashHandoffItem[];
  vehicleNameById: Map<string, string>;
  editable: boolean;
}) {
  return (
    <div className="mt-2 flex flex-col gap-2">
      {sources.length > 0 && (
        <div>
          <p className="font-semibold text-emerald-700 dark:text-emerald-300">Cash came from</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {sources.map((s, i) => (
              <li key={i} className="flex justify-between gap-2 text-zinc-600 dark:text-zinc-400">
                <span className="truncate">
                  {s.clientName ?? "Unnamed client"} {s.date && <span className="text-zinc-400">· {s.date}</span>}
                </span>
                <span className="shrink-0">{formatDOP(s.amount)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {(spends.length > 0 || handoffs.length > 0) && (
        <div>
          <p className="font-semibold text-red-600 dark:text-red-400">Cash was used for</p>
          <ul className="mt-1 flex flex-col gap-0.5">
            {spends.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-2 text-zinc-600 dark:text-zinc-400">
                <span className="truncate">
                  {s.category ?? "Expense"}
                  {s.vehicleId && <> — {vehicleNameById.get(s.vehicleId) ?? "Unknown vehicle"}</>}
                  {s.description && <> ({s.description})</>} {s.date && <span className="text-zinc-400">· {s.date}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {formatDOP(s.amount)}
                  {editable && <CashEntryActions kind="expense" id={s.id} currentDate={s.date} />}
                </span>
              </li>
            ))}
            {handoffs.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2 text-zinc-600 dark:text-zinc-400">
                <span className="truncate">
                  {h.label}
                  {h.notes && <> — {h.notes}</>} {h.date && <span className="text-zinc-400">· {h.date}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {formatDOP(h.amount)}
                  {editable && <CashEntryActions kind="handoff" id={h.id} currentDate={h.date} />}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function expenseBreakdown(expenses: { amount: number | null; withdrawal_account: string | null }[] | null) {
  const byAccount = new Map<string, number>(WITHDRAWAL_ACCOUNTS.map((a) => [a, 0]));
  for (const e of expenses ?? []) {
    const key = e.withdrawal_account ?? "Unspecified";
    byAccount.set(key, (byAccount.get(key) ?? 0) + (e.amount ?? 0));
  }
  return byAccount;
}


export default async function AdminDashboard() {
  const supabase = await createClient();
  const weekStart = formatISO(startOfWeek(new Date()), { representation: "date" });
  const weekEnd = formatISO(endOfWeek(new Date()), { representation: "date" });
  const monthStart = formatISO(startOfMonth(new Date()), { representation: "date" });
  const today = formatISO(new Date(), { representation: "date" });

  // cash_reset_at/cash_reset_balance may not exist yet if those migrations haven't been run —
  // fall back to selecting without them rather than letting the whole drivers query (and
  // everything derived from it) fail.
  let drivers: { id: string; name: string; status: string; cash_reset_at: string | null; cash_reset_balance: number }[] | null = null;
  {
    const withReset = await supabase.from("drivers").select("id, name, status, cash_reset_at, cash_reset_balance");
    if (withReset.error) {
      const fallback = await supabase.from("drivers").select("id, name, status");
      drivers = (fallback.data ?? []).map((d) => ({ ...d, cash_reset_at: null, cash_reset_balance: 0 }));
    } else {
      drivers = withReset.data;
    }
  }

  const [
    { data: meditikoVehicle },
    { data: weekTrips },
    { data: weekExpenses },
    { data: weekMeditikoExpenses },
    { data: uberEarnings },
    { data: monthTrips },
    { data: monthExpenses },
    { data: monthMeditikoExpenses },
    { data: cashTrips },
    { data: cashExpenses },
    { data: cashHandoffs },
    { data: vehicles },
  ] = await Promise.all([
    supabase.from("vehicles").select("id").ilike("name", "Meditiko").maybeSingle(),
    supabase
      .from("trips")
      .select(
        "total_fare, status, vehicle_id, advance_payment_amount, advance_payment_method, advance_payment_status, final_payment_amount, final_payment_method, final_payment_status"
      )
      .gte("date", weekStart)
      .lte("date", weekEnd),
    supabase.from("expenses").select("amount, withdrawal_account").gte("date", weekStart).lte("date", weekEnd),
    supabase.from("meditiko_expenses").select("amount").gte("date", weekStart).lte("date", weekEnd),
    supabase.from("driver_uber_earnings").select("driver_id, gross_amount, amount, date").gte("date", weekStart).lte("date", weekEnd),
    supabase
      .from("trips")
      .select(
        "total_fare, status, vehicle_id, advance_payment_amount, advance_payment_method, advance_payment_status, final_payment_amount, final_payment_method, final_payment_status"
      )
      .gte("date", monthStart)
      .lte("date", today),
    supabase.from("expenses").select("amount, withdrawal_account").gte("date", monthStart).lte("date", today),
    supabase.from("meditiko_expenses").select("amount").gte("date", monthStart).lte("date", today),
    // All-time cash collected per driver — this money physically stays with the driver until
    // they spend it (e.g. gas), so it isn't scoped to the current week like the rest above.
    supabase
      .from("trips")
      .select(
        "driver_id, date, client_name, advance_payment_amount, advance_payment_method, advance_payment_status, final_payment_amount, final_payment_method, final_payment_status"
      )
      .not("driver_id", "is", null)
      .or("advance_payment_method.eq.Cash,final_payment_method.eq.Cash"),
    supabase
      .from("expenses")
      .select("id, driver_id, date, description, category, amount, vehicle_id")
      .eq("withdrawal_account", "Cash on hand")
      .not("driver_id", "is", null),
    supabase.from("driver_cash_handoffs").select("id, driver_id, date, amount, used_for, bank_account, notes"),
    supabase.from("vehicles").select("id, name"),
  ]);

  const meditikoVehicleId = meditikoVehicle?.id ?? null;
  const vehicleNameById = new Map((vehicles ?? []).map((v) => [v.id, v.name]));

  const splitRevenue = (trips: { total_fare: number | null; vehicle_id: string | null }[] | null) => {
    let medit = 0;
    let meditiko = 0;
    for (const t of trips ?? []) {
      if (meditikoVehicleId && t.vehicle_id === meditikoVehicleId) meditiko += t.total_fare ?? 0;
      else medit += t.total_fare ?? 0;
    }
    return { medit, meditiko, total: medit + meditiko };
  };

  const weekRevenue = splitRevenue(weekTrips);
  const weekExpenseTotal = (weekExpenses ?? []).reduce((sum, e) => sum + (e.amount ?? 0), 0);
  const weekMeditikoExpenseTotal = (weekMeditikoExpenses ?? []).reduce((sum, e) => sum + (e.amount ?? 0), 0);
  const weekCombinedExpenses = weekExpenseTotal + weekMeditikoExpenseTotal;
  const profit = weekRevenue.medit - weekExpenseTotal;
  const meditikoProfit = weekRevenue.meditiko - weekMeditikoExpenseTotal;
  // Split the same way revenue is split — the main Viajes calendar excludes Meditiko trips
  // (they live under their own tab), so the headline count needs to match that scope instead of
  // silently including Meditiko trips and looking like data went missing.
  const tripCount = (weekTrips ?? []).filter((t) => !meditikoVehicleId || t.vehicle_id !== meditikoVehicleId).length;
  const meditikoTripCount = (weekTrips ?? []).filter((t) => meditikoVehicleId && t.vehicle_id === meditikoVehicleId).length;

  // Medit's Uber income is the day's whole take minus the driver's 20% commission (their cut),
  // not the driver's commission itself — that part belongs to the driver, not to Medit.
  const driverNameById = new Map((drivers ?? []).map((d) => [d.id, d.name]));
  const uberByDriver = new Map<string, { name: string; gross: number; driverCommission: number; days: number }>();
  for (const e of uberEarnings ?? []) {
    const acc = uberByDriver.get(e.driver_id) ?? { name: driverNameById.get(e.driver_id) ?? "Unknown", gross: 0, driverCommission: 0, days: 0 };
    acc.gross += e.gross_amount ?? 0;
    acc.driverCommission += e.amount ?? 0;
    acc.days += 1;
    uberByDriver.set(e.driver_id, acc);
  }
  const uberGrossTotal = [...uberByDriver.values()].reduce((sum, d) => sum + d.gross, 0);
  const uberDriverCommissionTotal = [...uberByDriver.values()].reduce((sum, d) => sum + d.driverCommission, 0);
  const uberMeditIncome = uberGrossTotal - uberDriverCommissionTotal;
  const combinedWeeklyRevenue = weekRevenue.total + uberMeditIncome;
  const combinedWeeklyTotal = combinedWeeklyRevenue - weekCombinedExpenses;

  const monthRevenue = splitRevenue(monthTrips);
  const monthExpenseTotal = (monthExpenses ?? []).reduce((sum, e) => sum + (e.amount ?? 0), 0);
  const monthMeditikoExpenseTotal = (monthMeditikoExpenses ?? []).reduce((sum, e) => sum + (e.amount ?? 0), 0);
  const monthToDateIncomeAfterExpenses =
    monthRevenue.total - monthExpenseTotal - monthMeditikoExpenseTotal;

  const { byAccount: weekByAccount, pending: weekPendingPayments } = accountBreakdown(weekTrips as PaymentTrip[] | null);
  const weekAccountTotal = [...weekByAccount.values()].reduce((sum, v) => sum + v, 0);
  const weekExpensesByAccount = expenseBreakdown(weekExpenses);

  const { byAccount: monthByAccount, pending: monthPendingPayments } = accountBreakdown(monthTrips as PaymentTrip[] | null);
  const monthAccountTotal = [...monthByAccount.values()].reduce((sum, v) => sum + v, 0);
  const monthExpensesByAccount = expenseBreakdown(monthExpenses as { amount: number | null; withdrawal_account: string | null }[] | null);

  // Cash-in-hand per driver: cash they've collected on their own trips (advance/final, received
  // or collected) minus cash expenses logged against them (e.g. gas paid from that cash) minus
  // cash they've handed off to the admin (regardless of what it was later used for). Also keeps
  // an itemized trail — which client the cash came from, and what each expense was for.
  interface CashEvent {
    date: string | null;
    kind: "source" | "spend" | "handoff";
    amount: number; // signed: + for a source, − for a spend/handoff
    source?: CashSource;
    spend?: CashSpend;
    handoff?: CashHandoffItem;
  }
  interface CashCycle {
    events: CashEvent[];
    collected: number;
    spent: number;
    handedOff: number;
    startDate: string | null;
    endDate: string | null;
    closed: boolean;
  }

  // Splits a driver's cash history into cycles that open at a starting balance and close the
  // moment it returns to RD$0 (delivered/spent in full) — so once cash is actually handed over
  // or used (gas, salary, bank deposit), that cycle is done and collapses into a single weekly
  // summary instead of growing one endless list forever. Only the still-open (not yet back to
  // RD$0) cycle needs to stay expanded as the "what's outstanding right now" quick reference.
  function splitIntoCycles(startingBalance: number, sources: CashSource[], spends: CashSpend[], handoffs: CashHandoffItem[]): CashCycle[] {
    const events: CashEvent[] = [
      ...sources.map((s) => ({ date: s.date, kind: "source" as const, amount: s.amount, source: s })),
      ...spends.map((s) => ({ date: s.date, kind: "spend" as const, amount: -s.amount, spend: s })),
      ...handoffs.map((h) => ({ date: h.date, kind: "handoff" as const, amount: -h.amount, handoff: h })),
    ];
    events.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));

    const emptyCycle = (): CashCycle => ({
      events: [],
      collected: 0,
      spent: 0,
      handedOff: 0,
      startDate: null,
      endDate: null,
      closed: false,
    });

    const cycles: CashCycle[] = [];
    let current = emptyCycle();
    let balance = startingBalance;

    for (const e of events) {
      current.events.push(e);
      current.startDate = current.startDate ?? e.date;
      current.endDate = e.date;
      if (e.kind === "source") current.collected += e.amount;
      if (e.kind === "spend") current.spent += -e.amount;
      if (e.kind === "handoff") current.handedOff += -e.amount;
      balance += e.amount;

      if (Math.round(balance) === 0) {
        current.closed = true;
        cycles.push(current);
        current = emptyCycle();
        balance = 0;
      }
    }
    cycles.push(current); // trailing open cycle, possibly empty
    return cycles;
  }

  const USED_FOR_LABELS: Record<string, string> = {
    gas: "Gas",
    toll: "Toll",
    maintenance: "Maintenance",
    salary: "Salary",
    bank_deposit: "Bank deposit",
    other: "Other",
  };
  const cashByDriver = new Map<
    string,
    { collected: number; spent: number; handedOff: number; sources: CashSource[]; spends: CashSpend[]; handoffs: CashHandoffItem[] }
  >();
  const getCashAcc = (driverId: string) =>
    cashByDriver.get(driverId) ?? { collected: 0, spent: 0, handedOff: 0, sources: [], spends: [], handoffs: [] };

  // A driver's cash_reset_at lets the admin "start fresh" on their cash-in-hand tracking —
  // anything dated before it is excluded, so a reconciled balance doesn't need every historical
  // transaction accounted for.
  const cashResetAtByDriver = new Map((drivers ?? []).map((d) => [d.id, d.cash_reset_at as string | null]));
  const cashResetBalanceByDriver = new Map((drivers ?? []).map((d) => [d.id, d.cash_reset_balance ?? 0]));
  const isAfterReset = (driverId: string, date: string | null) => {
    const resetAt = cashResetAtByDriver.get(driverId);
    return !resetAt || !date || date >= resetAt;
  };

  for (const t of cashTrips ?? []) {
    if (!t.driver_id || !isAfterReset(t.driver_id, t.date)) continue;
    const acc = getCashAcc(t.driver_id);
    if (t.advance_payment_method === "Cash" && t.advance_payment_status === "received") {
      const amount = t.advance_payment_amount ?? 0;
      acc.collected += amount;
      acc.sources.push({ date: t.date, clientName: t.client_name, amount });
    }
    if (t.final_payment_method === "Cash" && (t.final_payment_status === "received" || t.final_payment_status === "collected")) {
      const amount = t.final_payment_amount ?? 0;
      acc.collected += amount;
      acc.sources.push({ date: t.date, clientName: t.client_name, amount });
    }
    cashByDriver.set(t.driver_id, acc);
  }
  for (const e of cashExpenses ?? []) {
    if (!e.driver_id || !isAfterReset(e.driver_id, e.date)) continue;
    const acc = getCashAcc(e.driver_id);
    acc.spent += e.amount ?? 0;
    acc.spends.push({ id: e.id, date: e.date, description: e.description, category: e.category, vehicleId: e.vehicle_id, amount: e.amount ?? 0 });
    cashByDriver.set(e.driver_id, acc);
  }
  for (const h of cashHandoffs ?? []) {
    if (!isAfterReset(h.driver_id, h.date)) continue;
    const acc = getCashAcc(h.driver_id);
    acc.handedOff += h.amount ?? 0;
    let label = USED_FOR_LABELS[h.used_for] ?? h.used_for;
    if (h.used_for === "bank_deposit" && h.bank_account) label += ` — ${h.bank_account}`;
    acc.handoffs.push({ id: h.id, date: h.date, label, notes: h.notes, amount: h.amount ?? 0 });
    cashByDriver.set(h.driver_id, acc);
  }

  // A driver who just "started fresh" may have zero cash activity since their reset date — keep
  // their card visible at RD$0 rather than letting them (and the whole section, if they were the
  // only one with history) vanish just because there's nothing to show yet.
  for (const d of drivers ?? []) {
    if (d.cash_reset_at && !cashByDriver.has(d.id)) {
      cashByDriver.set(d.id, getCashAcc(d.id));
    }
  }

  // Only show currently active drivers in the cash-in-hand card — a disabled driver's
  // historical balance stays tracked internally, it just doesn't need admin attention anymore.
  const activeDriverIds = new Set((drivers ?? []).filter((d) => d.status === "active").map((d) => d.id));
  for (const driverId of [...cashByDriver.keys()]) {
    if (!activeDriverIds.has(driverId)) cashByDriver.delete(driverId);
  }

  const stats = [
    { label: "Weekly revenue", value: formatDOP(weekRevenue.total) },
    { label: "Weekly expenses", value: formatDOP(weekCombinedExpenses) },
    { label: "Weekly profit", value: formatDOP(profit + meditikoProfit) },
    {
      label: "Trips this week",
      value: String(tripCount),
      hint: meditikoTripCount > 0 ? `+${meditikoTripCount} Meditiko` : undefined,
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold">Dashboard</h1>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {stats.map((s) => (
          <div
            key={s.label}
            className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
          >
            <p className="text-sm text-zinc-500">{s.label}</p>
            <p className="mt-1 text-2xl font-bold">
              {s.value}
              {s.hint && <span className="ml-2 text-sm font-normal text-amber-600 dark:text-amber-400">{s.hint}</span>}
            </p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-5 dark:border-blue-900 dark:bg-blue-950/30">
          <p className="text-sm text-blue-700 dark:text-blue-300">Medit earnings (week)</p>
          <p className="mt-1 text-2xl font-bold text-blue-900 dark:text-blue-200">{formatDOP(weekRevenue.medit)}</p>
          <p className="mt-1 text-xs text-blue-700/70 dark:text-blue-300/70">
            {formatDOP(weekExpenseTotal)} expenses · {formatDOP(profit)} profit
          </p>
        </div>
        <div className="rounded-2xl border border-orange-200 bg-orange-50 p-5 dark:border-orange-900 dark:bg-orange-950/30">
          <p className="text-sm text-orange-700 dark:text-orange-300">Uber income — Medit's cut (week)</p>
          <p className="mt-1 text-2xl font-bold text-orange-900 dark:text-orange-200">{formatDOP(uberMeditIncome)}</p>
          <p className="mt-1 text-xs text-orange-700/70 dark:text-orange-300/70">
            {formatDOP(uberGrossTotal)} gross − {formatDOP(uberDriverCommissionTotal)} driver commission
          </p>
        </div>
        <div className="rounded-2xl border border-green-200 bg-gradient-to-br from-green-500 to-green-600 p-5 text-white">
          <p className="text-sm text-green-50">Combined weekly total (after expenses)</p>
          <p className="mt-1 text-2xl font-bold">{formatDOP(combinedWeeklyTotal)}</p>
          <p className="mt-1 text-xs text-green-50/80">{weekStart} to {weekEnd}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-5 dark:border-amber-900 dark:bg-amber-950/10">
        <h3 className="mb-3 text-sm font-semibold text-amber-800 dark:text-amber-300">⚡ Meditiko (week)</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-white p-3 dark:bg-zinc-900">
            <p className="text-xs text-zinc-500">Revenue</p>
            <p className="text-lg font-bold text-amber-700 dark:text-amber-300">{formatDOP(weekRevenue.meditiko)}</p>
          </div>
          <div className="rounded-xl bg-white p-3 dark:bg-zinc-900">
            <p className="text-xs text-zinc-500">Expenses</p>
            <p className="text-lg font-bold text-amber-700 dark:text-amber-300">{formatDOP(weekMeditikoExpenseTotal)}</p>
          </div>
          <div className="rounded-xl bg-white p-3 dark:bg-zinc-900">
            <p className="text-xs text-zinc-500">Profit</p>
            <p className="text-lg font-bold text-amber-700 dark:text-amber-300">{formatDOP(meditikoProfit)}</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <AccountBreakdownCard
          title="Payments received by account (week)"
          byAccount={weekByAccount}
          total={weekAccountTotal}
          pending={weekPendingPayments}
          expensesByAccount={weekExpensesByAccount}
        />
        <AccountBreakdownCard
          title="Payments received by account (month)"
          byAccount={monthByAccount}
          total={monthAccountTotal}
          pending={monthPendingPayments}
          expensesByAccount={monthExpensesByAccount}
        />
      </div>

      {cashByDriver.size > 0 && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 dark:border-emerald-900 dark:bg-emerald-950/10">
          <h3 className="mb-1 text-sm font-semibold text-emerald-800 dark:text-emerald-300">💵 Cash in hand by driver</h3>
          <p className="mb-3 text-xs text-zinc-500">
            Cash each driver has collected on their trips, minus cash they've spent directly (e.g. gas) and cash
            they've delivered to you — see "clients & expenses" below for what each payment and use was for.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[...cashByDriver.entries()]
              .sort((a, b) => {
                const balA =
                  (cashResetBalanceByDriver.get(a[0]) ?? 0) + a[1].collected - a[1].spent - a[1].handedOff;
                const balB =
                  (cashResetBalanceByDriver.get(b[0]) ?? 0) + b[1].collected - b[1].spent - b[1].handedOff;
                return balB - balA;
              })
              .map(([driverId, c]) => {
                const resetBalance = cashResetBalanceByDriver.get(driverId) ?? 0;
                const balance = resetBalance + c.collected - c.spent - c.handedOff;
                const cycles = splitIntoCycles(resetBalance, c.sources, c.spends, c.handoffs);
                const openCycle = cycles[cycles.length - 1];
                const closedCycles = cycles.slice(0, -1).reverse(); // most recent closed cycle first
                return (
                  <div key={driverId} className="rounded-xl bg-white p-3 dark:bg-zinc-900">
                    <p className="text-xs text-zinc-500">{driverNameById.get(driverId) ?? "Unknown"}</p>
                    <p className={`text-lg font-bold ${balance < 0 ? "text-red-600" : "text-emerald-700 dark:text-emerald-300"}`}>
                      {formatDOP(balance)}
                    </p>
                    <p className="text-xs text-zinc-500">
                      {resetBalance > 0 && <>{formatDOP(resetBalance)} starting balance + </>}
                      {formatDOP(c.collected)} collected − {formatDOP(c.spent)} spent
                      {c.handedOff > 0 && <> − {formatDOP(c.handedOff)} delivered</>}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-3">
                      <DeliverCashButton
                        driverId={driverId}
                        driverName={driverNameById.get(driverId) ?? "Driver"}
                        vehicles={vehicles ?? []}
                      />
                      <ResetCashTrackingButton
                        driverId={driverId}
                        driverName={driverNameById.get(driverId) ?? "Driver"}
                        currentResetAt={cashResetAtByDriver.get(driverId) ?? null}
                        currentResetBalance={resetBalance}
                      />
                    </div>

                    {openCycle.events.length > 0 && (
                      <details className="mt-2 text-xs" open>
                        <summary className="cursor-pointer text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300">
                          See clients & expenses {openCycle.startDate && <>({openCycle.startDate} → now)</>}
                        </summary>
                        <CashBreakdown
                          sources={openCycle.events.filter((e) => e.kind === "source").map((e) => e.source!)}
                          spends={openCycle.events.filter((e) => e.kind === "spend").map((e) => e.spend!)}
                          handoffs={openCycle.events.filter((e) => e.kind === "handoff").map((e) => e.handoff!)}
                          vehicleNameById={vehicleNameById}
                          editable
                        />
                      </details>
                    )}

                    {closedCycles.length > 0 && (
                      <details className="mt-2 text-xs">
                        <summary className="cursor-pointer text-zinc-500 hover:text-zinc-700 dark:hover:text-zinc-300">
                          📅 Closed weeks ({closedCycles.length}) — delivered/used in full, net RD$0
                        </summary>
                        <div className="mt-2 flex flex-col gap-2">
                          {closedCycles.map((cycle, i) => (
                            <details key={i} className="rounded-lg bg-zinc-50 p-2 dark:bg-zinc-800">
                              <summary className="flex cursor-pointer items-center justify-between gap-2 text-zinc-600 dark:text-zinc-400">
                                <span>
                                  {cycle.startDate} → {cycle.endDate}
                                </span>
                                <span className="shrink-0 font-semibold">{formatDOP(cycle.collected)} collected</span>
                              </summary>
                              <CashBreakdown
                                sources={cycle.events.filter((e) => e.kind === "source").map((e) => e.source!)}
                                spends={cycle.events.filter((e) => e.kind === "spend").map((e) => e.spend!)}
                                handoffs={cycle.events.filter((e) => e.kind === "handoff").map((e) => e.handoff!)}
                                vehicleNameById={vehicleNameById}
                                editable={false}
                              />
                            </details>
                          ))}
                        </div>
                      </details>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-purple-200 bg-gradient-to-br from-purple-500 to-purple-600 p-5 text-white">
        <p className="text-sm text-purple-50">Month so far — total income after expenses</p>
        <p className="mt-1 text-2xl font-bold">{formatDOP(monthToDateIncomeAfterExpenses)}</p>
        <p className="mt-1 text-xs text-purple-50/80">
          {monthStart} to {today} · {formatDOP(monthRevenue.medit)} Medit + {formatDOP(monthRevenue.meditiko)} Meditiko revenue −{" "}
          {formatDOP(monthExpenseTotal)} Medit expenses − {formatDOP(monthMeditikoExpenseTotal)} Meditiko expenses
        </p>
      </div>

      {uberByDriver.size > 0 && (
        <div className="rounded-2xl border border-orange-200 bg-orange-50/50 p-5 dark:border-orange-900 dark:bg-orange-950/10">
          <h3 className="mb-3 text-sm font-semibold text-zinc-700 dark:text-zinc-300">Uber breakdown by driver — Medit's cut</h3>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[...uberByDriver.entries()].map(([driverId, d]) => (
              <div key={driverId} className="rounded-xl bg-white p-3 dark:bg-zinc-900">
                <p className="text-xs text-zinc-500">{d.name}</p>
                <p className="text-lg font-bold text-orange-600">{formatDOP(d.gross - d.driverCommission)}</p>
                <p className="text-xs text-zinc-500">
                  {formatDOP(d.gross)} gross · {d.days} day{d.days !== 1 ? "s" : ""}
                </p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function AccountBreakdownCard({
  title,
  byAccount,
  total,
  pending,
  expensesByAccount,
}: {
  title: string;
  byAccount: Map<string, number>;
  total: number;
  pending: number;
  expensesByAccount: Map<string, number>;
}) {
  const expensesTotal = [...expensesByAccount.values()].reduce((sum, v) => sum + v, 0);
  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
      <h3 className="mb-3 text-sm font-semibold text-zinc-700 dark:text-zinc-300">{title}</h3>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[...byAccount.entries()].map(([account, amount]) => (
          <div key={account} className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800">
            <p className="text-xs text-zinc-500">{account}</p>
            <p className="text-lg font-bold">{formatDOP(amount)}</p>
            <p className="text-xs text-zinc-500">{total > 0 ? Math.round((amount / total) * 100) : 0}%</p>
          </div>
        ))}
        {pending > 0 && (
          <div className="rounded-xl bg-amber-50 p-3 dark:bg-amber-950/30">
            <p className="text-xs text-amber-700 dark:text-amber-300">Pending collection</p>
            <p className="text-lg font-bold text-amber-700 dark:text-amber-300">{formatDOP(pending)}</p>
          </div>
        )}
        <div className="rounded-xl bg-blue-50 p-3 dark:bg-blue-950/30">
          <p className="text-xs text-blue-700 dark:text-blue-300">Total received</p>
          <p className="text-lg font-bold text-blue-900 dark:text-blue-200">{formatDOP(total)}</p>
        </div>
      </div>

      <div className="mt-4 border-t border-zinc-200 pt-4 dark:border-zinc-800">
        <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Expenses withdrawn by account</h4>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {[...expensesByAccount.entries()].map(([account, amount]) => (
            <div key={account} className="rounded-xl bg-zinc-50 p-3 dark:bg-zinc-800">
              <p className="text-xs text-zinc-500">{account}</p>
              <p className="text-lg font-bold">{formatDOP(amount)}</p>
            </div>
          ))}
          <div className="rounded-xl bg-red-50 p-3 dark:bg-red-950/30">
            <p className="text-xs text-red-700 dark:text-red-300">Total spent</p>
            <p className="text-lg font-bold text-red-900 dark:text-red-200">{formatDOP(expensesTotal)}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
