// Guardias en días festivos oficiales (Art. 74 LFT) — solo ADMIN, vista /asistencia.
//
// En México los festivos "de ley" (descanso obligatorio, pago triple si se trabaja)
// son los del Artículo 74 de la Ley Federal del Trabajo. Son los mismos para toda la
// República, incluida la CDMX. Aquí se CALCULAN para el año pedido (no se guardan como
// datos) y el ADMIN solo asigna qué colaborador(es) cubrieron la guardia de cada uno.
//
// Reglas de los "lunes móviles":
//   - Constitución    → 1er lunes de febrero
//   - Benito Juárez   → 3er lunes de marzo
//   - Revolución      → 3er lunes de noviembre
// El resto son fecha fija. El 1-oct (transmisión del Ejecutivo) es cada 6 años
// (2024, 2030, …) y se incluye solo en esos años.

import { toDateKey } from "@/lib/asistencia";

export interface FestivoOficial {
  fecha: string; // YYYY-MM-DD
  nombre: string;
  // "ley" = descanso obligatorio Art. 74 LFT (pago triple si se trabaja).
  // "extra" = costumbre (Semana Santa); el equipo lo cubre pero no es de ley.
  tipo: "ley" | "extra";
}

/** Fecha (clave YYYY-MM-DD) del n-ésimo lunes (1=primero) de un mes. */
function nthLunes(year: number, month1: number, n: number): string {
  // month1 es 1-based. Lunes = getUTCDay() === 1.
  const first = new Date(Date.UTC(year, month1 - 1, 1, 12));
  const offset = (8 - first.getUTCDay()) % 7; // días hasta el 1er lunes
  const day = 1 + offset + (n - 1) * 7;
  return toDateKey(new Date(Date.UTC(year, month1 - 1, day, 12)));
}

/** Fecha fija (clave YYYY-MM-DD). */
function fija(year: number, month1: number, day: number): string {
  return toDateKey(new Date(Date.UTC(year, month1 - 1, day, 12)));
}

/**
 * Domingo de Pascua de un año (algoritmo de Gauss/Computus, calendario gregoriano).
 * Devuelve una fecha al mediodía UTC. Jueves Santo = Pascua − 3, Viernes Santo = −2.
 */
function domingoPascua(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31); // 3=marzo, 4=abril
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, mes - 1, dia, 12));
}

/** Clave YYYY-MM-DD desplazada n días respecto a una fecha base. */
function masDias(base: Date, n: number): string {
  return toDateKey(new Date(base.getTime() + n * 86_400_000));
}

/**
 * Festivos que el equipo cubre con guardia, ordenados por fecha:
 *  - tipo "ley"  → descanso obligatorio del Art. 74 LFT.
 *  - tipo "extra" → Jueves y Viernes Santo (costumbre, no son de ley).
 */
export function festivosOficiales(year: number): FestivoOficial[] {
  const pascua = domingoPascua(year);

  const lista: FestivoOficial[] = [
    { fecha: fija(year, 1, 1), nombre: "Año Nuevo", tipo: "ley" },
    { fecha: nthLunes(year, 2, 1), nombre: "Día de la Constitución", tipo: "ley" },
    { fecha: nthLunes(year, 3, 3), nombre: "Natalicio de Benito Juárez", tipo: "ley" },
    { fecha: masDias(pascua, -3), nombre: "Jueves Santo", tipo: "extra" },
    { fecha: masDias(pascua, -2), nombre: "Viernes Santo", tipo: "extra" },
    { fecha: fija(year, 5, 1), nombre: "Día del Trabajo", tipo: "ley" },
    { fecha: fija(year, 9, 16), nombre: "Independencia de México", tipo: "ley" },
    { fecha: nthLunes(year, 11, 3), nombre: "Revolución Mexicana", tipo: "ley" },
    { fecha: fija(year, 12, 24), nombre: "Nochebuena", tipo: "extra" },
    { fecha: fija(year, 12, 25), nombre: "Navidad", tipo: "ley" },
    { fecha: fija(year, 12, 31), nombre: "Fin de Año", tipo: "extra" },
  ];

  // Transmisión del Poder Ejecutivo Federal: cada 6 años (…, 2024, 2030, 2036, …).
  if (year >= 2024 && (year - 2024) % 6 === 0) {
    lista.push({
      fecha: fija(year, 10, 1),
      nombre: "Transmisión del Poder Ejecutivo",
      tipo: "ley",
    });
  }

  return lista.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

// ── DTOs de la vista ─────────────────────────────────────────────────────────

export interface GuardiaDTO {
  id: string;
  fecha: string; // YYYY-MM-DD del festivo
  colaboradorId: string;
  nota: string;
}

/** Un festivo del año con las guardias (personas) que lo cubren. */
export interface FestivoConGuardias extends FestivoOficial {
  guardias: GuardiaDTO[];
}
