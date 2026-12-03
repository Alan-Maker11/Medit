"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDOP, STAIR_CLIMBER_PRICING, getStairClimberPrice } from "@/lib/fare";
import { formatDateWithDay } from "@/lib/date-utils";
import { PAYMENT_METHODS } from "@/lib/types";

interface Option {
  id: string;
  name: string;
}

interface DriverOption extends Option {
  is_meditiko: boolean;
}

export default function EditTripForm({
  trip,
  services,
  drivers,
  vehicles,
}: {
  trip: Record<string, any>;
  services: Option[];
  drivers: DriverOption[];
  vehicles: Option[];
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [form, setForm] = useState({
    date: trip.date ?? "",
    pickup_time: trip.time ?? "",
    service_id: trip.service_id ?? "",
    client_name: trip.client_name ?? "",
    client_phone: trip.client_phone ?? "",
    pickup_address: trip.pickup_address ?? "",
    destination_address: trip.destination_address ?? "",
    driver_id: trip.driver_id ?? "",
    vehicle_id: trip.vehicle_id ?? "",
    trip_type: trip.trip_type ?? "one-way",
    transportation_mode: trip.transportation_mode ?? "private",
    status: trip.status ?? "pending",
    total_fare: trip.total_fare != null ? String(trip.total_fare) : "",
    return_time: trip.return_time ?? "",
    notes: trip.notes ?? "",
    advance_payment_amount: trip.advance_payment_amount != null ? String(trip.advance_payment_amount) : "",
    advance_payment_method: trip.advance_payment_method ?? "",
    advance_payment_status: trip.advance_payment_status ?? "pending",
    advance_payment_date: trip.advance_payment_date ?? "",
    final_payment_amount: trip.final_payment_amount != null ? String(trip.final_payment_amount) : "",
    final_payment_method: trip.final_payment_method ?? "",
    final_payment_status: trip.final_payment_status ?? "pending",
    final_payment_date: trip.final_payment_date ?? "",
  });

  // Equipment flags — shown for every trip type so the driver knows what to bring
  const [wheelchair, setWheelchair] = useState(Boolean(trip.needs_wheelchair));
  const [stairsElevator, setStairsElevator] = useState(Boolean(trip.needs_stair_climber));
  const [stairFloor, setStairFloor] = useState(Number(trip.stair_climber_floor) || 0);

  // Subir/Bajar fee helper state. The per-way transport fee isn't stored as its own column —
  // only the final total_fare is saved — so on edit we back-compute what it must have been from
  // the saved total and the other known fee components, instead of defaulting to "0" (which used
  // to silently blow away the saved total_fare the moment this form mounted; see calcTouched below).
  const initialSubBajarRoundTrip = Boolean(trip.return_time);
  const initialMultiplier = initialSubBajarRoundTrip ? 2 : 1;
  const initialStairFee = trip.needs_stair_climber ? getStairClimberPrice(Number(trip.stair_climber_floor) || 0) : 0;
  const initialWheelchairFee = trip.needs_wheelchair ? 350 : 0;
  const initialBackComputedFee = Math.max(
    0,
    Math.round(((Number(trip.total_fare) || 0) - initialWheelchairFee - initialStairFee * initialMultiplier) / initialMultiplier)
  );
  const [transportFee, setTransportFee] = useState(String(initialBackComputedFee));
  const [subBajarRoundTrip, setSubBajarRoundTrip] = useState(initialSubBajarRoundTrip);
  // Only auto-recompute total_fare once the admin actually touches one of the fee controls below —
  // never on mount — so opening an existing trip to edit never silently overwrites its saved price.
  const [calcTouched, setCalcTouched] = useState(false);

  const selectedService = services.find((s) => s.id === form.service_id);
  const isSubirBajar = selectedService?.name === "Subir/Bajar";

  // Meditiko drivers should only be assignable to Meditiko-vehicle trips, and vice versa. Always
  // keep the trip's currently assigned driver selectable even if they fall outside that filter,
  // so switching vehicle doesn't silently blank out an existing assignment.
  const selectedVehicleName = vehicles.find((v) => v.id === form.vehicle_id)?.name ?? "";
  const isMeditikoTrip = selectedVehicleName.toLowerCase() === "meditiko";
  const availableDrivers = drivers.filter((d) => Boolean(d.is_meditiko) === isMeditikoTrip || d.id === trip.driver_id);

  const subBajarMultiplier = subBajarRoundTrip ? 2 : 1;
  const subBajarTotal =
    (Number(transportFee) || 0) * subBajarMultiplier +
    (wheelchair ? 350 : 0) +
    (stairsElevator ? getStairClimberPrice(stairFloor) * subBajarMultiplier : 0);

  // Keep total_fare always in sync with the fee calculator for Subir/Bajar trips — recomputed
  // directly from the live toggles on every change, instead of relying on each individual
  // control's onChange handler to recompute it (which could go stale and mismatch the toggles).
  useEffect(() => {
    if (!isSubirBajar || !calcTouched) return;
    setForm((prev) => ({ ...prev, total_fare: String(subBajarTotal) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSubirBajar, subBajarTotal, calcTouched]);

  function update<K extends keyof typeof form>(key: K, value: string) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  const advanceAmount = Number(form.advance_payment_amount) || 0;
  const finalAmount = Number(form.final_payment_amount) || 0;
  const totalFare = Number(form.total_fare) || 0;
  const trackedSoFar = advanceAmount + finalAmount;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    const res = await fetch(`/api/trips/${trip.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        time: form.pickup_time || undefined,
        service_id: form.service_id || null,
        driver_id: form.driver_id || null,
        vehicle_id: form.vehicle_id || null,
        total_fare: form.total_fare === "" ? null : Number(form.total_fare),
        return_time: form.return_time || null,
        needs_wheelchair: wheelchair,
        needs_stair_climber: stairsElevator,
        stair_climber_floor: stairFloor,
        advance_payment_amount: form.advance_payment_amount === "" ? null : Number(form.advance_payment_amount),
        advance_payment_method: form.advance_payment_method || null,
        advance_payment_date: form.advance_payment_date || null,
        final_payment_amount: form.final_payment_amount === "" ? null : Number(form.final_payment_amount),
        final_payment_method: form.final_payment_method || null,
        final_payment_date: form.final_payment_date || null,
      }),
    });
    setSubmitting(false);
    if (!res.ok) {
      const data = await res.json();
      setError(data.error ?? "Failed to update trip");
      return;
    }
    router.push("/admin/trips");
    router.refresh();
  }

  return (
    <div className="grid max-w-5xl gap-6 md:grid-cols-2">
    <form
      onSubmit={handleSubmit}
      className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900 sm:grid-cols-2"
    >
      <label className="flex flex-col gap-1 text-sm font-medium">
        Date
        <input type="date" required value={form.date} onChange={(e) => update("date", e.target.value)} className="input" />
        {form.date && <span className="text-xs text-zinc-500">{formatDateWithDay(form.date)}</span>}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Pickup time
        <input type="time" value={form.pickup_time} onChange={(e) => update("pickup_time", e.target.value)} className="input" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Service type
        <select value={form.service_id} onChange={(e) => update("service_id", e.target.value)} className="input">
          <option value="">Select service</option>
          {services.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
      </label>

      <label className="flex flex-col gap-1 text-sm font-medium">
        Client name
        <input value={form.client_name} onChange={(e) => update("client_name", e.target.value)} className="input" />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Client phone
        <input value={form.client_phone} onChange={(e) => update("client_phone", e.target.value)} className="input" />
      </label>

      {/* Pickup — always shown; label changes for Subir/Bajar */}
      <label className="flex flex-col gap-1 text-sm font-medium md:col-span-2">
        {isSubirBajar ? "Building / pickup address" : "Pickup address"}
        <input value={form.pickup_address} onChange={(e) => update("pickup_address", e.target.value)} className="input" />
      </label>

      {/* Destination — hidden for Subir/Bajar */}
      {!isSubirBajar && (
        <label className="flex flex-col gap-1 text-sm font-medium md:col-span-2">
          Destination address
          <input value={form.destination_address} onChange={(e) => update("destination_address", e.target.value)} className="input" />
        </label>
      )}

      <label className="flex flex-col gap-1 text-sm font-medium">
        Driver
        <select value={form.driver_id} onChange={(e) => update("driver_id", e.target.value)} className="input">
          <option value="">Select driver</option>
          {availableDrivers.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        Vehicle
        <select value={form.vehicle_id} onChange={(e) => update("vehicle_id", e.target.value)} className="input">
          <option value="">Select vehicle</option>
          {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      </label>

      {/* Trip type / mode — only for regular trips */}
      {!isSubirBajar && (
        <>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Trip type
            <select value={form.trip_type} onChange={(e) => update("trip_type", e.target.value)} className="input">
              <option value="one-way">One-way</option>
              <option value="round-trip">Round-trip</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Mode
            <select value={form.transportation_mode} onChange={(e) => update("transportation_mode", e.target.value)} className="input">
              <option value="private">Private</option>
              <option value="public">Public (Meditiko)</option>
            </select>
          </label>
        </>
      )}

      <label className="flex flex-col gap-1 text-sm font-medium">
        Status
        <select value={form.status} onChange={(e) => update("status", e.target.value)} className="input">
          <option value="pending">Pending</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </label>

      {/* For regular trips: direct total fare input + equipment flags for the driver */}
      {!isSubirBajar && (
        <>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Total fare (DOP)
            <input
              type="number"
              value={form.total_fare}
              onChange={(e) => update("total_fare", e.target.value)}
              className="input"
            />
          </label>
          <fieldset className="flex flex-col gap-2 text-sm font-medium md:col-span-2">
            Equipment (shown to the driver)
            <div className="flex flex-col gap-2 text-sm font-normal">
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={wheelchair} onChange={(e) => setWheelchair(e.target.checked)} />
                Wheelchair
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={stairsElevator}
                  onChange={(e) => {
                    setStairsElevator(e.target.checked);
                    if (!e.target.checked) setStairFloor(0);
                    else if (!stairFloor) setStairFloor(2);
                  }}
                />
                Stair climber / Elevator
              </label>
              {stairsElevator && (
                <div className="ml-6 flex flex-wrap items-center gap-2">
                  <span className="text-sm text-zinc-500">Floor:</span>
                  {STAIR_CLIMBER_PRICING.map((p) => (
                    <button
                      key={p.floor}
                      type="button"
                      onClick={() => setStairFloor(p.floor)}
                      className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                        stairFloor === p.floor
                          ? "border-orange-500 bg-orange-500 text-white"
                          : "border-zinc-300 bg-white text-zinc-700 hover:border-orange-400 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                      }`}
                    >
                      {p.label} {p.price > 0 ? `(+${formatDOP(p.price)})` : ""}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </fieldset>
        </>
      )}

      {/* For Subir/Bajar: fee calculator that sets total_fare */}
      {isSubirBajar && (
        <fieldset className="flex flex-col gap-2 text-sm font-medium md:col-span-2">
          Service fees
          <div className="flex flex-col gap-2 text-sm font-normal">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={subBajarRoundTrip}
                onChange={(e) => {
                  setCalcTouched(true);
                  setSubBajarRoundTrip(e.target.checked);
                }}
              />
              Round-trip (×2 — client goes down and comes back up)
            </label>
            {subBajarRoundTrip && (
              <label className="flex items-center gap-2">
                Return pickup time (optional — if coming back later, not right away)
                <input
                  type="time"
                  value={form.return_time}
                  onChange={(e) => update("return_time", e.target.value)}
                  className="input w-40"
                />
              </label>
            )}
            <label className="flex items-center gap-2">
              Transportation fee per way (optional, DOP)
              <input
                type="number"
                min={0}
                value={transportFee}
                onChange={(e) => {
                  setCalcTouched(true);
                  setTransportFee(e.target.value);
                }}
                className="input w-32"
              />
              {subBajarRoundTrip && Number(transportFee) > 0 && (
                <span className="text-sm text-zinc-500">= {formatDOP(Number(transportFee) * 2)}</span>
              )}
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={wheelchair}
                onChange={(e) => {
                  setCalcTouched(true);
                  setWheelchair(e.target.checked);
                }}
              />
              Wheelchair (+{formatDOP(350)} — one-time rental)
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={stairsElevator}
                onChange={(e) => {
                  setCalcTouched(true);
                  const checked = e.target.checked;
                  setStairsElevator(checked);
                  setStairFloor(checked ? (stairFloor || 2) : 0);
                }}
              />
              Stair climber / Elevator
            </label>
            {stairsElevator && (
              <div className="ml-6 flex flex-wrap items-center gap-2">
                <span className="text-sm text-zinc-500">Floor:</span>
                {STAIR_CLIMBER_PRICING.map((p) => (
                  <button
                    key={p.floor}
                    type="button"
                    onClick={() => {
                      setCalcTouched(true);
                      setStairFloor(p.floor);
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors ${
                      stairFloor === p.floor
                        ? "border-orange-500 bg-orange-500 text-white"
                        : "border-zinc-300 bg-white text-zinc-700 hover:border-orange-400 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
                    }`}
                  >
                    {p.label} {p.price > 0 ? `(+${formatDOP(p.price)}${subBajarRoundTrip ? ` × 2 = ${formatDOP(p.price * 2)}` : ""})` : ""}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="mt-1 rounded-xl border border-zinc-200 bg-zinc-50 px-4 py-3 dark:border-zinc-700 dark:bg-zinc-800">
            <p className="text-xs text-zinc-500">Total charge</p>
            <p className="text-2xl font-bold">{formatDOP(Number(form.total_fare) || 0)}</p>
          </div>
          {/* Allow manual override */}
          <label className="flex flex-col gap-1 text-sm font-normal">
            Manual override (DOP)
            <input
              type="number"
              value={form.total_fare}
              onChange={(e) => update("total_fare", e.target.value)}
              className="input"
            />
          </label>
        </fieldset>
      )}

      <fieldset className="col-span-2 flex flex-col gap-3 rounded-xl border border-zinc-200 p-3 dark:border-zinc-700">
        <legend className="px-1 text-sm font-semibold text-zinc-700 dark:text-zinc-300">Payment tracking</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <p className="col-span-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Advance payment</p>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Amount (DOP)
            <input
              type="number"
              min={0}
              value={form.advance_payment_amount}
              onChange={(e) => update("advance_payment_amount", e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Method
            <select
              value={form.advance_payment_method}
              onChange={(e) => update("advance_payment_method", e.target.value)}
              className="input"
            >
              <option value="">Select method</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Status
            <select
              value={form.advance_payment_status}
              onChange={(e) => update("advance_payment_status", e.target.value)}
              className="input"
            >
              <option value="pending">Pending</option>
              <option value="received">Received</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Date
            <input
              type="date"
              value={form.advance_payment_date}
              onChange={(e) => update("advance_payment_date", e.target.value)}
              className="input"
            />
          </label>
        </div>

        <div className="grid gap-3 border-t border-zinc-200 pt-3 dark:border-zinc-700 sm:grid-cols-2">
          <p className="col-span-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">Final payment</p>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Amount (DOP)
            <input
              type="number"
              min={0}
              value={form.final_payment_amount}
              onChange={(e) => update("final_payment_amount", e.target.value)}
              className="input"
            />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Method
            <select
              value={form.final_payment_method}
              onChange={(e) => update("final_payment_method", e.target.value)}
              className="input"
            >
              <option value="">Select method</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Status
            <select
              value={form.final_payment_status}
              onChange={(e) => update("final_payment_status", e.target.value)}
              className="input"
            >
              <option value="pending">Pending</option>
              <option value="received">Received</option>
              <option value="collected">Collected</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium">
            Date
            <input
              type="date"
              value={form.final_payment_date}
              onChange={(e) => update("final_payment_date", e.target.value)}
              className="input"
            />
          </label>
        </div>
      </fieldset>

      <label className="flex flex-col gap-1 text-sm font-medium md:col-span-2">
        Notes
        <textarea value={form.notes} onChange={(e) => update("notes", e.target.value)} className="input" rows={3} />
      </label>

      {error && <p className="col-span-2 text-sm text-red-600">{error}</p>}

      <div className="col-span-2">
        <button
          type="submit"
          disabled={submitting}
          className="rounded-full bg-blue-600 px-5 py-3 text-sm font-semibold text-white transition-transform duration-150 ease-out hover:bg-blue-700 active:scale-[0.98] disabled:opacity-50 disabled:active:scale-100"
        >
          {submitting ? "Saving..." : "Save changes"}
        </button>
      </div>
    </form>

      <div className="flex flex-col gap-4 rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
        <h2 className="text-lg font-semibold">Trip summary</h2>
        <dl className="flex flex-col gap-2 text-sm">
          <Row label="Total fare" value={formatDOP(totalFare)} />
          <Row
            label="Advance payment"
            value={advanceAmount > 0 ? `${formatDOP(advanceAmount)} — ${form.advance_payment_status}` : "—"}
          />
          <Row
            label="Final payment"
            value={finalAmount > 0 ? `${formatDOP(finalAmount)} — ${form.final_payment_status}` : "—"}
          />
          <div className="mt-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <p className="text-sm text-zinc-500">Still owed</p>
            <p className="text-3xl font-bold">{formatDOP(Math.max(totalFare - trackedSoFar, 0))}</p>
          </div>
        </dl>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
