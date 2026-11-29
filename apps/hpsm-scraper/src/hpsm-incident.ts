import type { Frame, Page } from "playwright";
import { logger } from "./logger.js";
import { PERF_ON } from "./perf.js";

/** Loguea "[perf] <etiqueta>: <ms>" solo si CERRAR_PERF=1. No lanza. */
function perfSub(etiqueta: string, desde: number): void {
  if (PERF_ON) logger.info(`[perf]   ${etiqueta}=${((Date.now() - desde) / 1000).toFixed(1)}s`);
}

/**
 * Consulta de un incidente individual en HPSM por su número (IM). Se usan los
 * deep links del cliente web (`ctx=docEngine`), que abren el registro sin
 * navegar menús. Estructura confirmada a mano (exploración 2026-09-23):
 *
 *  1. file=probsummary&query=number="IM…" → frame detail.do con el form del
 *     incidente. Estatus en input[name="instance/problem.status"] (abiertos) o
 *     en el input sin name de la etiqueta "Status:" (cerrados, solo lectura).
 *     Si el IM no existe, HPSM cae al form de búsqueda con
 *     input[name="instance/number"] vacío.
 *  2. file=activity&query=number="IM…" → frame list.do con la bitácora como
 *     grid ExtJS, ordenada de la más reciente a la más vieja. Cada celda trae
 *     una clase column_<campo>: datestamp, operator, type, description_1_.
 *     OJO: description_1_ es la PRIMERA línea de la descripción (en HPSM es un
 *     arreglo); notas multilínea salen recortadas a su primer renglón.
 */

export interface ImActividad {
  fecha: string; // tal cual HPSM, "YY/MM/DD HH:mm:ss"
  operador: string;
  tipo: string;
  descripcion: string;
}

export interface ImEstatusResult {
  im: string;
  found: boolean;
  status?: string;
  cerrado?: boolean;
  actividades?: ImActividad[];
  error?: string;
}

export const MAX_ACTIVIDADES = 3;

/** Formato aceptado de IM — el valor se inyecta en una query de HPSM. */
export const IM_REGEX = /^IM[A-Z0-9]{4,20}$/;

const LIST_TIMEOUT_MS = 30_000;

/** Sondea los frames hasta que alguno cumpla `test`, o se acabe el tiempo. */
async function waitForFrame(
  page: Page,
  test: (f: Frame) => Promise<boolean>,
  timeoutMs: number,
): Promise<Frame | undefined> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    for (const f of page.frames()) {
      if (await test(f).catch(() => false)) return f;
    }
    await page.waitForTimeout(1_000);
  }
  return undefined;
}

const BUSCADOR_NAV_TIMEOUT_MS = 20_000;
const BUSCADOR_FORM_TIMEOUT_MS = 60_000;

/**
 * Frame del form de búsqueda (QBE) si está abierto: el que tiene instance/number
 * visible, editable y VACÍO.
 *
 * CLAVE: se distingue del detalle de un IM por el VALOR del campo, no por la URL.
 * El detalle también tiene instance/number (a veces editable), pero LLENO con un
 * folio IM...; el QBE de búsqueda está VACÍO. Antes se filtraba por URL
 * (detail.do), pero HPSM a veces reusa el mismo frame (misma URL) para el QBE y
 * para el detalle, así que filtrar por URL podía esconder el buscador real y dar
 * "No se abrió el form de búsqueda". Exigir el campo vacío evita confundir un
 * detalle residual con el buscador (que era lo que arrastraba el IM viejo al
 * siguiente) sin ocultar nunca el QBE legítimo.
 */
/**
 * Timeout corto para los sondeos que barren TODOS los frames buscando
 * instance/number. CLAVE de rendimiento: por defecto Playwright auto-espera el
 * defaultTimeout (30 s) en un frame que NO tiene el input, así que cada frame
 * ajeno costaba 30 s y el barrido de 3-6 frames consumía 90-180 s (medido con
 * CERRAR_PERF=1, 2026-11-26). Con un timeout explícito corto, un frame sin el
 * campo se descarta en ~0.4 s en vez de 30 s. El `.catch(() => …)` de cada
 * llamada absorbe el TimeoutError, así que no cambia la lógica, solo la deja de
 * esperar de más.
 */
