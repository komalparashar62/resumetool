"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { api, errorMessage, useApi } from "@/lib/client/api";
import { Badge, Button, ConfirmDialog, Dialog, EmptyState, ErrorState, Field, Input, LoadingState, Section, Select, Table, Textarea, formatDate, toast } from "@/components/ui";

interface VaultDocument {
  id: string;
  filename: string;
  mime: string;
  size: number;
  category: string;
  jobId: string | null;
  evidenceId: string | null;
  notes: string | null;
  createdAt: string;
  jobTitle: string | null;
  companyName: string | null;
  evidenceClaim: string | null;
}
interface Targets {
  jobs: { id: string; title: string; companyName: string | null }[];
  evidence: { id: string; claim: string; status: string }[];
}

export const CATEGORY_LABEL: Record<string, string> = { resume: "Resume", cover_letter: "Cover letter", certificate: "Certificate", offer: "Offer", evidence: "Evidence / proof", portfolio: "Portfolio", other: "Other" };
const CATEGORY_OPTIONS = Object.entries(CATEGORY_LABEL).map(([value, label]) => ({ value, label }));
const ACCEPT = ".pdf,.docx,.txt,.md,.png,.jpg,.jpeg";

function size(n: number) {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;
}
const short = (s: string, n = 60) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function LinkFields({ targets, jobId, evidenceId, onChange }: { targets: Targets | undefined; jobId: string; evidenceId: string; onChange: (p: { jobId?: string; evidenceId?: string }) => void }) {
  return (
    <>
      <Field label="Link to saved job (optional)">
        {(id) => <Select id={id} value={jobId} onChange={(e) => onChange({ jobId: e.target.value })} options={[{ value: "", label: "None" }, ...(targets?.jobs ?? []).map((j) => ({ value: j.id, label: `${j.title}${j.companyName ? ` — ${j.companyName}` : ""}` }))]} />}
      </Field>
      <Field label="Link to evidence (optional)">
        {(id) => <Select id={id} value={evidenceId} onChange={(e) => onChange({ evidenceId: e.target.value })} options={[{ value: "", label: "None" }, ...(targets?.evidence ?? []).map((e) => ({ value: e.id, label: `${short(e.claim)}${e.status !== "approved" ? ` (${e.status})` : ""}` }))]} />}
      </Field>
    </>
  );
}

