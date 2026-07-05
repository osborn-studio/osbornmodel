import { pageAccess } from "@/lib/access/page-guard";
import { currentUser } from "@/lib/auth-server";
import { recentMemory } from "@/lib/memory/store";
import { Upsell } from "@/components/Upsell";
import { ModelShell } from "@/components/shell/ModelShell";
import DcfStudio from "@/components/models/dcf/DcfStudio";
import { SearchBox } from "@/components/search/SearchBox";
import { HistoryRail } from "@/components/memory/HistoryRail";

export const dynamic = "force-dynamic";

export default async function DcfPage() {
  const access = await pageAccess("model", "dcf");
  if (!access.ok) return <Upsell tier={access.tier} />;
  const user = await currentUser();
  const history = user ? await recentMemory(user.id, 5) : [];
  return (
    <ModelShell title="通用 DCF 估值" currency="CNY" freshData={<SearchBox compact />} historyRail={<HistoryRail items={history} />}>
      <DcfStudio />
    </ModelShell>
  );
}