const SONDEO_FRAME_TIMEOUT_MS = 400;

/**
 * Lee el valor de instance/number de un frame SIN pagar el peaje del
 * defaultTimeout. Si el frame no tiene el campo (la gran mayoría), `count()`
 * con timeout corto devuelve 0 rápido y ni siquiera se intenta inputValue().
 * Devuelve "" cuando no hay campo o no tiene valor aún.
 */
async function leerInstanceNumber(f: Frame): Promise<string> {
  const loc = f.locator('input[name="instance/number"]').first();
  // count() es instantáneo (no auto-espera): descarta el frame sin el campo sin
  // costo. Solo si existe se intenta inputValue() con timeout corto.
  if ((await loc.count().catch(() => 0)) === 0) return "";
  return (await loc.inputValue({ timeout: SONDEO_FRAME_TIMEOUT_MS }).catch(() => "")).trim();
}

async function frameBuscadorAbierto(page: Page): Promise<Frame | undefined> {
  for (const f of page.frames()) {
    const loc = f.locator('input[name="instance/number"]').first();
    if ((await loc.count().catch(() => 0)) === 0) {
      continue; // sin el campo: no es ni buscador ni detalle, siguiente frame (barato, instantáneo)
    }
    if (
      (await loc.isVisible({ timeout: SONDEO_FRAME_TIMEOUT_MS }).catch(() => false)) &&
      (await loc.isEditable({ timeout: SONDEO_FRAME_TIMEOUT_MS }).catch(() => false)) &&
      ((await loc.inputValue({ timeout: SONDEO_FRAME_TIMEOUT_MS }).catch(() => "")).trim() === "") // VACÍO = buscador, no detalle
    ) {
      return f;
    }
  }
  return undefined;
}

/**
 * Espera a que TODOS los overlays de carga de HPSM (.ext-el-mask) estén ocultos.
 * HPSM muestra varios de estos masks mientras carga; si están visibles,
 * interceptan los clicks ("ext-genNNNN intercepts pointer events"). Tras cerrar
 * varios IMs seguidos HPSM se pone lento y estos masks aparecen justo antes de
 * un click, así que hay que re-esperarlos antes de CADA click crítico.
 */
async function esperarSinOverlay(page: Page, timeoutMs = 25_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const visibles = await page
      .locator(".ext-el-mask:visible")
      .count()
      .catch(() => 0);
    if (visibles === 0) return;
    await page.waitForTimeout(400);
  }
  // No lanzar: se deja seguir y el click robusto reintentará si aún estorba.
}

/**
 * Quita de enmedio los overlays de carga de HPSM (.ext-el-mask) que quedan
 * "pegados" tras muchos cierres seguidos. HPSM a veces deja un mask que NO
 * cuenta como `:visible` para Playwright (dimensiones/opacidad raras) pero que
 * SÍ intercepta el puntero ("ext-genNNNN intercepts pointer events"), por lo
 * que esperarSinOverlay lo cree ausente y el click falla igual. Esto los oculta
 * por JS en TODOS los frames. No rompe nada: el mask reaparece solo si HPSM
 * vuelve a cargar algo.
 */
async function matarOverlays(page: Page): Promise<void> {
  for (const f of page.frames()) {
    await f
      .evaluate(() => {
        for (const el of Array.from(document.querySelectorAll(".ext-el-mask"))) {
          (el as HTMLElement).style.display = "none";
        }
      })
      .catch(() => {});
  }
}

