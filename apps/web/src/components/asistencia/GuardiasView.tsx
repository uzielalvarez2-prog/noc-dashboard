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

function fmtFecha(key: string): { dia: number; mes: string; weekday: string } {
  const [y, m, d] = key.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
  return { dia: d, mes: MESES_CORTO[m - 1], weekday: DIAS_CORTO[wd] };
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

  // Conteo de guardias por colaborador (del año visible).
  const conteo = useMemo(() => {
    const m = new Map<string, number>();
    for (const f of data?.festivos ?? []) {
      for (const g of f.guardias) m.set(g.colaboradorId, (m.get(g.colaboradorId) ?? 0) + 1);
    }
    return [...m.entries()]
      .map(([id, n]) => ({ id, nombre: nombrePorId.get(id) ?? "(fuera del grupo)", n }))
      .sort((a, b) => b.n - a.n);
  }, [data, nombrePorId]);

  function exportar() {
    const headers = ["Fecha", "Día", "Festivo", "Tipo", "Colaborador", "Nota"];
    const rows: (string | number)[][] = [];
    for (const f of data?.festivos ?? []) {
      const { dia, mes, weekday } = fmtFecha(f.fecha);
      const tipoTxt = f.tipo === "extra" ? "Semana Santa" : "Ley (Art. 74)";
      if (f.guardias.length === 0) {
        rows.push([`${dia}-${mes}`, weekday, f.nombre, tipoTxt, "— sin asignar —", ""]);
      } else {
        for (const g of f.guardias) {
          rows.push([
            `${dia}-${mes}`,
            weekday,
            f.nombre,
            tipoTxt,
            nombrePorId.get(g.colaboradorId) ?? "(fuera del grupo)",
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
                        title="Semana Santa: costumbre, no es festivo de ley (Art. 74 LFT)"
                      >
                        Semana Santa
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

      {/* Resumen por colaborador */}
      <div className="rounded-lg border border-border bg-surface">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-text-primary">
            Guardias por colaborador · {year}
          </h3>
        </div>
        {conteo.length === 0 ? (
          <p className="px-4 py-6 text-center text-sm text-text-muted">
            Aún no hay guardias asignadas este año.
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {conteo.map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between px-4 py-2 text-sm"
              >
                <span className="text-text-primary">{c.nombre}</span>
                <span className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-semibold text-accent">
                  {c.n} {c.n === 1 ? "guardia" : "guardias"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
