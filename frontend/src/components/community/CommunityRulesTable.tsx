export type CommunityRule = {
  id: string;
  label: string;
  pointsLabel: string;
  detail: string;
};

export function CommunityRulesTable({ rules }: { rules: CommunityRule[] }) {
  return (
    <ul className="divide-y divide-border/50 overflow-hidden rounded-2xl border border-border/60">
      <li className="sr-only">Como funciona a pontuação da Comunidade SFL</li>
      {rules.map((rule) => (
        <li key={rule.id} className="bg-card px-3 py-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-semibold leading-snug">{rule.label}</span>
            <span className="shrink-0 text-sm font-black tabular-nums">{rule.pointsLabel}</span>
          </div>
          <p className="mt-0.5 text-xs leading-snug text-muted-foreground">{rule.detail}</p>
        </li>
      ))}
    </ul>
  );
}
