"use client";
import { useState } from "react";
import { Button, Field, Input, ErrorState } from "@/components/ui";
import { api } from "@/lib/client/api";

export function AuthForm({ mode }: { mode: "login" | "setup" }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="flex flex-col gap-3"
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
      {mode === "setup" && <Field label="Your name" required>{(id) => <Input id={id} value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" />}</Field>}
      <Field label="Email" required>{(id) => <Input id={id} type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />}</Field>
      <Field label="Password" required hint={mode === "setup" ? "At least 10 characters. Stored as a salted hash on this machine." : undefined}>
        {(id) => <Input id={id} type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === "setup" ? 10 : 1} autoComplete={mode === "setup" ? "new-password" : "current-password"} />}
      </Field>
      {err != null && <ErrorState error={err} title={mode === "setup" ? "Could not create account" : "Could not sign in"} />}
      <Button type="submit" variant="primary" loading={busy}>
        {mode === "setup" ? "Create private account" : "Sign in"}
      </Button>
    </form>
  );
}
