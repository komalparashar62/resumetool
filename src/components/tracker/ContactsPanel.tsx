"use client";
import { useState } from "react";
import { api, errorMessage } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, Dialog, EmptyState, Field, Input, Notice, Section, Select, Textarea, toast } from "@/components/ui";

export interface ContactRow {
  id: string;
  name: string;
  role: string | null;
  email: string | null;
  linkedinUrl: string | null;
  origin: string;
  sourceUrl: string | null;
  notes: string | null;
  jobId: string | null;
}

const blank = { name: "", role: "", email: "", linkedinUrl: "", origin: "user", sourceUrl: "", notes: "" };

/** Contacts linked to this job/company. Only details the user enters or explicitly sources are stored. */
export function ContactsPanel({ jobId, contacts, recruiterContactId, onChanged }: { jobId: string; contacts: ContactRow[]; recruiterContactId: string | null; onChanged: () => void }) {
  const [editing, setEditing] = useState<ContactRow | "new" | null>(null);
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<ContactRow | null>(null);
  const set = (k: keyof typeof blank, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const open = (c: ContactRow | "new") => {
    setForm(c === "new" ? blank : { name: c.name, role: c.role ?? "", email: c.email ?? "", linkedinUrl: c.linkedinUrl ?? "", origin: c.origin, sourceUrl: c.sourceUrl ?? "", notes: c.notes ?? "" });
    setError(null);
    setEditing(c);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    const payload = { name: form.name, role: form.role || null, email: form.email || null, linkedinUrl: form.linkedinUrl || null, origin: form.origin as "user" | "sourced", sourceUrl: form.sourceUrl || null, notes: form.notes || null };
    try {
      if (editing === "new") await api("/api/contacts", { body: { ...payload, jobId } });
      else if (editing) await api(`/api/contacts/${editing.id}`, { method: "PATCH", body: payload });
      toast("Contact saved");
      setEditing(null);
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await api(`/api/contacts/${deleting.id}`, { method: "DELETE" });
      toast("Contact deleted");
      setDeleting(null);
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Contacts" description="Recruiters, referrers and interviewers for this job. Nothing is looked up or invented." actions={<Button onClick={() => open("new")}>Add contact</Button>}>
      {contacts.length === 0 ? (
        <EmptyState title="No contacts yet" description="Optional. Add a recruiter or referrer to keep track of who you spoke to." />
      ) : (
        <ul className="divide-y divide-slate-100">
          {contacts.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
              <div>
                <p className="font-medium text-slate-900">
                  {c.name} {c.role && <span className="font-normal text-slate-600">· {c.role}</span>} {c.id === recruiterContactId && <Badge tone="blue">Recruiter contact</Badge>} {c.origin === "sourced" && <Badge>Sourced</Badge>}
                </p>
                <p className="text-xs text-slate-600">
                  {c.email && <span className="mr-2">{c.email}</span>}
                  {c.linkedinUrl && (
                    <a className="mr-2 underline" href={c.linkedinUrl} target="_blank" rel="noopener noreferrer">
                      LinkedIn
                    </a>
                  )}
                  {c.sourceUrl && (
                    <a className="underline" href={c.sourceUrl} target="_blank" rel="noopener noreferrer">
                      Source
                    </a>
                  )}
                </p>
                {c.notes && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{c.notes}</p>}
              </div>
              <div className="flex gap-1">
                <Button variant="ghost" onClick={() => open(c)}>
                  Edit
                </Button>
                <Button variant="ghost" onClick={() => setDeleting(c)}>
                  Delete
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Add contact" : "Edit contact"}
        footer={
          <>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
            <Button variant="primary" onClick={save} loading={busy} disabled={!form.name.trim() || (form.origin === "sourced" && !form.sourceUrl.trim())}>
              Save
            </Button>
          </>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Name" required>{(id) => <Input id={id} value={form.name} onChange={(e) => set("name", e.target.value)} maxLength={200} />}</Field>
          <Field label="Role">{(id) => <Input id={id} value={form.role} onChange={(e) => set("role", e.target.value)} />}</Field>
          <Field label="Email">{(id) => <Input id={id} type="email" value={form.email} onChange={(e) => set("email", e.target.value)} />}</Field>
          <Field label="LinkedIn URL">{(id) => <Input id={id} type="url" value={form.linkedinUrl} onChange={(e) => set("linkedinUrl", e.target.value)} />}</Field>
          <Field label="Where these details came from">
            {(id) => (
              <Select
                id={id}
                value={form.origin}
                onChange={(e) => set("origin", e.target.value)}
                options={[
                  { value: "user", label: "I know this person / entered by me" },
                  { value: "sourced", label: "Found on a web page (needs source URL)" },
                ]}
              />
            )}
          </Field>
          {form.origin === "sourced" && <Field label="Source URL" required>{(id) => <Input id={id} type="url" value={form.sourceUrl} onChange={(e) => set("sourceUrl", e.target.value)} />}</Field>}
          <Field label="Notes" className="sm:col-span-2">{(id) => <Textarea id={id} value={form.notes} onChange={(e) => set("notes", e.target.value)} />}</Field>
        </div>
        {error && (
          <div className="mt-3">
            <Notice tone="red">{error}</Notice>
          </div>
        )}
      </Dialog>
      <ConfirmDialog open={!!deleting} onClose={() => setDeleting(null)} onConfirm={remove} loading={busy} danger title="Delete contact?" confirmLabel="Delete" impact={<p>{deleting?.name} will be deleted and unlinked from any application that lists them as the recruiter contact.</p>} />
    </Section>
  );
}
