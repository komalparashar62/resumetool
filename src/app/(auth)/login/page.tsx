import { redirect } from "next/navigation";
import { getSessionUser, userCount } from "@/lib/auth";
import { AuthForm } from "../AuthForm";

export default async function LoginPage() {
  if (userCount() === 0) redirect("/setup");
  if (await getSessionUser()) redirect("/");
  return (
    <>
      <h1 className="mb-4 text-xl font-semibold">Sign in</h1>
      <AuthForm mode="login" />
    </>
  );
}
