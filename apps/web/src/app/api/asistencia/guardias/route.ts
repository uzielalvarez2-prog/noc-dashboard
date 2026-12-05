import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { db } from "@/lib/db";
import { canAccessAsistencia } from "@/lib/permissions";
import { parseDateKey, toDateKey } from "@/lib/asistencia";
import {
  festivosOficiales,
  type FestivoConGuardias,
  type GuardiaDTO,
} from "@/lib/guardias";

export const dynamic = "force-dynamic";

function requireAdmin(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return { error: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
  if (!canAccessAsistencia(session.role)) {
    return { error: NextResponse.json({ error: "Sin permiso" }, { status: 403 }) };
  }
  return { session };
}

// GET /api/asistencia/guardias?year=2026
// Devuelve los festivos oficiales del año con las guardias asignadas a cada uno.
export async function GET(req: NextRequest) {
  const { error } = requireAdmin(req);
  if (error) return error;

  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getUTCFullYear();

  const festivos = festivosOficiales(year);

  // Trae las guardias del año (rango [1-ene, 1-ene siguiente)).
  const desde = new Date(Date.UTC(year, 0, 1, 0, 0, 0));
  const hasta = new Date(Date.UTC(year + 1, 0, 1, 0, 0, 0));
  const rows = await db.guardia.findMany({
    where: { fecha: { gte: desde, lt: hasta } },
    orderBy: { fecha: "asc" },
  });

  // Indexa guardias por clave de fecha.
  const porFecha = new Map<string, GuardiaDTO[]>();
  for (const r of rows) {
    const key = toDateKey(r.fecha);
    const list = porFecha.get(key) ?? [];
    list.push({ id: r.id, fecha: key, colaboradorId: r.colaboradorId, nota: r.nota });
    porFecha.set(key, list);
  }

  const data: FestivoConGuardias[] = festivos.map((f) => ({
    ...f,
    guardias: porFecha.get(f.fecha) ?? [],
  }));

  return NextResponse.json({ year, festivos: data });
}

// POST /api/asistencia/guardias — asigna una guardia (colaborador cubre un festivo).
export async function POST(req: NextRequest) {
  const { session, error } = requireAdmin(req);
  if (error) return error;

  const body = (await req.json().catch(() => null)) as {
    colaboradorId?: unknown;
    fecha?: unknown;
    nombreFestivo?: unknown;
    nota?: unknown;
  } | null;

  const colaboradorId = typeof body?.colaboradorId === "string" ? body.colaboradorId : "";
  const fechaKey = typeof body?.fecha === "string" ? body.fecha : "";
  const nombreFestivo = typeof body?.nombreFestivo === "string" ? body.nombreFestivo : "";
  const nota = typeof body?.nota === "string" ? body.nota.trim() : "";

  if (!colaboradorId) return NextResponse.json({ error: "Falta el colaborador" }, { status: 400 });
  const fecha = parseDateKey(fechaKey);
  if (!fecha) return NextResponse.json({ error: "Fecha inválida" }, { status: 400 });

  // Solo se permiten guardias en festivos oficiales del año de la fecha.
  const year = Number(fechaKey.slice(0, 4));
  const esFestivo = festivosOficiales(year).some((f) => f.fecha === fechaKey);
  if (!esFestivo) {
    return NextResponse.json(
      { error: "La fecha no es un día festivo oficial" },
      { status: 400 },
    );
  }

  // Idempotente: si ya existe esa (fecha, colaborador), no duplica.
  const existente = await db.guardia.findFirst({ where: { fecha, colaboradorId } });
  if (existente) return NextResponse.json({ guardia: existente }, { status: 200 });

  const guardia = await db.guardia.create({
    data: { fecha, nombreFestivo, colaboradorId, nota, createdBy: session.id },
  });

  await db.auditLog
    .create({
      data: {
        userId: session.id,
        action: "CREATE_GUARDIA",
        targetId: guardia.id,
        metadata: { colaboradorId, fecha: fechaKey, nombreFestivo },
      },
    })
    .catch(() => {});

  return NextResponse.json({ guardia }, { status: 201 });
}

// DELETE /api/asistencia/guardias?id=xxx — quita una guardia asignada.
export async function DELETE(req: NextRequest) {
  const { session, error } = requireAdmin(req);
  if (error) return error;

  const id = (req.nextUrl.searchParams.get("id") ?? "").trim();
  if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

  await db.guardia.delete({ where: { id } }).catch(() => {});
  await db.auditLog
    .create({ data: { userId: session.id, action: "DELETE_GUARDIA", targetId: id } })
    .catch(() => {});

  return NextResponse.json({ ok: true });
}
