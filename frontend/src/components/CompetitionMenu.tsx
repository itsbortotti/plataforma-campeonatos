import Link from "next/link";
import { cn } from "@/lib/utils";

const ITEMS = [
  { id: "inicio", label: "Início", href: (slug: string) => `/campeonato/${slug}` },
  { id: "classificacao", label: "Classificação", href: (slug: string) => `/campeonato/${slug}/classificacao` },
  { id: "calendario", label: "Calendário", href: (slug: string) => `/campeonato/${slug}/calendario` },
  { id: "elencos", label: "Elencos", href: (slug: string) => `/campeonato/${slug}/elencos` },
  { id: "suspensos", label: "Suspensos e cartões", href: (slug: string) => `/campeonato/${slug}/suspensos` },
] as const;

export function CompetitionMenu({ slug, current }: { slug: string; current: (typeof ITEMS)[number]["id"] }) {
  return (
    <nav aria-label="Menu do campeonato" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
      <ul className="flex w-max gap-2 pb-1">
        {ITEMS.map((item) => (
          <li key={item.id}>
            <Link
              href={item.href(slug)}
              className={cn(
                "inline-flex min-h-10 items-center rounded-full px-3 text-sm font-semibold",
                item.id === current
                  ? "bg-primary text-primary-foreground"
                  : "bg-card text-muted-foreground ring-1 ring-border",
              )}
            >
              {item.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
