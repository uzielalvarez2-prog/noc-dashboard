import { NextRequest, NextResponse } from "next/server";
import { getSessionFromRequest } from "@/lib/auth-session";
import { db } from "@/lib/db";
import { canAccessAsistencia } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const GRUPOS_VALIDOS = ["Matutino", "Vespertino", "CECOR"];

function requireAdmin(req: NextRequest) {
  const session = getSessionFromRequest(req);
  if (!session) return { error: NextResponse.json({ error: "No autorizado" }, { status: 401 }) };
  if (!canAccessAsistencia(session.role)) {
    return { error: NextResponse.json({ error: "Sin permiso" }, { status: 403 }) };
  }
  return { session };
}

// "07:00" válido (HH:MM 24h). Devuelve el texto normalizado o null.
function normHora(s: unknown): string | null {
  if (typeof s !== "string") return null;
  const t = s.trim();
  if (!t) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${m[2]}`;
}

// PATCH /api/asistencia/colaboradores
// Edita el grupo y/o el horario semanal de un colaborador.
// body: { id, grupo?, horarios?: [{ dia: 0..6, entrada: "HH:MM"|"", salida: "HH:MM"|"" }] }
// Un día con entrada y salida vacías = descanso (se borra ese HorarioBase).
export async function PATCH(req: NextRequest) {
  const { session, error } = requireAdmin(req);
  if (error) return error;

  const body = (await req.json().catch(() => null)) as {
    id?: unknown;
    grupo?: unknown;
    horarios?: unknown;
  } | null;

  const id = typeof body?.id === "string" ? body.id : "";
  if (!id) return NextResponse.json({ error: "id requerido" }, { status: 400 });

  const colab = await db.colaborador.findUnique({ where: { id } });
  if (!colab) return NextResponse.json({ error: "Colaborador no encontrado" }, { status: 404 });

  // --- Grupo (opcional) ---
  const data: { grupo?: string } = {};
  if (typeof body?.grupo === "string") {
    if (!GRUPOS_VALIDOS.includes(body.grupo)) {
      return NextResponse.json({ error: "Grupo inválido" }, { status: 400 });
    }
    data.grupo = body.grupo;
  }

  // --- Horarios (opcional) ---
  // Se construye la lista de HorarioBase a crear; los días en descanso no se incluyen.
  let horariosCreate: { dia: number; horario: string }[] | null = null;
  if (Array.isArray(body?.horarios)) {
    horariosCreate = [];
    for (const raw of body.horarios) {
      const dia = Number((raw as { dia?: unknown })?.dia);
      if (!Number.isInteger(dia) || dia < 0 || dia > 6) {
        return NextResponse.json({ error: "Día inválido (0..6)" }, { status: 400 });
      }
      const entrada = normHora((raw as { entrada?: unknown })?.entrada);
      const salida = normHora((raw as { salida?: unknown })?.salida);
      // Ambas vacías → descanso (no se guarda ese día).
      if (!entrada && !salida) continue;
      if (!entrada || !salida) {
        return NextResponse.json(
          { error: "Cada día debe tener entrada Y salida, o quedar vacío (descanso)" },
          { status: 400 },
        );
      }
      horariosCreate.push({ dia, horario: `${entrada} - ${salida}` });
    }
  }

  // Aplica todo en una transacción: actualiza grupo y reemplaza horarios.
  await db.$transaction(async (tx) => {
    if (Object.keys(data).length > 0) {
      await tx.colaborador.update({ where: { id }, data });
    }
    if (horariosCreate) {
      await tx.horarioBase.deleteMany({ where: { colaboradorId: id } });
      if (horariosCreate.length > 0) {
        await tx.horarioBase.createMany({
          data: horariosCreate.map((h) => ({ colaboradorId: id, dia: h.dia, horario: h.horario })),
        });
      }
    }
  });

  await db.auditLog
    .create({
      data: {
        userId: session.id,
        action: "UPDATE_COLABORADOR_HORARIO",
        targetId: id,
        metadata: {
          grupo: data.grupo ?? null,
          dias: horariosCreate ? horariosCreate.length : null,
        },
      },
    })
    .catch(() => {});

  return NextResponse.json({ ok: true });
}
