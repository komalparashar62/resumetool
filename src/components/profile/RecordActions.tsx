"use client";
import React, { useState } from "react";
import { Button, ConfirmDialog, toast } from "@/components/ui";
import { mutate as globalMutate } from "swr";
import { api, errorMessage } from "@/lib/client/api";
import type { ProfileType } from "./fields";
import { endpoint } from "./RecordForm";

export async function changeStatus(items: { type: ProfileType; id: string }[], action: "approve" | "reject" | "archive" | "restore", importId?: string) {
  const r = await api<{ succeeded: number; failed: number; results: { id: string; ok: boolean; errors?: string[] }[] }>("/api/profile/review", { body: { action, items, importId } });
  globalMutate("/api/profile");
  globalMutate("/api/profile/review");
  const failures = r.results.filter((x) => !x.ok);
  if (failures.length) toast(`${r.succeeded} ${action}d; ${failures.length} could not be ${action}d: ${failures[0].errors?.[0] ?? ""}`, "red");
  else toast(`${r.succeeded} item(s) ${action === "approve" ? "approved" : action === "reject" ? "rejected" : action === "archive" ? "archived" : "restored to draft"}`);
  return r;
}

/** Approve / reject / archive / restore buttons for one record. */
export function StatusButtons({ type, item, onChanged }: { type: ProfileType; item: any; onChanged: () => void }) {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (action: "approve" | "reject" | "archive" | "restore") => {
    setBusy(action);
    try {
      await changeStatus([{ type, id: item.id }], action);
      onChanged();
    } catch (e) {
      toast(errorMessage(e), "red");
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      {item.status !== "approved" && item.status !== "archived" && (
        <Button variant="primary" onClick={() => run("approve")} loading={busy === "approve"}>
          Approve
        </Button>
      )}
      {item.status === "draft" && (
        <Button onClick={() => run("reject")} loading={busy === "reject"}>
          Reject
        </Button>
      )}
      {item.status !== "archived" ? (
        <Button variant="ghost" onClick={() => run("archive")} loading={busy === "archive"}>
          Archive
        </Button>
      ) : (
        <Button variant="ghost" onClick={() => run("restore")} loading={busy === "restore"}>
          Restore as draft
        </Button>
      )}
      {(item.status === "rejected" || item.status === "approved") && (
        <Button variant="ghost" onClick={() => run("restore")} loading={busy === "restore"}>
          Back to draft
        </Button>
      )}
    </>
  );
}

/** Delete with an impact preview (dependent evidence, resumes, stories) before confirmation. */
export function DeleteButton({ type, item, onDeleted, label = "Delete" }: { type: ProfileType; item: any; onDeleted: () => void; label?: string }) {
  const [open, setOpen] = useState(false);
  const [impact, setImpact] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openDialog = async () => {
    setOpen(true);
    setImpact(null);
    setError(null);
    try {
      const r = await api<{ impact: any }>(`${endpoint(type, item.id)}/impact`);
      setImpact(r.impact);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const confirm = async () => {
    setLoading(true);
    try {
      await api(endpoint(type, item.id), { method: "DELETE" });
      toast("Deleted");
      setOpen(false);
      onDeleted();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  };
  return (
    <>
      <Button variant="ghost" className="text-red-700" onClick={openDialog}>
        {label}
      </Button>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={confirm}
        danger
        loading={loading}
        confirmLabel="Delete permanently"
        title="Delete this record?"
        impact={
          error ? (
            <p className="text-red-700" role="alert">
              {error}
            </p>
          ) : !impact ? (
            <p>Checking what depends on this record…</p>
          ) : (
            <div className="flex flex-col gap-2">
              <p>
                <span className="font-medium">{impact.label}</span>
              </p>
              <p>{impact.message}</p>
              {impact.dependentEvidence?.length > 0 && (
                <ul className="list-disc pl-5 text-xs">
                  {impact.dependentEvidence.slice(0, 8).map((e: any) => (
                    <li key={e.id}>
                      {e.claim} ({e.status})
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-slate-500">This cannot be undone. Archive instead if you may need it later.</p>
            </div>
          )
        }
      />
    </>
  );
}
