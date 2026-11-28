"use client";

import { useId, useState, type ReactNode } from "react";

type Kind = "jersey" | "jacket" | "cap" | "bottle";

type Props = {
  kind: Kind;
  name: string;
  scopeName: string;
  primaryColor: string;
  secondaryColor: string;
  logoUrl?: string | null;
  shortName: string;
};

function hexToRgb(hex: string): [number, number, number] | null {
  const raw = hex.trim().replace("#", "");
  const full =
    raw.length === 3
      ? raw
          .split("")
          .map((char) => char + char)
          .join("")
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return null;
  return [
    Number.parseInt(full.slice(0, 2), 16),
    Number.parseInt(full.slice(2, 4), 16),
    Number.parseInt(full.slice(4, 6), 16),
  ];
}

function luminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  return (rgb[0] * 299 + rgb[1] * 587 + rgb[2] * 114) / 1000;
}

function safeHex(value: string, fallback: string) {
  return hexToRgb(value) ? value : fallback;
}

function inkOn(background: string, preferred: string) {
  if (Math.abs(luminance(background) - luminance(preferred)) >= 90) {
    return preferred;
  }
  return luminance(background) > 160 ? "#1C2F68" : "#FFFFFF";
}

function Crest({
  clipId,
  logoUrl,
  initials,
  primary,
  trim,
}: {
  clipId: string;
  logoUrl?: string | null;
  initials: string;
  primary: string;
  trim: string;
}) {
  const [broken, setBroken] = useState(false);
  const showLogo = Boolean(logoUrl) && !broken;
  const ink = inkOn(primary, trim);
  const plate = luminance(trim) > 180 ? trim : "#F4F7FB";
  return (
    <g>
      <path
        d="M20 2 L36 8 V24 C36 34 20 42 20 42 C20 42 4 34 4 24 V8 Z"
        fill={trim}
      />
      <path
        d="M20 5 L33 10 V23.5 C33 31.5 20 38 20 38 C20 38 7 31.5 7 23.5 V10 Z"
        fill={showLogo ? plate : primary}
      />
      {showLogo ? (
        <image
          href={logoUrl ?? undefined}
          x="9"
          y="12"
          width="22"
          height="22"
          preserveAspectRatio="xMidYMid meet"
          clipPath={`url(#${clipId})`}
          onError={() => setBroken(true)}
        />
      ) : (
        <text
          x="20"
          y="26"
          textAnchor="middle"
          fontSize="8"
          fontWeight="700"
          fill={ink}
          fontFamily="ui-sans-serif, system-ui, sans-serif"
        >
          {initials.slice(0, 3).toUpperCase()}
        </text>
      )}
    </g>
  );
}

const KIND_LABEL: Record<Kind, string> = {
  jersey: "Camisa de jogo",
  jacket: "Agasalho",
  cap: "Boné",
  bottle: "Garrafa",
};

export function ProductMockup({
  kind,
  name,
  scopeName,
  primaryColor,
  secondaryColor,
  logoUrl,
  shortName,
}: Props) {
  const reactId = useId().replace(/:/g, "");
  const clipId = `crest-${reactId}`;
  const primary = safeHex(primaryColor, "#1C2F68");
  const secondary = safeHex(secondaryColor, "#FFFFFF");
  const trim =
    Math.abs(luminance(primary) - luminance(secondary)) < 40
      ? inkOn(primary, "#FFFFFF")
      : secondary;
  const outline = inkOn(primary, trim);
  const label = `${name || KIND_LABEL[kind]} nas cores de ${scopeName}`;

  const crest = (
    <Crest
      clipId={clipId}
      logoUrl={logoUrl}
      initials={shortName}
      primary={primary}
      trim={trim}
    />
  );

  return (
    <svg
      viewBox="0 0 220 240"
      role="img"
      aria-label={label}
      className="h-auto w-full"
    >
      <defs>
        <clipPath id={clipId}>
          <path d="M20 5 L33 10 V23.5 C33 31.5 20 38 20 38 C20 38 7 31.5 7 23.5 V10 Z" />
        </clipPath>
      </defs>
      <ellipse cx="110" cy="228" rx="58" ry="7" fill="#0f172a" opacity="0.12" />
      {kind === "jersey" ? (
        <Jersey primary={primary} trim={trim} outline={outline} crest={crest} />
      ) : null}
      {kind === "jacket" ? (
        <Jacket primary={primary} trim={trim} outline={outline} crest={crest} />
      ) : null}
      {kind === "cap" ? (
        <Cap primary={primary} trim={trim} outline={outline} crest={crest} />
      ) : null}
      {kind === "bottle" ? (
        <Bottle primary={primary} trim={trim} outline={outline} crest={crest} />
      ) : null}
    </svg>
  );
}

