import { currentUser } from "@/lib/auth-server";
import { redirect } from "next/navigation";
import { SearchBox } from "@/components/search/SearchBox";
export const dynamic = "force-dynamic";
export default async function SearchPage() {
  const user = await currentUser();
  if (!user) redirect("/login?from=/search");
  return (
    <main style={{ maxWidth: 720, margin: "8vh auto", fontFamily: "system-ui" }}>
      <h1>搜索</h1>
      <SearchBox />
    </main>
  );
}
