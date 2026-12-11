import { redirect } from "next/navigation";
import { getSessionUser, userCount } from "@/lib/auth";
import { AuthForm } from "../AuthForm";

export default async function LoginPage() {
  if (userCount() === 0) redirect("/setup");
  if (await getSessionUser()) redirect("/");
  return (
    <>
      <h1 className="text-[26px] font-semibold tracking-tight text-slate-900">Welcome back</h1>
      <p className="mb-7 mt-1 text-[14px] text-slate-500">Sign in to pick up your job search where you left it.</p>
      <AuthForm mode="login" />
    </>
  );
}