function Jersey({
  primary,
  trim,
  outline,
  crest,
}: {
  primary: string;
  trim: string;
  outline: string;
  crest: ReactNode;
}) {
  return (
    <g>
      <path
        d="M78 36 C78 22 142 22 142 36 L168 50 C188 62 196 82 186 98 L166 110 L156 84 L156 198 C156 208 146 214 136 214 L84 214 C74 214 64 208 64 198 L64 84 L54 110 L34 98 C24 82 32 62 52 50 Z"
        fill={primary}
        stroke={outline}
        strokeWidth="2"
      />
      <path d="M40 92 L54 108 L60 96 L48 78 Z" fill={trim} />
      <path d="M180 92 L166 108 L160 96 L172 78 Z" fill={trim} />
      <path d="M90 36 C90 54 130 54 130 36 C120 28 100 28 90 36 Z" fill={trim} />
      <path d="M98 38 C98 48 122 48 122 38 C116 34 104 34 98 38 Z" fill={primary} />
      <path d="M104 58 H116 V208 H104 Z" fill={trim} opacity="0.92" />
      <g transform="translate(124, 78)">{crest}</g>
    </g>
  );
}

function Jacket({
  primary,
  trim,
  outline,
  crest,
}: {
  primary: string;
  trim: string;
  outline: string;
  crest: ReactNode;
}) {
  return (
    <g>
      <path
        d="M78 78 C78 42 142 42 142 78 L134 70 C132 52 88 52 86 70 Z"
        fill={primary}
        stroke={outline}
        strokeWidth="2"
      />
      <path d="M74 86 L34 112 L46 132 L78 108 Z" fill={primary} stroke={outline} strokeWidth="2" />
      <path d="M34 112 L46 132 L40 140 L26 118 Z" fill={trim} stroke={outline} />
      <path d="M146 86 L186 112 L174 132 L142 108 Z" fill={primary} stroke={outline} strokeWidth="2" />
      <path d="M186 112 L174 132 L180 140 L194 118 Z" fill={trim} stroke={outline} />
      <path
        d="M72 74 H148 V186 H72 Z"
        fill={primary}
        stroke={outline}
        strokeWidth="2"
      />
      <path d="M72 172 H148 V188 H72 Z" fill={trim} />
      <path d="M107 82 H113 V170 H107 Z" fill={trim} />
      <circle cx="110" cy="98" r="2.4" fill={outline} />
      <circle cx="110" cy="116" r="2.4" fill={outline} />
      <circle cx="110" cy="134" r="2.4" fill={outline} />
      <g transform="translate(118, 96) scale(0.85)">{crest}</g>
    </g>
  );
}

function Cap({
  primary,
  trim,
  outline,
  crest,
}: {
  primary: string;
  trim: string;
  outline: string;
  crest: ReactNode;
}) {
  return (
    <g>
      <path
        d="M40 132 C72 156 148 156 180 132 C152 146 68 146 40 132 Z"
        fill={trim}
        stroke={outline}
        strokeWidth="2"
      />
      <path
        d="M62 134 C62 72 84 52 110 52 C136 52 158 72 158 134 C136 122 84 122 62 134 Z"
        fill={primary}
        stroke={outline}
        strokeWidth="2"
      />
      <path d="M110 56 V120" stroke={trim} strokeWidth="2" />
      <path d="M84 70 C90 96 88 112 86 122" stroke={trim} strokeWidth="1.6" fill="none" />
      <path d="M136 70 C130 96 132 112 134 122" stroke={trim} strokeWidth="1.6" fill="none" />
      <circle cx="110" cy="52" r="4.5" fill={trim} stroke={outline} />
      <g transform="translate(91, 74) scale(0.72)">{crest}</g>
    </g>
  );
}

function Bottle({
  primary,
  trim,
  outline,
  crest,
}: {
  primary: string;
  trim: string;
  outline: string;
  crest: ReactNode;
}) {
  return (
    <g>
      <rect x="92" y="36" width="36" height="18" rx="4" fill={trim} stroke={outline} />
      <path d="M100 54 H120 V74 H100 Z" fill={primary} stroke={outline} />
      <path
        d="M72 86 C72 68 148 68 148 86 V176 C148 198 72 198 72 176 Z"
        fill={primary}
        stroke={outline}
        strokeWidth="2"
      />
      <path d="M72 108 H148 V156 H72 Z" fill={trim} />
      <g transform="translate(90, 108) scale(0.78)">{crest}</g>
    </g>
  );
}