/** Click que tolera el overlay de HPSM: espera sin mask y reintenta si lo intercepta. */
async function clickRobusto(page: Page, locator: ReturnType<Page["locator"]>, intentos = 3): Promise<void> {
  let ultimo: unknown;
  for (let i = 0; i < intentos; i++) {
    await esperarSinOverlay(page);
    try {
      await locator.click({ timeout: 8_000 });
      return;
    } catch (e) {
      ultimo = e;
      // Overlay pegado: ocultarlo por JS y reintentar un click normal.
      await matarOverlays(page);
      await page.waitForTimeout(400);
    }
  }
  // Último recurso: click por evaluate(), que dispara el evento directo en el
  // elemento e IGNORA cualquier overlay que intercepte el puntero. Es como se
  // clickean los demás botones de este módulo. Resuelve el "intercepts pointer
  // events" que atascaba tandas largas (visto 2026-11-26 tras ~30 cierres).
  try {
    await matarOverlays(page);
    await locator.evaluate((el) => (el as HTMLElement).click());
    return;
  } catch (e2) {
    ultimo = e2;
  }
  throw ultimo instanceof Error ? ultimo : new Error("clickRobusto falló");
}

/** Navega el menú Incident Management → Search Incidents hasta dejar el QBE listo. */
async function abrirBuscadorDesdeMenu(page: Page): Promise<Frame> {
  await esperarSinOverlay(page);

  // Clickear "Incident Management" es un TOGGLE: si el submenú ya estaba
  // expandido (p.ej. tras abrir un IM previo), un click lo COLAPSA y oculta
  // "Search Incidents". Se reintenta hasta que "Search Incidents" quede visible.
  const incMgmt = page.locator("text=Incident Management").first();
  await incMgmt.waitFor({ state: "visible", timeout: 15_000 });
  const searchInc = page.locator("text=Search Incidents").first();

  let visible = await searchInc.isVisible().catch(() => false);
  for (let i = 0; i < 4 && !visible; i++) {
    await clickRobusto(page, incMgmt).catch(() => {});
    visible = await searchInc
      .waitFor({ state: "visible", timeout: 6_000 })
      .then(() => true)
      .catch(() => false);
  }
  if (!visible) throw new Error('No se pudo dejar visible "Search Incidents" en el menú');

  const nuevoFrame = page.waitForEvent("frameattached", { timeout: BUSCADOR_NAV_TIMEOUT_MS }).catch(() => null);
  await clickRobusto(page, searchInc);
  await nuevoFrame;

  // Sondear hasta que el campo instance/number del QBE esté visible y editable.
  // Tras cerrar un IM el DOM tarda en estabilizarse, así que se da margen amplio.
  const deadline = Date.now() + BUSCADOR_FORM_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const qbe = await frameBuscadorAbierto(page);
    if (qbe) return qbe;
    await page.waitForTimeout(1_000);
  }
  // Diagnóstico al fallar: inventariar los campos instance/number que SÍ hay, con
  // su estado (visible/editable/valor), para saber por qué no se reconoció el QBE
  // sin tener que reproducir a ciegas (cada reproducción gasta una sesión HPSM).
  const diag: string[] = [];
  for (const f of page.frames()) {
    const loc = f.locator('input[name="instance/number"]').first();
    if ((await loc.count().catch(() => 0)) === 0) continue;
    const vis = await loc.isVisible({ timeout: SONDEO_FRAME_TIMEOUT_MS }).catch(() => false);
    const edit = await loc.isEditable({ timeout: SONDEO_FRAME_TIMEOUT_MS }).catch(() => false);
    const val = (await loc.inputValue({ timeout: SONDEO_FRAME_TIMEOUT_MS }).catch(() => "?")).trim();
    diag.push(`url=${f.url().slice(0, 60)} vis=${vis} edit=${edit} val="${val}"`);
  }
  logger.warn(`QBE no reconocido. Campos instance/number vistos: ${diag.length ? diag.join(" || ") : "NINGUNO"}`);
  throw new Error("No se abrió el form de búsqueda (instance/number)");
}

/**
 * Abre UN incidente por su folio vía el BUSCADOR (Incident Management → Search
 * Incidents → teclear número → Search), que reemplazó a los deep links
 * `ctx=docEngine` desde que HPSM endureció querysecurity (2026-11-11: "Invalid
 * query hash in URL"). Cae directo en `detail.do` (match único) — verificado con
 * el reconocimiento de explorar-buscador.ts.
 *
 * OPTIMIZACIÓN: reusa el buscador si ya está abierto (solo limpia el campo y
 * teclea el siguiente folio); si el estado se perdió, re-navega el menú solo.
 *
 * Devuelve el frame `detail.do`. Lanza si no logra abrir el incidente; el valor
 * de `instance/number` del detalle lo valida el llamador (vacío = no existe).
 */
