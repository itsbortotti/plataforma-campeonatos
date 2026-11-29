import { describe, expect, it } from "vitest";
import {
  parseSponsors,
  sanitizeSponsorImage,
  sanitizeSponsorLink,
  sponsorCardBackground,
} from "./sponsor-brand.js";

describe("logos de patrocinadores", () => {
  it("mantém só links http(s) sem credencial", () => {
    expect(sanitizeSponsorLink("https://www.altivon.com.br")).toBe(
      "https://www.altivon.com.br",
    );
    expect(sanitizeSponsorLink("  http://exemplo.com/loja  ")).toBe(
      "http://exemplo.com/loja",
    );
    expect(sanitizeSponsorLink("javascript:alert(1)")).toBeNull();
    expect(sanitizeSponsorLink("https://user:senha@evil.test")).toBeNull();
    expect(sanitizeSponsorLink("/interno")).toBeNull();
    expect(sanitizeSponsorLink(null)).toBeNull();
    expect(sanitizeSponsorLink("")).toBeNull();
  });

  it("aceita caminho local ou http(s) na imagem e recusa o resto", () => {
    expect(sanitizeSponsorImage("/patrocinadores/wsbc.png")).toBe(
      "/patrocinadores/wsbc.png",
    );
    expect(sanitizeSponsorImage("https://cdn.exemplo.com/logo.png")).toBe(
      "https://cdn.exemplo.com/logo.png",
    );
    expect(sanitizeSponsorImage("javascript:alert(1)")).toBeNull();
    expect(sanitizeSponsorImage("//evil.test/logo.png")).toBeNull();
    expect(sanitizeSponsorImage("data:image/svg+xml,xxx")).toBeNull();
  });

  it("usa fundo claro por padrão e escuro na Altivon e no WSBC quando o campo falta", () => {
    expect(sponsorCardBackground("altivon", undefined)).toBe("dark");
    expect(sponsorCardBackground("altivon", "light")).toBe("light");
    expect(sponsorCardBackground("wsbc", undefined)).toBe("dark");
    expect(sponsorCardBackground("wsbc", "light")).toBe("light");
    expect(sponsorCardBackground("novo", "dark")).toBe("dark");
    expect(sponsorCardBackground("novo", "azul")).toBe("light");
  });

  it("normaliza a lista salva sem apagar a escolha explícita de fundo", () => {
    const parsed = parseSponsors([
      {
        id: "wsbc",
        name: "WSBC",
        imageUrl: "/patrocinadores/wsbc.png",
        linkUrl: null,
      },
      {
        id: "wsbc-claro",
        name: "WSBC claro",
        imageUrl: "/patrocinadores/wsbc.png",
        linkUrl: "javascript:alert(1)",
        cardBackground: "light",
      },
      { name: "", imageUrl: "/x.png" },
      {
        name: "Sem id",
        imageUrl: "https://cdn.exemplo.com/logo.png",
        linkUrl: "https://exemplo.com",
      },
    ]);

    expect(parsed[0]).toMatchObject({
      id: "wsbc",
      cardBackground: "dark",
      linkUrl: null,
    });
    expect(parsed[1]).toMatchObject({
      id: "wsbc-claro",
      cardBackground: "light",
      linkUrl: null,
    });
    const altivon = parseSponsors([
      {
        id: "altivon",
        name: "Altivon",
        imageUrl: "/patrocinadores/altivon.png",
        linkUrl: "https://www.altivon.com.br",
        cardBackground: "light",
      },
    ]);
    expect(altivon[0]?.cardBackground).toBe("light");
    const altivonUnset = parseSponsors([
      {
        id: "altivon",
        name: "Altivon",
        imageUrl: "/patrocinadores/altivon.png",
        linkUrl: null,
      },
    ]);
    expect(altivonUnset[0]?.cardBackground).toBe("dark");
    expect(parsed[2]?.id).toEqual(expect.any(String));
    expect(parsed[2]).toMatchObject({
      name: "Sem id",
      cardBackground: "light",
      linkUrl: "https://exemplo.com",
    });
    expect(parsed).toHaveLength(3);
  });
});
