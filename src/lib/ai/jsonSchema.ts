import { z, type ZodType } from "zod";

const UNSUPPORTED = ["minLength", "maxLength", "pattern", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf", "minItems", "maxItems", "default", "$schema", "examples"];
const SUPPORTED_FORMATS = new Set(["date-time", "time", "date", "duration", "email", "hostname", "uri", "ipv4", "ipv6", "uuid"]);

/**
 * Convert a Zod schema to a strict JSON schema accepted by structured-output APIs:
 * every object gets additionalProperties:false and all keys required; unsupported keywords removed.
 * AI schemas should use `.nullable()` instead of `.optional()`. Zod still validates the full schema client-side.
 */
export function toStrictJsonSchema(schema: ZodType): Record<string, unknown> {
  const raw = z.toJSONSchema(schema, { target: "draft-7", unrepresentable: "any" }) as Record<string, unknown>;
  return strictify(raw) as Record<string, unknown>;
}

function strictify(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strictify);
  if (!node || typeof node !== "object") return node;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
    if (UNSUPPORTED.includes(k)) continue;
    if (k === "format" && typeof v === "string" && !SUPPORTED_FORMATS.has(v)) continue;
    out[k] = strictify(v);
  }
  if (out.type === "object" || (Array.isArray(out.type) && out.type.includes("object"))) {
    const props = (out.properties as Record<string, unknown>) ?? {};
    out.properties = props;
    out.required = Object.keys(props);
    out.additionalProperties = false;
  }
  return out;
}
