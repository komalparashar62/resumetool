import { redirect } from "next/navigation";
import { userCount } from "@/lib/auth";
import { AuthForm } from "../AuthForm";

export default async function SetupPage() {
  if (userCount() > 0) redirect("/login");
  return (
    <>
      <h1 className="mb-1 text-xl font-semibold">Welcome — first-run setup</h1>
      <p className="mb-4 text-sm text-slate-600">Create the private account for this CareerOS installation. Your data stays in the local data folder on this machine.</p>
      <AuthForm mode="setup" />
    </>
  );
}
