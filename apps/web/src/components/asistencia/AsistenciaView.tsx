"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { ResumenPanel } from "./ResumenPanel";
import { EventoDialog } from "./EventoDialog";
import { AsistenciaGrid } from "./AsistenciaGrid";
import {
  MESES,
  hoyKey,
  daysInMonth,
  horarioEsperado,
  type AsistenciaData,
  type Colaborador,
  type Evento,
} from "./types";

const GRUPOS = ["Todos", "Matutino", "Vespertino", "CECOR"];

async function fetchData(year: number, month: number): Promise<AsistenciaData> {
  const res = await fetch(`/api/asistencia?year=${year}&month=${month}`);
  if (!res.ok) throw new Error("Error al cargar asistencia");
  return res.json();
}

export function AsistenciaView() {
  const qc = useQueryClient();
  const now = new Date();
  const [year, setYear] = useState(Number(hoyKey().slice(0, 4)));
  const [month, setMonth] = useState(Number(hoyKey().slice(5, 7)) || now.getUTCMonth() + 1);
  const [grupo, setGrupo] = useState("Todos");
  const [sel, setSel] = useState<{ col: Colaborador; fecha: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["asistencia", year, month],
    queryFn: () => fetchData(year, month),
  });

  function refresh() {
    qc.invalidateQueries({ queryKey: ["asistencia", year, month] });
    setSel(null);
  }

  function cambiarMes(delta: number) {
    let m = month + delta;
    let y = year;
    if (m < 1) {
      m = 12;
      y--;
    } else if (m > 12) {
      m = 1;
      y++;
    }
    setMonth(m);
    setYear(y);
  }

  const colaboradores = useMemo(
    () => (data?.colaboradores ?? []).filter((c) => grupo === "Todos" || c.grupo === grupo),
    [data, grupo],
  );

  // Eventos indexados por colaborador para pasarlos al grid y al panel Hoy.
  const eventosPorCol = useMemo(() => {
    const map = new Map<string, Evento[]>();
    for (const ev of data?.eventos ?? []) {
      const list = map.get(ev.colaboradorId) ?? [];
      list.push(ev);
      map.set(ev.colaboradorId, list);
    }
    return map;
  }, [data]);

  const hoy = hoyKey();
  const esMesActual = hoy.startsWith(`${year}-${String(month).padStart(2, "0")}`);

  // Panel "Hoy" — solo cuando el mes visible es el actual.
  const resumenHoy = useMemo(() => {
    if (!esMesActual || !data) return null;
    let deben = 0;
    const faltas: string[] = [];
    const retardos: string[] = [];
    const avisos: string[] = [];
    for (const col of colaboradores) {
      const evCol = eventosPorCol.get(col.id) ?? [];
      const esp = horarioEsperado(col, hoy, evCol);
      if (esp.trabaja) deben++;
      for (const ev of evCol) {
        if (ev.fecha !== hoy) continue;
        if (ev.tipo === "FALTA") faltas.push(col.nombre);
        else if (ev.tipo === "RETARDO") retardos.push(col.nombre);
        else if (ev.tipo === "AVISO") avisos.push(col.nombre);
      }
    }
    return { deben, faltas, retardos, avisos };
  }, [esMesActual, data, colaboradores, eventosPorCol, hoy]);

  if (isLoading) {
    return <p className="text-sm text-text-muted">Cargando…</p>;
  }

  if (!data || data.colaboradores.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-surface p-6 text-sm text-text-muted">
        No hay colaboradores cargados todavía. Importa el Excel de horarios con{" "}
        <span className="font-mono text-xs">node scripts/importar-horarios.js</span> desde{" "}
        <span className="font-mono text-xs">apps/web</span>.
      </div>
    );
  }

  const horarioSel = sel
    ? horarioEsperado(sel.col, sel.fecha, eventosPorCol.get(sel.col.id) ?? []).horario
    : "";
  const eventoSel = sel
    ? (eventosPorCol.get(sel.col.id) ?? []).find((e) => e.fecha === sel.fecha) ?? null
    : null;

  return (
    <div className="space-y-6">
      {/* Controles: mes + grupo */}
      <div className="flex flex-col items-center justify-between gap-3 rounded-xl border border-border bg-surface px-3 py-3 sm:flex-row">
        {/* Navegador de mes */}
        <div className="flex items-center gap-1 rounded-lg bg-surface-elevated p-1">
          <button
            onClick={() => cambiarMes(-1)}
            className="rounded-md p-1.5 text-text-muted transition-colors hover:bg-accent/15 hover:text-accent"
            aria-label="Mes anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[150px] select-none text-center text-base font-semibold tracking-wide">
            <span className="text-accent">{MESES[month - 1]}</span>{" "}
            <span className="text-text-muted">{year}</span>
          </span>
          <button
            onClick={() => cambiarMes(1)}
            className="rounded-md p-1.5 text-text-muted transition-colors hover:bg-accent/15 hover:text-accent"
            aria-label="Mes siguiente"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        {/* Segmentado de turnos */}
        <div className="flex gap-1 rounded-lg bg-surface-elevated p-1">
          {GRUPOS.map((g) => (
            <button
              key={g}
              onClick={() => setGrupo(g)}
              className={`rounded-md px-3.5 py-1.5 text-sm font-medium transition-colors ${
                grupo === g
                  ? "bg-accent text-white shadow-sm"
                  : "text-text-muted hover:bg-surface hover:text-text-primary"
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>

      {/* Panel Hoy */}
      {resumenHoy && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <HoyCard label="Deben estar hoy" value={resumenHoy.deben} tone="accent" />
          <HoyCard
            label="Faltas"
            value={resumenHoy.faltas.length}
            tone="critical"
            names={resumenHoy.faltas}
          />
          <HoyCard
            label="Retardos"
            value={resumenHoy.retardos.length}
            tone="warning"
            names={resumenHoy.retardos}
          />
          <HoyCard
            label="Avisaron"
            value={resumenHoy.avisos.length}
            tone="info"
            names={resumenHoy.avisos}
          />
        </div>
      )}

      {/* Cuadrícula del mes */}
      <AsistenciaGrid
        colaboradores={colaboradores}
        dias={daysInMonth(year, month)}
        eventosPorCol={eventosPorCol}
        cobertura={data.cobertura}
        hoy={hoy}
        onCelda={(col, fecha) => setSel({ col, fecha })}
      />

      {/* Resumen por colaborador */}
      <ResumenPanel resumen={data.resumen} grupoFiltro={grupo} year={year} month={month} />

      {sel && (
        <EventoDialog
          colaborador={sel.col}
          fecha={sel.fecha}
          horarioBase={horarioSel}
          eventoExistente={eventoSel}
          onClose={() => setSel(null)}
          onSaved={refresh}
        />
      )}
    </div>
  );
}

function HoyCard({
  label,
  value,
  tone,
  names,
}: {
  label: string;
  value: number;
  tone: "accent" | "critical" | "warning" | "info";
  names?: string[];
}) {
  const t = {
    accent: { text: "text-accent", bar: "bg-accent", wash: "bg-accent/[0.06]" },
    critical: { text: "text-critical", bar: "bg-critical", wash: "bg-critical/[0.06]" },
    warning: { text: "text-warning", bar: "bg-warning", wash: "bg-warning/[0.06]" },
    info: { text: "text-info", bar: "bg-info", wash: "bg-info/[0.06]" },
  }[tone];
  const activo = value > 0;
  return (
    <div
      className={`relative overflow-hidden rounded-xl border border-border px-4 py-3.5 transition-colors ${
        activo ? t.wash : "bg-surface"
      }`}
      title={names && names.length ? names.join(", ") : undefined}
    >
      <span
        className={`absolute inset-y-0 left-0 w-1 ${activo ? t.bar : "bg-border"}`}
        aria-hidden
      />
      <div className="pl-2">
        <div className="text-[11px] font-medium uppercase tracking-wider text-text-muted">
          {label}
        </div>
        <div
          className={`mt-1 text-3xl font-bold tabular-nums ${activo ? t.text : "text-text-primary"}`}
        >
          {value}
        </div>
        {names && names.length > 0 && (
          <div className="mt-1 truncate text-[11px] text-text-muted">{names.join(", ")}</div>
        )}
      </div>
    </div>
  );
}
