/**
 * Runtime parity for propertyCropsToolResult — no MCP stdio session.
 */
import {
  PROPERTY_CROPS_MCP_HONESTY_MARKER,
  isPropertyCropsV3,
  propertyCropsToolResult,
} from "../dist/property-crops-mcp-honesty.js";

const failures = [];

function fail(msg) {
  failures.push(msg);
}

function liftVisuals(payload) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
  };
}

const catalogueFallbackFixture = {
  schema: "kaswari_grow_property_crops/v3",
  listing_key: "31220",
  data_status: {
    primary_source: "catalogue_at_pin",
    stored_crop_fit: false,
    catalogue_fallback: true,
    site_rainfall_measured: false,
  },
  agent_guidance: ["Do not claim measured rainfall at this pin."],
  crops: [{ crop_id: "mango", rainfall_mm_min: 800, rainfall_mm_max: 2500 }],
};

if (!isPropertyCropsV3(catalogueFallbackFixture)) {
  fail("fixture must be recognised as v3");
}

const v3Result = propertyCropsToolResult(catalogueFallbackFixture, liftVisuals);
const v3Text =
  v3Result.content.find((c) => c.type === "text")?.text ?? "";

const markerOpen = `=== ${PROPERTY_CROPS_MCP_HONESTY_MARKER} ===`;
const markerClose = `=== END ${PROPERTY_CROPS_MCP_HONESTY_MARKER} ===`;

if (!v3Text.startsWith(markerOpen)) {
  fail("v3 tool text must start with honesty marker block");
}

const closeIdx = v3Text.indexOf(markerClose);
if (closeIdx < 0) {
  fail("v3 tool text missing END honesty marker");
}

const jsonSlice = v3Text.slice(closeIdx + markerClose.length).trimStart();
if (!jsonSlice.startsWith("{")) {
  fail("JSON body must follow preamble (no MCP narration before marker)");
}

const preamble = v3Text.slice(0, closeIdx + markerClose.length);
for (const needle of [
  "catalogue_fallback: true",
  "site_rainfall_measured: false",
  "climate envelope",
  "NOT measured rainfall",
]) {
  if (!preamble.includes(needle)) {
    fail(`preamble missing: ${needle}`);
  }
}

try {
  const parsed = JSON.parse(jsonSlice);
  if (parsed.schema !== "kaswari_grow_property_crops/v3") {
    fail("JSON after preamble must keep v3 schema");
  }
} catch {
  fail("JSON after preamble must parse");
}

const quantamentalWithPlotFitFixture = {
  schema: "kaswari_grow_property_crops/v3",
  listing_key: "31220",
  data_status: {
    primary_source: "catalogue_at_pin_with_plot_fit",
    stored_crop_fit: true,
    catalogue_quantamental: true,
    catalogue_fallback: false,
    site_rainfall_measured: false,
    plot_fit_row_count: 2,
  },
  agent_guidance: ["Do not claim measured rainfall at this pin."],
  plot_fit: { total: 2, crops: [{ crop: "rice" }, { crop: "mango" }] },
  crops: Array.from({ length: 20 }, (_, i) => ({ id: `crop-${i}` })),
  total: 146,
  registry_floor: 146,
};

const quantResult = propertyCropsToolResult(
  quantamentalWithPlotFitFixture,
  liftVisuals
);
const quantText =
  quantResult.content.find((c) => c.type === "text")?.text ?? "";
const quantPreambleEnd = quantText.indexOf(markerClose);
const quantPreamble =
  quantPreambleEnd >= 0
    ? quantText.slice(0, quantPreambleEnd + markerClose.length)
    : "";
for (const needle of [
  "primary_source: catalogue_at_pin_with_plot_fit",
  "catalogue_quantamental: true",
  "catalogue_fallback: false",
  "full quantamental catalogue at pin",
  "plot_fit facets overlay top-K",
]) {
  if (!quantPreamble.includes(needle)) {
    fail(`quantamental+plot_fit preamble missing: ${needle}`);
  }
}

const legacy = { schema: "kaswari_grow_property_crops/v1", listing_key: "1" };
if (isPropertyCropsV3(legacy)) {
  fail("v1 payload must not be treated as v3");
}

const legacyResult = propertyCropsToolResult(legacy, liftVisuals);
const legacyText =
  legacyResult.content.find((c) => c.type === "text")?.text ?? "";
if (legacyText.includes(PROPERTY_CROPS_MCP_HONESTY_MARKER)) {
  fail("non-v3 payload must not include honesty marker");
}

if (failures.length > 0) {
  console.error("verify_property_crops_honesty: FAIL");
  for (const f of failures) {
    console.error(`  - ${f}`);
  }
  process.exit(1);
}

console.log("verify_property_crops_honesty: OK");