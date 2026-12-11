import { redirect } from "next/navigation";
import { userCount } from "@/lib/auth";
import { AuthForm } from "../AuthForm";

export default async function SetupPage() {
  if (userCount() > 0) redirect("/login");
  return (
    <>
      <h1 className="text-[26px] font-semibold tracking-tight text-slate-900">Set up CareerOS</h1>
      <p className="mb-7 mt-1 text-[14px] text-slate-500">Create the one private account for this computer. Everything you add stays in its local data folder.</p>
      <AuthForm mode="setup" />
    </>
  );
}
