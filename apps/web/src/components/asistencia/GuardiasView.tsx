"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X, Download, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { downloadXLSX } from "@/lib/excelExport";
import type { Colaborador } from "./types";
import type { FestivoConGuardias } from "@/lib/guardias";

interface Props {
  colaboradores: Colaborador[]; // padrón ya filtrado por grupo
  year: number;
}

interface GuardiasResponse {
  year: number;
  festivos: FestivoConGuardias[];
}

const MESES_CORTO = [
  "ene", "feb", "mar", "abr", "may", "jun",
  "jul", "ago", "sep", "oct", "nov", "dic",
];
const DIAS_CORTO = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
// Orden en que se listan los turnos en el resumen.
const ORDEN_TURNOS = ["Matutino", "Vespertino", "CECOR"];

function weekdayOf(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

function fmtFecha(key: string): { dia: number; mes: string; weekday: string } {
  const wd = weekdayOf(key);
  const d = Number(key.slice(8, 10));
  return { dia: d, mes: MESES_CORTO[Number(key.slice(5, 7)) - 1], weekday: DIAS_CORTO[wd] };
}

/** Horario del turno habitual de un colaborador para la fecha dada ("" = descanso ese día). */
function horarioDeColEnFecha(col: Colaborador | undefined, key: string): string {
  if (!col) return "";
  const wd = weekdayOf(key);
  return col.horarios?.find((h) => h.dia === wd)?.horario ?? "";
}

async function fetchGuardias(year: number): Promise<GuardiasResponse> {
  const res = await fetch(`/api/asistencia/guardias?year=${year}`);
  if (!res.ok) throw new Error("Error al cargar guardias");
  return res.json();
}

export function GuardiasView({ colaboradores, year }: Props) {
  const qc = useQueryClient();
  const [abierto, setAbierto] = useState<string | null>(null); // fecha con el selector abierto

  const { data, isLoading } = useQuery({
    queryKey: ["guardias", year],
    queryFn: () => fetchGuardias(year),
  });

  const nombrePorId = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of colaboradores) m.set(c.id, c.nombre);
    return m;
  }, [colaboradores]);

  // Colaborador completo por id (para turno y horarios).
  const colPorId = useMemo(() => {
    const m = new Map<string, Colaborador>();
    for (const c of colaboradores) m.set(c.id, c);
    return m;
  }, [colaboradores]);

  function refresh() {
    qc.invalidateQueries({ queryKey: ["guardias", year] });
  }

  async function asignar(fecha: string, nombreFestivo: string, colaboradorId: string) {
    setAbierto(null);
    await fetch("/api/asistencia/guardias", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ fecha, nombreFestivo, colaboradorId }),
    });
    refresh();
  }

  async function quitar(id: string) {
    await fetch(`/api/asistencia/guardias?id=${id}`, { method: "DELETE" });
    refresh();
  }

  // Resumen por turno → colaborador, con los festivos que cubre cada quien.
  const resumenPorTurno = useMemo(() => {
    // id → { festivos: string[] }
    const porPersona = new Map<string, string[]>();
    for (const f of data?.festivos ?? []) {
      for (const g of f.guardias) {
        const list = porPersona.get(g.colaboradorId) ?? [];
        list.push(f.nombre);
        porPersona.set(g.colaboradorId, list);
      }
    }

    // Agrupa por turno (grupo del colaborador).
    const porTurno = new Map<
      string,
      { id: string; nombre: string; festivos: string[] }[]
    >();
    for (const [id, festivos] of porPersona) {
      const col = colPorId.get(id);
      const turno = col?.grupo || "Sin turno";
      const nombre = col?.nombre ?? "(fuera del grupo)";
      const list = porTurno.get(turno) ?? [];
      list.push({ id, nombre, festivos });
      porTurno.set(turno, list);
    }

    // Ordena turnos y, dentro, por más guardias y luego por nombre.
    const turnos = [...porTurno.keys()].sort((a, b) => {
      const ia = ORDEN_TURNOS.indexOf(a);
      const ib = ORDEN_TURNOS.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib) || a.localeCompare(b);
    });
    return turnos.map((turno) => {
      const personas = (porTurno.get(turno) ?? []).sort(
        (a, b) => b.festivos.length - a.festivos.length || a.nombre.localeCompare(b.nombre),
      );
      const total = personas.reduce((s, p) => s + p.festivos.length, 0);
      return { turno, total, personas };
    });
  }, [data, colPorId]);

  const hayGuardias = resumenPorTurno.some((t) => t.personas.length > 0);

  function exportar() {
    const headers = ["Fecha", "Día", "Festivo", "Tipo", "Turno", "Colaborador", "Horario", "Nota"];
    const rows: (string | number)[][] = [];
    for (const f of data?.festivos ?? []) {
      const { dia, mes, weekday } = fmtFecha(f.fecha);
      const tipoTxt = f.tipo === "extra" ? "No oficial" : "Ley (Art. 74)";
      if (f.guardias.length === 0) {
        rows.push([`${dia}-${mes}`, weekday, f.nombre, tipoTxt, "", "— sin asignar —", "", ""]);
      } else {
        for (const g of f.guardias) {
          const col = colPorId.get(g.colaboradorId);
          const horarioBase = horarioDeColEnFecha(col, f.fecha);
          const horarioTxt = horarioBase || "Descanso (cubrió guardia)";
          rows.push([
            `${dia}-${mes}`,
            weekday,
            f.nombre,
            tipoTxt,
            col?.grupo ?? "",
            col?.nombre ?? "(fuera del grupo)",
            horarioTxt,
            g.nota ?? "",
          ]);
        }
      }
    }
    downloadXLSX(`Guardias_${year}`, `Guardias ${year}`, headers, rows);
  }

  if (isLoading) {
    return <p className="text-sm text-text-muted">Cargando guardias…</p>;
  }

  const festivos = data?.festivos ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-text-primary">
          <ShieldCheck className="h-5 w-5 text-accent" />
          <h2 className="text-base font-semibold">
            Guardias en días festivos · {year}
          </h2>
          <span className="text-xs text-text-muted">
            (descanso de ley · Art. 74 LFT)
          </span>
        </div>
        <Button variant="outline" size="sm" onClick={exportar} className="gap-1.5">
          <Download className="h-3.5 w-3.5" /> Excel
        </Button>
      </div>

      {/* Tarjetas de festivos */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {festivos.map((f) => {
          const { dia, mes, weekday } = fmtFecha(f.fecha);
          const asignadosIds = new Set(f.guardias.map((g) => g.colaboradorId));
          const disponibles = colaboradores.filter((c) => !asignadosIds.has(c.id));
          const abiertoAqui = abierto === f.fecha;
          return (
            <div
              key={f.fecha}
              className="flex flex-col rounded-lg border border-border bg-surface p-4"
            >
              {/* Encabezado: fecha grande + nombre */}
              <div className="flex items-start gap-3">
                <div
                  className={`flex min-w-[52px] flex-col items-center rounded-md border px-2 py-1 ${
                    f.tipo === "extra"
                      ? "border-warning/40 bg-warning-dim"
                      : "border-accent/40 bg-accent/10"
                  }`}
                >
                  <span
                    className={`text-[11px] font-medium uppercase ${
                      f.tipo === "extra" ? "text-warning" : "text-accent"
                    }`}
                  >
                    {mes}
                  </span>
                  <span
                    className={`text-2xl font-bold leading-none ${
                      f.tipo === "extra" ? "text-warning" : "text-accent"
                    }`}
                  >
                    {dia}
                  </span>
                  <span className="text-[11px] text-text-muted">{weekday}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-semibold text-text-primary">{f.nombre}</span>
                    {f.tipo === "extra" && (
                      <span
                        className="rounded-sm bg-warning-dim px-1.5 py-0.5 text-[10px] font-medium text-warning"
                        title="Guardia por costumbre: no es festivo de ley (Art. 74 LFT)"
                      >
                        No oficial
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 text-xs text-text-muted">
                    {f.guardias.length === 0
                      ? "Sin guardia asignada"
                      : `${f.guardias.length} ${f.guardias.length === 1 ? "guardia" : "guardias"}`}
                  </div>
                </div>
              </div>

              {/* Chips de personas asignadas */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {f.guardias.map((g) => (
                  <span
                    key={g.id}
                    className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent/10 py-0.5 pl-2.5 pr-1 text-xs text-text-primary"
                  >
                    {nombrePorId.get(g.colaboradorId) ?? "(fuera del grupo)"}
                    <button
                      onClick={() => quitar(g.id)}
                      className="rounded-full p-0.5 text-text-muted hover:bg-critical/20 hover:text-critical"
                      aria-label="Quitar guardia"
                      title="Quitar"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}

                {/* Botón / selector para agregar */}
                {abiertoAqui ? (
                  <select
                    autoFocus
                    defaultValue=""
                    onChange={(e) => {
                      if (e.target.value) asignar(f.fecha, f.nombre, e.target.value);
                    }}
                    onBlur={() => setAbierto(null)}
                    className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-text-primary"
                  >
                    <option value="" disabled>
                      Elegir colaborador…
                    </option>
                    {disponibles.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre}
                      </option>
                    ))}
                  </select>
                ) : (
                  <button
                    onClick={() => setAbierto(f.fecha)}
                    disabled={disponibles.length === 0}
                    className="inline-flex items-center gap-1 rounded-full border border-dashed border-border px-2.5 py-0.5 text-xs text-text-muted hover:border-accent hover:text-accent disabled:opacity-40"
                  >
                    <Plus className="h-3 w-3" /> Asignar
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Resumen por turno → colaborador, con festivos que cubre cada quien */}
      <div className="rounded-lg border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-text-primary">
            Guardias por turno · {year}
          </h3>
        </div>
        {!hayGuardias ? (
          <p className="px-4 py-6 text-center text-sm text-text-muted">
            Aún no hay guardias asignadas este año.
          </p>
        ) : (
          <div className="divide-y divide-border">
            {resumenPorTurno.map((t) => (
              <div key={t.turno} className="px-4 py-3">
                {/* Encabezado del turno */}
                <div className="mb-2 flex items-center gap-2">
                  <span className="text-sm font-semibold uppercase tracking-wide text-accent">
                    {t.turno}
                  </span>
                  <span className="rounded-full bg-surface-elevated px-2 py-0.5 text-[11px] font-medium text-text-muted">
                    {t.total} {t.total === 1 ? "guardia" : "guardias"}
                  </span>
                </div>
                {/* Personas del turno */}
                <ul className="space-y-1">
                  {t.personas.map((p) => (
                    <li
                      key={p.id}
                      className="flex items-start justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <span className="text-text-primary">{p.nombre}</span>
                        <span className="ml-2 text-xs text-text-muted">
                          {p.festivos.join(" · ")}
                        </span>
                      </div>
                      <span className="shrink-0 rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent">
                        {p.festivos.length}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
