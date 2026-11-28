"use client";

import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ReferralForm() {
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await apiPost("/api/community/referrals", {
        referredName: name,
        note: note.trim() || null,
      });
      setName("");
      setNote("");
      toast.success("Indicação enviada. O admin aprova quando a pessoa jogar.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível indicar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Nome de quem você indica"
          minLength={2}
          required
          aria-label="Nome de quem você indica"
        />
        <Input
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Como conhece (opcional)"
          maxLength={280}
          aria-label="Observação da indicação"
        />
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? "Enviando..." : "Indicar jogador"}
      </Button>
      <p className="text-xs text-muted-foreground">
        É preciso entrar com a conta ligada ao seu cadastro de jogador. A indicação
        só vira ponto quando o admin confirmar que a pessoa jogou.
      </p>
    </form>
  );
}
