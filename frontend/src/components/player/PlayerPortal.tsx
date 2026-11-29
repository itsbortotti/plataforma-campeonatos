"use client";

import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { formatStoredPhone, maskBrazilMobile } from "@/lib/phone-br";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SystemLogo } from "@/components/SystemLogo";

type Section = "dados" | "pagamento" | "mensalidades" | "loja" | "metricas";

type Profile = {
  id: string;
  name: string;
  nickname: string;
  phone: string | null;
  email: string | null;
  cpf: string | null;
  method: "CREDIT_CARD" | "PIX" | "BOLETO" | null;
  autoChargeCard: boolean;
  cardLast4: string | null;
  cardBrand: string | null;
  hasCard: boolean;
};

type Charge = {
  id: string;
  month: string | null;
  valueCents: number;
  dueDate: string;
  status: string;
  invoiceUrl: string | null;
  canPay: boolean;
};

type StoreView = {
  products: Array<{
    id: string;
    name: string;
    teamName: string;
    priceCents: number | null;
    externalUrl: string | null;
    canBuyHere: boolean;
  }>;
  interests: Array<{ id: string; productName: string; createdAt: string }>;
  orders: Array<{
    id: string;
    productName: string;
    status: string;
    valueCents: number;
    invoiceUrl: string | null;
  }>;
};

type Metrics = {
  goals: number;
  assists: number;
  games: number;
  averageRating: number | null;
  ratingsCount: number;
  yellowCards: number;
  redCards: number;
  presenceMarks: number;
  community: {
    monthLabel: string;
    points: number;
    position: number | null;
  };
};

const STATUS_LABEL: Record<string, string> = {
  paid: "Pago",
  pending: "Pendente",
  overdue: "Atrasado",
  waived: "Isento",
  refunded: "Estornado",
  none: "Sem cobrança",
};

const NAV: Array<{ id: Section; label: string }> = [
  { id: "dados", label: "Dados" },
  { id: "pagamento", label: "Pagamento" },
  { id: "mensalidades", label: "Mensalidades" },
  { id: "loja", label: "Loja" },
  { id: "metricas", label: "Métricas" },
];