export async function abrirIncidentePorBuscador(page: Page, im: string): Promise<Frame> {
  // Se intenta 2 veces: el 1er intento puede reusar el buscador que quedó de un
  // IM previo; si falla (típico tras cerrar un IM: el DOM queda en un estado
  // intermedio que confunde la detección del QBE), el 2º limpia pestañas y
  // navega el menú DESDE CERO. Así el cierre masivo deja de fallar en IMs
  // alternados.
  let ultimoError = "";
  for (let intento = 1; intento <= 2; intento++) {
    const forzarMenu = intento > 1;
    try {
      return await abrirUnaVez(page, im, forzarMenu);
    } catch (e) {
      ultimoError = (e as Error).message;
      logger.warn(`abrir ${im}: intento ${intento} falló (${ultimoError}); ${intento < 2 ? "reintentando con menú limpio" : "sin más reintentos"}`);
      // Limpiar el estado antes de reintentar: cerrar pestañas de aplicación.
      await cerrarPestanas(page).catch(() => {});
      // RECUPERACIÓN SIN REABRIR SESIÓN: si tras cerrar pestañas AÚN queda un
      // detalle residual pegado (el atasco de las tandas largas, >22 cierres),
      // cerrarPestanas no lo soltó y el 2º intento volvería a fallar igual. Un
      // goto al home (index.do, cookies vivas → sin login) bota ese residual de
      // un tiro y deja el menú accesible. Solo en el reintento final y solo si
      // de verdad quedó el campo con un folio viejo, para no navegar de más.
      if (intento < 2) {
        const residual = await frameBuscadorAbierto(page); // undefined si quedó un detalle lleno
        if (!residual) await volverAlHome(page);
      }
      await page.waitForTimeout(1_500);
    }
  }
  throw new Error(`No se pudo abrir ${im} por el buscador tras 2 intentos: ${ultimoError}`);
}

/** Un intento de apertura. `forzarMenu` ignora el buscador reusable y navega el menú. */
async function abrirUnaVez(page: Page, im: string, forzarMenu: boolean): Promise<Frame> {
  // 1. Conseguir el QBE: reusar el abierto (salvo que se fuerce el menú).
  const t0 = Date.now();
  let qbe = forzarMenu ? undefined : await frameBuscadorAbierto(page);
  const reusado = !!qbe;
  if (!qbe) qbe = await abrirBuscadorDesdeMenu(page);
  perfSub(reusado ? "qbe-reusado" : "qbe-por-menu", t0);

  // 2. Teclear el folio (limpiar primero, por si quedó texto del IM anterior).
  const campo = qbe.locator('input[name="instance/number"]').first();
  await campo.fill("", { force: true, timeout: 5_000 }).catch(() => {});
  await campo.fill(im, { force: true, timeout: 5_000 });

  // 3. Disparar Search (botón exacto, en el frame del QBE o en el chrome index.do).
  const tSearch = Date.now();
  let clickeado = false;
  const frames = [qbe, ...page.frames().filter((f) => f !== qbe)];
  for (const f of frames) {
    const btn = f.locator(':text-is("Search")').first();
    if ((await btn.count().catch(() => 0)) > 0) {
      await btn.evaluate((el) => (el as HTMLElement).click());
      clickeado = true;
      break;
    }
  }
  if (!clickeado) throw new Error('No se encontró el botón "Search" del buscador');

  // 4. Esperar el detalle con el folio PEDIDO. CLAVE: se exige que algún frame
  //    tenga instance/number con el VALOR == el IM solicitado. No se filtra por
  //    URL (detail.do): HPSM a veces reusa el frame y la URL no es confiable; el
  //    match por folio exacto YA garantiza que es el detalle de este IM. Esto
  //    evita devolver un detalle residual de un IM previo que falló (lo que antes
  //    arrastraba "IMVIEJO en lugar de IMNUEVO"). El detalle carga diferido, así
  //    que se sondea el valor con margen amplio.
  const imUpper = im.toUpperCase();
  const deadline = Date.now() + BUSCADOR_FORM_TIMEOUT_MS;
  let detail: Frame | undefined;
  let vueltas = 0;
  // Diagnóstico de perf: registra qué valores de instance/number se ven en cada
  // vuelta, para entender por qué el detalle tarda en reconocerse (¿lista de
  // resultados? ¿campo vacío que tarda en poblarse?). Solo con CERRAR_PERF=1.
  let ultimoDiag = "";
  while (Date.now() < deadline) {
    vueltas++;
    const vistos: string[] = [];
    for (const f of page.frames()) {
      const numero = await leerInstanceNumber(f);
      if (PERF_ON && numero) vistos.push(numero);
      if (numero && numero.toUpperCase() === imUpper) {
        detail = f;
        break;
      }
    }
    if (detail) break;
    if (PERF_ON) ultimoDiag = vistos.length ? vistos.join(",") : "(ningún instance/number con valor)";
    await page.waitForTimeout(1_000);
  }
  if (PERF_ON) {
    perfSub(`search-a-detalle[vueltas=${vueltas}${detail ? "" : " AGOTADO último visto: " + ultimoDiag}]`, tSearch);
  }
  if (!detail) {
    throw new Error(`El buscador no abrió el detalle de ${im} (ningún frame con ese folio)`);
  }
  return detail;
}

