"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ProductMockup } from "@/components/store/ProductMockup";
import { updateStoreProduct } from "@/app/admin/loja/actions";
import {
  LEAGUE_CREST_FALLBACK,
  STORE_KIND_LABEL,
  formatBrlFrom,
  formatInterestDate,
  type AdminStoreProduct,
  type StoreAdminData,
  type StoreScope,
} from "@/lib/store";

type Draft = {
  name: string;
  description: string;
  priceFrom: string;
  externalUrl: string;
  active: boolean;
  sortOrder: string;
};

function priceField(priceFrom: string | null) {
  if (!priceFrom) return "";
  return priceFrom.replace(".", ",");
}

function draftOf(product: AdminStoreProduct): Draft {
  return {
    name: product.name,
    description: product.description,
    priceFrom: priceField(product.priceFrom),
    externalUrl: product.externalUrl ?? "",
    active: product.active,
    sortOrder: String(product.sortOrder),
  };
}

function scopeLogo(scope: StoreScope) {
  if (scope.logoUrl) return scope.logoUrl;
  if (scope.id == null) return LEAGUE_CREST_FALLBACK;
  return null;
}

export function StoreAdmin({ data }: { data: StoreAdminData }) {
  const sections = [data.league, ...data.teams];
  return (
    <Tabs defaultValue="produtos">
      <TabsList className="flex h-auto w-full flex-wrap justify-start">
        <TabsTrigger value="produtos">Produtos</TabsTrigger>
        <TabsTrigger value="interesses">
          Interesses ({data.interests.length})
        </TabsTrigger>
      </TabsList>
      <TabsContent value="produtos" className="space-y-3 pt-4">
        {sections.map((scope) => {
          const products = data.products
            .filter((product) => product.teamId === scope.id)
            .slice()
            .sort(
              (a, b) =>
                a.sortOrder - b.sortOrder ||
                a.name.localeCompare(b.name, "pt-BR"),
            );
          const active = products.filter((product) => product.active).length;
          return (
            <details
              key={scope.id ?? "liga"}
              open={scope.id == null}
              className="rounded-xl bg-card ring-1 ring-foreground/10"
            >
              <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">
                {scope.name}
                <span className="ml-2 font-normal text-muted-foreground">
                  {active} de {products.length} ativos
                </span>
              </summary>
              <div className="space-y-4 border-t border-border/40 p-4">
                {products.map((product) => (
                  <ProductEditor
                    key={product.id}
                    product={product}
                    scope={scope}
                  />
                ))}
              </div>
            </details>
          );
        })}
      </TabsContent>
      <TabsContent value="interesses" className="space-y-4 pt-4">
        <InterestTable rows={data.interests} />
      </TabsContent>
    </Tabs>
  );
}

