"use client";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { Button, Field, Input, ErrorState } from "@/components/ui";
import { api } from "@/lib/client/api";

export function AuthForm({ mode }: { mode: "login" | "setup" }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(null);
        try {
          await api(`/api/auth/${mode}`, { body: mode === "setup" ? { email, displayName: name, password } : { email, password } });
          window.location.href = mode === "setup" ? "/onboarding" : "/";
        } catch (e) {
          setErr(e);
        } finally {
          setBusy(false);
        }
      }}
    >
      {mode === "setup" && <Field label="Your name" required>{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" className="h-10 text-[14px]" />}</Field>}
      <Field label="Email" required>{(id) => <Input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="you@example.com" className="h-10 text-[14px]" />}</Field>
      <Field label="Password" required hint={mode === "setup" ? "At least 10 characters. Stored as a salted hash on this machine." : undefined}>
        {(id) => (
          <div className="relative">
            <Input id={id} type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === "setup" ? 10 : 1} autoComplete={mode === "setup" ? "new-password" : "current-password"} className="h-10 pr-10 text-[14px]" />
            <button type="button" onClick={() => setShow((v) => !v)} aria-label={show ? "Hide what you typed" : "Show what you typed"} title={show ? "Hide" : "Show"} aria-pressed={show} className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-700">
              {show ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
            </button>
          </div>
        )}
      </Field>
      {err != null && <ErrorState error={err} title={mode === "setup" ? "Could not create account" : "Could not sign in"} />}
      <Button type="submit" variant="primary" loading={busy} className="mt-1 h-10 text-[14px]">
        {mode === "setup" ? "Create private account" : "Sign in"}
      </Button>
    </form>
  );
}
