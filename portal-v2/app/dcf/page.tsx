import { pageAccess } from "@/lib/access/page-guard";
import { Upsell } from "@/components/Upsell";
import { ModelShell } from "@/components/shell/ModelShell";
import DcfStudio from "@/components/models/dcf/DcfStudio";
import { SearchBox } from "@/components/search/SearchBox";

export const dynamic = "force-dynamic";

export default async function DcfPage() {
  const access = await pageAccess("model", "dcf");
  if (!access.ok) return <Upsell tier={access.tier} />;
  return (
    <ModelShell title="通用 DCF 估值" currency="CNY" freshData={<SearchBox compact />}>
      <DcfStudio />
    </ModelShell>
  );
}
