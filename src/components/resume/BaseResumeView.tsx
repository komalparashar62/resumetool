"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ResumeVersionView } from "./ResumeVersionView";

/** Standalone view for a base resume version (no job) in the Application Studio. */
export function BaseResumeView({ versionId }: { versionId: string }) {
  const router = useRouter();
  return (
    <div className="space-y-3">
      <p className="text-sm">
        <Link className="text-indigo-700 underline" href="/studio/resumes">
          ← Resume library
        </Link>
      </p>
      <ResumeVersionView key={versionId} versionId={versionId} onVersionCreated={(id) => router.push(`/studio/resumes/${id}`)} onDeleted={() => router.push("/studio/resumes")} />
    </div>
  );
}
