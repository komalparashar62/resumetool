import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { getAIStatus } from "@/lib/ai/provider";
import { Sidebar } from "@/components/shell/Sidebar";
import { MobileNav } from "@/components/shell/MobileNav";
import { storageIsTemporary } from "@/lib/paths";

/** App frame: the menu sits on the grey canvas; each page is a white sheet beside it. */
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const ai = getAIStatus(user.id);
  return (
    <div className="flex min-h-screen bg-[#f1f2f9]">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 md:block">
        <Sidebar userName={user.displayName} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col md:py-2 md:pr-2">
        <MobileNav userName={user.displayName} />
        <div className="flex min-h-full flex-1 flex-col overflow-hidden bg-white md:rounded-xl md:border md:border-slate-200">
          {ai.isFixture && (
            <div className="bg-red-700 px-4 py-1 text-center text-[12px] font-medium text-white sm:py-1.5 sm:text-[13px]" role="note">
              Test mode<span className="hidden sm:inline">: AI and search results come from built-in test fixtures, not real providers</span>
              <span className="sm:hidden">: fixture data, not real AI</span>.
            </div>
          )}
          {storageIsTemporary() && (
            <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-[13px] text-red-900" role="alert">
              <strong>Temporary storage:</strong> this hosting has no permanent disk, so your account and everything you add can be wiped without warning. Keep nothing here you would mind losing.
            </div>
          )}
          {!ai.configured && (
            <div className="border-b border-amber-200/70 bg-amber-50/70 px-4 py-2 text-[13px] text-amber-950" role="note">
              No AI provider is set up, so AI drafting is off. Everything else works by hand.{" "}
              <Link href="/settings?tab=providers" className="font-medium underline underline-offset-2">
                Set up a provider
              </Link>
            </div>
          )}
          <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 md:px-10 md:py-8">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
