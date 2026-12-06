import { describe, expect, it } from "vitest";
import {
  DEFAULT_SPONSORS,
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
    expect(sanitizeSponsorImage("/patrocinadores/pelo-nobre.jpeg")).toBe(
      "/patrocinadores/pelo-nobre.jpeg",
    );
    expect(sanitizeSponsorImage("https://cdn.exemplo.com/logo.png")).toBe(
      "https://cdn.exemplo.com/logo.png",
    );
    expect(sanitizeSponsorImage("javascript:alert(1)")).toBeNull();
    expect(sanitizeSponsorImage("//evil.test/logo.png")).toBeNull();
    expect(sanitizeSponsorImage("data:image/svg+xml,xxx")).toBeNull();
  });

  it("não traz o WSBC e coloca Pelo Nobre logo depois do Docinho", () => {
    const ids = DEFAULT_SPONSORS.map((sponsor) => sponsor.id);
    expect(ids).not.toContain("wsbc");
    expect(ids.slice(0, 3)).toEqual(["docinho", "pelo-nobre", "l3ms"]);
    expect(DEFAULT_SPONSORS[1]).toMatchObject({
      name: "Pelo Nobre Pet Spa",
      imageUrl: "/patrocinadores/pelo-nobre.jpeg",
      cardBackground: "dark",
    });
  });

  it("usa fundo claro por padrão e escuro na Altivon e no Pelo Nobre quando o campo falta", () => {
    expect(sponsorCardBackground("altivon", undefined)).toBe("dark");
    expect(sponsorCardBackground("altivon", "light")).toBe("light");
    expect(sponsorCardBackground("pelo-nobre", undefined)).toBe("dark");
    expect(sponsorCardBackground("pelo-nobre", "light")).toBe("light");
    expect(sponsorCardBackground("wsbc", undefined)).toBe("light");
    expect(sponsorCardBackground("novo", "dark")).toBe("dark");
    expect(sponsorCardBackground("novo", "azul")).toBe("light");
  });

  it("normaliza a lista salva sem apagar a escolha explícita de fundo", () => {
    const parsed = parseSponsors([
      {
        id: "pelo-nobre",
        name: "Pelo Nobre Pet Spa",
        imageUrl: "/patrocinadores/pelo-nobre.jpeg",
        linkUrl: null,
      },
      {
        id: "pelo-nobre-claro",
        name: "Pelo Nobre claro",
        imageUrl: "/patrocinadores/pelo-nobre.jpeg",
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
      id: "pelo-nobre",
      cardBackground: "dark",
      linkUrl: null,
    });
    expect(parsed[1]).toMatchObject({
      id: "pelo-nobre-claro",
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