/** Lee número + status del detalle YA abierto (no navega). */
async function leerEstatus(
  page: Page,
  detail: Frame,
  im: string,
): Promise<{ found: boolean; status: string }> {
  await assertSinTopeDePestanas(page);
  // El detalle carga diferido: el frame existe pero los valores (number, status)
  // tardan en poblarse, sobre todo en un servidor lento (Railway). Leer de
  // inmediato daba un falso "no encontrado" / status vacío. Se espera a que
  // instance/number se pueble (hasta 12 s).
  let numero = "";
  const numDeadline = Date.now() + 12_000;
  while (Date.now() < numDeadline) {
    numero = (
      await detail
        .locator('input[name="instance/number"]')
        .first()
        .inputValue({ timeout: SONDEO_FRAME_TIMEOUT_MS })
        .catch(() => "")
    ).trim();
    if (numero) break;
    await page.waitForTimeout(1_000);
  }
  // Vacío = HPSM cayó al form de búsqueda: el IM no existe. Otro número = HPSM
  // mostró un registro que no es el pedido: error, NO "no encontrado".
  if (!numero) return { found: false, status: "" };
  if (numero.toUpperCase() !== im) throw new Error(`HPSM mostró ${numero} en lugar de ${im}`);

  // Status: igual que number, se pueble diferido. Se sondea hasta 10 s. En un IM
  // abierto vive en instance/problem.status (puede ser el input o un hidden
  // X25Hidden con el valor); en uno cerrado el campo es de solo lectura y se
  // localiza por su <label> "Status:" (excluye "KPI Status").
  // Sin funciones con nombre dentro de evaluate: tsx inyecta __name, que no
  // existe en el navegador.
  let status = "";
  const stDeadline = Date.now() + 10_000;
  while (Date.now() < stDeadline) {
    status = await detail.evaluate(() => {
      // 1) Por name instance/problem.status (input visible o hidden), cualquiera con valor.
      for (const el of Array.from(
        document.querySelectorAll<HTMLInputElement>('[name="instance/problem.status"]'),
      )) {
        if (typeof el.value === "string" && el.value.trim()) return el.value.trim();
        const t = (el.textContent ?? "").trim();
        if (t) return t;
      }
      // 2) Por label "Status:" → control al que apunta.
      for (const lbl of Array.from(document.querySelectorAll("label"))) {
        if (!/^Status\b/i.test((lbl.textContent ?? "").trim())) continue;
        const id = lbl.getAttribute("for");
        const el = id ? (document.getElementById(id) as HTMLInputElement | null) : null;
        if (el && typeof el.value === "string" && el.value.trim()) return el.value.trim();
      }
      return "";
    });
    if (status) break;
    await page.waitForTimeout(1_000);
  }
  return { found: true, status };
}

