import { z } from "zod";
import { apiHandler, readJson } from "@/lib/api/http";
import { adminGuard } from "@/lib/api/admin-guard";
import { createAdminClient } from "@/lib/supabase/admin";
import { badRequest, fromPostgresError, notFound } from "@/lib/services/errors";
import { getSettings } from "@/lib/services/pricing";
import { logAudit } from "@/lib/services/audit";

/** GET /api/admin/settings — paramètres, taux, frais, comptes Mobile Money. */
export async function GET(req: Request) {
  return apiHandler(async () => {
    await adminGuard(req, { permission: "orders.read" });
    const supabase = createAdminClient();

    const [settings, rates, fees, accounts, methods, networks, depositAddresses, deviceTokens] =
      await Promise.all([
      getSettings(),
      supabase
        .from("exchange_rates")
        .select("*, cryptocurrencies!inner(symbol)")
        .order("effective_from", { ascending: false })
        .limit(100),
      supabase.from("fees").select("*").order("code"),
      supabase.from("payment_accounts").select("*, payment_methods!inner(code, name)").order("created_at"),
      supabase.from("payment_methods").select("*").order("sort_order"),
      supabase.from("blockchain_networks").select("*").order("name"),
      supabase
        .from("deposit_addresses")
        .select("*, blockchain_networks!inner(code)")
        .order("created_at", { ascending: false }),
      supabase
        .from("device_tokens")
        .select("id", { count: "exact", head: true })
        .eq("enabled", true),
    ]);

    // Dernier taux actif par crypto/devise
    const activeRates: Record<string, unknown> = {};
    for (const r of (rates.data ?? []) as Array<Record<string, unknown> & { cryptocurrencies: { symbol: string } }>) {
      const key = `${r.cryptocurrencies.symbol}/${r.quote_currency}`;
      if (!(key in activeRates) && (r.effective_to === null || new Date(String(r.effective_to)) > new Date())) {
        activeRates[key] = { id: r.id, rate: r.rate, source: r.source, effectiveFrom: r.effective_from };
      }
    }

    return {
      settings,
      rates: activeRates,
      fees: fees.data ?? [],
      paymentAccounts: (accounts.data ?? []).map((a) => {
        const row = a as unknown as {
          id: string;
          label: string;
          account_number: string;
          account_holder_name: string;
          country: string;
          currency: string;
          instructions: string | null;
          is_active: boolean;
          payment_methods: { code: string; name: string };
        };
        return {
          id: row.id,
          label: row.label,
          accountNumber: row.account_number,
          accountHolderName: row.account_holder_name,
          country: row.country,
          currency: row.currency,
          instructions: row.instructions,
          isActive: row.is_active,
          methodCode: row.payment_methods.code,
          methodName: row.payment_methods.name,
        };
      }),
      paymentMethods: methods.data ?? [],
      networks: (networks.data ?? []).map((n) => {
        const row = n as unknown as {
          id: string;
          code: string;
          name: string;
          confirmations_required: number;
          is_active: boolean;
          explorer_base_url: string;
        };
        return {
          id: row.id,
          code: row.code,
          name: row.name,
          confirmationsRequired: row.confirmations_required,
          isActive: row.is_active,
          explorerBaseUrl: row.explorer_base_url,
        };
      }),
      depositAddresses: (depositAddresses.data ?? []).map((d) => {
        const row = d as unknown as {
          id: string;
          address: string;
          label: string | null;
          is_active: boolean;
          created_at: string;
          blockchain_networks: { code: string };
        };
        return {
          id: row.id,
          networkCode: row.blockchain_networks.code,
          address: row.address,
          label: row.label,
          isActive: row.is_active,
          createdAt: row.created_at,
        };
      }),
      // Canaux sortants (v3) — état d'activation + configuration env (aucun secret)
      channels: {
        pawapay: {
          enabled: settings["pawapay_enabled"] === true,
          configured: Boolean(process.env.PAWAPAY_API_BASE && process.env.PAWAPAY_API_TOKEN),
          baseUrl: process.env.PAWAPAY_API_BASE ?? null,
        },
        whatsapp: {
          enabled: settings["whatsapp_enabled"] === true,
          configured: Boolean(
            process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID,
          ),
          templates: Object.keys(
            (await import("@/lib/services/whatsapp")).getWhatsAppTemplates(),
          ),
        },
        push: {
          enabled: settings["push_enabled"] === true,
          configured: Boolean(
            process.env.FCM_PROJECT_ID &&
              process.env.FCM_CLIENT_EMAIL &&
              process.env.FCM_PRIVATE_KEY,
          ),
          activeTokens: deviceTokens.count ?? 0,
        },
      },
    };
  });
}

