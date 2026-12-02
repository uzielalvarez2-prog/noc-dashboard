// Roles y permisos del dashboard NOC.
//
//  IDS        — Ingeniero de Diagnóstico y Solución: ve y descarga todo el
//               dashboard e importa CSV de HPSM. NO ve Configuración.
//  SUPERVISOR — todo lo de IDS + Configuración (alta de usuarios y reglas de alerta).
//  ADMIN      — acceso total. Rol protegido: siempre debe existir al menos uno.
//  CASE       — personal del CASE San Juan: SOLO ve /case-san-juan y agrega
//               notas "Estatus CASE". El proxy lo encierra en esa página.
export type Role = "IDS" | "SUPERVISOR" | "ADMIN" | "CASE";

export const ROLES: Role[] = ["IDS", "SUPERVISOR", "ADMIN", "CASE"];

export const ROLE_LABELS: Record<Role, string> = {
  IDS: "IDS",
  SUPERVISOR: "Supervisor",
  ADMIN: "Administrador",
  CASE: "CASE San Juan",
};

/** Acceso a Configuración (botón, página /settings, gestión de usuarios y alertas). */
export function canAccessSettings(role: string | undefined): boolean {
  return role === "ADMIN" || role === "SUPERVISOR";
}

/** Importar CSV de HPSM manualmente — todos los roles autenticados. */
export function canImportCsv(role: string | undefined): boolean {
  return role === "ADMIN" || role === "SUPERVISOR" || role === "IDS";
}

/**
 * Administración del monitoreo de IP — ADMIN estricto (no Supervisor).
 * Cubre la página /monitoreo-ip (catálogo completo), su enlace en el menú y el
 * BORRADO de IPs. Ver canCaptureMonitoredIp para el permiso más acotado.
 */
export function canAccessMonitoring(role: string | undefined): boolean {
  return role === "ADMIN";
}

/**
 * Capturar/corregir la IP de un incidente y activar o desactivar su monitoreo,
 * desde la columna "IP / Monitoreo" de EDC → Total EDC. Abierto a todos los roles
 * autenticados: cuando un enlace se cae, quien esté de turno debe poder cargar la
 * IP y ponerla a monitorear sin esperar al ADMIN. NO incluye borrar IPs ni ver el
 * catálogo — eso sigue en canAccessMonitoring.
 */
export function canCaptureMonitoredIp(role: string | undefined): boolean {
  return role === "ADMIN" || role === "SUPERVISOR" || role === "IDS";
}

/**
 * Catálogo de contactos de agentes (nombre HPSM → número de WhatsApp), usado para
 * @mencionar al asignado en la alerta de servicio activo. ADMIN estricto: son
 * números personales del equipo.
 */
export function canManageAgentContacts(role: string | undefined): boolean {
  return role === "ADMIN";
}

/**
 * Consulta de estatus + bitácora de IMs directo en HPSM. Hoy solo la usa el
 * envío de estatus de Cliente TOP a WhatsApp (la página /estatus-im se retiró).
 * ADMIN estricto: cada consulta ocupa el login único del scraper.
 */
export function canConsultarEstatusIm(role: string | undefined): boolean {
  return role === "ADMIN";
}

/**
 * Cierre de incidentes en HPSM aplicando templates (página /cerrar-incidentes).
 * ADMIN estricto: cierra incidentes de verdad (irreversible) y ocupa el login
 * único del scraper.
 */
export function canCerrarIncidentes(role: string | undefined): boolean {
  return role === "ADMIN";
}

/**
 * Marcar incidentes como "Crítico" y ver la pestaña privada "&&& Criticos" en
 * Incidentes abiertos. ADMIN estricto: es una vista de seguimiento personal del
 * administrador (lista privada por usuario), separada de los escalados del equipo.
 */
export function canMarcarCriticos(role: string | undefined): boolean {
  return role === "ADMIN";
}

/**
 * Vista /case-san-juan (incidentes SISA del CASE SAN JUAN + bitácora "Estatus CASE").
 * Abierta a ADMIN, al rol CASE y a SUPERVISOR (desde 2026-10-16). Los supervisores
 * además pueden agregar notas (ver canEditarEstatusCase). IDS aún no la ve.
 */
export function canVerCaseSanJuan(role: string | undefined): boolean {
  return role === "ADMIN" || role === "CASE" || role === "SUPERVISOR";
}

/** Agregar notas a la bitácora "Estatus CASE" — todos los roles (CASE y usuarios NOC). */
export function canEditarEstatusCase(role: string | undefined): boolean {
  return role === "ADMIN" || role === "SUPERVISOR" || role === "IDS" || role === "CASE";
}

/** Rol encerrado en /case-san-juan: el proxy le bloquea cualquier otra ruta. */
export function isRolCase(role: string | undefined): boolean {
  return role === "CASE";
}

/**
 * Correos con acceso explícito a Asistencia además de ADMIN. Son supervisores
 * designados a mano (NO todos los SUPERVISOR): el acceso se concede por persona,
 * no por rol, porque es información personal del equipo. En minúsculas.
 */
export const ASISTENCIA_EMAILS_EXTRA: readonly string[] = [
  "plicea@uninet.com.mx", // Pablo Licea
  "rrojas@uninet.com.mx", // Joaquín Rojas
];

/**
 * Control de asistencia del equipo (página /asistencia + su API). ADMIN siempre;
 * además, los correos de ASISTENCIA_EMAILS_EXTRA (supervisores designados). Es
 * información personal del equipo (faltas, permisos, incapacidades), por eso el
 * acceso extra se da por usuario y no abriéndolo al rol SUPERVISOR completo.
 */
export function canAccessAsistencia(
  role: string | undefined,
  email?: string | undefined,
): boolean {
  if (role === "ADMIN") return true;
  if (email && ASISTENCIA_EMAILS_EXTRA.includes(email.toLowerCase())) return true;
  return false;
}

export function isValidRole(role: string): role is Role {
  return (ROLES as string[]).includes(role);
}