function ProductEditor({
  product,
  scope,
}: {
  product: AdminStoreProduct;
  scope: StoreScope;
}) {
  const router = useRouter();
  const [draft, setDraft] = useState<Draft>(() => draftOf(product));
  const [saving, setSaving] = useState(false);
  const shownPrice = formatBrlFrom(
    draft.priceFrom.trim() ? draft.priceFrom.replace(",", ".") : null,
  );

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  async function save() {
    const order = Number(draft.sortOrder);
    if (!Number.isInteger(order) || order < 0 || order > 999) {
      toast.error("A ordem é um número de 0 a 999.");
      return;
    }
    setSaving(true);
    const result = await updateStoreProduct(product.id, {
      name: draft.name.trim(),
      description: draft.description.trim(),
      priceFrom: draft.priceFrom.trim() || null,
      externalUrl: draft.externalUrl.trim() || null,
      active: draft.active,
      sortOrder: order,
    });
    setSaving(false);
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    toast.success("Produto atualizado.");
    router.refresh();
  }

  return (
    <div className="grid gap-4 rounded-xl bg-background/40 p-3 ring-1 ring-foreground/10 md:grid-cols-[7.5rem_1fr]">
      <div className="mx-auto w-full max-w-[7.5rem]">
        <ProductMockup
          kind={product.kind}
          name={product.name}
          scopeName={scope.name}
          primaryColor={scope.primaryColor}
          secondaryColor={scope.secondaryColor}
          logoUrl={scopeLogo(scope)}
          shortName={scope.shortName}
        />
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span className="rounded-full bg-accent px-2 py-0.5 font-semibold text-foreground">
            {STORE_KIND_LABEL[product.kind]}
          </span>
          <span>
            {product.interestCount}{" "}
            {product.interestCount === 1 ? "interesse" : "interesses"}
          </span>
          {shownPrice ? <span>Na vitrine: a partir de {shownPrice}</span> : null}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${product.id}-nome`}>Nome</Label>
            <Input
              id={`${product.id}-nome`}
              value={draft.name}
              onChange={(event) => set("name", event.target.value)}
              maxLength={80}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${product.id}-ordem`}>Ordem</Label>
            <Input
              id={`${product.id}-ordem`}
              value={draft.sortOrder}
              onChange={(event) => set("sortOrder", event.target.value)}
              inputMode="numeric"
            />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${product.id}-descricao`}>Descrição</Label>
          <Textarea
            id={`${product.id}-descricao`}
            value={draft.description}
            onChange={(event) => set("description", event.target.value)}
            maxLength={400}
          />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`${product.id}-preco`}>Preço a partir de</Label>
            <Input
              id={`${product.id}-preco`}
              value={draft.priceFrom}
              onChange={(event) => set("priceFrom", event.target.value)}
              inputMode="decimal"
              placeholder="vazio"
            />
            <p className="text-xs text-muted-foreground">
              Deixe vazio até a WĒV passar o valor.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${product.id}-link`}>Link de compra (WĒV)</Label>
            <Input
              id={`${product.id}-link`}
              value={draft.externalUrl}
              onChange={(event) => set("externalUrl", event.target.value)}
              placeholder="https://"
              inputMode="url"
            />
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={draft.active}
              onChange={(event) => set("active", event.target.checked)}
            />
            Ativo na vitrine
            <span className="text-xs text-muted-foreground">
              {draft.active
                ? draft.externalUrl.trim()
                  ? "O botão abre a WĒV."
                  : "O botão vira Quero a minha."
                : "O botão fica Em breve."}
            </span>
          </label>
          <Button type="button" onClick={() => void save()} disabled={saving}>
            {saving ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </div>
    </div>
  );
}

function InterestTable({ rows }: { rows: StoreAdminData["interests"] }) {
  const [exporting, setExporting] = useState(false);

  async function download() {
    setExporting(true);
    try {
      const response = await fetch("/api/admin/store/interests.csv", {
        credentials: "include",
      });
      if (!response.ok) {
        toast.error("Não foi possível exportar os interesses.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "interesses-loja-sfl.csv";
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Não foi possível exportar os interesses.");
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex justify-end">
        <Button
          type="button"
          variant="outline"
          onClick={() => void download()}
          disabled={exporting}
        >
          <Download />
          {exporting ? "Exportando..." : "Exportar CSV"}
        </Button>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nenhum interesse ainda. Ele aparece quando alguém clica em Quero a minha.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl ring-1 ring-foreground/10">
          <table className="w-full min-w-[46rem] text-left text-sm">
            <thead className="bg-accent/40 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-3 py-2 font-semibold">Data</th>
                <th className="px-3 py-2 font-semibold">Nome</th>
                <th className="px-3 py-2 font-semibold">Telefone</th>
                <th className="px-3 py-2 font-semibold">Time</th>
                <th className="px-3 py-2 font-semibold">Produto</th>
                <th className="px-3 py-2 font-semibold">Tamanho</th>
                <th className="px-3 py-2 font-semibold">Nome na peça</th>
                <th className="px-3 py-2 font-semibold">Número</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-t border-border/40">
                  <td className="px-3 py-2 whitespace-nowrap">
                    {formatInterestDate(row.createdAt)}
                  </td>
                  <td className="px-3 py-2">{row.buyerName}</td>
                  <td className="px-3 py-2 whitespace-nowrap">{row.phone}</td>
                  <td className="px-3 py-2">{row.teamName ?? "—"}</td>
                  <td className="px-3 py-2">{row.productLabel}</td>
                  <td className="px-3 py-2">{row.size ?? "—"}</td>
                  <td className="px-3 py-2">{row.customName ?? "—"}</td>
                  <td className="px-3 py-2">{row.customNumber ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
