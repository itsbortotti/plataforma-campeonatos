"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { BillingOverview, MonthStatus } from "@/components/admin/MensalidadesPanel";

const STATUS: Record<MonthStatus, { label: string; help: string; className: string }> = {
  paid: {
    label: "Pago",
    help: "O dinheiro deste mês já entrou, pelo Asaas ou em dinheiro.",
    className: "bg-emerald-600/15 text-emerald-800 dark:text-emerald-200",
  },
  pending: {
    label: "Pendente",
    help: "A cobrança existe e ainda está no prazo.",
    className: "bg-amber-500/15 text-amber-900 dark:text-amber-100",
  },
  overdue: {
    label: "Atrasado",
    help: "Passou o vencimento e ainda não pagou.",
    className: "bg-destructive/15 text-destructive",
  },
  waived: {
    label: "Isento",
    help: "Não cobra neste mês. A fatura no Asaas é cancelada antes. Se já foi paga, a isenção não entra e o estorno é manual.",
    className: "bg-primary/10 text-primary",
  },
  refunded: {
    label: "Estornado",
    help: "O pagamento voltou. Gere de novo se ainda for devido.",
    className: "bg-muted text-muted-foreground",
  },
  none: {
    label: "Sem cobrança",
    help: "Ainda não há cobrança deste mês para este jogador.",
    className: "bg-muted text-muted-foreground",
  },
};

