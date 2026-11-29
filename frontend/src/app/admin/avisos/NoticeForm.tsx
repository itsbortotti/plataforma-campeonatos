"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { apiDelete, apiPost } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export type NoticeRow = {
  id: string;
  title: string;
  body: string;
  active: boolean;
  expiresAt: string;
};

export function NoticeForm({ notices }: { notices: NoticeRow[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const expires = String(data.get("expiresAt") ?? "");
      await apiPost("/api/admin/notices", {
        title: String(data.get("title") ?? ""),
        body: String(data.get("body") ?? ""),
        expiresAt: new Date(`${expires}T23:59:00-03:00`).toISOString(),
      });
      toast.success("Aviso publicado.");
      event.currentTarget.reset();
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível publicar.");
    } finally {
      setBusy(false);
    }
  }

  async function archive(id: string) {
    setBusy(true);
    try {
      await apiDelete(`/api/admin/notices/${id}`);
      toast.success("Aviso tirado do ar.");
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível tirar do ar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <form className="space-y-3 rounded-2xl border border-border/60 bg-card p-4" onSubmit={(event) => void create(event)}>
        <div className="space-y-1">
          <Label htmlFor="notice-title">Título</Label>
          <Input id="notice-title" name="title" maxLength={120} required />
        </div>
        <div className="space-y-1">
          <Label htmlFor="notice-body">Texto</Label>
          <textarea id="notice-body" name="body" required maxLength={500} className="min-h-24 w-full rounded-md border border-input bg-background px-3 py-2 text-sm" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="notice-expires">Válido até</Label>
          <Input id="notice-expires" name="expiresAt" type="date" required />
        </div>
        <Button type="submit" className="min-h-11" disabled={busy}>Publicar aviso</Button>
      </form>
      <ul className="space-y-3">
        {notices.map((notice) => (
          <li key={notice.id} className="rounded-2xl border border-border/60 p-4">
            <p className="font-black">{notice.title}</p>
            <p className="text-sm text-muted-foreground">{notice.body}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {notice.active ? "No ar" : "Encerrado"} · até {notice.expiresAt.slice(0, 10)}
            </p>
            {notice.active ? (
              <Button type="button" variant="outline" className="mt-3 min-h-11" disabled={busy} onClick={() => void archive(notice.id)}>
                Tirar do ar
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