const putSchema = z.object({
  rates: z
    .array(z.object({ cryptoSymbol: z.string().min(2).max(10), rate: z.string().regex(/^\d+(\.\d{1,12})?$/), currency: z.string().length(3).default("RWF") }))
    .optional(),
  fees: z
    .array(
      z.object({
        code: z.string().min(2),
        percentage: z.string().regex(/^\d+(\.\d{1,4})?$/).optional(),
        fixedAmount: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
        isActive: z.boolean().optional(),
      }),
    )
    .optional(),
  general: z
    .object({
      paymentDeadlineMinutes: z.number().int().min(5).max(1440).optional(),
      minOrderFiat: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
      maxOrderFiat: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
      kycRequiredAboveFiat: z.string().regex(/^\d+(\.\d{1,2})?$/).optional(),
      demoMode: z.boolean().optional(),
      supportEmail: z.string().email().optional(),
    })
    .optional(),
  networks: z
    .array(z.object({ code: z.string().min(2).max(20), confirmationsRequired: z.number().int().min(1).max(500).optional(), isActive: z.boolean().optional() }))
    .optional(),
  paymentAccounts: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        methodCode: z.string().min(2),
        label: z.string().min(2).max(120),
        accountNumber: z.string().min(4).max(40),
        accountHolderName: z.string().min(2).max(120),
        country: z.string().length(2),
        currency: z.string().length(3),
        instructions: z.string().max(1000).optional(),
        isActive: z.boolean().default(true),
      }),
    )
    .optional(),
  /** Adresses de dépôt plateforme (VENTE crypto → MoMo) */
  depositAddresses: z
    .array(
      z.object({
        id: z.string().uuid().optional(),
        networkCode: z.string().min(2).max(20),
        address: z.string().trim().min(26).max(200),
        label: z.string().trim().max(120).optional(),
        isActive: z.boolean().default(true),
      }),
    )
    .optional(),
  /** Activation des canaux sortants (v3) */
  channels: z
    .object({
      pawapayEnabled: z.boolean().optional(),
      whatsappEnabled: z.boolean().optional(),
      pushEnabled: z.boolean().optional(),
    })
    .optional(),
});

