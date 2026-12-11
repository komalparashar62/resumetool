/** Export filename from the user's template, e.g. "{name}_{company}_{role}_{locale}". Safe characters only. Pure. */
export const DEFAULT_FILENAME_TEMPLATE = "{name}_{company}_{role}_{locale}";

export function safePart(s: string | null | undefined): string {
  return String(s ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50);
}

export function buildExportFilename(
  template: string | null | undefined,
  vars: { name?: string | null; company?: string | null; role?: string | null; locale?: string | null; version?: number | null; date?: string | null },
  ext: "pdf" | "docx" | "txt",
  opts: { draft?: boolean } = {},
): string {
  const tpl = (template && template.trim()) || DEFAULT_FILENAME_TEMPLATE;
  const values: Record<string, string> = {
    name: safePart(vars.name),
    company: safePart(vars.company),
    role: safePart(vars.role),
    locale: safePart(vars.locale),
    version: vars.version != null ? `v${vars.version}` : "",
    date: safePart(vars.date ?? new Date().toISOString().slice(0, 10)),
  };
  let base = tpl.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? "");
  base = base
    .replace(/[^A-Za-z0-9_-]+/g, "_")
    .replace(/_{2,}/g, "_")
    .replace(/-{2,}/g, "-")
    .replace(/^[_-]+|[_-]+$/g, "")
    .slice(0, 120);
  if (!base) base = "resume";
  if (opts.draft) base += "_DRAFT";
  return `${base}.${ext}`;
}
