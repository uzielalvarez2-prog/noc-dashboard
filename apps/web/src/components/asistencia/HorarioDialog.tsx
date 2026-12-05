"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Colaborador } from "./types";

interface Props {
  colaborador: Colaborador;
  onClose: () => void;
  onSaved: () => void;
}

const GRUPOS = ["Matutino", "Vespertino", "CECOR"];

// Orden de días para mostrar: Lunes primero (como se piensa un horario laboral).
// value = índice real en BD (0=Dom..6=Sab).
const DIAS = [
  { value: 1, label: "Lunes" },
  { value: 2, label: "Martes" },
  { value: 3, label: "Miércoles" },
  { value: 4, label: "Jueves" },
  { value: 5, label: "Viernes" },
  { value: 6, label: "Sábado" },
  { value: 0, label: "Domingo" },
];

interface DiaHora {
  entrada: string; // "07:00" o ""
  salida: string; // "15:00" o ""
}

/** Parte "07:00 - 15:00" en { entrada, salida }; vacío si no parsea. */
function parseHorario(horario: string): DiaHora {
  const m = /^\s*(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s*$/.exec(horario ?? "");
  if (!m) return { entrada: "", salida: "" };
  const pad = (s: string) => {
    const [h, min] = s.split(":");
    return `${h.padStart(2, "0")}:${min}`;
  };
  return { entrada: pad(m[1]), salida: pad(m[2]) };
}

/** Panel para editar el turno y el horario semanal de un colaborador. */
export function HorarioDialog({ colaborador, onClose, onSaved }: Props) {
  const inicial = useMemo(() => {
    const map: Record<number, DiaHora> = {};
    for (const d of DIAS) map[d.value] = { entrada: "", salida: "" };
    for (const h of colaborador.horarios ?? []) {
      map[h.dia] = parseHorario(h.horario);
    }
    return map;
  }, [colaborador]);

  const [grupo, setGrupo] = useState(colaborador.grupo || "Matutino");
  const [horas, setHoras] = useState<Record<number, DiaHora>>(inicial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  function setDia(dia: number, campo: keyof DiaHora, valor: string) {
    setHoras((prev) => ({ ...prev, [dia]: { ...prev[dia], [campo]: valor } }));
  }

  function limpiarDia(dia: number) {
    setHoras((prev) => ({ ...prev, [dia]: { entrada: "", salida: "" } }));
  }

  // Copia el horario del primer día laboral con datos a L-V (o a todos).
  function aplicar(dias: number[]) {
    // Toma como plantilla el primer día del rango que ya tenga entrada.
    const plantilla =
      dias.map((d) => horas[d]).find((h) => h.entrada && h.salida) ??
      Object.values(horas).find((h) => h.entrada && h.salida);
    if (!plantilla) {
      setError("Primero pon una hora de entrada y salida en algún día para poder copiarla.");
      return;
    }
    setError(null);
    setHoras((prev) => {
      const next = { ...prev };
      for (const d of dias) next[d] = { ...plantilla };
      return next;
    });
  }

  async function guardar() {
    setError(null);
    // Validación local: cada día o completo (entrada+salida) o vacío.
    for (const d of DIAS) {
      const h = horas[d.value];
      if ((h.entrada && !h.salida) || (!h.entrada && h.salida)) {
        setError(`${d.label}: falta completar entrada y salida (o déjalo vacío si descansa).`);
        return;
      }
    }
    setSaving(true);
    try {
      const payload = {
        id: colaborador.id,
        grupo,
        horarios: DIAS.map((d) => ({
          dia: d.value,
          entrada: horas[d.value].entrada,
          salida: horas[d.value].salida,
        })),
      };
      const res = await fetch("/api/asistencia/colaboradores", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) {
        setError(body.error ?? "Error al guardar");
        return;
      }
      onSaved();
    } catch {
      setError("Error de conexión");
    } finally {
      setSaving(false);
    }
  }

  const LV = [1, 2, 3, 4, 5];
  const TODOS = [1, 2, 3, 4, 5, 6, 0];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-lg border border-border bg-surface p-5 shadow-none"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-1 text-base font-semibold text-text-primary">{colaborador.nombre}</div>
        <div className="mb-4 text-xs text-text-muted">Editar turno y horario semanal</div>

        {/* Turno */}
        <label className="mb-1 block text-sm font-medium text-text-muted">Turno (grupo)</label>
        <div className="mb-4 flex gap-1 rounded-lg bg-surface-elevated p-1">
          {GRUPOS.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGrupo(g)}
              className={`flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                grupo === g
                  ? "bg-accent text-white shadow-sm"
                  : "text-text-muted hover:bg-surface hover:text-text-primary"
              }`}
            >
              {g}
            </button>
          ))}
        </div>

        {/* Atajos */}
        <div className="mb-2 flex items-center justify-between">
          <label className="text-sm font-medium text-text-muted">Horario por día</label>
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => aplicar(LV)}
              className="rounded-md border border-border px-2 py-1 text-xs text-text-muted hover:border-accent hover:text-accent"
            >
              Aplicar a L–V
            </button>
            <button
              type="button"
              onClick={() => aplicar(TODOS)}
              className="rounded-md border border-border px-2 py-1 text-xs text-text-muted hover:border-accent hover:text-accent"
            >
              A todos
            </button>
          </div>
        </div>
        <p className="mb-3 text-xs text-text-muted">
          Deja un día vacío para marcar <span className="font-medium">descanso</span>.
        </p>

        {/* Tabla de días */}
        <div className="mb-4 space-y-1.5">
          {DIAS.map((d) => {
            const h = horas[d.value];
            const descansa = !h.entrada && !h.salida;
            return (
              <div key={d.value} className="flex items-center gap-2">
                <span className="w-20 shrink-0 text-sm text-text-primary">{d.label}</span>
                <input
                  type="time"
                  value={h.entrada}
                  onChange={(e) => setDia(d.value, "entrada", e.target.value)}
                  className="w-28 rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-text-primary"
                  aria-label={`Entrada ${d.label}`}
                />
                <span className="text-text-muted">→</span>
                <input
                  type="time"
                  value={h.salida}
                  onChange={(e) => setDia(d.value, "salida", e.target.value)}
                  className="w-28 rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-text-primary"
                  aria-label={`Salida ${d.label}`}
                />
                {descansa ? (
                  <span className="text-xs italic text-text-muted">descanso</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => limpiarDia(d.value)}
                    className="text-xs text-text-muted hover:text-critical"
                  >
                    limpiar
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {error && (
          <p className="mb-3 rounded-md border border-critical/40 bg-critical-dim px-3 py-2 text-xs text-critical">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="outline" size="sm" disabled={saving} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            size="sm"
            disabled={saving}
            onClick={guardar}
            className="bg-accent text-white hover:bg-accent/90"
          >
            Guardar horario
          </Button>
        </div>
      </div>
    </div>
  );
}