/** PUT /api/admin/settings — mise à jour des paramètres (superviseur, 2FA). */
export async function PUT(req: Request) {
  return apiHandler(async () => {
    const { actor, ctx } = await adminGuard(req, { permission: "settings.manage", mutate: true });
    const input = putSchema.parse(await readJson(req));
    const supabase = createAdminClient();
    const now = new Date().toISOString();
    const changed: string[] = [];

    // --- Taux : clôture l'actif, ouvre le nouveau ---
    if (input.rates?.length) {
      for (const r of input.rates) {
        const symbol = r.cryptoSymbol.toUpperCase();
        const { data: crypto } = await supabase
          .from("cryptocurrencies")
          .select("id")
          .eq("symbol", symbol)
          .maybeSingle();
        if (!crypto) throw notFound(`Crypto introuvable : ${symbol}`);

        await supabase
          .from("exchange_rates")
          .update({ effective_to: now })
          .eq("crypto_id", crypto.id)
          .eq("quote_currency", r.currency)
          .is("effective_to", null);

        const { error } = await supabase.from("exchange_rates").insert({
          crypto_id: crypto.id,
          quote_currency: r.currency,
          rate: r.rate,
          source: "MANUAL",
          created_by: ctx.adminId,
        });
        if (error) throw fromPostgresError(error) ?? badRequest(`Taux ${symbol} refusé`);
        changed.push(`rate:${symbol}=${r.rate}`);
      }
    }

    // --- Frais ---
    if (input.fees?.length) {
      for (const f of input.fees) {
        const patch: Record<string, unknown> = { updated_by: ctx.adminId };
        if (f.percentage !== undefined) patch.percentage = f.percentage;
        if (f.fixedAmount !== undefined) patch.fixed_amount = f.fixedAmount;
        if (f.isActive !== undefined) patch.is_active = f.isActive;
        const { error } = await supabase.from("fees").update(patch).eq("code", f.code);
        if (error) throw badRequest(`Frais ${f.code} refusés`);
        changed.push(`fee:${f.code}`);
      }
    }

    // --- Paramètres généraux ---
    if (input.general) {
      const g = input.general;
      const map: [string, unknown][] = [];
      if (g.paymentDeadlineMinutes !== undefined) map.push(["payment_deadline_minutes", g.paymentDeadlineMinutes]);
      if (g.minOrderFiat !== undefined) map.push(["min_order_fiat", Number(g.minOrderFiat)]);
      if (g.maxOrderFiat !== undefined) map.push(["max_order_fiat", Number(g.maxOrderFiat)]);
      if (g.kycRequiredAboveFiat !== undefined) map.push(["kyc_required_above_fiat", Number(g.kycRequiredAboveFiat)]);
      if (g.demoMode !== undefined) map.push(["demo_mode", g.demoMode]);
      if (g.supportEmail !== undefined) map.push(["support_email", g.supportEmail]);
      for (const [key, value] of map) {
        const { error } = await supabase
          .from("platform_settings")
          .upsert({ key, value, updated_by: ctx.adminId }, { onConflict: "key" });
        if (error) throw badRequest(`Paramètre ${key} refusé`);
        changed.push(`setting:${key}`);
      }
    }

    // --- Réseaux ---
    if (input.networks?.length) {
      for (const n of input.networks) {
        const patch: Record<string, unknown> = {};
        if (n.confirmationsRequired !== undefined) patch.confirmations_required = n.confirmationsRequired;
        if (n.isActive !== undefined) patch.is_active = n.isActive;
        if (Object.keys(patch).length === 0) continue;
        const { error } = await supabase.from("blockchain_networks").update(patch).eq("code", n.code);
        if (error) throw badRequest(`Réseau ${n.code} refusé`);
        changed.push(`network:${n.code}`);
      }
    }

    // --- Comptes Mobile Money ---
    if (input.paymentAccounts?.length) {
      for (const a of input.paymentAccounts) {
        const { data: method } = await supabase
          .from("payment_methods")
          .select("id")
          .eq("code", a.methodCode)
          .maybeSingle();
        if (!method) throw notFound(`Méthode inconnue : ${a.methodCode}`);
        const row = {
          payment_method_id: method.id,
          label: a.label,
          account_number: a.accountNumber,
          account_holder_name: a.accountHolderName,
          country: a.country.toUpperCase(),
          currency: a.currency.toUpperCase(),
          instructions: a.instructions ?? null,
          is_active: a.isActive,
          updated_by: ctx.adminId,
        };
        if (a.id) {
          const { error } = await supabase.from("payment_accounts").update(row).eq("id", a.id);
          if (error) throw badRequest("Compte Mobile Money refusé");
        } else {
          const { error } = await supabase.from("payment_accounts").insert({ ...row, created_by: ctx.adminId });
          if (error) throw badRequest("Compte Mobile Money refusé");
        }
        changed.push(`account:${a.label}`);
      }
    }

    // --- Adresses de dépôt (VENTE) ---
    if (input.depositAddresses?.length) {
      const { validateWalletAddress } = await import("@/lib/domain/wallet");
      for (const d of input.depositAddresses) {
        const { data: network } = await supabase
          .from("blockchain_networks")
          .select("id")
          .eq("code", d.networkCode)
          .maybeSingle();
        if (!network) throw notFound(`Réseau inconnu : ${d.networkCode}`);

        const check = validateWalletAddress(d.networkCode, d.address);
        if (!check.valid) {
          throw badRequest(`Adresse de dépôt ${d.networkCode} invalide : ${check.reason ?? "format incorrect"}`);
        }

        if (d.id) {
          const { error } = await supabase
            .from("deposit_addresses")
            .update({
              address: d.address.trim(),
              label: d.label ?? null,
              is_active: d.isActive,
            })
            .eq("id", d.id);
          if (error) {
            if (error.code === "23505") {
              throw badRequest("Une adresse est déjà active pour ce réseau — désactivez-la d'abord");
            }
            throw fromPostgresError(error) ?? badRequest("Adresse de dépôt refusée");
          }
        } else {
          const { error } = await supabase.from("deposit_addresses").insert({
            network_id: network.id,
            address: d.address.trim(),
            label: d.label ?? null,
            is_active: d.isActive,
          });
          if (error) {
            if (error.code === "23505") {
              throw badRequest("Une adresse est déjà active pour ce réseau — désactivez-la d'abord");
            }
            throw fromPostgresError(error) ?? badRequest("Adresse de dépôt refusée");
          }
        }
        changed.push(`deposit:${d.networkCode}`);
      }
    }

    // --- Canaux sortants (PawaPay / WhatsApp / Push) ---
    if (input.channels) {
      const map: [string, boolean | undefined][] = [
        ["pawapay_enabled", input.channels.pawapayEnabled],
        ["whatsapp_enabled", input.channels.whatsappEnabled],
        ["push_enabled", input.channels.pushEnabled],
      ];
      for (const [key, value] of map) {
        if (value === undefined) continue;
        const { error } = await supabase
          .from("platform_settings")
          .upsert({ key, value, updated_by: ctx.adminId }, { onConflict: "key" });
        if (error) throw badRequest(`Canal ${key} refusé`);
        changed.push(`channel:${key}=${value}`);
      }
    }

    await logAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: "settings.updated",
      entityType: "platform_settings",
      data: { changed },
    });

    return { changed };
  });
}
