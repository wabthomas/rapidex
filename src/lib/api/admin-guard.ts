import { requireAdmin, requireTotpForMutation, assertPermission } from "@/lib/services/authz";
import type { Actor, AdminContext } from "@/lib/types/db";

/**
 * Garde des routes admin :
 *  - session administrateur active
 *  - permission requise (RBAC)
 *  - code TOTP valide sur toute MUTATION si la 2FA est activée
 */
export async function adminGuard(
  req: Request,
  opts: { permission?: string; mutate?: boolean } = {},
): Promise<{ actor: Actor; ctx: AdminContext }> {
  const { actor, ctx } = await requireAdmin();
  if (opts.permission) assertPermission(ctx, opts.permission);
  if (opts.mutate) await requireTotpForMutation(req, ctx);
  return { actor, ctx };
}