/**
 * Lee la bitácora ("Past Activities") del incidente. Desde que murió el deep
 * link `file=activity`, la bitácora se lee del GRID embebido en el propio
 * detalle (detail.do), que es una "Detail Table" de HPSM: cada fila K trae spans
 *   references/model[@id='number.vj']/instance[K]/{datestamp,type,operator,description}
 * ordenadas de la más reciente (K=1) a la más vieja. Se ancla al modelo
 * `number.vj` para NO mezclar con las tablas de Tasks (parent.inc.*.vj).
 * Confirmado con el reconocimiento de explorar-bitacora.ts + volcado HTML
 * (2026-11-11). Lee del detalle YA abierto (no navega).
 */
async function leerActividades(detail: Frame): Promise<ImActividad[]> {
  // Esperar a que el grid de actividades poble (al menos la fecha de la 1ª fila).
  const refBase = `references/model[@id='number.vj']/instance`;
  await detail
    .locator(`[name="${refBase}[1]/datestamp"]`)
    .first()
    .waitFor({ state: "attached", timeout: LIST_TIMEOUT_MS })
    .catch(() => {}); // sin bitácora o no cargó → se devuelve []

  // OJO: dentro de evaluate NO se pueden declarar funciones con nombre (tsx las
  // instrumenta con __name, que no existe en el navegador → ReferenceError). Se
  // usa SOLO código inline, sin funciones nombradas ni arrow asignadas a const.
  // La descripción cuelga de un sufijo distinto: en HPSM es un arreglo, y la
  // PRIMERA línea vive en `description/description[1]` (no en `description` a
  // secas). Las notas multilínea salen recortadas a su primer renglón.
  const filas = await detail.evaluate(
    ({ max, refBase, campos }) => {
      const out: string[][] = [];
      for (let k = 1; k <= max; k++) {
        const fila = campos.map((sufijo) => {
          const el = document.querySelector(`[name="${refBase}[${k}]/${sufijo}"]`);
          return (el?.textContent ?? "").replace(/\s+/g, " ").trim();
        });
        if (!fila[0]) break; // sin fecha = no hay más filas
        out.push(fila);
      }
      return out;
    },
    {
      max: MAX_ACTIVIDADES,
      refBase,
      campos: ["datestamp", "operator", "type", "description/description[1]"],
    },
  );

  return filas.map(([fecha = "", operador = "", tipo = "", descripcion = ""]) => ({
    fecha,
    operador,
    tipo,
    descripcion,
  }));
}

/**
 * Cada deep link abre una pestaña NUEVA del lado del servidor de HPSM, que
 * sobrevive al page.goto. HPSM tiene tope ("Maximum number of application tabs
 * exceeded"): con 2 pestañas por IM, sin cerrarlas, la consulta se rompía en
 * el 5º IM. Se cierran con su × (solo las closable; To Do Queue no lo es).
 */
async function cerrarPestanas(page: Page): Promise<void> {
  // Ver nota de rendimiento en la gemela de cerrar-incidente.ts: la versión
  // anterior (6 iteraciones × 5 s) se comía ~60 s cuando una pestaña no cerraba
  // al primer click. Ahora: tope global de 8 s, espera por pestaña de 1.5 s a
  // que el conteo BAJE, y abandono tras 2 pasadas sin progreso.
  const main = page.mainFrame();
  const closes = main.locator("li.x-tab-strip-closable a.x-tab-strip-close");
  const topeGlobal = Date.now() + 8_000;
  let sinProgreso = 0;
  while (Date.now() < topeGlobal) {
    const n = await closes.count().catch(() => 0);
    if (n === 0) return;
    await closes.last().evaluate((el) => (el as HTMLElement).click()).catch(() => {});
    const espera = Date.now() + 1_500;
    let bajo = false;
    while (Date.now() < espera) {
      if ((await closes.count().catch(() => n)) < n) {
        bajo = true;
        break;
      }
      await page.waitForTimeout(200);
    }
    if (bajo) {
      sinProgreso = 0;
    } else if (++sinProgreso >= 2) {
      break;
    }
  }
  const quedan = await closes.count().catch(() => 0);
  if (quedan > 0) logger.warn(`Quedaron ${quedan} pestañas de HPSM sin cerrar`);
}

