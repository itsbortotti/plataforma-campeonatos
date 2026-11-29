import { prisma } from "../core/prisma.js";
import {
  DEFAULT_SPONSORS,
  parseSponsors,
  type SponsorDto,
} from "./sponsor-brand.js";

export type { SponsorCardBackground, SponsorDto } from "./sponsor-brand.js";
export {
  DEFAULT_SPONSORS,
  parseSponsors,
  sanitizeSponsorLink,
} from "./sponsor-brand.js";

export type SystemSettingsDto = {
  siteName: string;
  tagline: string;
  description: string | null;
  logoUrl: string | null;
  supportEmail: string | null;
  footerText: string | null;
  masterLabel: string;
  sponsors: SponsorDto[];
};

function withDefaultSponsors(sponsors: SponsorDto[]): SponsorDto[] {
  const byId = new Map(sponsors.map((s) => [s.id, s]));
  const merged = [...sponsors];
  for (const def of DEFAULT_SPONSORS) {
    if (!byId.has(def.id)) {
      merged.push(def);
      byId.set(def.id, def);
    }
  }
  return merged;
}

const DEFAULTS: SystemSettingsDto = {
  siteName: "SFL",
  tagline: "Plataforma de campeonatos",
  description:
    "Hub de campeonatos: classificação, calendário, elencos e estatísticas.",
  logoUrl: null,
  supportEmail: null,
  footerText: null,
  masterLabel: "Master",
  sponsors: DEFAULT_SPONSORS,
};

function mapRow(row: {
  siteName: string;
  tagline: string;
  description: string | null;
  logoUrl: string | null;
  supportEmail: string | null;
  footerText: string | null;
  masterLabel: string;
  sponsorsJson: unknown;
}): SystemSettingsDto {
  return {
    siteName: row.siteName,
    tagline: row.tagline,
    description: row.description,
    logoUrl: row.logoUrl,
    supportEmail: row.supportEmail,
    footerText: row.footerText,
    masterLabel: row.masterLabel,
    sponsors: parseSponsors(row.sponsorsJson),
  };
}

export async function getSystemSettings(): Promise<SystemSettingsDto> {
  const existing = await prisma.systemSettings.findUnique({
    where: { id: "default" },
  });

  if (!existing) {
    const created = await prisma.systemSettings.create({
      data: {
        id: "default",
        sponsorsJson: DEFAULT_SPONSORS,
      },
    });
    return mapRow(created);
  }

  const mapped = mapRow(existing);
  // Sem lista salva → grava os padrão (já usados na home).
  if (mapped.sponsors.length === 0) {
    const seeded = await prisma.systemSettings.update({
      where: { id: "default" },
      data: { sponsorsJson: DEFAULT_SPONSORS },
    });
    return mapRow(seeded);
  }

  // Inclui patrocinadores padrão novos (ex.: Altivon) sem apagar os já salvos.
  const merged = withDefaultSponsors(mapped.sponsors);
  if (merged.length !== mapped.sponsors.length) {
    const saved = await prisma.systemSettings.update({
      where: { id: "default" },
      data: { sponsorsJson: merged },
    });
    return mapRow(saved);
  }

  return mapped;
}

export async function updateSystemSettings(
  patch: Partial<Omit<SystemSettingsDto, "sponsors">> & {
    sponsors?: unknown;
  },
): Promise<SystemSettingsDto> {
  await getSystemSettings();
  const updated = await prisma.systemSettings.update({
    where: { id: "default" },
    data: {
      ...(patch.siteName !== undefined
        ? { siteName: patch.siteName.trim() || DEFAULTS.siteName }
        : {}),
      ...(patch.tagline !== undefined
        ? { tagline: patch.tagline.trim() || DEFAULTS.tagline }
        : {}),
      ...(patch.description !== undefined
        ? { description: patch.description?.trim() || null }
        : {}),
      ...(patch.logoUrl !== undefined ? { logoUrl: patch.logoUrl } : {}),
      ...(patch.supportEmail !== undefined
        ? { supportEmail: patch.supportEmail?.trim() || null }
        : {}),
      ...(patch.footerText !== undefined
        ? { footerText: patch.footerText?.trim() || null }
        : {}),
      ...(patch.masterLabel !== undefined
        ? { masterLabel: patch.masterLabel.trim() || DEFAULTS.masterLabel }
        : {}),
      ...(patch.sponsors !== undefined
        ? { sponsorsJson: parseSponsors(patch.sponsors) }
        : {}),
    },
  });
  return mapRow(updated);
}
