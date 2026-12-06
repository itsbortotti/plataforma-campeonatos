"use client";

import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { CalendarIcon, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { API_URL } from "@/lib/api";
import { MatchArt, matchArtSrc } from "@/components/match/MatchArt";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { updateMatchInfo } from "@/app/admin/partidas/[id]/actions";
import { kickoffTimeValue, matchCalendarDate } from "@/lib/format-date";
import type { MatchWithTeams } from "@/lib/queries";

function calendarKey(date: Date | undefined): string {
  if (!date) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

interface Props {
  match: MatchWithTeams;
}

export function MatchInfoEditor({ match }: Props) {
  const [round, setRound] = useState(String(match.round));
  const [date, setDate] = useState<Date | undefined>(
    matchCalendarDate(match.date, match.hasKickoffTime),
  );
  const [kickoffTime, setKickoffTime] = useState(
    kickoffTimeValue(match.date, match.hasKickoffTime),
  );
  const [venue, setVenue] = useState(match.venue);
  const [youtubeUrl, setYoutubeUrl] = useState(match.youtubeUrl ?? "");
  const [thumbnailUrl, setThumbnailUrl] = useState(match.thumbnailUrl ?? "");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [isPending, startTransition] = useTransition();

  const savedTime = kickoffTimeValue(match.date, match.hasKickoffTime);
  const savedDay = calendarKey(matchCalendarDate(match.date, match.hasKickoffTime));
  const hasChanges =
    round !== String(match.round) ||
    calendarKey(date) !== savedDay ||
    kickoffTime !== savedTime ||
    venue !== match.venue ||
    (youtubeUrl || null) !== (match.youtubeUrl || null);

  async function saveThumbnail(next: string | null) {
    setUploading(true);
    try {
      const result = await updateMatchInfo({
        matchId: match.id,
        thumbnailUrl: next,
      });
      if (!result.success) throw new Error(result.error ?? "Erro ao salvar");
      setThumbnailUrl(next ?? "");
      toast.success(next ? "Miniatura salva." : "Miniatura removida.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro ao salvar a miniatura");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function uploadThumbnail(file: File) {
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`${API_URL}/api/storage/match-thumbnail`, {
        method: "POST",
        body: fd,
        credentials: "include",
      });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!res.ok || !data.url) {
        throw new Error(data.error ?? "Falha no upload");
      }
      setUploading(false);
      await saveThumbnail(data.url);
    } catch (e) {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
      toast.error(e instanceof Error ? e.message : "Falha no upload");
    }
  }

  function handleSave() {
    if (!date) {
      toast.error("Selecione uma data.");
      return;
    }

    const pad = (n: number) => String(n).padStart(2, "0");
    const dateStr = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

    startTransition(async () => {
      const result = await updateMatchInfo({
        matchId: match.id,
        round: parseInt(round, 10),
        date: dateStr,
        kickoffTime: kickoffTime || null,
        venue: venue.trim(),
        youtubeUrl: youtubeUrl.trim() || null,
      });
      if (result.success) {
        toast.success("Partida atualizada.");
      } else {
        toast.error(result.error ?? "Erro ao atualizar.");
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <div className="space-y-2">
          <Label className="text-xs">Rodada</Label>
          <Input
            type="number"
            min={1}
            value={round}
            onChange={(e) => setRound(e.target.value)}
          />
          <p className="text-[11px] text-muted-foreground">
            Só esta partida. As seguintes não mudam de número.
          </p>
        </div>
        <div className="space-y-2">
          <Label className="text-xs">Horário (Brasília)</Label>
          <Input
            type="time"
            value={kickoffTime}
            onChange={(e) => setKickoffTime(e.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label className="text-xs">Data</Label>
          <Popover>
            <PopoverTrigger
              render={
                <Button
                  variant="outline"
                  data-empty={!date}
                  className="w-full justify-start text-left font-normal data-[empty=true]:text-muted-foreground"
                />
              }
            >
              <CalendarIcon className="mr-2 h-4 w-4" />
              {date
                ? format(date, "dd/MM/yyyy", { locale: ptBR })
                : "Selecione..."}
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0">
              <Calendar
                mode="single"
                selected={date}
                onSelect={setDate}
                defaultMonth={date}
                locale={ptBR}
              />
            </PopoverContent>
          </Popover>
        </div>
        <div className="space-y-2">
          <Label className="text-xs">Local</Label>
          <Input
            placeholder="CDC UCRA"
            value={venue}
            onChange={(e) => setVenue(e.target.value)}
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label className="text-xs">YouTube (opcional)</Label>
        <Input
          type="url"
          placeholder="https://youtube.com/watch?v=..."
          value={youtubeUrl}
          onChange={(e) => setYoutubeUrl(e.target.value)}
        />
      </div>
      <div className="space-y-2">
        <Label className="text-xs">Miniatura (opcional)</Label>
        <div className="flex flex-wrap items-center gap-3">
          {matchArtSrc(thumbnailUrl) ? (
            <span className="relative block h-16 w-28 overflow-hidden rounded-lg bg-muted">
              <MatchArt
                src={matchArtSrc(thumbnailUrl)!}
                alt=""
                sizes="112px"
                className="object-cover"
              />
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Sem imagem.</span>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="text-xs"
            disabled={uploading}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadThumbnail(file);
            }}
          />
          {thumbnailUrl ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={uploading}
              onClick={() => void saveThumbnail(null)}
            >
              Remover
            </Button>
          ) : null}
        </div>
      </div>
      {hasChanges ? (
        <div className="flex justify-end">
          <Button size="sm" onClick={handleSave} disabled={isPending}>
            <Save className="h-3.5 w-3.5 mr-1" />
            {isPending ? "Salvando..." : "Salvar alterações"}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