/** Private document vault: upload (size/type checked), categories, links to jobs/evidence, download and delete. */
export function DocumentVault() {
  const [category, setCategory] = useState("");
  const { data, error, isLoading, mutate } = useApi<{ documents: VaultDocument[] }>(`/api/documents${category ? `?category=${category}` : ""}`);
  const targets = useApi<Targets>("/api/documents/link-targets");
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [up, setUp] = useState({ category: "other", jobId: "", evidenceId: "", notes: "" });
  const [uploading, setUploading] = useState(false);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [editing, setEditing] = useState<VaultDocument | null>(null);
  const [edit, setEdit] = useState({ category: "other", jobId: "", evidenceId: "", notes: "" });
  const [deleting, setDeleting] = useState<{ doc: VaultDocument; linkedEvidence: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const upload = async () => {
    if (!file) return;
    setUploading(true);
    setUploadErr(null);
    const form = new FormData();
    form.append("file", file);
    form.append("category", up.category);
    if (up.jobId) form.append("jobId", up.jobId);
    if (up.evidenceId) form.append("evidenceId", up.evidenceId);
    if (up.notes) form.append("notes", up.notes);
    try {
      await api("/api/documents", { method: "POST", form });
      toast("Document uploaded");
      setFile(null);
      if (fileRef.current) fileRef.current.value = "";
      setUp({ category: up.category, jobId: "", evidenceId: "", notes: "" });
      mutate();
    } catch (e) {
      setUploadErr(errorMessage(e));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Section title="Upload a document" description="Stored privately on this machine. Allowed: PDF, DOCX, TXT, MD, PNG, JPG (max 10 MB). File contents are checked against the type.">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="File" required>
            {(id) => <input id={id} ref={fileRef} type="file" accept={ACCEPT} className="text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />}
          </Field>
          <Field label="Category">{(id) => <Select id={id} value={up.category} onChange={(e) => setUp({ ...up, category: e.target.value })} options={CATEGORY_OPTIONS} />}</Field>
          <Field label="Notes">{(id) => <Input id={id} value={up.notes} onChange={(e) => setUp({ ...up, notes: e.target.value })} />}</Field>
          <LinkFields targets={targets.data} jobId={up.jobId} evidenceId={up.evidenceId} onChange={(p) => setUp({ ...up, ...p })} />
        </div>
        {uploadErr && (
          <p className="mt-2 text-sm text-red-700" role="alert">
            {uploadErr}
          </p>
        )}
        <Button className="mt-3" variant="primary" disabled={!file} loading={uploading} onClick={upload}>
          Upload
        </Button>
      </Section>

      <Section
        title="Documents"
        actions={
          <label className="flex items-center gap-2 text-sm text-slate-700">
            Category
            <select className="rounded-md border border-slate-300 px-2 py-1 text-sm" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All</option>
              {CATEGORY_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
        }
      >
        {isLoading && <LoadingState />}
        {error && <ErrorState error={error} onRetry={() => mutate()} />}
        {data && (
          <Table
            columns={[
              { key: "name", label: "File" },
              { key: "category", label: "Category" },
              { key: "links", label: "Linked to" },
              { key: "meta", label: "Size / uploaded" },
              { key: "actions", label: "Actions", className: "text-right" },
            ]}
            empty={<EmptyState title={category ? "No documents in this category" : "No documents yet"} description="Upload certificates, offers, portfolio pieces or proof for your evidence." />}
            rows={data.documents.map((d) => ({
              __key: d.id,
              name: (
                <div>
                  <span className="font-medium">{d.filename}</span>
                  {d.notes && <p className="text-xs text-slate-500">{d.notes}</p>}
                </div>
              ),
              category: <Badge>{CATEGORY_LABEL[d.category] ?? d.category}</Badge>,
              links: (
                <div className="flex flex-col gap-0.5 text-xs">
                  {d.jobId && (
                    <Link className="underline" href={`/jobs/${d.jobId}`}>
                      Job: {d.jobTitle ?? "saved job"}
                      {d.companyName ? ` — ${d.companyName}` : ""}
                    </Link>
                  )}
                  {d.evidenceId && <span>Evidence: {short(d.evidenceClaim ?? "evidence item", 50)}</span>}
                  {!d.jobId && !d.evidenceId && <span className="text-slate-400">—</span>}
                </div>
              ),
              meta: (
                <span className="text-xs text-slate-600">
                  {size(d.size)} · {formatDate(d.createdAt)}
                </span>
              ),
              actions: (
                <div className="flex justify-end gap-1">
                  <a className="rounded-md px-2 py-1 text-sm text-slate-700 hover:bg-slate-100" href={`/api/documents/${d.id}`} download>
                    Download<span className="sr-only"> {d.filename}</span>
                  </a>
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setEditing(d);
                      setEdit({ category: d.category, jobId: d.jobId ?? "", evidenceId: d.evidenceId ?? "", notes: d.notes ?? "" });
                    }}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="ghost"
                    onClick={async () => {
                      try {
                        const r = await api<{ impact: { linkedEvidence: number } }>(`/api/documents/${d.id}?impact=1`);
                        setDeleting({ doc: d, linkedEvidence: r.impact.linkedEvidence });
                      } catch (e) {
                        toast(errorMessage(e), "red");
                      }
                    }}
                  >
                    Delete
                  </Button>
                </div>
              ),
            }))}
          />
        )}
      </Section>

      <Dialog
        open={!!editing}
        onClose={() => setEditing(null)}
        title={`Edit ${editing?.filename ?? ""}`}
        footer={
          <>
            <Button onClick={() => setEditing(null)}>Cancel</Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                if (!editing) return;
                setBusy(true);
                try {
                  await api(`/api/documents/${editing.id}`, { method: "PATCH", body: { category: edit.category, jobId: edit.jobId || null, evidenceId: edit.evidenceId || null, notes: edit.notes || null } });
                  setEditing(null);
                  mutate();
                } catch (e) {
                  toast(errorMessage(e), "red");
                } finally {
                  setBusy(false);
                }
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <Field label="Category">{(id) => <Select id={id} value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} options={CATEGORY_OPTIONS} />}</Field>
          <LinkFields targets={targets.data} jobId={edit.jobId} evidenceId={edit.evidenceId} onChange={(p) => setEdit({ ...edit, ...p })} />
          <Field label="Notes">{(id) => <Textarea id={id} value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} />}</Field>
        </div>
      </Dialog>

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        danger
        loading={busy}
        title="Delete document permanently?"
        confirmLabel="Delete file"
        impact={
          <div className="flex flex-col gap-1">
            <p>
              “{deleting?.doc.filename}” and its stored file will be permanently deleted from this machine. This cannot be undone.
            </p>
            {!!deleting?.linkedEvidence && <p>{deleting.linkedEvidence} evidence item(s) use this file as an attachment; the attachment reference will be removed (the evidence itself is unchanged).</p>}
          </div>
        }
        onConfirm={async () => {
          if (!deleting) return;
          setBusy(true);
          try {
            await api(`/api/documents/${deleting.doc.id}`, { method: "DELETE" });
            toast("Document deleted");
            setDeleting(null);
            mutate();
          } catch (e) {
            toast(errorMessage(e), "red");
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}
