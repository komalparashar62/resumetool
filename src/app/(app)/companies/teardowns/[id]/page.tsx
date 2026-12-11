import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { findOwned } from "@/lib/services/ownership";
import { schema } from "@/lib/db";
import { ButtonLink, PageHeader } from "@/components/ui";
import { TeardownEditor } from "@/components/teardown/TeardownEditor";

export default async function TeardownPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const a = findOwned(schema.artifacts, id, user.id);
  if (!a || a.type !== "teardown") notFound();
  return (
    <div>
      <PageHeader title={a.title} description={a.subject ? `Product: ${a.subject}` : undefined} actions={<ButtonLink href="/companies/teardowns">All teardowns</ButtonLink>} />
      <TeardownEditor id={a.id} />
    </div>
  );
}
