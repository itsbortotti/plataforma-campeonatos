export type CommunityRule = {
  id: string;
  label: string;
  pointsLabel: string;
  detail: string;
};

export function CommunityRulesTable({ rules }: { rules: CommunityRule[] }) {
  return (
    <div className="overflow-x-auto rounded-2xl border border-border/60">
      <table className="w-full text-sm">
        <caption className="sr-only">Como funciona a pontuação da Comunidade SFL</caption>
        <thead className="bg-muted/40 text-left">
          <tr>
            <th className="px-3 py-2 font-medium">Critério</th>
            <th className="px-3 py-2 font-medium whitespace-nowrap">Pontos</th>
            <th className="px-3 py-2 font-medium">Como entra</th>
          </tr>
        </thead>
        <tbody>
          {rules.map((rule) => (
            <tr key={rule.id} className="border-t border-border/40 align-top">
              <td className="px-3 py-3 font-medium">{rule.label}</td>
              <td className="px-3 py-3 font-black tabular-nums">{rule.pointsLabel}</td>
              <td className="px-3 py-3 text-muted-foreground">{rule.detail}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
