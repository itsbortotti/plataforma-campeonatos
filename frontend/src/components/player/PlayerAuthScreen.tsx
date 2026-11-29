"use client";

import { useState } from "react";
import { toast } from "sonner";
import { apiPost } from "@/lib/api";
import { maskBrazilMobile } from "@/lib/phone-br";
import { SystemLogo } from "@/components/SystemLogo";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function maskCpf(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length < 4) return digits;
  if (digits.length < 7) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length < 10) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

export function PlayerAuthScreen({
  onLoggedIn,
  initialMode = "login",
}: {
  onLoggedIn: () => void;
  initialMode?: "login" | "register";
}) {
  const [mode, setMode] = useState<"login" | "register">(initialMode);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [cpf, setCpf] = useState("");

  async function login(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await apiPost("/api/player/login", { email: email.trim(), password });
      onLoggedIn();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível entrar.");
    } finally {
      setBusy(false);
    }
  }

  async function register(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await apiPost<{ message: string }>("/api/player/register", {
        name,
        phone,
        cpf,
        email: email.trim(),
      });
      toast.success(result.message);
      setMode("login");
      setPassword(phone.replace(/\D/g, ""));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível cadastrar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-8">
      <SystemLogo size={72} className="mb-4 rounded-full ring-1 ring-border" />
      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Portal do jogador</p>
      <h1 className="mt-2 text-3xl font-black tracking-tight">
        {mode === "login" ? "Entrar" : "Quero me cadastrar"}
      </h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {mode === "login"
          ? "Use o e-mail e a senha. A senha é o seu celular, só os números, com DDD."
          : "O cadastro fica pendente até o admin aprovar e escolher seu time."}
      </p>

      {mode === "login" ? (
        <form className="mt-6 space-y-3" onSubmit={(event) => void login(event)}>
          <div className="space-y-1">
            <Label htmlFor="login-email">E-mail</Label>
            <Input id="login-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="login-password">Senha (celular com DDD)</Label>
            <Input
              id="login-password"
              type="password"
              inputMode="numeric"
              autoComplete="current-password"
              placeholder="11988887777"
              value={password}
              onChange={(event) => setPassword(event.target.value.replace(/\D/g, "").slice(0, 13))}
              required
            />
          </div>
          <Button type="submit" className="w-full min-h-12 bg-cta text-cta-foreground hover:bg-cta/90" disabled={busy}>
            Entrar
          </Button>
          <p className="text-sm text-muted-foreground">
            Sem e-mail no cadastro? Fale com o admin da liga para ele completar. O admin também pode mandar um link de acesso.
          </p>
          <button type="button" className="text-sm font-bold text-cta" onClick={() => setMode("register")}>
            Sou novo, quero me cadastrar
          </button>
        </form>
      ) : (
        <form className="mt-6 space-y-3" onSubmit={(event) => void register(event)}>
          <div className="space-y-1">
            <Label htmlFor="reg-name">Nome</Label>
            <Input id="reg-name" autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="reg-phone">Celular</Label>
            <Input
              id="reg-phone"
              inputMode="tel"
              autoComplete="tel"
              placeholder="(11) 98888-7777"
              value={phone}
              onChange={(event) => setPhone(maskBrazilMobile(event.target.value))}
              required
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="reg-cpf">CPF</Label>
            <Input id="reg-cpf" inputMode="numeric" autoComplete="off" value={cpf} onChange={(event) => setCpf(maskCpf(event.target.value))} required />
          </div>
          <div className="space-y-1">
            <Label htmlFor="reg-email">E-mail</Label>
            <Input id="reg-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
          </div>
          <Button type="submit" className="w-full min-h-12 bg-cta text-cta-foreground hover:bg-cta/90" disabled={busy}>
            Enviar cadastro
          </Button>
          <button type="button" className="text-sm font-bold text-cta" onClick={() => setMode("login")}>
            Já tenho cadastro
          </button>
        </form>
      )}
    </div>
  );
}
