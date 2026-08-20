import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import { ModelShell } from "@/components/shell/ModelShell";
import ValuationWorkbench from "@/components/valuation-workbench/ValuationWorkbench";

export const dynamic = "force-dynamic";

export default async function ValuationWorkbenchPage() {
  const access = await pageAccess("model", "dcf");
  if (!access.ok) return <Upsell tier={access.tier} />;

  return (
    <ModelShell title="可审计估值工作台" currency="CNY / USD" version="0.1.0">
      <ValuationWorkbench />
    </ModelShell>
  );
}
