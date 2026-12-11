import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getAIStatus } from "@/lib/ai/provider";
import { Sidebar } from "@/components/shell/Sidebar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const ai = getAIStatus(user.id);
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 border-r border-slate-200 bg-white md:block">
        <Sidebar userName={user.displayName} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <details className="border-b border-slate-200 bg-white md:hidden">
          <summary className="cursor-pointer px-4 py-2 text-sm font-medium">Menu</summary>
          <Sidebar userName={user.displayName} />
        </details>
        {ai.isFixture && (
          <div className="bg-red-700 px-4 py-1.5 text-center text-sm font-medium text-white" role="note">
            TEST MODE — AI and search outputs come from deterministic test fixtures, not real providers.
          </div>
        )}
        {!ai.configured && (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-sm text-amber-900" role="note">
            No AI provider configured — AI generation is unavailable; manual entry and editing work normally.{" "}
            <Link href="/settings?tab=providers" className="font-medium underline">
              Set up a provider
            </Link>
          </div>
        )}
        <main id="main" className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
