"use client";

import {
  DIAS_SEMANA,
  TIPO_ABBR,
  TIPO_CLASE,
  TIPO_LABEL,
  horarioEsperado,
  weekdayOfKey,
  type Colaborador,
  type Evento,
  type TipoEvento,
} from "./types";

// Tipos con color propio que vale la pena explicar en la leyenda.
const LEYENDA: TipoEvento[] = [
  "FALTA",
  "RETARDO",
  "PERMISO",
  "VACACIONES",
  "INCAPACIDAD",
  "AVISO",
  "CAPACITACION",
];

interface Props {
  colaboradores: Colaborador[];
  dias: string[]; // claves YYYY-MM-DD del mes
  eventosPorCol: Map<string, Evento[]>;
  cobertura: Record<string, number>;
  hoy: string;
  onCelda: (col: Colaborador, fecha: string) => void;
  onColaborador: (col: Colaborador) => void; // clic en el nombre → editar horario
}

/**
 * Cuadrícula personas × días. Cada celda muestra:
 *  - evento (color + letra) si hay,
 *  - "·" tenue si trabaja sin novedad,
 *  - vacío si descansa.
 * Click en cualquier celda abre el diálogo para registrar/editar.
 */
export function AsistenciaGrid({
  colaboradores,
  dias,
  eventosPorCol,
  cobertura,
  hoy,
  onCelda,
  onColaborador,
}: Props) {
  const diaNum = (key: string) => Number(key.slice(8, 10));

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-surface">
      {/* Cabecera del calendario + leyenda de colores */}
      <div className="flex flex-col gap-2.5 border-b border-border px-4 py-3 lg:flex-row lg:items-center">
        <h2 className="shrink-0 text-base font-semibold text-text-primary">Calendario del mes</h2>
        <div className="flex flex-1 flex-wrap items-center justify-center gap-x-4 gap-y-2">
          {LEYENDA.map((t) => (
            <span key={t} className="flex items-center gap-1.5 text-sm text-text-muted">
              <span
                className={`flex h-5 w-5 items-center justify-center rounded text-xs font-bold ${TIPO_CLASE[t]}`}
              >
                {TIPO_ABBR[t]}
              </span>
              {TIPO_LABEL[t]}
            </span>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="mx-auto border-collapse text-xs">
          <thead>
            <tr className="bg-surface-elevated">
              <th className="sticky left-0 z-10 min-w-[190px] bg-surface-elevated px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                Colaborador
              </th>
              {dias.map((key) => {
                const wd = weekdayOfKey(key);
                const finde = wd === 0 || wd === 6;
                const esHoy = key === hoy;
                return (
                  <th
                    key={key}
                    className={`w-8 px-0 py-1.5 text-center ${
                      esHoy
                        ? "bg-accent/15 text-accent"
                        : finde
                          ? "bg-accent/[0.05] text-text-disabled"
                          : "text-text-muted"
                    }`}
                  >
                    <div className="text-[10px] uppercase leading-tight">{DIAS_SEMANA[wd]}</div>
                    <div
                      className={`text-xs leading-tight ${esHoy ? "font-bold" : "font-semibold"}`}
                    >
                      {diaNum(key)}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {colaboradores.map((col) => {
              const evCol = eventosPorCol.get(col.id) ?? [];
              const evPorFecha = new Map(evCol.filter((e) => e.fecha).map((e) => [e.fecha, e]));
              return (
                <tr
                  key={col.id}
                  className="border-t border-border/60 odd:bg-surface even:bg-surface-elevated"
                >
                  <td className="sticky left-0 z-10 min-w-[190px] max-w-[190px] bg-inherit px-4 py-1.5">
                    <button
                      onClick={() => onColaborador(col)}
                      className="block w-full truncate text-left font-medium text-text-primary transition-colors hover:text-accent"
                      title={`${col.nombre} · ${col.grupo} · clic para editar horario`}
                    >
                      {col.nombre}
                    </button>
                  </td>
                  {dias.map((key) => {
                    const ev = evPorFecha.get(key);
                    const esp = horarioEsperado(col, key, evCol);
                    const esHoy = key === hoy;
                    const wd = weekdayOfKey(key);
                    const finde = wd === 0 || wd === 6;
                    let content = "";
                    let clase = "";
                    let title = `${col.nombre} · ${key}`;
                    if (ev) {
                      content = TIPO_ABBR[ev.tipo];
                      clase = TIPO_CLASE[ev.tipo];
                      title = `${col.nombre} · ${key} · ${TIPO_LABEL[ev.tipo]}${
                        ev.nota ? ` — ${ev.nota}` : ""
                      }`;
                    } else if (esp.trabaja) {
                      content = "·";
                      clase = "text-text-disabled";
                      title += ` · ${esp.horario}`;
                    } else {
                      title += " · descanso";
                    }
                    return (
                      <td
                        key={key}
                        className={`p-1 text-center ${
                          esHoy ? "bg-accent/5" : finde ? "bg-accent/[0.03]" : ""
                        }`}
                      >
                        <button
                          onClick={() => onCelda(col, key)}
                          className={`flex h-7 w-7 items-center justify-center rounded-md text-[11px] font-semibold transition-all hover:ring-2 hover:ring-accent/60 ${clase} ${
                            esHoy && !ev ? "bg-accent/10" : ""
                          }`}
                          title={title}
                        >
                          {content}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
            {colaboradores.length === 0 && (
              <tr className="border-t border-border/60">
                <td
                  colSpan={dias.length + 1}
                  className="px-4 py-8 text-center text-sm text-text-muted"
                >
                  Ningún colaborador coincide con la búsqueda.
                </td>
              </tr>
            )}
            {/* Fila de cobertura: cuánta gente debe estar en turno cada día */}
            <tr className="border-t-2 border-border bg-surface-elevated">
              <td className="sticky left-0 z-10 bg-surface-elevated px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                En turno
              </td>
              {dias.map((key) => (
                <td
                  key={key}
                  className="px-0 py-2 text-center font-semibold tabular-nums text-text-primary"
                >
                  {cobertura[key] ?? 0}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
