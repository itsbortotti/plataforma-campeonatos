"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import { STORE_SIZES, type StoreProduct, type StoreScope } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

const fieldClass =
  "h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

type Props = {
  product: StoreProduct;
  scopeName: string;
  teams: StoreScope[];
  onClose: () => void;
};

export function InterestDialog({ product, scopeName, teams, onClose }: Props) {
  const jersey = product.kind === "jersey";
  const needsSize = product.kind === "jersey" || product.kind === "jacket";
  const fixedTeam = teams.find((team) => team.id === product.teamId) ?? null;
  const [buyerName, setBuyerName] = useState("");
  const [phone, setPhone] = useState("");
  const [teamId, setTeamId] = useState(fixedTeam?.id ?? "");
  const [size, setSize] = useState("");
  const [customName, setCustomName] = useState("");
  const [customNumber, setCustomNumber] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await apiPost("/api/store/interests", {
        productId: product.id,
        buyerName,
        phone,
        teamId: fixedTeam?.id ?? (teamId || null),
        size: size || null,
        customName: customName.trim() || null,
        customNumber: customNumber.trim() || null,
      });
      toast.success("Anotamos o seu interesse. A liga usa essa lista para medir a demanda.");
      onClose();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível anotar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Quero a minha</DialogTitle>
          <DialogDescription>
            {product.name} · {scopeName}. Sem link de compra ainda: a gente guarda o
            pedido para medir a demanda. A produção é da WĒV.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="loja-nome">Seu nome</Label>
            <Input
              id="loja-nome"
              value={buyerName}
              onChange={(event) => setBuyerName(event.target.value)}
              autoComplete="name"
              required
              minLength={2}
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="loja-telefone">Telefone</Label>
            <Input
              id="loja-telefone"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              autoComplete="tel"
              inputMode="tel"
              placeholder="(11) 99999-9999"
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="loja-time">Time</Label>
            {fixedTeam ? (
              <p id="loja-time" className="text-sm font-medium">
                {fixedTeam.name}
              </p>
            ) : (
              <select
                id="loja-time"
                className={fieldClass}
                value={teamId}
                onChange={(event) => setTeamId(event.target.value)}
                required={teams.length > 0}
              >
                <option value="">Escolha o time</option>
                {teams.map((team) => (
                  <option key={team.id ?? team.name} value={team.id ?? ""}>
                    {team.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="loja-tamanho">Tamanho</Label>
            <select
              id="loja-tamanho"
              className={fieldClass}
              value={size}
              onChange={(event) => setSize(event.target.value)}
              required={needsSize}
            >
              <option value="">{needsSize ? "Escolha" : "Não informar"}</option>
              {STORE_SIZES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
          {jersey ? (
            <div className="grid grid-cols-[1fr_5.5rem] gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="loja-nome-peca">Nome na camisa</Label>
                <Input
                  id="loja-nome-peca"
                  value={customName}
                  onChange={(event) => setCustomName(event.target.value)}
                  maxLength={16}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="loja-numero">Número</Label>
                <Input
                  id="loja-numero"
                  value={customNumber}
                  onChange={(event) =>
                    setCustomNumber(event.target.value.replace(/\D/g, "").slice(0, 2))
                  }
                  inputMode="numeric"
                  required
                />
              </div>
            </div>
          ) : null}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Enviando..." : "Quero a minha"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
