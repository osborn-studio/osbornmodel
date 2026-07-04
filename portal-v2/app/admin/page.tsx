import { currentUser } from "@/lib/auth-server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { redirect } from "next/navigation";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function setTier(formData: FormData) {
  "use server";
  const me = await currentUser();
  if (me?.role !== "admin") throw new Error("forbidden");
  const id = String(formData.get("id")); const tier = String(formData.get("tier"));
  if (!["free", "pro", "admin"].includes(tier)) throw new Error("invalid tier");
  await supabaseAdmin().from("profiles").update({ tier }).eq("id", id);
}

export default async function AdminPage() {
  const me = await currentUser();
  if (!me) redirect("/login?from=/admin");
  if (me.role !== "admin") redirect("/account");
  const { data: profiles } = await supabaseAdmin().from("profiles").select("id,tier,role,created_at").order("created_at");
  return (
    <main style={{ maxWidth: 720, margin: "6vh auto", fontFamily: "system-ui" }}>
      <h1>管理控制台</h1>
      <table cellPadding={6}><tbody>
        {(profiles ?? []).map((p: { id: string; tier: string; role: string }) => (
          <tr key={p.id}>
            <td style={{ fontFamily: "monospace", fontSize: 12 }}>{p.id.slice(0, 8)}</td>
            <td>{p.role}</td>
            <td>
              <form action={setTier} style={{ display: "flex", gap: 6 }}>
                <input type="hidden" name="id" value={p.id} />
                <select name="tier" defaultValue={p.tier}><option>free</option><option>pro</option><option>admin</option></select>
                <button>保存</button>
              </form>
            </td>
          </tr>
        ))}
      </tbody></table>
    </main>
  );
}