function money(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function MonthFeesPanel({ overview }: { overview: BillingOverview }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [link, setLink] = useState<{ id: string; url: string } | null>(null);
  const pendingCents =
    overview.summary.pendingCents ??
    overview.players.reduce((sum, player) => {
      if (player.monthStatus !== "pending" && player.monthStatus !== "overdue") return sum;
      return sum + (player.charge?.valueCents ?? 0);
    }, 0);

  function goMonth(month: string) {
    const params = new URLSearchParams();
    params.set("month", month);
    if (overview.seasonId) params.set("season", overview.seasonId);
    router.push(`/admin/mensalidades?${params.toString()}`);
  }

  async function generate() {
    setBusy("generate");
    try {
      const result = await apiPost<{
        created: number;
        failed: number;
        items: Array<{ name: string; outcome: string; message: string }>;
      }>(`/api/admin/billing/months/${overview.month}/charges`);
      const fails = result.items.filter((item) => item.outcome === "failed");
      toast.success(`${result.created} cobrança(s) gerada(s). ${result.failed} falha(s).`);
      if (fails[0]) toast.error(`${fails[0].name}: ${fails[0].message}`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar.");
    } finally {
      setBusy(null);
    }
  }

  async function manual(playerId: string, name: string) {
    setBusy(playerId);
    try {
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Sao_Paulo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      await apiPost(`/api/admin/billing/players/${playerId}/manual-settlement`, {
        kind: "subscription",
        method: "cash",
        paidAt: today,
        month: overview.month,
        note: "Dinheiro",
      });
      toast.success(`${name} marcado como pago em dinheiro.`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível marcar.");
    } finally {
      setBusy(null);
    }
  }

  async function waive(playerId: string, name: string) {
    setBusy(`waive-${playerId}`);
    try {
      const result = await apiPost<{ state?: string; warning?: string | null }>(
        `/api/admin/billing/players/${playerId}/waive`,
        {
          month: overview.month,
          reason: "Isenção da mensalidade",
        },
      );
      if (result.state === "paid") {
        toast.error(result.warning ?? `${name} já está pago. O estorno é manual no Asaas.`);
      } else {
        toast.success(`${name} isento neste mês.`);
      }
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível isentar.");
    } finally {
      setBusy(null);
    }
  }

  async function accessLink(playerId: string) {
    setBusy(`link-${playerId}`);
    try {
      const created = await apiPost<{ url: string }>(`/api/admin/players/${playerId}/access-link`);
      setLink({ id: playerId, url: created.url });
      await navigator.clipboard.writeText(created.url);
      toast.success("Link copiado. Vale uma vez. Mande no WhatsApp do jogador.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível gerar o link.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <section className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Arrecadado</p>
          <p className="mt-1 text-2xl font-black">{money(overview.summary.receivedCents)}</p>
          <p className="text-sm text-muted-foreground">{overview.summary.paid} pago(s)</p>
        </div>
        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Pendente</p>
          <p className="mt-1 text-2xl font-black">{money(pendingCents)}</p>
          <p className="text-sm text-muted-foreground">
            {overview.summary.pending} no prazo · {overview.summary.overdue} atrasado(s)
          </p>
        </div>
        <div className="rounded-2xl border border-border/60 bg-card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Isentos</p>
          <p className="mt-1 text-2xl font-black">{overview.summary.waived}</p>
          <p className="text-sm text-muted-foreground">
            Mensalidade {money(overview.settings.monthlyAmountCents)} · vence dia {overview.settings.dueDay}
          </p>
        </div>
      </section>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <Label htmlFor="fees-month">Mês</Label>
          <Input
            id="fees-month"
            type="month"
            value={overview.month}
            onChange={(event) => goMonth(event.target.value)}
          />
        </div>
        <Button type="button" disabled={busy === "generate" || !overview.configured} onClick={() => void generate()}>
          {busy === "generate" ? "Gerando…" : "Gerar cobranças do mês"}
        </Button>
      </div>

      {!overview.configured ? (
        <p className="text-sm text-destructive">
          O Asaas está desligado neste servidor. Dá para marcar pago em dinheiro e isentar. Para gerar Pix e cartão, configure a chave do Asaas.
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          Gera uma cobrança por jogador ativo com nome e celular. Quem já tem cobrança neste mês não ganha outra. Quem ligou a mensalidade automática no cartão é cobrado no cartão salvo. Os outros recebem Pix.
        </p>
      )}

      <details className="rounded-2xl border border-border/60 bg-muted/30 p-4 text-sm">
        <summary className="cursor-pointer font-semibold">O que significa cada status</summary>
        <ul className="mt-3 space-y-2">
          {(Object.keys(STATUS) as MonthStatus[])
            .filter((key) => key !== "refunded")
            .map((key) => (
              <li key={key}>
                <span className="font-semibold">{STATUS[key].label}.</span> {STATUS[key].help}
              </li>
            ))}
        </ul>
      </details>

      {overview.orphans && overview.orphans.length > 0 ? (
        <section className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
          <p className="font-semibold">Cobranças para reconciliar</p>
          <p className="mt-1 text-muted-foreground">
            Estas cobranças existem no Asaas e não cabem na linha do mês. O sistema não cancela nem apaga. Confira no Asaas antes de estornar.
          </p>
          <ul className="mt-3 space-y-2">
            {overview.orphans.map((item) => (
              <li key={item.id}>
                <span className="font-semibold">{item.playerName ?? "Jogador"}.</span> {item.asaasPaymentId}
                {item.status ? ` · ${item.status}` : ""}. {item.note}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <ul className="space-y-2">
        {overview.players.map((player) => {
          const status = STATUS[player.monthStatus];
          const closed = player.monthStatus === "paid" || player.monthStatus === "waived";
          return (
            <li key={player.playerId} className="rounded-2xl border border-border/60 bg-card p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-semibold">{player.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {player.nickname}
                    {player.teamName ? ` · ${player.teamName}` : ""}
                    {player.phone ? "" : " · sem celular"}
                  </p>
                </div>
                <span className={`rounded-full px-3 py-1 text-xs font-bold ${status.className}`}>
                  {status.label}
                </span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy === player.playerId || closed}
                  onClick={() => void manual(player.playerId, player.name)}
                >
                  Marcar pago manual
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy === `waive-${player.playerId}` || closed}
                  onClick={() => void waive(player.playerId, player.name)}
                >
                  Isentar
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy === `link-${player.playerId}` || !player.phone}
                  onClick={() => void accessLink(player.playerId)}
                >
                  Link do portal
                </Button>
              </div>
              {link?.id === player.playerId ? (
                <Input readOnly className="mt-2" value={link.url} aria-label={`Link de ${player.name}`} />
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
