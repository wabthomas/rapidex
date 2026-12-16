import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { resolveActor } from "@/lib/services/authz";
import { logAudit } from "@/lib/services/audit";
import { notifyUser } from "@/lib/services/notifications";
import { badRequest } from "@/lib/services/errors";

const schema = z.object({
  subject: z.string().trim().min(3).max(200),
  message: z.string().trim().min(10).max(5000),
});

/** POST /api/support/message — message d'assistance sans commande ciblée. */
export async function POST(req: Request) {
  return apiHandler(async () => {
    const actor = await resolveActor();
    const input = schema.parse(await readJson(req));

    await logAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: "support.message",
      entityType: "users",
      entityId: actor.id,
      data: { subject: input.subject, message: input.message },
    });

    await notifyUser({
      userId: actor.id,
      type: "payment.info_requested",
      title: "Demande d'assistance reçue",
      body: `Votre message « ${input.subject} » a été transmis à notre équipe. Réponse sous 24 h ouvrables.`,
      data: {},
      withEmail: true,
    });

    return { received: true };
  });
}