function money(cents: number) {
  return (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function maskCpf(value: string) {
  const digits = value.replace(/\D/g, "").slice(0, 11);
  if (digits.length < 4) return digits;
  if (digits.length < 7) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
  if (digits.length < 10) return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
  return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

export function PlayerPortal({ initialToken }: { initialToken?: string }) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);
  const [section, setSection] = useState<Section>("dados");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [loginMessage, setLoginMessage] = useState<string | null>(null);
  const [codeStep, setCodeStep] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      try {
        if (initialToken) {
          await apiPost("/api/player/login/magic", { token: initialToken });
          window.history.replaceState(null, "", "/jogador");
        }
        const me = await apiGet<Profile>("/api/player/me");
        if (!cancelled) setProfile(me);
      } catch {
        if (!cancelled) setProfile(null);
      } finally {
        if (!cancelled) setReady(true);
      }
    }
    void boot();
    return () => {
      cancelled = true;
    };
  }, [initialToken]);

  async function sendCode() {
    setBusy(true);
    try {
      const result = await apiPost<{ message: string; delivery: string }>("/api/player/login/start", {
        phone,
      });
      setLoginMessage(result.message);
      setCodeStep(result.delivery === "sent");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível continuar.");
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    try {
      await apiPost("/api/player/login/verify", { phone, code });
      setProfile(await apiGet<Profile>("/api/player/me"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Código inválido.");
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await apiPost("/api/player/logout");
    setProfile(null);
    setCodeStep(false);
    setLoginMessage(null);
  }

  if (!ready) {
    return <p className="px-4 py-10 text-sm text-muted-foreground">Abrindo o portal…</p>;
  }

  if (!profile) {
    return (
      <div className="mx-auto max-w-md px-4 py-8">
        <SystemLogo size={72} className="mb-4 rounded-full ring-1 ring-border" />
        <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Portal do jogador</p>
        <h1 className="mt-2 text-3xl font-black tracking-tight">Entrar com o celular</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Sem senha. Você recebe um código de 6 dígitos, ou usa o link que o admin manda no WhatsApp.
        </p>
        <div className="mt-6 space-y-3">
          <div className="space-y-1">
            <Label htmlFor="login-phone">Celular</Label>
            <Input
              id="login-phone"
              inputMode="tel"
              autoComplete="tel"
              placeholder="(11) 98888-7777"
              value={phone}
              onChange={(event) => setPhone(maskBrazilMobile(event.target.value))}
            />
          </div>
          <Button type="button" className="w-full min-h-12" disabled={busy} onClick={() => void sendCode()}>
            Receber código
          </Button>
          {codeStep ? (
            <>
              <div className="space-y-1">
                <Label htmlFor="login-code">Código</Label>
                <Input
                  id="login-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  placeholder="000000"
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                />
              </div>
              <Button type="button" className="w-full min-h-12 bg-cta text-cta-foreground hover:bg-cta/90" disabled={busy} onClick={() => void verify()}>
                Entrar
              </Button>
            </>
          ) : null}
          {loginMessage ? <p className="text-sm text-muted-foreground">{loginMessage}</p> : null}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg px-4 pb-28 pt-6">
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <SystemLogo size={48} className="rounded-full ring-1 ring-border" />
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-muted-foreground">Portal do jogador</p>
            <h1 className="text-2xl font-black tracking-tight">{profile.nickname}</h1>
            <p className="text-sm text-muted-foreground">{profile.name}</p>
          </div>
        </div>
        <Button type="button" variant="ghost" onClick={() => void logout()}>
          Sair
        </Button>
      </header>
      <div className="mt-6">
        {section === "dados" ? <DataSection profile={profile} onSaved={setProfile} /> : null}
        {section === "pagamento" ? <PaySection profile={profile} onSaved={setProfile} /> : null}
        {section === "mensalidades" ? <FeesSection hasCard={profile.hasCard} /> : null}
        {section === "loja" ? <StoreSection /> : null}
        {section === "metricas" ? <MetricsSection /> : null}
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-[60] border-t border-border bg-background/95 backdrop-blur pb-[env(safe-area-inset-bottom)]">
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {NAV.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full px-1 py-3 text-[11px] font-bold ${
                  section === item.id ? "text-primary" : "text-muted-foreground"
                }`}
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
    </div>
  );
}

function DataSection({ profile, onSaved }: { profile: Profile; onSaved: (profile: Profile) => void }) {
  const [name, setName] = useState(profile.name);
  const [phone] = useState(formatStoredPhone(profile.phone));
  const [email, setEmail] = useState(profile.email ?? "");
  const [cpf, setCpf] = useState(profile.cpf ? maskCpf(profile.cpf) : "");
  const [busy, setBusy] = useState(false);

  async function save() {
    setBusy(true);
    try {
      const saved = await apiPatch<Profile>("/api/player/me", {
        name,
        email: email.trim() || null,
        cpf: cpf.trim() || null,
      });
      onSaved(saved);
      toast.success("Dados salvos.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <p className="text-sm text-muted-foreground">Nome e celular são obrigatórios. E-mail e CPF são opcionais. O CPF só é pedido de verdade no cartão.</p>
      <Field label="Nome" id="me-name">
        <Input id="me-name" value={name} onChange={(event) => setName(event.target.value)} required />
      </Field>
      <Field label="Celular" id="me-phone">
        <Input id="me-phone" inputMode="tel" value={phone} readOnly />
      </Field>
      <p className="text-xs text-muted-foreground">O celular é o login. Para trocar, peça ao admin da liga.</p>
      <Field label="E-mail" id="me-email">
        <Input id="me-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
      </Field>
      <Field label="CPF" id="me-cpf">
        <Input id="me-cpf" inputMode="numeric" value={cpf} onChange={(event) => setCpf(maskCpf(event.target.value))} />
      </Field>
      <Button type="submit" className="w-full min-h-12" disabled={busy}>Salvar</Button>
    </form>
  );
}

function PaySection({ profile, onSaved }: { profile: Profile; onSaved: (profile: Profile) => void }) {
  const [busy, setBusy] = useState(false);
  const [holderName, setHolderName] = useState(profile.name);
  const [number, setNumber] = useState("");
  const [expiry, setExpiry] = useState("");
  const [ccv, setCcv] = useState("");
  const [cpf, setCpf] = useState(profile.cpf ? maskCpf(profile.cpf) : "");
  const [email, setEmail] = useState(profile.email ?? "");
  const [postalCode, setPostalCode] = useState("");
  const [addressNumber, setAddressNumber] = useState("");

  async function saveCard() {
    const [month, year] = expiry.split("/");
    setBusy(true);
    try {
      await apiPost("/api/player/payment/card", {
        holderName,
        number,
        expiryMonth: month ?? "",
        expiryYear: year?.length === 2 ? `20${year}` : year ?? "",
        ccv,
        cpf,
        email: email || null,
        postalCode,
        addressNumber,
      });
      setNumber("");
      setCcv("");
      onSaved(await apiGet<Profile>("/api/player/me"));
      toast.success("Cartão salvo. O número não fica na SFL.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar o cartão.");
    } finally {
      setBusy(false);
    }
  }

  async function pix() {
    setBusy(true);
    try {
      onSaved(await apiPost<Profile>("/api/player/payment/pix"));
      toast.success("Pix escolhido para a mensalidade.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  async function auto(enabled: boolean) {
    setBusy(true);
    try {
      onSaved(await apiPost<Profile>("/api/player/payment/auto", { enabled }));
      toast.success(enabled ? "Mensalidade automática ligada." : "Mensalidade automática desligada.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {profile.hasCard
          ? `Cartão ${profile.cardBrand || ""} final ${profile.cardLast4}.`
          : "Nenhum cartão salvo."}{" "}
        A SFL guarda só o token do Asaas e os 4 últimos dígitos.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant={profile.method === "PIX" ? "default" : "outline"} disabled={busy} onClick={() => void pix()}>
          Pix
        </Button>
        <Button type="button" variant={profile.autoChargeCard ? "default" : "outline"} disabled={busy || !profile.hasCard} onClick={() => void auto(!profile.autoChargeCard)}>
          {profile.autoChargeCard ? "Automático ligado" : "Mensalidade no cartão"}
        </Button>
      </div>
      <form
        className="space-y-3 rounded-2xl border border-border/60 p-4"
        onSubmit={(event) => {
          event.preventDefault();
          void saveCard();
        }}
      >
        <h2 className="font-semibold">Cadastrar cartão</h2>
        <Field label="Nome impresso" id="card-name">
          <Input id="card-name" value={holderName} onChange={(event) => setHolderName(event.target.value)} required />
        </Field>
        <Field label="Número" id="card-number">
          <Input id="card-number" inputMode="numeric" autoComplete="cc-number" value={number} onChange={(event) => setNumber(event.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Validade" id="card-exp">
            <Input id="card-exp" placeholder="MM/AA" autoComplete="cc-exp" value={expiry} onChange={(event) => setExpiry(event.target.value)} required />
          </Field>
          <Field label="CVV" id="card-cvv">
            <Input id="card-cvv" inputMode="numeric" autoComplete="cc-csc" value={ccv} onChange={(event) => setCcv(event.target.value)} required />
          </Field>
        </div>
        <Field label="CPF do titular" id="card-cpf">
          <Input id="card-cpf" inputMode="numeric" value={cpf} onChange={(event) => setCpf(maskCpf(event.target.value))} required />
        </Field>
        <Field label="E-mail" id="card-email">
          <Input id="card-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="CEP" id="card-cep">
            <Input id="card-cep" inputMode="numeric" value={postalCode} onChange={(event) => setPostalCode(event.target.value)} required />
          </Field>
          <Field label="Número" id="card-addr">
            <Input id="card-addr" value={addressNumber} onChange={(event) => setAddressNumber(event.target.value)} required />
          </Field>
        </div>
        <Button type="submit" className="w-full min-h-12" disabled={busy}>Salvar cartão</Button>
      </form>
    </div>
  );
}

function FeesSection({ hasCard }: { hasCard: boolean }) {
  const [charges, setCharges] = useState<Charge[] | null>(null);
  const [pix, setPix] = useState<{ id: string; image: string | null; payload: string | null; invoiceUrl: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<{ charges: Charge[] }>("/api/player/charges")
      .then((data) => setCharges(data.charges))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Não foi possível carregar."));
  }, []);

  async function pay(id: string, method: "PIX" | "CREDIT_CARD") {
    try {
      const result = await apiPost<{
        invoiceUrl?: string | null;
        pix?: { encodedImage: string | null; payload: string | null };
        status?: string;
      }>(`/api/player/charges/${id}/pay`, { method });
      if (method === "CREDIT_CARD") {
        toast.success("Pagamento enviado ao cartão.");
        const fresh = await apiGet<{ charges: Charge[] }>("/api/player/charges");
        setCharges(fresh.charges);
        return;
      }
      setPix({
        id,
        image: result.pix?.encodedImage ?? null,
        payload: result.pix?.payload ?? null,
        invoiceUrl: result.invoiceUrl ?? null,
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível pagar.");
    }
  }

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!charges) return <p className="text-sm text-muted-foreground">Carregando mensalidades…</p>;
  if (charges.length === 0) return <p className="text-sm text-muted-foreground">Nenhuma mensalidade lançada ainda.</p>;

  return (
    <ul className="space-y-3">
      {charges.map((charge) => (
        <li key={charge.id} className="rounded-2xl border border-border/60 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <p className="font-semibold">{charge.month ?? charge.dueDate}</p>
            <p className="font-black">{money(charge.valueCents)}</p>
          </div>
          <p className="text-sm text-muted-foreground">{STATUS_LABEL[charge.status] ?? charge.status}</p>
          {charge.canPay ? (
            <div className="mt-3 grid grid-cols-2 gap-2">
              <Button type="button" variant="outline" onClick={() => void pay(charge.id, "PIX")}>Pix</Button>
              <Button type="button" disabled={!hasCard} onClick={() => void pay(charge.id, "CREDIT_CARD")}>Cartão salvo</Button>
            </div>
          ) : null}
          {pix?.id === charge.id ? (
            <div className="mt-3 space-y-2">
              {pix.image ? (
                <img
                  alt="QR Code Pix"
                  className="mx-auto h-48 w-48 rounded-xl bg-white p-2"
                  src={pix.image.startsWith("data:") ? pix.image : `data:image/png;base64,${pix.image}`}
                />
              ) : null}
              {pix.payload ? (
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  onClick={() => {
                    void navigator.clipboard.writeText(pix.payload || "");
                    toast.success("Código Pix copiado.");
                  }}
                >
                  Copiar código Pix
                </Button>
              ) : null}
              {pix.invoiceUrl ? (
                <a className="block text-center text-sm font-semibold text-primary underline" href={pix.invoiceUrl} target="_blank" rel="noreferrer">
                  Abrir fatura
                </a>
              ) : null}
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

function StoreSection() {
  const [store, setStore] = useState<StoreView | null>(null);
  const [error, setError] = useState<string | null>(null);

  function load() {
    apiGet<StoreView>("/api/player/store")
      .then(setStore)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Não foi possível carregar a loja."));
  }

  useEffect(() => {
    load();
  }, []);

  async function buy(productId: string, method: "PIX" | "CREDIT_CARD") {
    try {
      const result = await apiPost<{ invoiceUrl: string | null; status: string }>("/api/player/store/orders", {
        productId,
        method,
      });
      toast.success(result.status === "paid" ? "Compra paga." : "Cobrança aberta.");
      if (result.invoiceUrl) window.open(result.invoiceUrl, "_blank", "noopener");
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível comprar.");
    }
  }

  async function interest(productId: string) {
    try {
      await apiPost("/api/player/store/interests", { productId });
      toast.success("Pedido Quero a minha registrado.");
      load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Não foi possível pedir.");
    }
  }

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!store) return <p className="text-sm text-muted-foreground">Carregando a loja…</p>;

  return (
    <div className="space-y-6">
      <section className="space-y-2">
        <h2 className="font-semibold">Quero a minha</h2>
        {store.interests.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhum pedido seu ainda.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {store.interests.map((item) => (
              <li key={item.id} className="rounded-xl border border-border/60 px-3 py-2">{item.productName}</li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Pedidos pagos</h2>
        {store.orders.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nenhuma compra no portal.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {store.orders.map((order) => (
              <li key={order.id} className="rounded-xl border border-border/60 px-3 py-2">
                {order.productName} · {money(order.valueCents)} · {order.status === "paid" ? "Pago" : order.status === "canceled" ? "Cancelado" : "Pendente"}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="font-semibold">Produtos</h2>
        {store.products.map((product) => (
          <article key={product.id} className="rounded-2xl border border-border/60 p-4">
            <p className="font-semibold">{product.name}</p>
            <p className="text-xs text-muted-foreground">{product.teamName}</p>
            <p className="mt-1 text-sm">{product.priceCents == null ? "Preço a combinar" : money(product.priceCents)}</p>
            {product.externalUrl ? (
              <a className="mt-3 inline-block text-sm font-semibold text-primary underline" href={product.externalUrl} target="_blank" rel="noreferrer">
                Abrir loja
              </a>
            ) : product.canBuyHere ? (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button type="button" variant="outline" onClick={() => void buy(product.id, "PIX")}>Pix</Button>
                <Button type="button" onClick={() => void buy(product.id, "CREDIT_CARD")}>Cartão</Button>
              </div>
            ) : (
              <Button type="button" className="mt-3" variant="outline" onClick={() => void interest(product.id)}>
                Quero a minha
              </Button>
            )}
          </article>
        ))}
      </section>
    </div>
  );
}

function MetricsSection() {
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiGet<Metrics>("/api/player/metrics")
      .then(setMetrics)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : "Não foi possível carregar."));
  }, []);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!metrics) return <p className="text-sm text-muted-foreground">Carregando métricas…</p>;

  const cards = [
    ["Gols", String(metrics.goals)],
    ["Assistências", String(metrics.assists)],
    ["Jogos", String(metrics.games)],
    ["Nota média", metrics.averageRating == null ? "Sem notas" : metrics.averageRating.toFixed(2).replace(".", ",")],
    ["Amarelos", String(metrics.yellowCards)],
    ["Vermelhos", String(metrics.redCards)],
    ["Presenças lançadas", String(metrics.presenceMarks)],
    [
      `Comunidade ${metrics.community.monthLabel}`,
      metrics.community.position
        ? `${metrics.community.position}º · ${metrics.community.points} pts`
        : `${metrics.community.points} pts`,
    ],
  ];

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Só o que o campeonato já registra: súmula, notas e a Comunidade do mês.
      </p>
      <ul className="grid grid-cols-2 gap-2">
        {cards.map(([label, value]) => (
          <li key={label} className="rounded-2xl border border-border/60 bg-card p-3">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{label}</p>
            <p className="mt-1 text-xl font-black">{value}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Field({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      {children}
    </div>
  );
}
