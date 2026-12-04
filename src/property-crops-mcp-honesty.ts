/**
 * Non-ignorable MCP preamble for kaswari_grow_property_crops/v3.
 * Keep marker string in sync with ag_remote_mcp.rs (PROPERTY_CROPS_MCP_HONESTY_MARKER).
 */

export const PROPERTY_CROPS_MCP_HONESTY_MARKER = "KASWARI_PROPERTY_CROPS_MCP_HONESTY_V1";

const V3_SCHEMA = "kaswari_grow_property_crops/v3";

export function isPropertyCropsV3(data: unknown): data is Record<string, unknown> {
  return (
    !!data &&
    typeof data === "object" &&
    (data as { schema?: unknown }).schema === V3_SCHEMA
  );
}

function boolFromStatus(status: Record<string, unknown> | undefined, key: string): boolean {
  return status?.[key] === true;
}

function strFromStatus(
  status: Record<string, unknown> | undefined,
  key: string,
  fallback: string
): string {
  const v = status?.[key];
  return typeof v === "string" && v.length > 0 ? v : fallback;
}

export function propertyCropsMcpHonestyPreamble(data: Record<string, unknown>): string {
  const ds = data.data_status as Record<string, unknown> | undefined;
  const listing =
    (typeof data.listing_key === "string" && data.listing_key) ||
    (typeof data.listing_slug === "string" && data.listing_slug) ||
    "?";
  const primary = strFromStatus(ds, "primary_source", "unknown");
  const stored = boolFromStatus(ds, "stored_crop_fit");
  const catalogueQuantamental = boolFromStatus(ds, "catalogue_quantamental");
  const catalogueFallback = boolFromStatus(ds, "catalogue_fallback");
  const siteRain = boolFromStatus(ds, "site_rainfall_measured");
  let confidence: string;
  if (primary === "catalogue_at_pin_with_plot_fit") {
    confidence =
      "catalogue_index_with_plot_fit (full quantamental catalogue at pin; plot_fit facets overlay top-K rows only — not field trials or measured yields)";
  } else if (catalogueQuantamental || primary === "catalogue_at_pin") {
    confidence =
      "catalogue_index (quantamental compatibility at pin — candidates to investigate, not confirmed grow recommendations)";
  } else if (stored) {
    confidence = "plot_fit_index (facet ranks — not field trials or measured yields)";
  } else if (catalogueFallback) {
    confidence =
      "catalogue_at_pin (climate envelope fallback — candidates only, not confirmed recommendations)";
  } else {
    confidence = "see data_status in JSON below";
  }

  return [
    `=== ${PROPERTY_CROPS_MCP_HONESTY_MARKER} ===`,
    `Listing: ${listing}`,
    `primary_source: ${primary}`,
    `stored_crop_fit: ${stored}`,
    `catalogue_quantamental: ${catalogueQuantamental}`,
    `catalogue_fallback: ${catalogueFallback}`,
    `site_rainfall_measured: ${siteRain}`,
    `CONFIDENCE: ${confidence}`,
    "RULES (mandatory before user-facing narration):",
    "- rainfall_mm_min/max on catalogue rows are crop climate envelopes, NOT measured rainfall at this pin.",
    "- Catalogue crops are candidates to investigate, NOT confirmed grow recommendations unless plot_fit or surveys say so.",
    "- usda_zone is a latitude proxy, not soil, flood, or irrigation.",
    "- Read agent_guidance[] in the JSON below; do not paraphrase envelope text as site measurements.",
    `=== END ${PROPERTY_CROPS_MCP_HONESTY_MARKER} ===`,
  ].join("\n");
}

export type McpTextContent = { type: "text"; text: string };
export type McpImageContent = { type: "image"; data: string; mimeType: string };
export type McpContent = McpTextContent | McpImageContent;

/** JSON text (+ optional lifted images from visual_cards) with honesty preamble when v3. */
export function propertyCropsToolResult(
  data: unknown,
  liftVisuals: (payload: unknown) => { content: McpContent[] }
): { content: McpContent[] } {
  if (!isPropertyCropsV3(data)) {
    return {
      content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    };
  }
  const lifted = liftVisuals(data);
  const preamble = propertyCropsMcpHonestyPreamble(data);
  const json = JSON.stringify(data, null, 2);
  const textIdx = lifted.content.findIndex((p) => p.type === "text");
  const combined = `${preamble}\n\n${json}`;
  if (textIdx >= 0) {
    const next = [...lifted.content];
    next[textIdx] = { type: "text", text: combined };
    return { content: next };
  }
  return { content: [{ type: "text", text: combined }, ...lifted.content] };
}