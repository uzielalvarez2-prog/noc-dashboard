import { redirect } from "next/navigation";
import { getServerSession } from "@/lib/auth-session";
import { canAccessAsistencia } from "@/lib/permissions";
import { AsistenciaView } from "@/components/asistencia/AsistenciaView";
import { PageHeader } from "@/components/layout/PageHeaderProvider";

export const dynamic = "force-dynamic";

export default async function AsistenciaPage() {
  const session = await getServerSession();
  if (!session || !canAccessAsistencia(session.role, session.email)) {
    redirect("/");
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      <PageHeader
        title="Asistencia"
        subtitle="Control de asistencia del equipo. Se asume que cada quien cumplió su horario; solo registras lo que se sale de lo normal (faltas, retardos, permisos, cambios)."
      />

      <AsistenciaView />
    </div>
  );
}
