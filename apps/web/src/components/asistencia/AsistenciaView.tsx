"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { ResumenPanel } from "./ResumenPanel";
import { EventoDialog } from "./EventoDialog";
import { HorarioDialog } from "./HorarioDialog";
import { AsistenciaGrid } from "./AsistenciaGrid";
import { GuardiasView } from "./GuardiasView";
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
// "Guardias" no es un grupo de personas: es un modo de vista aparte (festivos de ley).
const VISTAS = [...GRUPOS, "Guardias"];

/** Normaliza para buscar sin acentos ni mayúsculas. */
function norm(s: string): string {
  return s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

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
  const [busqueda, setBusqueda] = useState("");
  const [sel, setSel] = useState<{ col: Colaborador; fecha: string } | null>(null);
  const [editHorario, setEditHorario] = useState<Colaborador | null>(null);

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

  // "Guardias" no es un grupo de personas: es un modo de vista aparte (festivos de ley).
  const esVistaGuardias = grupo === "Guardias";

  // Lista por turno (base para el panel "Hoy" y la cobertura).
  // En Guardias no se filtra por turno: se ofrece todo el padrón para asignar.
  const colaboradoresGrupo = useMemo(
    () =>
      (data?.colaboradores ?? []).filter(
        (c) => esVistaGuardias || grupo === "Todos" || c.grupo === grupo,
      ),
    [data, grupo, esVistaGuardias],
  );

  // Lista visible en la cuadrícula: turno + búsqueda por nombre.
  const colaboradores = useMemo(() => {
    const q = norm(busqueda.trim());
    if (!q) return colaboradoresGrupo;
    return colaboradoresGrupo.filter((c) => norm(c.nombre).includes(q));
  }, [colaboradoresGrupo, busqueda]);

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
    for (const col of colaboradoresGrupo) {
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
  }, [esMesActual, data, colaboradoresGrupo, eventosPorCol, hoy]);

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
      {/* Controles: mes · buscador · grupo */}
      <div className="flex flex-col items-stretch gap-3 rounded-xl border border-border bg-surface px-3 py-3 lg:flex-row lg:items-center">
        {/* Navegador de mes */}
        <div className="flex shrink-0 items-center justify-center gap-1 rounded-lg bg-surface-elevated p-1">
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

        {/* Buscador de colaborador (centrado) — oculto en la vista de Guardias */}
        <div className="flex flex-1 justify-center">
          {!esVistaGuardias && (
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar colaborador…"
                aria-label="Buscar colaborador"
                className="w-full rounded-lg border border-border bg-surface-elevated py-2 pl-9 pr-9 text-sm text-text-primary placeholder:text-text-muted focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/30"
              />
              {busqueda && (
                <button
                  onClick={() => setBusqueda("")}
                  aria-label="Limpiar búsqueda"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-text-muted transition-colors hover:bg-surface hover:text-text-primary"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Segmentado de turnos + Guardias */}
        <div className="flex shrink-0 justify-center gap-1 rounded-lg bg-surface-elevated p-1">
          {VISTAS.map((g) => (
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

      {esVistaGuardias ? (
        /* Vista de guardias en días festivos (anual) */
        <GuardiasView colaboradores={colaboradores} year={year} />
      ) : (
        <>
          {/* Panel Hoy */}
          {resumenHoy && (
            <div className="mx-auto grid w-full max-w-4xl grid-cols-2 gap-3 sm:grid-cols-4">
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
            onColaborador={(col) => setEditHorario(col)}
          />

          {/* Resumen por colaborador */}
          <ResumenPanel
            resumen={data.resumen}
            grupoFiltro={grupo}
            busqueda={busqueda}
            year={year}
            month={month}
          />
        </>
      )}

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

      {editHorario && (
        <HorarioDialog
          colaborador={editHorario}
          onClose={() => setEditHorario(null)}
          onSaved={() => {
            qc.invalidateQueries({ queryKey: ["asistencia", year, month] });
            setEditHorario(null);
          }}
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
      className={`relative overflow-hidden rounded-lg border border-border px-3.5 py-2 transition-colors ${
        activo ? t.wash : "bg-surface"
      }`}
      title={names && names.length ? names.join(", ") : undefined}
    >
      <span
        className={`absolute inset-y-0 left-0 w-1 ${activo ? t.bar : "bg-border"}`}
        aria-hidden
      />
      <div className="flex items-center gap-2 pl-1.5">
        <span
          className={`text-xl font-bold leading-none tabular-nums ${activo ? t.text : "text-text-primary"}`}
        >
          {value}
        </span>
        <span className="truncate text-[10px] font-medium uppercase leading-tight tracking-wider text-text-muted">
          {label}
        </span>
      </div>
      {names && names.length > 0 && (
        <div className="mt-1 truncate pl-1.5 text-[10px] text-text-muted">{names.join(", ")}</div>
      )}
    </div>
  );
}