/**
 * URL del shell de HPSM (index.do). Se lee de process.env con el mismo default
 * que config.ts, SIN importar config: config.ts hace requireEnv(HPSM_USER/
 * PASSWORD) a nivel de módulo, y acoplar eso aquí obligaría a todo script que
 * importe hpsm-incident a tener esas envs. Esta recuperación debe ser autónoma.
 */
const HPSM_HOME_URL = process.env.HPSM_URL ?? "https://sm.cnoc.telmexit.com/sm/index.do?lang=en";

/**
 * Recuperación "volver al home" SIN reabrir sesión. Tras ~22 cierres seguidos
 * HPSM se degrada y deja una pestaña/detalle residual pegado que `cerrarPestanas`
 * ya no logra cerrar (visto 2026-11-28: a partir del IM #23 el buscador reportaba
 * siempre el folio del último cerrado —"val=IMVIEJO"— y "Quedaron 1 pestañas sin
 * cerrar", y los 7 IMs restantes murieron todos igual). Un `goto(index.do)` reusa
 * las COOKIES ya cargadas en el contexto → recarga el shell limpio sin login ni
 * nueva sesión (idéntico a pulsar "Home" en el portal; invisible para el servidor
 * y para Seguridad). Descarta de un tiro el detalle residual que ni matarOverlays
 * ni el cierre click-a-click podían soltar, dejando el menú accesible otra vez.
 *
 * Es reactiva: solo se llama cuando el buscador NO abrió (atasco real), así que
 * una tanda que va fina nunca la dispara y no añade lentitud al caso normal.
 * No lanza: si el goto falla, se deja seguir y el reintento normal decide.
 */
async function volverAlHome(page: Page): Promise<void> {
  try {
    logger.info("recuperación: volviendo al home de HPSM (index.do) sin reabrir sesión");
    await page.goto(HPSM_HOME_URL, { waitUntil: "domcontentloaded", timeout: 20_000 });
    // Dar margen a que el menú del shell se estabilice antes de re-navegarlo.
    await page.waitForTimeout(2_000);
  } catch (e) {
    logger.warn(`recuperación: goto al home falló (${(e as Error).message}); se reintenta igual`);
  }
}

async function assertSinTopeDePestanas(page: Page): Promise<void> {
  for (const f of page.frames()) {
    const tope = await f
      .locator("text=Maximum number of application tabs")
      .count()
      .catch(() => 0);
    if (tope > 0) throw new Error("HPSM: tope de pestañas abiertas alcanzado");
  }
}

/** Consulta un IM. No lanza: los errores quedan en `error` del resultado. */
export async function consultarIncidente(page: Page, im: string): Promise<ImEstatusResult> {
  try {
    // Abrir el IM UNA sola vez (los deep links ctx=docEngine ya no sirven) y leer
    // status + bitácora del mismo detalle, sin re-navegar el menú por cada uno.
    const detail = await abrirIncidentePorBuscador(page, im);
    const { found, status } = await leerEstatus(page, detail, im);
    if (!found) {
      logger.info(`IM ${im}: no encontrado`);
      return { im, found: false };
    }

    const cerrado = status.toUpperCase() === "CLOSED";
    const actividades = cerrado ? [] : await leerActividades(detail);
    logger.info(`IM ${im}: ${status} (${actividades.length} actividades)`);
    return { im, found: true, status, cerrado, actividades };
  } catch (e) {
    const error = (e as Error).message;
    logger.warn(`IM ${im}: error consultando`, { error });
    return { im, found: false, error };
  } finally {
    await cerrarPestanas(page);
  }
}
