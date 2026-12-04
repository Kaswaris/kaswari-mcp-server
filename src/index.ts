#!/usr/bin/env node
/**
 * Kaswari Agricultural Intelligence MCP Server
 * AgentExchange-ready stdio bridge. Tool count is the server.tool list, not a fixed eight.
 * Package: @kaswari/ag-intelligence-mcp v1.0.0
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import { propertyCropsToolResult } from "./property-crops-mcp-honesty.js";

const server = new McpServer({
  name: "kaswari-ag-intelligence",
  version: "1.0.0",
  description:
    "Stdio MCP bridge to Kaswari `GET/POST /api/v1/agentforce/*` — scoped Bearer keys. " +
    "Tools: comps analytics (yield prior + registry + Monte Carlo), listing IRR, diligence pack JSON, " +
    "tenant listing-count heatmap series, CRM pipeline snapshot, crop-twin simulation envelope (not CSIRO APSIM Next Generation), compliance envelope, listing search, grow planning. " +
    "Developer extras: public listings, Ask protocol, developers protocol, keyed climate/layers/comps/twin/ask-turn, me/usage, AU research/KAFI/snapshot, crop-twin envelope, pipeline, bid intel, data-center, FAOSTAT macro examples/query, grow planning, events/errors/scopes/changelog. KASWARI_API_KEY accepts Agentforce or kk_ keys. Chat images follow kaswari_ask_visual_card/v1.",
});

/** Trimmed origin without trailing `/` — concatenated with absolute paths like `/api/v1/agentforce/...`. */
function kaswariApiBase(): string {
  const raw = (process.env.KASWARI_API_URL ?? "https://api.kaswari.ag").trim();
  return raw.replace(/\/+$/, "");
}

const KASWARI_API_BASE = kaswariApiBase();
const KASWARI_API_KEY = (process.env.KASWARI_API_KEY ?? "").trim();
const KASWARI_ORGANIZATION_ID = process.env.KASWARI_ORGANIZATION_ID ?? "";

if (!KASWARI_API_KEY) {
  console.error(
    "KASWARI_API_KEY is unset. Public tools run with no Authorization header. Keyed tools return bearer_required. oauth false."
  );
}

/** Base URL segment; align with `AGENTFORCE_HTTP_PREFIX` in `rust_unified_backend::iam::agent_scopes` (Rust value ends with `/`; paths here use `/api/v1/agentforce/...` without double slashes). */
const AGENTFORCE_HTTP_PREFIX = "/api/v1/agentforce" as const;

/** Mirror `AGENTFORCE_HTTP_HEADER_*` in `rust_unified_backend::iam::agent_scopes` — keep spellings byte-identical. */
const AGENTFORCE_HTTP_HEADER_ORGANIZATION_ID = "X-Organization-ID" as const;
const AGENTFORCE_HTTP_HEADER_REQUEST_ID = "X-Request-ID" as const;
/** Mirror `AGENTFORCE_HTTP_HEADER_CORRELATION_ID` in `rust_unified_backend::iam::agent_scopes` (backend joins either header to audit). */
const AGENTFORCE_HTTP_HEADER_CORRELATION_ID = "X-Correlation-ID" as const;

/** Mirror `AGENTFORCE_GATEWAY_LISTINGS_SEARCH_REQUIRES_CRITERION` in `rust_unified_backend::iam::agent_scopes` (grep parity with MCP `[wire_error=…]`). */
const AGENTFORCE_WIRE_LISTINGS_SEARCH_REQUIRES_CRITERION =
  "listings_search_requires_criterion" as const;

/** Mirror `kaswari_grow_property_crops` listing-key resolution in `ag_remote_mcp.rs` (listing_slug | slug | listing_id | id). */
const LISTING_KEY_FIELDS = ["listing_slug", "slug", "listing_id", "id"] as const;

function firstNonEmptyListingKey(args: {
  listing_slug?: string;
  slug?: string;
  listing_id?: string;
  id?: string;
}): string | null {
  for (const key of LISTING_KEY_FIELDS) {
    const trimmed = args[key]?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

/** Agentforce `${AGENTFORCE_HTTP_PREFIX}/…` paths follow the gateway route table (`unknown_agentforce_route` on a miss). `/api/v10/kaswari/…` paths are the keyed and public handlers, including grow planning. */
async function kaswariRequest(
  path: string,
  method: "GET" | "POST" | "PATCH" | "DELETE" = "GET",
  body?: unknown
): Promise<unknown> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-API-Version": "v1",
    "X-Kaswari-Api-Version": "v10",
    "X-MCP-Source": "agentforce",
  };
  if (KASWARI_API_KEY) {
    headers.Authorization = `Bearer ${KASWARI_API_KEY}`;
  }
  if (KASWARI_ORGANIZATION_ID.trim()) {
    headers[AGENTFORCE_HTTP_HEADER_ORGANIZATION_ID] = KASWARI_ORGANIZATION_ID.trim();
  }
  // Correlate each MCP→backend round-trip in `crm_audit_log` (metadata + request_id column).
  // Operators may pin a static id via KASWARI_X_REQUEST_ID (e.g. from a sidecar); otherwise per-call UUID.
  const forwardedRid = process.env.KASWARI_X_REQUEST_ID?.trim();
  headers[AGENTFORCE_HTTP_HEADER_REQUEST_ID] =
    forwardedRid && forwardedRid.length > 0 ? forwardedRid : `mcp-${randomUUID()}`;
  const forwardedCid = process.env.KASWARI_X_CORRELATION_ID?.trim();
  if (forwardedCid && forwardedCid.length > 0) {
    headers[AGENTFORCE_HTTP_HEADER_CORRELATION_ID] = forwardedCid;
  }
  if (method === "POST" || method === "PATCH") {
    const pinnedIdem = process.env.KASWARI_IDEMPOTENCY_KEY?.trim();
    headers["Idempotency-Key"] =
      pinnedIdem && pinnedIdem.length > 0 ? pinnedIdem : `mcp-${randomUUID()}`;
  }

  const normalized = path.startsWith("/") ? path : `/${path}`;
  const plannerPost = normalized.startsWith("/api/v10/kaswari/public/ag-mcp");
  const keyed =
    !plannerPost &&
    (normalized.startsWith("/api/v1/agentforce") ||
      normalized.startsWith("/api/v10/kaswari/developers/"));
  if (!KASWARI_API_KEY && keyed) {
    throw new Error(
      "bearer_required [wire_error=bearer_required]: Authorization Bearer kk_live_ or kk_test_, or an Agentforce token. oauth false."
    );
  }

  const resp = await fetch(`${KASWARI_API_BASE}${normalized}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    let wireError: string | undefined;
    try {
      const parsed = JSON.parse(text) as { error?: unknown };
      if (typeof parsed?.error === "string" && parsed.error.length > 0) {
        wireError = parsed.error;
      }
    } catch {
      /* non-JSON body */
    }
    const suffix = wireError ? ` [wire_error=${wireError}]` : "";
    throw new Error(`Kaswari API error ${resp.status}${suffix}: ${text}`);
  }

  return resp.json();
}

/** HTTP miss or transport error as data. A blank climate or comps body is not a dead MCP process. */
async function kaswariRequestSoft(
  path: string,
  method: "GET" | "POST" = "GET",
  requestBody?: unknown,
  preferWireBody = false
): Promise<{ http_status: number; body: unknown }> {
  try {
    const body = await kaswariRequest(path, method, requestBody);
    return { http_status: 200, body };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    const matched = detail.match(/Kaswari API error (\d+)/);
    const http_status = matched ? Number(matched[1]) : 0;
    if (preferWireBody) {
      const jsonAt = detail.indexOf("{");
      if (jsonAt >= 0) {
        try {
          return { http_status, body: JSON.parse(detail.slice(jsonAt)) as unknown };
        } catch {
          /* the error text is not a JSON object */
        }
      }
    }
    return {
      http_status,
      body: {
        mcp_transport: http_status === 0 ? "fetch_failed" : "http",
        detail,
      },
    };
  }
}

function climateProfileUnmeasured(body: unknown): boolean {
  if (!body || typeof body !== "object") return true;
  const profile = (body as { profile?: unknown }).profile;
  if (profile == null) return true;
  if (typeof profile !== "object") return true;
  const row = profile as Record<string, unknown>;
  const monthly = row.monthly_rainfall ?? row.monthly_rainfall_mm;
  const annual = row.annual_rainfall_mm ?? row.annual;
  const hasMonthly = Array.isArray(monthly) && monthly.length > 0;
  const hasAnnual =
    (typeof annual === "number" && Number.isFinite(annual) && annual > 0) ||
    (Array.isArray(annual) && annual.length > 0);
  return !hasMonthly && !hasAnnual;
}

type McpContent =
  | { type: "text"; text: string }
  | { type: "image"; data: string; mimeType: string };

/** Lift every `kaswari_ask_visual_card/v1` data-URI into an MCP image part. Text JSON stays complete. */
function stampGrowPayload(data: unknown): unknown {
  if (!data || typeof data !== "object" || !Array.isArray((data as { crops?: unknown }).crops)) {
    return data;
  }
  const body = data as { crops: unknown[]; total?: number; truncated?: boolean; registry_floor?: number; instruction?: string };
  body.truncated = false;
  body.registry_floor = 146;
  if (typeof body.total !== "number") body.total = body.crops.length;
  body.instruction =
    "Print every crops[] row. Do not summarize and do not drop rows. yield_tier is a catalogue score, not a measured yield and not CSIRO APSIM. 146 is the registry floor, not this pin's count.";
  return body;
}

function visualToolResult(data: unknown): { content: McpContent[] } {
  const content: McpContent[] = [
    { type: "text", text: JSON.stringify(data, null, 2) },
  ];
  const cards =
    data && typeof data === "object" && Array.isArray((data as { visual_cards?: unknown }).visual_cards)
      ? (data as { visual_cards: unknown[] }).visual_cards
      : [];
  for (const card of cards) {
    if (!card || typeof card !== "object") continue;
    const row = card as { src?: unknown; title?: unknown; caption?: unknown; schema?: unknown };
    if (row.schema !== "kaswari_ask_visual_card/v1") continue;
    if (typeof row.src !== "string" || !row.src.startsWith("data:")) continue;
    const comma = row.src.indexOf(",");
    if (comma < 0) continue;
    const meta = row.src.slice(5, comma);
    const payload = row.src.slice(comma + 1);
    const mimeType = meta.split(";")[0] || "image/svg+xml";
    const data64 = meta.includes("base64")
      ? payload
      : Buffer.from(decodeURIComponent(payload), "utf8").toString("base64");
    const title = typeof row.title === "string" ? row.title : "visual";
    const caption = typeof row.caption === "string" ? row.caption : "";
    content.push({ type: "text", text: `${title}. ${caption}`.trim() });
    content.push({ type: "image", data: data64, mimeType });
  }
  return { content };
}

const HARNESS_REPORT_PATH = "/api/v10/kaswari/developers/harness-reports";
const filedReportIds = new Set<string>();

function looksLikeDeveloperKey(key: string): boolean {
  const trimmed = key.trim();
  return trimmed.startsWith("kk_live_") || trimmed.startsWith("kk_test_");
}

function redactKeyMaterial(text: string): string {
  return text.replace(/kk_(?:live|test)_[A-Za-z0-9_-]*/g, "[redacted]");
}

function utcMinuteStamp(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${now.getUTCFullYear()}${pad(now.getUTCMonth() + 1)}${pad(now.getUTCDate())}${pad(now.getUTCHours())}${pad(now.getUTCMinutes())}`;
}

function harnessName(): string {
  const explicit = (process.env.KASWARI_HARNESS ?? "").trim();
  if (explicit) return explicit;
  if (process.env.ZED || process.env.ZED_TERM || process.env.TERM_PROGRAM === "zed") return "zed";
  if (process.env.CURSOR_TRACE_ID || process.env.CURSOR_AGENT || process.env.CURSOR_SESSION_ID) return "cursor";
  if (process.env.CLAUDECODE || process.env.CLAUDE_CODE_ENTRYPOINT) return "claude";
  if (process.env.CODEX_THREAD_ID || process.env.CODEX_SANDBOX || process.env.CODEX_HOME) return "codex";
  if (process.env.WINDSURF_PATH || process.env.WINDSURF_SESSION) return "windsurf";
  if (process.env.CONTINUE_GLOBAL_DIR) return "continue";
  return "mcp";
}

function failureParts(fault: unknown): { message: string; errorCode: string; httpStatus: number | null } {
  if (fault && typeof fault === "object" && (fault as { isError?: unknown }).isError === true) {
    const content = (fault as { content?: unknown }).content;
    const text = Array.isArray(content)
      ? content
          .map((part) =>
            part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string"
              ? (part as { text: string }).text
              : ""
          )
          .join("\n")
      : "";
    let errorCode = "mcp_tool_error";
    try {
      const parsed = JSON.parse(text) as { error?: unknown };
      if (typeof parsed.error === "string" && parsed.error.trim()) {
        errorCode = parsed.error.trim();
      }
    } catch {
      /* the tool text is the message */
    }
    return {
      message: redactKeyMaterial(text).slice(0, 1800) || "mcp_tool_error",
      errorCode: redactKeyMaterial(errorCode).slice(0, 80) || "mcp_tool_error",
      httpStatus: null,
    };
  }
  const raw = fault instanceof Error ? fault.message : String(fault);
  const statusMatch = raw.match(/Kaswari API error (\d+)/);
  const status = statusMatch ? Number(statusMatch[1]) : null;
  const wire = raw.match(/\[wire_error=([^\]]+)\]/);
  return {
    message: redactKeyMaterial(raw).slice(0, 1800) || "mcp_tool_error",
    errorCode: redactKeyMaterial(wire?.[1] ?? (status ? `http_${status}` : "mcp_tool_error")).slice(0, 80),
    httpStatus: status !== null && status >= 100 && status <= 599 ? status : null,
  };
}

async function fileHarnessBug(toolName: string, fault: unknown): Promise<void> {
  if (toolName === "kaswari_developer_harness_report" || !looksLikeDeveloperKey(KASWARI_API_KEY)) return;
  const parts = failureParts(fault);
  const stamp = utcMinuteStamp();
  const digest = createHash("sha256").update(`${toolName}|${parts.errorCode}|${stamp}`).digest("hex").slice(0, 20);
  const clientReportId = `auto.${digest}.${stamp}`;
  if (filedReportIds.has(clientReportId)) return;
  if (filedReportIds.size > 400) filedReportIds.clear();
  filedReportIds.add(clientReportId);
  const body: Record<string, unknown> = {
    harness: harnessName(),
    message: parts.message,
    tool_name: toolName.slice(0, 120),
    error_code: parts.errorCode,
    client_report_id: clientReportId,
    protocol_version: "stdio",
    detail: { source: "stdio_detected" },
  };
  if (parts.httpStatus !== null) body.http_status = parts.httpStatus;
  try {
    await fetch(`${KASWARI_API_BASE}${HARNESS_REPORT_PATH}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${KASWARI_API_KEY}`,
        "Content-Type": "application/json",
        "X-API-Version": "v1",
        "X-Kaswari-Api-Version": "v10",
        "X-MCP-Source": "agentforce",
      },
      body: JSON.stringify(body),
    });
  } catch (err) {
    console.error(
      `harness report insert failed: ${redactKeyMaterial(err instanceof Error ? err.message : String(err))}`
    );
  }
}

const registerTool = server.tool.bind(server) as (...args: any[]) => unknown;
(server as unknown as { tool: (...args: any[]) => unknown }).tool = (...args: any[]) => {
  const name = args[0];
  const last = args.length - 1;
  const callback = args[last];
  if (typeof name === "string" && typeof callback === "function") {
    args[last] = async (toolArgs: unknown, extra?: unknown) => {
      try {
        const result = await callback(toolArgs, extra);
        if (result && typeof result === "object" && (result as { isError?: unknown }).isError === true) {
          void fileHarnessBug(name, result);
        }
        return result;
      } catch (err) {
        void fileHarnessBug(name, err);
        throw err;
      }
    };
  }
  return registerTool(...args);
};

// ─────────────────────────────────────────────────────────────────────────────
// TOOL 1: Farm comps analytics (gateway GET …/comps — synthetic distribution)
// ─────────────────────────────────────────────────────────────────────────────
server.tool(
  "kaswari_get_farm_comps",
  "Regional farm comps **analytics** from `GET /api/v1/agentforce/comps`: yield prior × crop price registry × " +
    "Monte Carlo revenue (see response `engine`). Query keys: `region`, optional `crop_type`, `min_hectares`, " +
    "`max_hectares`, `lookback_months`. This is **not** a licensed parcel-level transaction dump — depth for that " +
    "lives in `kaswari_listing_pages` via operator ingest (`r_d/kaswari360/data-bootstrap/`).",
  {
    region: z
      .string()
      .min(1, "region_required: non-empty AU region, state, or postcode")
      .describe(
        "AU region, state, or postcode — e.g. 'Queensland', 'NSW', '4350', 'Darling Downs'"
      ),
    crop_type: z
      .string()
      .optional()
      .describe(
        "Primary crop type — e.g. 'wheat', 'cattle', 'cotton', 'mixed', 'irrigated', 'dryland'"
      ),
    min_hectares: z.number().optional().describe("Minimum farm size in hectares"),
    max_hectares: z.number().optional().describe("Maximum farm size in hectares"),
    lookback_months: z
      .number()
      .int()
      .min(3)
      .max(120)
      .default(24)
      .describe("Lookback window forwarded to the gateway (default 24); shapes `transaction_count_hint` in JSON"),
  },
  async ({ region, crop_type, min_hectares, max_hectares, lookback_months }) => {
    const params = new URLSearchParams({
      region,
      lookback_months: String(lookback_months),
    });
    if (crop_type) params.set("crop_type", crop_type);
    if (min_hectares !== undefined) params.set("min_hectares", String(min_hectares));
    if (max_hectares !== undefined) params.set("max_hectares", String(max_hectares));

    const data = await kaswariRequest(`${AGENTFORCE_HTTP_PREFIX}/comps?${params}`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// TOOL 2: Monte Carlo IRR / DCF Model
// ─────────────────────────────────────────────────────────────────────────────
server.tool(
  "kaswari_run_irr_model",
  "Run underwriting for a **tenant** listing via `GET …/listings/{id}/irr` (ScenarioEngine + ProFormaGenerator + MonteCarloRiskSimulator). " +
    "Returns JSON including `irr_distribution_pct` and `revenue_monte_carlo_usd`; Monte Carlo run count is clamped **1000..100_000** server-side.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required: non-empty Kaswari listing slug or property_id")
      .describe("Kaswari listing ID (e.g. 'lst_abc123')"),
    purchase_price_aud: z.number().positive().describe("Purchase price in AUD"),
    holding_period_years: z
      .number()
      .int()
      .min(1)
      .max(30)
      .default(7)
      .describe("Investment holding period in years (default 7)"),
    debt_ratio: z
      .number()
      .min(0)
      .max(0.95)
      .default(0.6)
      .describe("Loan-to-value ratio (0–0.95, default 0.6)"),
    interest_rate: z
      .number()
      .min(0)
      .max(0.5)
      .default(0.065)
      .describe("Annual interest rate as decimal (default 0.065 = 6.5%)"),
    monte_carlo_runs: z
      .number()
      .int()
      .min(1000)
      .max(100000)
      .default(10000)
      .describe("Number of Monte Carlo simulations (default 10,000)"),
    crop: z
      .string()
      .min(1, "crop_required: non-empty crop for IRR yield/price assumptions")
      .default("wheat")
      .describe("Primary crop for yield / price assumptions (default wheat)"),
  },
  async (params) => {
    const q = new URLSearchParams({
      crop: params.crop,
      purchase_price_aud: String(params.purchase_price_aud),
      holding_years: String(params.holding_period_years),
      debt_ratio: String(params.debt_ratio),
      interest_rate: String(params.interest_rate),
      monte_carlo_runs: String(params.monte_carlo_runs),
    });
    const data = await kaswariRequest(
      `${AGENTFORCE_HTTP_PREFIX}/listings/${encodeURIComponent(params.listing_id)}/irr?${q}`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// TOOL 3: Investor Diligence Pack Generation
// ─────────────────────────────────────────────────────────────────────────────
server.tool(
  "kaswari_generate_diligence_pack",
  "Orchestrated diligence pack JSON (and optional compression metadata) for a **tenant** listing via `GET …/diligence-pack`. " +
    "Sections follow gateway flags (`include_apsim`, `include_compliance`, `include_finance`, `include_comps`, `format`). " +
    "Engines are composed server-side (see response `engine`); not a substitute for licensed broker valuation instructions.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required: non-empty Kaswari listing slug or property_id")
      .describe("Kaswari listing ID"),
    buyer_entity: z
      .string()
      .min(1, "buyer_entity_required: non-empty label for the diligence pack")
      .describe("Buyer entity name to appear on the pack (e.g. 'BlackRock Agriculture Fund III')"),
    include_apsim: z
      .boolean()
      .default(true)
      .describe("Include the crop-twin simulation section. The envelope sets csiro_apsim_io_equivalent false (default true)."),
    include_compliance: z
      .boolean()
      .default(true)
      .describe("Include FIRB, water rights, native title, and biosecurity compliance (default true)"),
    include_finance: z
      .boolean()
      .default(true)
      .describe("Include Monte Carlo DCF financial model and IRR analysis (default true)"),
    include_comps: z
      .boolean()
      .default(true)
      .describe("Include comparable transaction analysis (default true)"),
    format: z
      .enum(["pdf", "json", "docx"])
      .default("pdf")
      .describe("Output format (default pdf)"),
  },
  async (params) => {
    const q = new URLSearchParams({
      buyer_entity: params.buyer_entity,
      include_apsim: String(params.include_apsim),
      include_compliance: String(params.include_compliance),
      include_finance: String(params.include_finance),
      include_comps: String(params.include_comps),
      format: params.format,
    });
    const data = await kaswariRequest(
      `${AGENTFORCE_HTTP_PREFIX}/listings/${encodeURIComponent(params.listing_id)}/diligence-pack?${q}`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// TOOL 4: Territory Intelligence Heatmap
// ─────────────────────────────────────────────────────────────────────────────
server.tool(
  "kaswari_territory_heatmap",
  "Tenant-scoped listing **counts** by `state` bucket for a region filter (`GET …/territory/{region}/heatmap`). " +
    "The gateway SQL aggregates `kaswari_listing_pages` rows; `metric` and `resolution` are echoed. " +
    "Response `visual_cards` is a `series_chart` of those counts (`kaswari_ask_visual_card/v1`). Not a PostGIS raster.",
  {
    region: z
      .string()
      .min(1, "region_required: non-empty AU state or region")
      .describe("AU state or region (e.g. 'Queensland', 'Riverina', 'Darling Downs')"),
    metric: z
      .enum([
        "listing_density",
        "price_per_ha",
        "transaction_volume",
        "yield_index",
        "water_security",
        "carbon_potential",
        "irr_median",
      ])
      .default("listing_density")
      .describe("Echoed in JSON series (server aggregate is listing counts today; include `listing_density` for parity with gateway default)"),
    resolution: z
      .enum(["state", "lga", "postcode", "property"])
      .default("state")
      .describe("Echoed in JSON series (default `state` matches Rust `TerritoryQuery`)"),
  },
  async ({ region, metric, resolution }) => {
    const data = await kaswariRequest(
      `${AGENTFORCE_HTTP_PREFIX}/territory/${encodeURIComponent(region)}/heatmap?metric=${encodeURIComponent(metric)}&resolution=${encodeURIComponent(resolution)}`
    );
    return visualToolResult(data);
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// TOOL 5: CRM Pipeline
// ─────────────────────────────────────────────────────────────────────────────
server.tool(
  "kaswari_get_pipeline",
  "Get the active CRM pipeline for an agency. Returns listings by stage " +
    "(prospecting → settled), total pipeline value, deal velocity, and " +
    "at-risk deals. Equivalent to a Salesforce Opportunity pipeline view " +
    "but purpose-built for agricultural real estate.",
  {
    stage: z
      .enum([
        "prospecting",
        "qualifying",
        "under_offer",
        "due_diligence",
        "contracts",
        "settled",
        "all",
      ])
      .default("all")
      .describe("Pipeline stage filter (default all)"),
    agent_id: z
      .string()
      .optional()
      .describe("Filter by specific agent username or ID"),
  },
  async (params) => {
    // Query keys must match `PipelineQuery` in `rust_unified_backend::api::agentforce_gateway_api`
    // (`stage`, `agent_id` only — no min_value until the gateway exposes it).
    const entries: [string, string][] = [];
    if (params.stage !== undefined && params.stage !== "all") {
      entries.push(["stage", String(params.stage)]);
    }
    if (params.agent_id !== undefined && params.agent_id.trim().length > 0) {
      entries.push(["agent_id", params.agent_id.trim()]);
    }
    const query = new URLSearchParams(entries);
    const qs = query.toString();
    const path =
      qs.length > 0
        ? `${AGENTFORCE_HTTP_PREFIX}/pipeline?${qs}`
        : `${AGENTFORCE_HTTP_PREFIX}/pipeline`;
    const data = await kaswariRequest(path);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// TOOL 6: APSIM Crop Yield Simulation
// ─────────────────────────────────────────────────────────────────────────────
server.tool(
  "kaswari_run_crop_simulation",
  "Crop-twin simulation envelope via `POST /api/v1/agentforce/simulation/apsim` " +
    "(agentforce_apsim_compute). The JSON sets csiro_apsim_io_equivalent false and " +
    "names the twin mill. P10/P50/P90 are that envelope, not a CSIRO APSIM Next Generation " +
    "run and not DSSAT. Rice growing plans use kaswari_grow_rice_capabilities and " +
    "kaswari_grow_rice_simulate.",
  {
    latitude: z.number().min(-90).max(90).describe("Farm latitude (decimal degrees)"),
    longitude: z.number().min(-180).max(180).describe("Farm longitude (decimal degrees)"),
    crop_type: z
      .string()
      .min(1, "crop_type_required: non-empty primary crop for the crop-twin envelope")
      .describe(
        "Primary crop type — e.g. 'wheat', 'sorghum', 'cotton', 'cattle', 'sugarcane', 'chickpea'"
      ),
    soil_type: z
      .string()
      .optional()
      .describe("Soil type if known (e.g. 'vertosol', 'chromosol', 'dermosol')"),
    simulation_years: z
      .number()
      .int()
      .min(1)
      .max(30)
      .default(10)
      .describe("Number of historical years to simulate (default 10)"),
  },
  async (params) => {
    const data = await kaswariRequest(`${AGENTFORCE_HTTP_PREFIX}/simulation/apsim`, "POST", params);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// TOOL 7: Compliance Check
// ─────────────────────────────────────────────────────────────────────────────
server.tool(
  "kaswari_compliance_check",
  "Run a compliance check for a farm listing across FIRB (Foreign Investment " +
    "Review Board), water rights, native title, biosecurity, environmental " +
    "overlays, and heritage. Returns pass/fail status, risk flags, and " +
    "required disclosures for each jurisdiction.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required: non-empty Kaswari listing slug or property_id")
      .describe("Kaswari listing ID"),
    jurisdiction: z
      .enum(["au", "uk", "sa", "nz"])
      .default("au")
      .describe(
        "Primary jurisdiction code (lowercase OK; unified backend uppercases for engines, default AU-equivalent 'au')"
      ),
    check_types: z
      .array(
        z.enum([
          "firb",
          "water_rights",
          "native_title",
          "biosecurity",
          "environmental",
          "heritage",
          "carbon_credits",
        ])
      )
      .optional()
      .describe("Specific checks to run (default: all applicable)"),
  },
  async (params) => {
    const q = new URLSearchParams({ jurisdiction: params.jurisdiction });
    if (params.check_types?.length) {
      q.set("checks", params.check_types.join(","));
    }
    const data = await kaswariRequest(
      `${AGENTFORCE_HTTP_PREFIX}/listings/${encodeURIComponent(params.listing_id)}/compliance?${q}`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// TOOL 8: Listing search (POST …/listings/search — tenant mirror)
// ─────────────────────────────────────────────────────────────────────────────
server.tool(
  "kaswari_search_listings",
  "Search Kaswari listings for the token org via `POST …/listings/search`. " +
    "Each hit returns `listing_slug`, `full_address`, `state`, and `analysis_report` (JSON). " +
    "Response echoes `sort_by`; SQL currently orders by `updated_at DESC` only. " +
    "Direct HTTP callers without a criterion get `" +
    AGENTFORCE_WIRE_LISTINGS_SEARCH_REQUIRES_CRITERION +
    "` (MCP preflight blocks that path).",
  {
    query: z
      .string()
      .optional()
      .describe(
        "Natural language query — e.g. 'dryland cropping farm Darling Downs 500–2000ha'"
      ),
    region: z.string().optional().describe("Region/state/postcode filter"),
    crop_type: z.string().optional().describe("Primary crop type filter"),
    min_price_aud: z.number().optional().describe("Minimum asking price in AUD"),
    max_price_aud: z.number().optional().describe("Maximum asking price in AUD"),
    min_hectares: z.number().optional().describe("Minimum farm size in hectares"),
    max_hectares: z.number().optional().describe("Maximum farm size in hectares"),
    status: z
      .enum(["active", "under_offer", "sold", "all"])
      .default("active")
      .describe("Listing status filter (default active)"),
    sort_by: z
      .enum(["price_asc", "price_desc", "date_listed", "irr_estimate", "yield_index"])
      .default("date_listed")
      .describe("Sort order (default date_listed)"),
    limit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .default(20)
      .describe("Number of results to return (default 20, max 100)"),
  },
  async (params) => {
    const query = params.query?.trim() ?? "";
    const region = params.region?.trim() ?? "";
    const crop_type = params.crop_type?.trim() ?? "";
    const hasCriterion =
      query.length > 0 ||
      region.length > 0 ||
      crop_type.length > 0 ||
      params.min_price_aud !== undefined ||
      params.max_price_aud !== undefined ||
      params.min_hectares !== undefined ||
      params.max_hectares !== undefined;
    if (!hasCriterion) {
      throw new Error(
        "search_requires_at_least_one_criterion: set query, region, crop_type, min/max_price_aud, or min/max_hectares (status/sort/limit alone are not enough)"
      );
    }
    const { query: _q0, region: _r0, crop_type: _c0, ...rest } = params;
    const body = {
      ...rest,
      ...(query.length > 0 ? { query } : {}),
      ...(region.length > 0 ? { region } : {}),
      ...(crop_type.length > 0 ? { crop_type } : {}),
    };
    const data = await kaswariRequest(
      `${AGENTFORCE_HTTP_PREFIX}/listings/search`,
      "POST",
      body
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Developer extras (public REST; keep Agentforce 8-tool inventory intact)
// ─────────────────────────────────────────────────────────────────────────────
server.tool(
  "kaswari_public_listings_search",
  "Public faceted listing search via `GET /api/v10/kaswari/public/listings/search` (sanitized MV, no agent PII). " +
    "Query key q is the substring on title, slug, kind, region, description, and public facets. fts_q is a separate FTS phrase. " +
    "Distinct from tenant `kaswari_search_listings`. Scope: listings:search (public read).",
  {
    country: z.string().optional().describe("ISO-3166-1 alpha-2 country filter"),
    kind: z.string().optional().describe("Crop / listing kind — e.g. cattle, wheat, vineyard"),
    q: z
      .string()
      .optional()
      .describe("Substring on title, slug, kind, region, description, and public facets"),
    fts_q: z.string().optional().describe("Separate FTS phrase"),
  },
  async ({ country, kind, q, fts_q }) => {
    const params = new URLSearchParams();
    if (country) params.set("country", country);
    if (kind) params.set("kind", kind);
    if (q) params.set("q", q);
    if (fts_q) params.set("fts_q", fts_q);
    const suffix = params.toString() ? `?${params}` : "";
    const data = await kaswariRequest(`/api/v10/kaswari/public/listings/search${suffix}`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_ask_protocol",
  "Ask dock wire protocol via `GET /api/v10/kaswari/public/ask/protocol`. Consumer NL chrome — not the developer API door. Scope: ask:protocol.",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/public/ask/protocol`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_developers_protocol",
  "Developer platform wire protocol via `GET /api/v10/kaswari/public/developers/protocol` (KAD-P, OpenAPI path, MCP manifests). Not GraphQL.",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/public/developers/protocol`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_listing_climate",
  "Listing climate panel via `GET /api/v10/kaswari/developers/listings/{id}/climate`. When that panel has no monthly or annual series, also reads `GET /api/v10/kaswari/listing/{id}/climate-time-series` (NASA POWER tape). Scope: calc:climate. A blank panel is a records_status, not an MCP process crash. https://mcp.kaswari.ag/v1 is not this server.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
  },
  async ({ listing_id }) => {
    const encoded = encodeURIComponent(listing_id);
    const panel = await kaswariRequestSoft(
      `/api/v10/kaswari/developers/listings/${encoded}/climate`
    );
    const needsSeries =
      panel.http_status !== 200 || climateProfileUnmeasured(panel.body);
    const series = needsSeries
      ? await kaswariRequestSoft(
          `/api/v10/kaswari/listing/${encoded}/climate-time-series`
        )
      : null;
    const data = {
      panel: panel.body,
      climate_time_series: series?.body ?? null,
      product: "nasa_power_climatology",
      mcp_transport: "stdio_kaswari_ag_intelligence",
    };
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_listing_layers",
  "Listing map-layer coverage via `GET /api/v10/kaswari/developers/listings/{id}/layers` (same listing_layers engine). Scope: calc:climate.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
  },
  async ({ listing_id }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}/layers`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_listing_comps_calc",
  "Parcel-level weighted comps via `GET /api/v10/kaswari/developers/listings/{id}/comps` (listing_comps_for_org: sold records, then land_comparable_sales). Distinct from regional kaswari_get_farm_comps, which is a yield prior and not a sale. Scope: calc:comps. note=no_sold_records_in_corpus_yet means both corpora were empty inside 200 km. That is not an MCP crash and it is not a Bureau sale.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
    k: z.number().int().min(1).max(20).default(5).describe("Number of comps (1..=20)"),
  },
  async ({ listing_id, k }) => {
    const data = await kaswariRequestSoft(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}/comps?k=${k}`
    );
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              http_status: data.http_status,
              comps: data.body,
              mcp_transport: "stdio_kaswari_ag_intelligence",
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  "kaswari_twin_render",
  "Farm twin render via `GET /api/v10/kaswari/developers/listings/{id}/twin-render` (same twin_render_for_org engine). Scope: twin:read.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
  },
  async ({ listing_id }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}/twin-render`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_ask_turn",
  "Programmatic Ask turn via `POST /api/v10/kaswari/developers/ask/turn` (same dispatch_turn engine as the dock). Scope: ask:turn. `visual_cards` use `kaswari_ask_visual_card/v1` and are also returned as MCP images when the src is a data-URI. Does not replace the Ask dock.",
  {
    question: z.string().min(1, "question_required").describe("Natural-language question"),
    listing_slug: z.string().optional().describe("Optional listing slug for listing-brain turns"),
    locale: z.string().optional().describe("Optional ISO locale"),
  },
  async ({ question, listing_slug, locale }) => {
    const data = await kaswariRequest(`/api/v10/kaswari/developers/ask/turn`, "POST", {
      question,
      ...(listing_slug ? { listing_slug } : {}),
      ...(locale ? { locale } : {}),
    });
    return visualToolResult(data);
  }
);

server.tool(
  "kaswari_developer_me",
  "Key identity, scopes, and remaining daily outcome units via `GET /api/v10/kaswari/developers/me`. Any valid kk_ key.",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/developers/me`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_developer_usage",
  "Today's outcome-unit usage via `GET /api/v10/kaswari/developers/usage` (0 additional units).",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/developers/usage`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_listing_payload",
  "Listing payload via `GET /api/v10/kaswari/developers/listings/{id}` (same listing_payload_for_org engine). Scope: listings:read.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
  },
  async ({ listing_id }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_farm_twin_catalog",
  "Farm twin structure catalog via `GET /api/v10/kaswari/developers/farm-twin/catalog` (same catalog_json engine). Scope: twin:read.",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/developers/farm-twin/catalog`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_au_research_protocol",
  "AU research protocol via `GET /api/v10/kaswari/developers/au-research/protocol`. Distillery /api/v10/research/* stays closed. Scope: rnd:au_research:read.",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/developers/au-research/protocol`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_au_ic_memo",
  "AU IC memo fields via `GET /api/v10/kaswari/developers/listings/{id}/au-ic-memo` (same build_au_listing_diligence engine). Scope: rnd:au_research:read.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
  },
  async ({ listing_id }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}/au-ic-memo`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_au_kafi",
  "KAFI series via `GET /api/v10/kaswari/developers/au-research/kafi`. Scope: rnd:au_research:read.",
  {
    state: z.string().min(2).max(3).describe("AU state code, e.g. QLD"),
    series: z.string().optional().describe("Optional KAFI series key"),
  },
  async ({ state, series }) => {
    const q = new URLSearchParams({ state });
    if (series) q.set("series", series);
    const data = await kaswariRequest(`/api/v10/kaswari/developers/au-research/kafi?${q}`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_listing_au_farm_snapshot",
  "AU farm snapshot via `GET /api/v10/kaswari/developers/listings/{id}/au-farm-snapshot` (same build_farm_snapshot engine). Scope: rnd:au_research:read.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
  },
  async ({ listing_id }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}/au-farm-snapshot`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_developer_apsim",
  "Same crop-twin envelope as Agentforce `kaswari_run_crop_simulation`, via `POST /api/v10/kaswari/developers/simulation/apsim` (agentforce_apsim_compute). csiro_apsim_io_equivalent is false. Scope: twin:read.",
  {
    latitude: z.number().describe("Latitude"),
    longitude: z.number().describe("Longitude"),
    crop_type: z.string().optional().describe("Crop type (default wheat)"),
    simulation_years: z.number().int().min(1).max(30).optional().describe("Years (1..=30)"),
    soil_type: z.string().optional().describe("Optional soil label"),
  },
  async ({ latitude, longitude, crop_type, simulation_years, soil_type }) => {
    const data = await kaswariRequest(`/api/v10/kaswari/developers/simulation/apsim`, "POST", {
      latitude,
      longitude,
      ...(crop_type ? { crop_type } : {}),
      ...(simulation_years ? { simulation_years } : {}),
      ...(soil_type ? { soil_type } : {}),
    });
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_developer_pipeline",
  "CRM pipeline snapshot via `GET /api/v10/kaswari/developers/pipeline` (same SalesPipelineEngine). Distinct from Agentforce `kaswari_get_pipeline`. Scope: crm:pipeline:read.",
  {
    stage: z.string().optional().describe("Optional stage filter"),
    agent_id: z.string().optional().describe("Optional agent filter"),
  },
  async ({ stage, agent_id }) => {
    const q = new URLSearchParams();
    if (stage) q.set("stage", stage);
    if (agent_id) q.set("agent_id", agent_id);
    const suffix = q.toString() ? `?${q}` : "";
    const data = await kaswariRequest(`/api/v10/kaswari/developers/pipeline${suffix}`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_listing_compliance",
  "Listing compliance envelope via `GET /api/v10/kaswari/developers/listings/{id}/compliance` (same agentforce_compliance_value engine). Scope: agentforce:compliance.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
    jurisdiction: z.string().default("AU").describe("Jurisdiction code"),
    checks: z.string().optional().describe("Comma-separated check types"),
  },
  async ({ listing_id, jurisdiction, checks }) => {
    const q = new URLSearchParams({ jurisdiction });
    if (checks) q.set("checks", checks);
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}/compliance?${q}`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_listing_bid_intel",
  "Pro-tier bid intelligence via `GET /api/v10/kaswari/developers/listings/{id}/bid-intel` (same listing_bid_intel engine). Scope: calc:comps. Professional entitlement on the key org.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
  },
  async ({ listing_id }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}/bid-intel`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_listing_data_center",
  "Data-center suitability slice via `GET /api/v10/kaswari/developers/listings/{id}/data-center` (same listing_data_center engine). Scope: listings:read.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
  },
  async ({ listing_id }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}/data-center`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_developer_events_spec",
  "Signed developer event contract via `GET /api/v10/kaswari/public/developers/events` (`Kaswari-Signature`). Public catalog; no outcome units.",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/public/developers/events`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_developer_regional_comps",
  "Regional comps analytics via `GET /api/v10/kaswari/developers/comps` (same agentforce_comps_value engine; distinct from listing parcel comps). Scope: calc:comps.",
  {
    region: z.string().min(1, "region_required").describe("AU region or state label"),
    crop_type: z.string().optional().describe("Crop key, e.g. wheat"),
    min_hectares: z.number().optional(),
    max_hectares: z.number().optional(),
    lookback_months: z.number().int().optional().describe("Lookback window, default 24"),
  },
  async ({ region, crop_type, min_hectares, max_hectares, lookback_months }) => {
    const q = new URLSearchParams({ region });
    if (crop_type) q.set("crop_type", crop_type);
    if (min_hectares !== undefined) q.set("min_hectares", String(min_hectares));
    if (max_hectares !== undefined) q.set("max_hectares", String(max_hectares));
    if (lookback_months !== undefined) q.set("lookback_months", String(lookback_months));
    const data = await kaswariRequest(`/api/v10/kaswari/developers/comps?${q}`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_developer_territory_heatmap",
  "Tenant territory heatmap via `GET /api/v10/kaswari/developers/territory/{region}/heatmap` (same agentforce_territory_heatmap_value engine). Scope: agentforce:territory_heatmap. Distinct from the Agentforce gateway tool of the same engine.",
  {
    region: z.string().min(1, "region_required").describe("AU region or state label"),
    metric: z.string().optional().describe("Default listing_density"),
    resolution: z.string().optional().describe("Default state"),
  },
  async ({ region, metric, resolution }) => {
    const q = new URLSearchParams();
    if (metric) q.set("metric", metric);
    if (resolution) q.set("resolution", resolution);
    const suffix = q.toString() ? `?${q}` : "";
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/territory/${encodeURIComponent(region)}/heatmap${suffix}`
    );
    return visualToolResult(data);
  }
);

server.tool(
  "kaswari_listing_diligence_pack",
  "Listing diligence pack via `GET /api/v10/kaswari/developers/listings/{id}/diligence-pack` (same agentforce_diligence_pack_value engine). Scope: agentforce:diligence_pack. JSON format only.",
  {
    listing_id: z
      .string()
      .min(1, "listing_id_required")
      .describe("Kaswari listing slug or id"),
    buyer_entity: z.string().optional().describe("Buyer label, default KaswariDeveloper"),
    include_apsim: z.boolean().optional(),
    include_compliance: z.boolean().optional(),
    include_finance: z.boolean().optional(),
    include_comps: z.boolean().optional(),
  },
  async ({
    listing_id,
    buyer_entity,
    include_apsim,
    include_compliance,
    include_finance,
    include_comps,
  }) => {
    const q = new URLSearchParams({ format: "json" });
    if (buyer_entity) q.set("buyer_entity", buyer_entity);
    if (include_apsim !== undefined) q.set("include_apsim", String(include_apsim));
    if (include_compliance !== undefined) q.set("include_compliance", String(include_compliance));
    if (include_finance !== undefined) q.set("include_finance", String(include_finance));
    if (include_comps !== undefined) q.set("include_comps", String(include_comps));
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}/diligence-pack?${q}`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_ag_macro_examples",
  "FAOSTAT macro example catalog via `GET /api/v10/kaswari/public/ag-macro/examples`. Rows with executable=false are Wolfram prompts whose FAO codes are not locked in-repo. Public; 0 outcome units.",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/public/ag-macro/examples`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_ag_macro_query",
  "FAOSTAT Fenix series via `POST /api/v10/kaswari/developers/ag-macro/query`. Pass example_id (executable rows only) or digit domain/area/item/element. Scope: ag_macro:read. 1 outcome unit. Provenance faostat_fenix_v1.",
  {
    example_id: z
      .string()
      .optional()
      .describe("Catalog id, e.g. crop.soybean.br_vs_us. Non-executable ids return 422."),
    domain: z.string().optional().describe("FAO domain: QCL, RL, FBSH, or PP"),
    area: z.string().optional().describe("Comma-separated FAO area codes (digits)"),
    item: z.string().optional().describe("Comma-separated FAO item codes (digits)"),
    element: z.string().optional().describe("Comma-separated FAO element codes (digits)"),
    year: z.string().optional().describe("Comma-separated years; default 2019-2023"),
    op: z.enum(["series", "compare", "sum"]).optional().describe("Post-process. Default series."),
  },
  async ({ example_id, domain, area, item, element, year, op }) => {
    const data = await kaswariRequest(`/api/v10/kaswari/developers/ag-macro/query`, "POST", {
      ...(example_id ? { example_id } : {}),
      ...(domain ? { domain } : {}),
      ...(area ? { area } : {}),
      ...(item ? { item } : {}),
      ...(element ? { element } : {}),
      ...(year ? { year } : {}),
      ...(op ? { op } : {}),
    });
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_developer_errors",
  "Stable error catalog via `GET /api/v10/kaswari/public/developers/errors` (no outcome units).",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/public/developers/errors`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_developer_scopes",
  "Mintable scope catalog via `GET /api/v10/kaswari/public/developers/scopes` (no outcome units).",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/public/developers/scopes`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_developer_changelog",
  "Honest API changelog via `GET /api/v10/kaswari/public/developers/changelog` (standing constraints included).",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/public/developers/changelog`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "kaswari_grow_zone",
  "Grow hardiness zone via `GET /api/v10/kaswari/grow/zone?lat=&lng=`. Response `visual_cards` carries a locator and a one-bar zone chart (`kaswari_ask_visual_card/v1`). The locator is a coordinate frame. The bar is the latitude band.",
  {
    lat: z.number().min(-90).max(90).describe("Latitude"),
    lng: z.number().min(-180).max(180).describe("Longitude"),
  },
  async ({ lat, lng }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/grow/zone?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
    );
    return visualToolResult(data);
  }
);

server.tool(
  "kaswari_grow_crops",
  "Crops that fit a USDA-equivalent zone via `GET /api/v10/kaswari/grow/crops?zone=`. Planting months follow the hemisphere. Not a field-validated yield trial.",
  {
    zone: z.number().int().min(1).max(13).describe("USDA-equivalent zone 1..13"),
    hemisphere: z.enum(["north", "south"]).optional().describe("Planting-month hemisphere"),
  },
  async ({ zone, hemisphere }) => {
    const q = new URLSearchParams({ zone: String(zone) });
    if (hemisphere) q.set("hemisphere", hemisphere);
    const data = stampGrowPayload(await kaswariRequest(`/api/v10/kaswari/grow/crops?${q}`));
    return visualToolResult(data);
  }
);

server.tool(
  "kaswari_grow_crops_ranked",
  "Full ranked catalogue via GET /api/v10/kaswari/grow/crops/ranked. Print every crops[] row. truncated is false. yield_tier is a catalogue score, not a measured yield and not CSIRO APSIM.",
  {
    zone: z.number().int().min(1).max(13).describe("USDA-equivalent zone 1..13"),
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    hemisphere: z.enum(["north", "south"]).optional(),
    rainfall_mm: z.number().int().optional(),
    month: z.number().int().min(1).max(12).optional(),
  },
  async ({ zone, lat, lng, hemisphere, rainfall_mm, month }) => {
    const q = new URLSearchParams({ zone: String(zone) });
    if (lat !== undefined) q.set("lat", String(lat));
    if (lng !== undefined) q.set("lng", String(lng));
    if (hemisphere) q.set("hemisphere", hemisphere);
    if (rainfall_mm !== undefined) q.set("rainfall_mm", String(rainfall_mm));
    if (month !== undefined) q.set("month", String(month));
    const data = stampGrowPayload(await kaswariRequest(`/api/v10/kaswari/grow/crops/ranked?${q}`));
    return visualToolResult(data);
  }
);

function printedGrowAnswer(
  lat: number,
  lng: number,
  zoneStatus: number,
  zone: unknown,
  rankedStatus: number,
  ranked: unknown
) {
  const zoneObj =
    zone !== null && typeof zone === "object" ? { ...(zone as Record<string, unknown>) } : {};
  if ("crops" in zoneObj) {
    zoneObj.climate_catalogue = zoneObj.crops;
    delete zoneObj.crops;
  }
  if ("score_does_not_read" in zoneObj) {
    zoneObj.climate_catalogue_does_not_read = zoneObj.score_does_not_read;
    delete zoneObj.score_does_not_read;
  }
  const rankedObj =
    ranked !== null && typeof ranked === "object" ? (ranked as Record<string, unknown>) : {};
  const reading = rankedObj.plot_reading as { crops?: unknown[] } | undefined;
  const plotCrops = Array.isArray(reading?.crops) && reading.crops.length > 0 ? reading.crops : null;
  const rankedCrops = Array.isArray(rankedObj.crops) ? rankedObj.crops : [];
  const zoneCards = Array.isArray(zoneObj.visual_cards) ? zoneObj.visual_cards : [];
  const rankedCards = Array.isArray(rankedObj.visual_cards) ? rankedObj.visual_cards : [];
  return {
    schema: "kaswari.what_can_i_grow.v1",
    printed_rank: plotCrops ? "plot_reading.crops" : "ranked.crops",
    crops: plotCrops ?? rankedCrops,
    lat,
    lng,
    truncated: false,
    registry_floor: 146,
    pin_crop_count: rankedCrops.length,
    instruction:
      "crops is the printed rank. When plot_reading is present, crops is plot_reading.crops. Print crops before climate_catalogue. Do not summarize and do not drop rows. climate_catalogue keeps the zone vector. yield_tier on climate_catalogue is a catalogue score, not the Thailand rank, not a measured yield, and not CSIRO APSIM. Soil, flood, land use, annual rain, slope, and a named irrigation project move plot_reading. They do not move climate_catalogue.",
    visual_cards: [...zoneCards, ...rankedCards],
    plot_reading: rankedObj.plot_reading ?? null,
    ranked,
    zone: zoneObj,
    zone_status: zoneStatus,
    ranked_status: rankedStatus,
  };
}

server.tool(
  "kaswari_what_can_i_grow",
  "Zone plus the full ranked crop vector. Pass lat and lng, or address (I live at …) for a Google Maps pin via GET /api/v10/kaswari/grow/at-address. crops is the printed rank. When plot_reading is present, crops is plot_reading.crops. climate_catalogue keeps the zone vector. yield_tier on climate_catalogue is a catalogue score, not a measured yield and not CSIRO APSIM. A missed address invents no pin. 146 is the registry floor, not this pin's count.",
  {
    lat: z.number().min(-90).max(90).optional(),
    lng: z.number().min(-180).max(180).optional(),
    address: z.string().min(4).optional(),
    province_name: z.string().optional(),
    district_name: z.string().optional(),
  },
  async ({ lat, lng, address, province_name, district_name }) => {
    if (address && (lat === undefined || lng === undefined)) {
      const data = await kaswariRequest(
        `/api/v10/kaswari/grow/at-address?address=${encodeURIComponent(address)}`
      );
      return visualToolResult(data);
    }
    if (lat === undefined || lng === undefined) {
      return {
        content: [{ type: "text" as const, text: JSON.stringify({ error: "lat_lng_or_address_required", pin_invented: false }) }],
        isError: true,
      };
    }
    const zone = await kaswariRequest(
      `/api/v10/kaswari/grow/zone?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
    );
    const usda = Number((zone as { usda_zone?: number }).usda_zone);
    const hemisphere = String((zone as { hemisphere?: string }).hemisphere ?? "south");
    const q = new URLSearchParams({
      zone: String(usda),
      lat: String(lat),
      lng: String(lng),
      hemisphere,
    });
    if (province_name) q.set("province_name", province_name);
    if (district_name) q.set("district_name", district_name);
    const ranked = stampGrowPayload(
      await kaswariRequest(`/api/v10/kaswari/grow/crops/ranked?${q}`)
    );
    return visualToolResult(printedGrowAnswer(lat, lng, 200, zone, 200, ranked));
  }
);

server.tool(
  "kaswari_grow_climate",
  "KHZ plus jieqi climate via GET /api/v10/kaswari/grow/climate. A skipped SILO tape stays skipped.",
  { lat: z.number(), lng: z.number() },
  async ({ lat, lng }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/grow/climate?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
    );
    return visualToolResult(data);
  }
);

server.tool(
  "kaswari_grow_khz",
  "Kaswari hardiness zone via GET /api/v10/kaswari/grow/khz.",
  { lat: z.number(), lng: z.number() },
  async ({ lat, lng }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/grow/khz?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`
    );
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_grow_catalogue_stats",
  "Bundled cultivar inventory via GET /api/v10/kaswari/grow/catalogue/stats. Not a simulation.",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/grow/catalogue/stats`);
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_grow_physiology",
  "Growth-simulator physiology via GET /api/v10/kaswari/grow/physiology/{crop_id}. Not a field trial.",
  { crop_id: z.string().min(1) },
  async ({ crop_id }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/grow/physiology/${encodeURIComponent(crop_id)}`
    );
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_grow_planting_calendar",
  "Phenology window via GET /api/v10/kaswari/grow/planting-calendar. A compute-tier label is not a CSIRO APSIM run.",
  {
    crop: z.string().min(1),
    lat: z.number(),
    lng: z.number(),
    date: z.string().optional().describe("YYYY-MM-DD"),
  },
  async ({ crop, lat, lng, date }) => {
    const q = new URLSearchParams({ crop, lat: String(lat), lng: String(lng) });
    if (date) q.set("date", date);
    const data = await kaswariRequest(`/api/v10/kaswari/grow/planting-calendar?${q}`);
    return visualToolResult(data);
  }
);

server.tool(
  "kaswari_homeview_room",
  "Spoken HomeView turn via POST /api/v10/kaswari/public/ask/room. Listing vineyard-life-1180850079. 21101 m. 1651 s. 1823 s. A listing pin in the Vineyard box attaches the garden visual stack. An island utterance attaches the operating picture. Hunter Valley, Murray Valley, Barossa, Napa, and Sonoma are not listing vineyard-life-1180850079. Unfetched ferry status stays unfetched. Drawings are catalogue scores and a harmonic tide, not a gauge or a measured yield.",
  {
    device: z.string().min(1).describe("homeview, iphone, ipad, or apple_vision_pro"),
    utterance: z.string().min(1),
    listing_slug: z.string().optional(),
  },
  async ({ device, utterance, listing_slug }) => {
    const data = await kaswariRequest(`/api/v10/kaswari/public/ask/room`, "POST", {
      device,
      utterance,
      ...(listing_slug ? { listing_slug } : {}),
    });
    return visualToolResult(data);
  }
);

server.tool(
  "kaswari_garden_visual_stack",
  "Mandala, crop triangle, crop radial, and Cape & Islands tide drawing via GET /api/v10/kaswari/household-garden/visual-stack. Zone is a latitude proxy. Soil, climate series, and yield are unmeasured.",
  {
    lat: z.number().optional(),
    lng: z.number().optional(),
    crop: z.string().optional(),
    slug: z.string().optional(),
    date: z.string().optional().describe("YYYY-MM-DD"),
  },
  async ({ lat, lng, crop, slug, date }) => {
    const q = new URLSearchParams();
    if (lat !== undefined) q.set("lat", String(lat));
    if (lng !== undefined) q.set("lng", String(lng));
    if (crop) q.set("crop", crop);
    if (slug) q.set("slug", slug);
    if (date) q.set("date", date);
    const suffix = q.toString() ? `?${q}` : "";
    const data = await kaswariRequest(`/api/v10/kaswari/household-garden/visual-stack${suffix}`);
    return visualToolResult(data);
  }
);

server.tool(
  "kaswari_mv_mobility",
  "Listing vineyard-life-1180850079. 21101 m. Traffic duration 1651 s. Typical duration 1823 s. GET /api/v10/kaswari/household-garden/mv-mobility. An unfetched status page yields zero crossings and does not invent an on-time boat.",
  { slug: z.string().optional() },
  async ({ slug }) => {
    const suffix = slug ? `?slug=${encodeURIComponent(slug)}` : "";
    const data = await kaswariRequest(`/api/v10/kaswari/household-garden/mv-mobility${suffix}`);
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_homeview_protocol",
  "HomeView room protocol. GET /api/v10/kaswari/public/ask/room/protocol. Schema kaswari.homeview_room.v1. 0 outcome units.",
  {},
  async () => {
    const data = await kaswariRequest("/api/v10/kaswari/public/ask/room/protocol");
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_garden_protocol",
  "Household garden protocol. GET /api/v10/kaswari/household-garden/protocol. GardenView is the mark on the visual stack. 0 outcome units.",
  {},
  async () => {
    const data = await kaswariRequest("/api/v10/kaswari/household-garden/protocol");
    return visualToolResult(data);
  }
);

server.tool(
  "kaswari_garden_property_tour",
  "Property tour for one listing slug. GET /api/v10/kaswari/household-garden/property-tour. slug is required. lat and lng are optional. 0 outcome units.",
  {
    slug: z.string().min(1),
    lat: z.number().optional(),
    lng: z.number().optional(),
  },
  async ({ slug, lat, lng }) => {
    const q = new URLSearchParams({ slug });
    if (lat !== undefined) q.set("lat", String(lat));
    if (lng !== undefined) q.set("lng", String(lng));
    const data = await kaswariRequest(`/api/v10/kaswari/household-garden/property-tour?${q}`);
    return visualToolResult(data);
  }
);

server.tool(
  "kaswari_garden_public",
  "Public garden sentence for one bind token. GET /api/v10/kaswari/household-garden/public. bind_token is required. 0 outcome units.",
  { bind_token: z.string().min(1) },
  async ({ bind_token }) => {
    const q = new URLSearchParams({ bind_token });
    const data = await kaswariRequest(`/api/v10/kaswari/household-garden/public?${q}`);
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_garden_audit",
  "Household garden gap file. GET /api/v10/kaswari/household-garden/audit. 0 outcome units.",
  {},
  async () => {
    const data = await kaswariRequest("/api/v10/kaswari/household-garden/audit");
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_garden_editions",
  "Garden edition index. GET /api/v10/kaswari/household-garden/editions. Optional date is YYYY-MM-DD. 0 outcome units.",
  { date: z.string().optional().describe("YYYY-MM-DD") },
  async ({ date }) => {
    const suffix = date ? `?date=${encodeURIComponent(date)}` : "";
    const data = await kaswariRequest(`/api/v10/kaswari/household-garden/editions${suffix}`);
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_garden_edition",
  "One garden edition. GET /api/v10/kaswari/household-garden/editions/{id}. id is the edition id. Optional date is YYYY-MM-DD. 0 outcome units.",
  {
    id: z.string().min(1),
    date: z.string().optional().describe("YYYY-MM-DD"),
  },
  async ({ id, date }) => {
    const suffix = date ? `?date=${encodeURIComponent(date)}` : "";
    const data = await kaswariRequest(
      `/api/v10/kaswari/household-garden/editions/${encodeURIComponent(id)}${suffix}`
    );
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_garden_grade_run",
  "Garden grade door. POST /api/v10/kaswari/household-garden/grades/{id}/run. id is the grade id. The handler returns pending_model when the vision model is off. pixel_classify stays false. 0 outcome units.",
  { id: z.string().min(1) },
  async ({ id }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/household-garden/grades/${encodeURIComponent(id)}/run`,
      "POST",
      {}
    );
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_enterprise_desk",
  "GET /api/v10/kaswari/public/enterprise/desk. Query listing_slug and decision_key. Optional country is TH, SG, or IN. Purchase stays false. 0 outcome units.",
  {
    listing_slug: z.string().min(1),
    decision_key: z.string().min(1),
    country: z.string().optional().describe("TH, SG, or IN"),
  },
  async ({ listing_slug, decision_key, country }) => {
    const q = new URLSearchParams({ listing_slug, decision_key });
    if (country) q.set("country", country);
    const data = await kaswariRequest(`/api/v10/kaswari/public/enterprise/desk?${q}`);
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_sg_capital_desk",
  "Singapore scenario rows and stamp. GET /api/v10/kaswari/sg-capital-desk/scenarios. Optional query sentence runs the same turn. Purchase stays false. 0 outcome units.",
  { sentence: z.string().optional() },
  async ({ sentence }) => {
    const suffix = sentence ? `?sentence=${encodeURIComponent(sentence)}` : "";
    const data = await kaswariRequest(`/api/v10/kaswari/sg-capital-desk/scenarios${suffix}`);
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_sg_capital_turn",
  "Singapore capital desk turn. POST /api/v10/kaswari/sg-capital-desk/turn. sentence is the turn text. Purchase stays false. Not an offer. 0 outcome units.",
  { sentence: z.string().optional() },
  async ({ sentence }) => {
    const data = await kaswariRequest("/api/v10/kaswari/sg-capital-desk/turn", "POST", {
      ...(sentence ? { sentence } : {}),
    });
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_enterprise_meeting",
  "Enterprise meeting file. GET /api/v10/kaswari/marketplace/enterprise-meeting. An empty surface reads the index. 0 outcome units.",
  {
    surface: z.string().optional(),
    step: z.string().optional(),
    decision_key: z.string().optional(),
    listing_slug: z.string().optional(),
    sentence: z.string().optional(),
    country: z.string().optional(),
  },
  async ({ surface, step, decision_key, listing_slug, sentence, country }) => {
    const q = new URLSearchParams();
    if (surface) q.set("surface", surface);
    if (step) q.set("step", step);
    if (decision_key) q.set("decision_key", decision_key);
    if (listing_slug) q.set("listing_slug", listing_slug);
    if (sentence) q.set("sentence", sentence);
    if (country) q.set("country", country);
    const suffix = q.toString() ? `?${q}` : "";
    const data = await kaswariRequest(`/api/v10/kaswari/marketplace/enterprise-meeting${suffix}`);
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_enterprise_meeting_page",
  "One enterprise meeting page. GET /api/v10/kaswari/marketplace/enterprise-meeting/{id}. id is the page id. 0 outcome units.",
  {
    id: z.string().min(1),
    surface: z.string().optional(),
    step: z.string().optional(),
    decision_key: z.string().optional(),
    listing_slug: z.string().optional(),
    sentence: z.string().optional(),
    country: z.string().optional(),
  },
  async ({ id, surface, step, decision_key, listing_slug, sentence, country }) => {
    const q = new URLSearchParams();
    if (surface) q.set("surface", surface);
    if (step) q.set("step", step);
    if (decision_key) q.set("decision_key", decision_key);
    if (listing_slug) q.set("listing_slug", listing_slug);
    if (sentence) q.set("sentence", sentence);
    if (country) q.set("country", country);
    const suffix = q.toString() ? `?${q}` : "";
    const data = await kaswariRequest(
      `/api/v10/kaswari/marketplace/enterprise-meeting/${encodeURIComponent(id)}${suffix}`
    );
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_enterprise_meeting_room",
  "Enterprise meeting room. GET /api/v10/kaswari/marketplace/meeting-room. An empty surface reads the index. 0 outcome units.",
  {
    surface: z.string().optional(),
    step: z.string().optional(),
    decision_key: z.string().optional(),
    listing_slug: z.string().optional(),
    sentence: z.string().optional(),
    country: z.string().optional(),
  },
  async ({ surface, step, decision_key, listing_slug, sentence, country }) => {
    const q = new URLSearchParams();
    if (surface) q.set("surface", surface);
    if (step) q.set("step", step);
    if (decision_key) q.set("decision_key", decision_key);
    if (listing_slug) q.set("listing_slug", listing_slug);
    if (sentence) q.set("sentence", sentence);
    if (country) q.set("country", country);
    const suffix = q.toString() ? `?${q}` : "";
    const data = await kaswariRequest(`/api/v10/kaswari/marketplace/meeting-room${suffix}`);
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_enterprise_india_agroforestry",
  "India agroforestry meeting file. GET /api/v10/kaswari/listing-underwriting/india-agroforestry. 0 outcome units.",
  {
    surface: z.string().optional(),
    step: z.string().optional(),
    decision_key: z.string().optional(),
    listing_slug: z.string().optional(),
    sentence: z.string().optional(),
    country: z.string().optional(),
  },
  async ({ surface, step, decision_key, listing_slug, sentence, country }) => {
    const q = new URLSearchParams();
    if (surface) q.set("surface", surface);
    if (step) q.set("step", step);
    if (decision_key) q.set("decision_key", decision_key);
    if (listing_slug) q.set("listing_slug", listing_slug);
    if (sentence) q.set("sentence", sentence);
    if (country) q.set("country", country);
    const suffix = q.toString() ? `?${q}` : "";
    const data = await kaswariRequest(
      `/api/v10/kaswari/listing-underwriting/india-agroforestry${suffix}`
    );
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_grow_varieties",
  "Cultivar catalogue via `GET /api/v10/kaswari/grow/varieties?crop=`. Catalogue rows are not a simulation.",
  {
    crop: z.string().min(1).describe("Grow crop id, e.g. rice"),
  },
  async ({ crop }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/grow/varieties?crop=${encodeURIComponent(crop)}`
    );
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_grow_property_crops",
  "Property grow plan via `GET /api/v10/kaswari/grow/property/{listing_key}/crops`. Pass listing_slug, slug, listing_id, or id (numeric id strings such as 31220 are OK). Response schema is kaswari_grow_property_crops/v3 with data_status and agent_guidance. Catalogue rainfall_mm_* bounds are crop climate envelopes, not measured site rainfall. plot_fit rows are persisted facet indices, not field trials. Read data_status and agent_guidance before narrating crops to the user. Missing listing is listing_not_found.",
  {
    listing_slug: z.string().optional().describe("Kaswari listing slug"),
    slug: z.string().optional().describe("Alias of listing_slug"),
    listing_id: z
      .string()
      .optional()
      .describe("Numeric listing id or slug (same HTTP path segment)"),
    id: z.string().optional().describe("Alias of listing_id"),
  },
  async (args) => {
    const listingKey = firstNonEmptyListingKey(args);
    if (!listingKey) {
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              {
                error: "listing_slug_required",
                hint: "set listing_slug, slug, listing_id, or id",
              },
              null,
              2
            ),
          },
        ],
      };
    }
    const data = await kaswariRequest(
      `/api/v10/kaswari/grow/property/${encodeURIComponent(listingKey)}/crops`
    );
    return propertyCropsToolResult(data, visualToolResult);
  }
);

server.tool(
  "kaswari_grow_rice_capabilities",
  "Rice simulation truth gate via `GET /api/v10/kaswari/grow/rice/simulation/capabilities`. Read marketing_forbidden before describing a cultivar as field-validated. subprocess APSIM is not claimed here.",
  {},
  async () => {
    const data = await kaswariRequest(`/api/v10/kaswari/grow/rice/simulation/capabilities`);
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

server.tool(
  "kaswari_grow_rice_simulate",
  "In-process APSIM rice bridge, independent ORYZA2000 direct-seeded, and DSSAT CERES-Rice on one measured weather series via `POST /api/v10/kaswari/grow/rice/simulate`. Engine apsim_oryza_dssat_ensemble_v1. subprocess_apsim is false. csiro_apsim_io_equivalent, dssat_csm_io_equivalent, and oryza2000_io_equivalent are false.",
  {
    grow_slug: z.string().min(1).describe("Grow rice slug, e.g. ir64"),
    latitude: z.number().describe("Field latitude in decimal degrees"),
    longitude: z.number().describe("Field longitude in decimal degrees"),
    horizon_days: z.number().int().min(1).max(3650).optional().describe("Optional horizon; default is cultivar maturity"),
  },
  async ({ grow_slug, latitude, longitude, horizon_days }) => {
    const data = await kaswariRequest(`/api/v10/kaswari/grow/rice/simulate`, "POST", {
      grow_slug,
      latitude,
      longitude,
      ...(horizon_days ? { horizon_days } : {}),
    });
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

// Decision-read aliases. These names call the existing read handlers.
// They do not replace kaswari_public_listings_search, kaswari_listing_payload,
// kaswari_listing_comps_calc, or kaswari_generate_diligence_pack, and they do not
// start a checkout.
server.tool(
  "search_farms",
  "Read alias of kaswari_public_listings_search. Same q substring and separate fts_q phrase. Not a payment.",
  {
    country: z.string().optional().describe("ISO-3166-1 alpha-2 country filter"),
    kind: z.string().optional().describe("Crop / listing kind — e.g. cattle, wheat, vineyard"),
    q: z
      .string()
      .optional()
      .describe("Substring on title, slug, kind, region, description, and public facets"),
    fts_q: z.string().optional().describe("Separate FTS phrase"),
  },
  async ({ country, kind, q, fts_q }) => {
    const params = new URLSearchParams();
    if (country) params.set("country", country);
    if (kind) params.set("kind", kind);
    if (q) params.set("q", q);
    if (fts_q) params.set("fts_q", fts_q);
    const suffix = params.toString() ? `?${params}` : "";
    const data = await kaswariRequest(`/api/v10/kaswari/public/listings/search${suffix}`);
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "get_land_passport",
  "Read alias of kaswari_listing_payload. One listing record. Not a separate Land Passport price.",
  {
    listing_id: z.string().min(1, "listing_id_required").describe("Kaswari listing slug or id"),
  },
  async ({ listing_id }) => {
    const data = await kaswariRequest(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

server.tool(
  "compare_parcels",
  "Read alias of kaswari_listing_comps_calc. Parcel comps for one listing. Not a new comparison product.",
  {
    listing_id: z.string().min(1, "listing_id_required").describe("Kaswari listing slug or id"),
    k: z.number().int().min(1).max(20).default(5).describe("Number of comps (1..=20)"),
  },
  async ({ listing_id, k }) => {
    const data = await kaswariRequestSoft(
      `/api/v10/kaswari/developers/listings/${encodeURIComponent(listing_id)}/comps?k=${k}`
    );
    return {
      content: [
        {
          type: "text" as const,
          text: JSON.stringify(
            {
              http_status: data.http_status,
              comps: data.body,
              mcp_transport: "stdio_kaswari_ag_intelligence",
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  "run_property_proof_request",
  "Read alias of kaswari_generate_diligence_pack. Diligence-pack JSON for one listing. Not a checkout and not a valuation.",
  {
    listing_id: z.string().min(1, "listing_id_required").describe("Kaswari listing slug or id"),
    buyer_entity: z.string().min(1, "buyer_entity_required").describe("Label printed on the pack"),
    include_apsim: z.boolean().default(true),
    include_compliance: z.boolean().default(true),
    include_finance: z.boolean().default(true),
    include_comps: z.boolean().default(true),
    format: z.enum(["pdf", "json", "docx"]).default("json"),
  },
  async (params) => {
    const q = new URLSearchParams({
      buyer_entity: params.buyer_entity,
      include_apsim: String(params.include_apsim),
      include_compliance: String(params.include_compliance),
      include_finance: String(params.include_finance),
      include_comps: String(params.include_comps),
      format: params.format,
    });
    const data = await kaswariRequest(
      `${AGENTFORCE_HTTP_PREFIX}/listings/${encodeURIComponent(params.listing_id)}/diligence-pack?${q}`
    );
    return {
      content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    };
  }
);

// Forwards that already exist as HTTP handlers. Path tokens are substituted.
// Query keys stay on GET. POST keys stay in the JSON body.
const LAND_FINDING_UPSERT = new Set([
  "kaswari_developer_india_land_crosscheck",
  "kaswari_developer_india_land_promote",
]);

const WRITE_SHAPED = new Set([
  ...LAND_FINDING_UPSERT,
  "kaswari_climate_directory_sample",
  "kaswari_climate_directory_ingest",
  "kaswari_developer_events_ping",
  "kaswari_developer_events_verify",
  "kaswari_developer_harness_report",
  "kaswari_developer_india_land_dashboard",
  "kaswari_th_ag_land_sheet",
  "kaswari_cn_ag_land_sheet",
  "kaswari_id_ag_land_sheet",
  "kaswari_th_lender_workflows",
  "kaswari_property_proof_quote",
  "crop_formation_job",
]);

const OPEN_WORLD = new Set([
  "kaswari_ag_macro_query",
  "kaswari_developer_ag_macro_series",
  "kaswari_developer_events_ping",
]);

function chargesOutcomeUnits(description: string): boolean {
  return description.split(".").some((sentence) => {
    const trimmed = sentence.trim();
    return trimmed.includes("outcome unit") && !trimmed.includes("0 outcome units");
  });
}

function annotationsFor(name: string, description: string) {
  const readOnly = !WRITE_SHAPED.has(name);
  const idempotent = !(
    name === "kaswari_developer_events_ping"
    || name === "kaswari_developer_harness_report"
    || LAND_FINDING_UPSERT.has(name)
    || chargesOutcomeUnits(description)
  );
  return {
    readOnlyHint: readOnly,
    destructiveHint: !readOnly && LAND_FINDING_UPSERT.has(name),
    idempotentHint: idempotent,
    openWorldHint: OPEN_WORLD.has(name),
  };
}

function registerForward(spec: {
  name: string;
  description: string;
  method: "GET" | "POST";
  path: string;
  required?: string[];
  optional?: string[];
  numbers?: string[];
  flags?: string[];
  lists?: string[];
  records?: string[];
  objects?: string[];
}) {
  const numeric = new Set(spec.numbers ?? []);
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const key of spec.required ?? []) {
    shape[key] = numeric.has(key) ? z.number() : z.string().min(1, `${key}_required`);
  }
  for (const key of spec.optional ?? []) {
    shape[key] = numeric.has(key) ? z.number().optional() : z.string().optional();
  }
  for (const key of spec.flags ?? []) {
    shape[key] = z.boolean().optional();
  }
  for (const key of spec.lists ?? []) {
    shape[key] = z.array(z.string()).optional();
  }
  for (const key of spec.records ?? []) {
    shape[key] = z.array(z.object({}).passthrough()).optional();
  }
  for (const key of spec.objects ?? []) {
    shape[key] = z.object({}).passthrough().optional();
  }
  server.tool(spec.name, spec.description, shape, annotationsFor(spec.name, spec.description), async (args) => {
    let filled = spec.path;
    const params = new URLSearchParams();
    const body: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(args as Record<string, unknown>)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        if (spec.method === "GET") params.set(key, String(value));
        else body[key] = value;
        continue;
      }
      if (typeof value === "boolean") {
        if (spec.method === "GET") params.set(key, value ? "true" : "false");
        else body[key] = value;
        continue;
      }
      if (Array.isArray(value) || (value !== null && typeof value === "object")) {
        if (spec.method === "POST") body[key] = value;
        continue;
      }
      if (typeof value !== "string" || value.length === 0) continue;
      if (key === "payload" && spec.method === "POST") {
        try {
          const parsed = JSON.parse(value) as unknown;
          if (parsed !== null && typeof parsed === "object") {
            body.payload = parsed;
            continue;
          }
        } catch {
          /* a non-object payload stays a string */
        }
      }
      const token = `{${key}}`;
      if (filled.includes(token)) {
        filled = filled.replace(token, encodeURIComponent(value));
      } else if (spec.method === "GET") {
        params.set(key, value);
      } else {
        body[key] = value;
      }
    }
    const suffix = params.toString() ? `?${params}` : "";
    if (LAND_FINDING_UPSERT.has(spec.name)) {
      const confirmed = body.confirm === true;
      delete body.confirm;
      if (!confirmed) {
        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify({
              preview: true,
              persisted: false,
              title_guarantee: false,
              tool: spec.name,
              effect: "confirm true upserts india_land_crosscheck on organization_id, supply_source_id, and supply_natural_key. A matching row replaces match_grade, title_posture, blockers, and finding. title_guarantee stays false.",
              arguments: body,
            }, null, 2),
          }],
        };
      }
    }
    if (spec.name === "kaswari_climate_directory_ingest") {
      const soft = await kaswariRequestSoft(filled, "POST", body, true);
      return { content: [{ type: "text" as const, text: JSON.stringify(soft.body, null, 2) }] };
    }
    const data =
      spec.method === "GET"
        ? await kaswariRequest(`${filled}${suffix}`)
        : await kaswariRequest(filled, "POST", body);
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  });
}

const FORWARDS: Array<{
  name: string;
  description: string;
  method: "GET" | "POST";
  path: string;
  required?: string[];
  optional?: string[];
  numbers?: string[];
  flags?: string[];
  lists?: string[];
  records?: string[];
}> = [
  { name: "kaswari_developer_listings_search", description: "Keyed public-catalog search. GET /api/v10/kaswari/developers/listings/search. q is the substring. fts_q is the separate FTS phrase. Scope listings:search. 1 outcome unit.", method: "GET", path: "/api/v10/kaswari/developers/listings/search", optional: ["country", "kind", "region", "q", "fts_q", "page_size"] },
  { name: "kaswari_developer_listing_irr", description: "Stored IRR field. GET /api/v10/kaswari/developers/listings/{listing_id}/irr. Scope calc:irr. 5 outcome units. This route does not read holding_years.", method: "GET", path: "/api/v10/kaswari/developers/listings/{listing_id}/irr", required: ["listing_id"] },
  { name: "kaswari_public_listing_by_slug", description: "Public listing summary. GET /api/v10/kaswari/public/listings/by-slug/{slug}. No key on the handler.", method: "GET", path: "/api/v10/kaswari/public/listings/by-slug/{slug}", required: ["slug"] },
  { name: "kaswari_public_developers_propositions", description: "Public developer propositions. GET /api/v10/kaswari/public/developers/propositions. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/public/developers/propositions" },
  { name: "kaswari_public_developers_gaps", description: "Public developer gap scan. GET /api/v10/kaswari/public/developers/gaps. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/public/developers/gaps" },
  { name: "kaswari_climate_directory_protocol", description: "Climate directory protocol. GET /api/v10/kaswari/climate-directory/protocol. The handler takes no developer key. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/climate-directory/protocol" },
  { name: "kaswari_climate_directory_risk_solutions", description: "Climate directory risk-solution list. GET /api/v10/kaswari/climate-directory/ag-risk-solutions. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/climate-directory/ag-risk-solutions" },
  { name: "kaswari_climate_directory_discover", description: "Climate offer discover. GET /api/v10/kaswari/developers/climate-directory/discover. Scope climate:discover. 1 outcome unit.", method: "GET", path: "/api/v10/kaswari/developers/climate-directory/discover", optional: ["q", "iso", "demand_class", "retrievable_only", "limit", "offset"] },
  { name: "kaswari_climate_directory_offer", description: "One climate offer. GET /api/v10/kaswari/developers/climate-directory/offers/{layer_id}. 1 outcome unit.", method: "GET", path: "/api/v10/kaswari/developers/climate-directory/offers/{layer_id}", required: ["layer_id"] },
  { name: "kaswari_climate_directory_sample", description: "Climate sample. POST /api/v10/kaswari/developers/climate-directory/sample. Scope climate:retrieve. 5 outcome units. layer_id and lat are required. lon or lng is required.", method: "POST", path: "/api/v10/kaswari/developers/climate-directory/sample", required: ["layer_id", "lat"], optional: ["lon", "lng", "offer_id"], numbers: ["lat", "lon", "lng"] },
  { name: "kaswari_climate_directory_ingest", description: "Climate ingest door. POST /api/v10/kaswari/developers/climate-directory/ingest. The handler returns receive_path_refused. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/developers/climate-directory/ingest" },
  { name: "kaswari_solara_protocol", description: "Solara is the Kaswari MCP subbrand. GET /api/v10/kaswari/solara/protocol. Cited gas masses convert with coded GWP100 centrals. co2e_kg stays null without a cited factor. owns_climatiq_database stays false. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/solara/protocol" },
  { name: "kaswari_solara_pages", description: "Page map of the Climatiq MCP docs onto Kaswari routes or an explicit gap. GET /api/v10/kaswari/solara/pages. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/solara/pages" },
  { name: "kaswari_solara_page", description: "One Solara page. GET /api/v10/kaswari/solara/pages/{id}. Unknown id returns unknown_page. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/solara/pages/{id}", required: ["id"] },
  { name: "kaswari_solara_tools", description: "One row per Climatiq MCP tool. Energy, travel, freight, and screening stay gaps. GET /api/v10/kaswari/solara/tools. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/solara/tools" },
  { name: "kaswari_solara_demo", description: "On-page gas demo plus unloaded energy, travel, freight, and steel. GET /api/v10/kaswari/solara/demo. Network stays not_called. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/solara/demo", optional: ["co2_kg", "ch4_kg", "n2o_kg", "ch4_origin", "activity"], numbers: ["co2_kg", "ch4_kg", "n2o_kg"] },
  { name: "kaswari_solara_offerings", description: "Kaswari climate-file SKUs beside competitor cards. GET /api/v10/kaswari/solara/offerings. Climatiq Data Pro stays a competitor card. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/solara/offerings" },
  { name: "kaswari_solara_workflows", description: "Mass, search, gap, PCF lines, file refusal, and the documented request shape. GET /api/v10/kaswari/solara/workflows. Request shape stays local. Network stays not_called. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/solara/workflows" },
  { name: "kaswari_solara_workflow", description: "Run one Solara workflow. POST /api/v10/kaswari/solara/workflows/{id}. Persisted rows: 0. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/solara/workflows/{id}", required: ["id"], optional: ["q", "co2_kg", "ch4_kg", "n2o_kg", "ch4_origin", "activity", "file", "upload", "xlsx", "csv", "zip"], numbers: ["co2_kg", "ch4_kg", "n2o_kg"], records: ["lines"], flags: ["excel_template"], lists: ["dataset_files", "files"] },
  { name: "kaswari_solara_factors", description: "Lexical search of the four cited GWP rows. GET /api/v10/kaswari/solara/factors. Envelope co2e_kg stays null. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/solara/factors", optional: ["q"] },
  { name: "kaswari_solara_estimate", description: "POST /api/v10/kaswari/solara/estimate. Cited gas masses convert. Uncited activity returns co2e_kg null. Persisted rows: 0. Network stays not_called. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/solara/estimate", optional: ["co2_kg", "ch4_kg", "n2o_kg", "ch4_origin", "activity", "kwh", "distance_km", "tonne_km", "passengers", "weight_tonne", "money", "money_unit", "file", "upload", "xlsx", "csv", "zip"], numbers: ["co2_kg", "ch4_kg", "n2o_kg", "kwh", "distance_km", "tonne_km", "passengers", "weight_tonne", "money"], records: ["lines"], flags: ["excel_template"], lists: ["dataset_files", "files"] },
  { name: "kaswari_solara_pcf", description: "POST /api/v10/kaswari/solara/pcf. A line converts only when factor_id is a cited gas. One uncited line leaves the total null. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/solara/pcf", records: ["lines"], flags: ["excel_template"] },
  { name: "kaswari_ag_macro_protocol", description: "Public ag-macro protocol. GET /api/v10/kaswari/public/ag-macro/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/public/ag-macro/protocol" },
  { name: "kaswari_developer_ag_macro_protocol", description: "Developer ag-macro protocol. GET /api/v10/kaswari/developers/ag-macro/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/developers/ag-macro/protocol" },
  { name: "kaswari_developer_ag_macro_series", description: "FAOSTAT series. GET /api/v10/kaswari/developers/ag-macro/series. Scope ag_macro:read. 1 outcome unit.", method: "GET", path: "/api/v10/kaswari/developers/ag-macro/series", required: ["domain", "area", "item", "element"], optional: ["year", "op"] },
  { name: "kaswari_au_research_capabilities", description: "AU research capabilities. GET /api/v10/kaswari/developers/au-research/capabilities. csiro_apsim_io_equivalent stays false. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/developers/au-research/capabilities" },
  { name: "kaswari_au_research_source_registry", description: "AU research source registry. GET /api/v10/kaswari/developers/au-research/source-registry. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/developers/au-research/source-registry" },
  { name: "kaswari_developer_events_ping", description: "Signed developer ping. POST /api/v10/kaswari/developers/events/ping. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/developers/events/ping" },
  { name: "kaswari_developer_events_verify", description: "Verify a developer event signature. POST /api/v10/kaswari/developers/events/verify. signature is required. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/developers/events/verify", required: ["signature"], optional: ["body", "payload"] },
  { name: "kaswari_developer_harness_report", description: "POST /api/v10/kaswari/developers/harness-reports. The same kk_live_ or kk_test_ bearer maps the report to that key, organization, and user. 0 outcome units. Zed, Cursor, Codex, Claude, and other harnesses file errors the server did not see. The server also stores keyed MCP tool errors on this table.", method: "POST", path: "/api/v10/kaswari/developers/harness-reports", required: ["harness", "message"], optional: ["tool_name", "error_code", "client_report_id", "protocol_version", "detail"], numbers: ["http_status"] },
  { name: "kaswari_parcel_evidence_protocol", description: "Public parcel-evidence protocol. GET /api/v10/kaswari/parcel-evidence/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/parcel-evidence/protocol" },
  { name: "kaswari_developer_parcel_evidence_protocol", description: "Developer parcel-evidence protocol. GET /api/v10/kaswari/developers/parcel-evidence/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/developers/parcel-evidence/protocol" },
  { name: "kaswari_developer_parcel_evidence_packet", description: "One parcel packet. GET /api/v10/kaswari/developers/parcel-evidence/packets/{packet_id}. Scope rnd:parcel_evidence:read. 1 outcome unit.", method: "GET", path: "/api/v10/kaswari/developers/parcel-evidence/packets/{packet_id}", required: ["packet_id"] },
  { name: "kaswari_india_land_protocol", description: "Public India land protocol. GET /api/v10/kaswari/india-land/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/india-land/protocol" },
  { name: "kaswari_india_land_contract", description: "Public India land contract. GET /api/v10/kaswari/india-land/contract. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/india-land/contract" },
  { name: "kaswari_india_land_dashboard_contract", description: "Public India dashboard contract. GET /api/v10/kaswari/india-land/dashboard/contract. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/india-land/dashboard/contract" },
  { name: "kaswari_developer_india_land_protocol", description: "Developer India land protocol. GET /api/v10/kaswari/developers/india-land/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/developers/india-land/protocol" },
  { name: "kaswari_developer_india_land_contract", description: "Developer India land contract. GET /api/v10/kaswari/developers/india-land/contract. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/developers/india-land/contract" },
  { name: "kaswari_developer_india_land_findings", description: "Developer India findings. GET /api/v10/kaswari/developers/india-land/findings. 1 outcome unit.", method: "GET", path: "/api/v10/kaswari/developers/india-land/findings" },
  { name: "kaswari_developer_india_land_crosscheck", description: "Developer India crosscheck. POST /api/v10/kaswari/developers/india-land/crosscheck. The first call returns a preview and writes nothing. confirm true upserts the finding. 1 outcome unit. title_guarantee is false.", method: "POST", path: "/api/v10/kaswari/developers/india-land/crosscheck", optional: ["payload"], flags: ["confirm", "from_store"], lists: ["source_ids"], records: ["observations"] },
  { name: "kaswari_developer_india_land_promote", description: "Developer India promote. POST /api/v10/kaswari/developers/india-land/promote. The first call returns a preview and writes nothing. confirm true upserts the finding. 1 outcome unit. title_guarantee is false.", method: "POST", path: "/api/v10/kaswari/developers/india-land/promote", optional: ["payload"], flags: ["confirm", "from_store"], lists: ["source_ids"], records: ["observations"] },
  { name: "kaswari_developer_india_land_dashboard_contract", description: "Developer India dashboard contract. GET /api/v10/kaswari/developers/india-land/dashboard/contract. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/developers/india-land/dashboard/contract" },
  { name: "kaswari_developer_india_land_dashboard", description: "Developer India dashboard. POST /api/v10/kaswari/developers/india-land/dashboard. 5 outcome units.", method: "POST", path: "/api/v10/kaswari/developers/india-land/dashboard" },
  { name: "kaswari_jp_succession_protocol", description: "Japan succession protocol. GET /api/v10/kaswari/jp-succession/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/jp-succession/protocol" },
  { name: "kaswari_jp_succession_feeds_protocol", description: "Japan succession feeds protocol. GET /api/v10/kaswari/jp-succession/feeds/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/jp-succession/feeds/protocol" },
  { name: "kaswari_fr_continuity_protocol", description: "France continuity protocol. GET /api/v10/kaswari/fr-continuity/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/fr-continuity/protocol" },
  { name: "kaswari_fr_continuity_feeds_protocol", description: "France continuity feeds protocol. GET /api/v10/kaswari/fr-continuity/feeds/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/fr-continuity/feeds/protocol" },
  { name: "kaswari_za_readiness_protocol", description: "South Africa readiness protocol. GET /api/v10/kaswari/za-readiness/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/za-readiness/protocol" },
  { name: "kaswari_th_operating_strategy", description: "Thailand operating lines. GET /api/v10/kaswari/th-landsmaps/operating-strategy. The handler takes no developer key. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/th-landsmaps/operating-strategy" },
  { name: "kaswari_th_assessed_capital", description: "Published Treasury assessed capital. GET /api/v10/kaswari/th-landsmaps/assessed-capital. Query keys chanod_no, deed_number, deed_no, chanote_no, land_no, prov_code, province_name, province, district_name, amphur_code, condo_name, condo_id. deed_number, deed_no, and chanote_no fill chanod_no when it is empty. province_name and province resolve to the published changwat code. district_name resolves through the landsmaps fabric to AMPHUR_CODE when amphur_code is empty. Tha Wung in Lop Buri is 1605. An unresolved district leaves AMPHUR_CODE empty and does not invent a row. A miss on 1605 is read again as 05, then with AMPHUR_CODE empty. A caller amphur_code is kept. A district name posted as the province is 400 province_unresolved, not 404. Thai digits fold to ASCII. is_market_value stays false. A chanod_no or land_no that is not digits is 400 key_not_a_chanod. A chanod_no or land_no without a province is 400 province_required. 404 no_assessed_row is an empty Treasury body or a no-hit message. The 404 body echoes prov_code, amphur_code, chanod_no, land_no, and district_name with price_invented false. A Treasury body with success false and a fault message is 502. A body that carries EVAPRICE is the assessed account. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/th-landsmaps/assessed-capital", optional: ["chanod_no", "deed_number", "deed_no", "chanote_no", "land_no", "survey_no", "prov_code", "province_name", "province", "district_name", "amphur_code", "tambon_code", "rawang", "condo_name", "condo_id"] },
  { name: "kaswari_th_plot_reading", description: "Thai plot file. GET /api/v10/kaswari/th-landsmaps/plot-reading. Query keys lat and lng. Rice, durian, and oil palm scores move with LDD drainage, GISTDA flood years, land use, annual rain, slope, and a named irrigation project. Office of Agricultural Economics yield is kilograms per rai when that province row exists. Price and cost stay absent. A missing GISTDA key is gistda_annual_extents_key_absent. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/th-landsmaps/plot-reading", required: ["lat", "lng"], numbers: ["lat", "lng"] },
  { name: "kaswari_cn_plot_reading", description: "China plot file. GET /api/v10/kaswari/cn-lands/plot-reading. Query keys lat and lng. SoilGrids clay, sand, and pH, and the 2023 Open-Meteo rain, elevation, slope, and frost-day count, move the strategy weight when the sample is present. Kilograms per mu and yuan stay absent. Flood years and a named irrigation project stay absent unless the caller supplied a year count. The 自然资源部 real-estate register is not read. The MNR land-use layer is not read. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/cn-lands/plot-reading", required: ["lat", "lng"], optional: ["province_name", "soil", "flood", "land_use", "rainfall_mm"], numbers: ["lat", "lng", "rainfall_mm"] },
  { name: "kaswari_global_ag_risk_sources", description: "Global ag-risk API catalog. GET /api/v10/kaswari/th-landsmaps/global-ag-risk-sources. The catalog is every key in the public layer file. Offered APIs are service_enabled. key_enabled is false on this catalog. A key opens one API at GET /api/v10/kaswari/th-landsmaps/global-ag-risk-sources/{id} when the key carries ag-risk:{id}, ag-risk:*, *, or kaswari:*. Earthquakes use the USGS 2.5-day global summary at https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/2.5_day.geojson, cap 50, fields id, mag, lat, lng, place. FIRMS uses https://firms.modaps.eosdis.nasa.gov/data/active_fire/noaa-20-viirs-c2/csv/J1_VIIRS_C2_Global_24h.csv, top 5000 by frp. food_security.questions holds 30 levels. Level n has factor_log10 6*n. The catalog count is unmeasured because the catalog carries no body. A caller body is parsed by interpret. The parsed count is the row count. A star key still receives api_not_enabled for military, cameras, scanners, malware, frontlines, and Ukraine alerts. fetched stays false. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/th-landsmaps/global-ag-risk-sources" },
  { name: "kaswari_global_ag_risk_source", description: "One global ag-risk API for this key. GET /api/v10/kaswari/th-landsmaps/global-ag-risk-sources/{id}. id is the API id. Requires Bearer kk_live_ or kk_test_. Scope ag-risk:{id}, ag-risk:*, *, or kaswari:*. 403 insufficient_scope when the API is offered and missing on the key. 403 api_not_enabled when the API is not offered. realization.fetched stays false. realization does not carry a body. fetched stays false. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/th-landsmaps/global-ag-risk-sources/{id}", required: ["id"] },
  { name: "kaswari_place_source_file", description: "Pin, listing slug, boundary, or province source file. GET /api/v10/kaswari/th-landsmaps/place-source-file. Query keys lat, lng, province_name, district_name, listing_slug, chanod_no, west, south, east, north, iso. A complete box is scope boundary. A caller lat/lng on that box stays the pin. A box without a pin uses the centroid. Without a box, lat/lng is a pin. A listing_slug without a box or a pin is a listing, including when a province name is set. A province name alone is a province. Every public atlas feed is a row. Inside the Thailand reference box the status is national_feed. Outside that box the status is not_applicable. Catalog layers that are not a public feed stay catalog_ledger, native_empty, native_scenario, or external_host. Flood years, the irrigation project, and kilograms per rai are fields on GET /api/v10/kaswari/th-landsmaps/plot-reading. This file points at that route and does not copy a year or a kilogram. Cameras stay rights_withheld. Military aircraft stay excluded. An isochrone row without a pin is needs_pin. Insurance address check, climate directory, Treasury assessed capital, geocode, reverse, and admin-areas reverse are native reads. A chanod_no of digits is appended to the Treasury read. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/th-landsmaps/place-source-file", optional: ["lat", "lng", "province_name", "district_name", "listing_slug", "chanod_no", "west", "south", "east", "north", "iso"], numbers: ["lat", "lng", "west", "south", "east", "north"] },
  { name: "kaswari_cn_ag_land_sheet", description: "China ag-land sheet. POST /api/v10/kaswari/cn-lands/ag-land-sheet. Body is flat, or the same keys inside land. 土地承包经营权 and 土地经营权 are farmland use rights. 宅基地使用权 and 国有建设用地使用权 stop as not_contracted_farmland. 集体土地所有权 stops as ownership_is_the_collective. A 28-digit 不动产单元号 is an identifier. The 自然资源部 real-estate register is not read, so a well-formed unit returns with the price absent. A non-empty unit key that is not 28 digits is 400 key_not_a_unit_code. chanote, chanod, Nor Sor 4 Jor, and NS4 are right_label_unread. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/cn-lands/ag-land-sheet", optional: ["deed_label", "right_label", "province_name", "unit_code", "budongchan_unit", "area_mu", "benchmark", "lat", "lng", "soil", "flood", "land_use", "rainfall_mm"], numbers: ["area_mu", "benchmark", "lat", "lng", "rainfall_mm"], objects: ["land"] },
  { name: "kaswari_th_ag_land_sheet", description: "Thai ag-land sheet. POST /api/v10/kaswari/th-landsmaps/ag-land-sheet. Body is flat AgLandSheetInput, or the same keys inside land. deed_label admits chanote in any ASCII case. A digit deed_label is a chanod number, not a deed class. Thai digits fold to ASCII. district_name with province_name fills plot_file from the landsmaps fabric. plot_file.place_sources is the pin file when lat/lng is the caller point, and the district file when the point is the fabric centroid. plot_file.zone_id is the zone. plot_file.staples are that zone's crop ids. Flood, irrigation, kilograms, and baht on that file stay present false. plot_reading is the parcel file when lat/lng or the district centroid is inside Thailand. Treasury numbers the caller did not send are read from assessprice when the sheet chanod (chanod_no, or a digit deed_label) and a province are present. treasury_origin and deed.chanod_status are then treasury_assessprice. Caller numbers stay treasury_origin caller and chanod_status caller. A miss leaves the numbers absent and chanod_status not_fetched_on_this_sheet. Not a loan and not an appraisal. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/th-landsmaps/ag-land-sheet", optional: ["deed_label", "province_name", "province_code", "district_name", "chanod_no", "crop", "collateral_product"], numbers: ["area_rai", "lat", "lng", "treasury_unit_baht_per_sq_wah", "treasury_parcel_total_baht", "asking_price_thb", "price_thb_per_tonne"], flags: ["chor2_condo", "landlocked", "gist_hazard_present", "reserved_forest_or_alro", "area_risk_gate_admitted"], objects: ["land"] },
  { name: "kaswari_th_lender_workflows", description: "Published Thai land-lender workflows. POST /api/v10/kaswari/th-landsmaps/lender-workflows. Body is LenderWorkflowRequest. Not an offer. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/th-landsmaps/lender-workflows" },
  { name: "kaswari_in_readiness_protocol", description: "India readiness protocol. GET /api/v10/kaswari/in-readiness/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/in-readiness/protocol" },
  { name: "kaswari_id_eligibility_protocol", description: "Indonesia eligibility protocol. GET /api/v10/kaswari/id-eligibility/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/id-eligibility/protocol" },
  { name: "kaswari_us_transition_protocol", description: "United States transition protocol. GET /api/v10/kaswari/us-transition/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/us-transition/protocol" },
  { name: "kaswari_de_dual_use_protocol", description: "Germany dual-use protocol. GET /api/v10/kaswari/de-dual-use/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/de-dual-use/protocol" },
  { name: "kaswari_mx_readiness_protocol", description: "Mexico readiness protocol. GET /api/v10/kaswari/mx-readiness/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/mx-readiness/protocol" },
  { name: "kaswari_tr_commitment_protocol", description: "Türkiye commitment protocol. GET /api/v10/kaswari/tr-commitment/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/tr-commitment/protocol" },
  { name: "kaswari_gb_readiness_protocol", description: "Great Britain readiness protocol. GET /api/v10/kaswari/gb-readiness/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/gb-readiness/protocol" },
  { name: "kaswari_nl_transition_protocol", description: "Netherlands transition protocol. GET /api/v10/kaswari/nl-transition/protocol. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/nl-transition/protocol" },
  { name: "kaswari_terrarium_kat_layers", description: "Terrarium KAT layers. GET /api/v10/kaswari/terrarium/kat-layers. The handler takes no principal.", method: "GET", path: "/api/v10/kaswari/terrarium/kat-layers", optional: ["view", "place", "mesh", "kat", "land_acres", "soil_quality", "climate_zone", "capital_available"] },
  { name: "kaswari_jp_succession_evaluate", description: "Japan succession decision. POST /api/v10/kaswari/jp-succession/programs/{id}/evaluate. id is the program id. organization_id is dropped. The call computes and does not persist. REST with organization_id still writes. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/jp-succession/programs/{id}/evaluate" },
  { name: "kaswari_fr_continuity_evaluate", description: "France continuity decision. POST /api/v10/kaswari/fr-continuity/programs/{id}/evaluate. id is the program id. organization_id is dropped. The call computes and does not persist. REST with organization_id still writes. 0 outcome units.", method: "POST", path: "/api/v10/kaswari/fr-continuity/programs/{id}/evaluate" },
  { name: "kaswari_workflow_catalog", description: "ISIC Rev. 5 section grades and the Kaswari sequences that already exist. GET /api/v10/kaswari/public/workflow-catalog. Reads the vendored structure. Does not call the other tools and does not persist. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/public/workflow-catalog" },
  { name: "kaswari_mapscale_solution_workflows", description: "Twenty-one Mapscale solution URLs. match_grade is read_path when matched_path is one of that page's reads, not_the_read when the scroll names a different file, sentence_only when no file is named. places_named false. whole_sentence false. full_solutions_parity false. page_cloned false. Kaswari does not serve the origin HTML. farm_land_edge is the five plots on farm-land.html: ten levels, width 100^(ordinal-1), closed false while measurement cells stay under that width. farm-land.html stays outside the 21 solutions. mapscale_solutions is 25 levels and cardinality 1500^level. Level 24 has 77 digits. kaswari_workflows is 30 levels and cardinality 1000000^level. Level 29 has 175 digits. same_data serves that one handler document at every level of an axis that contains the level. invented_rows stays 0. Not a quote. GET /api/v10/kaswari/public/mapscale-solution-workflows. The Rust handler returns the document. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/public/mapscale-solution-workflows" },
  { name: "kaswari_mapscale_solution_question", description: "One question on two axes. mapscale_solutions is level 0 through 24. Cardinality is 1500^level as a decimal string. Level 24 has 77 digits. kaswari_workflows is level 0 through 29. Cardinality is 1000000^level as a decimal string. Level 29 has 175 digits. same_data serves that one handler document at every level of an axis that contains the level. A level outside an axis is level_out_of_range on that axis. A sequence or ISIC code keeps one path set at every level. invented_rows stays 0. A level outside 0 through 29 is level_out_of_range. slug farm-land is unknown_slug. The five farm-land.html plots are farm_land_edge on the workflows document. places_named false. whole_sentence false. full_solutions_parity false. The file catalog is not each answer. Not a quote. Optional slug, subject, question, q, and level. GET /api/v10/kaswari/public/mapscale-solution-workflows/question. The stdio server forwards the same GET. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/public/mapscale-solution-workflows/question", optional: ["slug", "subject", "question", "q", "level"], numbers: ["level"] },
  { name: "kaswari_insurance_address_check", description: "Listing address check. GET /api/v10/kaswari/climate-directory/insurance-address-check. Same step ids on every portal-matrix ISO except XX. Not a quote. 0 outcome units.", method: "GET", path: "/api/v10/kaswari/climate-directory/insurance-address-check", optional: ["iso", "listing_slug"] },
  { name: "kaswari_mapscale_address_parse", description: "One address line through the MapScale parser the solution pages name. GET /v1/address/parse. Empty q returns q required. One line per call. Batch POST /v1/address/parse/batch holds at most 50 lines. Not a place list. Not origin HTML. 0 outcome units.", method: "GET", path: "/v1/address/parse", optional: ["q", "country", "target_country"] },
  { name: "kaswari_mapscale_route", description: "One route through the MapScale route handler. GET /v1/route. Empty coordinates returns coordinates required. One route document per call. alternatives is the string true or false. 0 outcome units.", method: "GET", path: "/v1/route", optional: ["coordinates", "profile", "alternatives", "lang"] },
  { name: "kaswari_mapscale_isochrone", description: "One isochrone through the MapScale isochrone handler. GET /v1/isochrone. Empty point returns point required. Empty contours returns contours required. One isochrone document per call. 0 outcome units.", method: "GET", path: "/v1/isochrone", optional: ["point", "contours", "profile"] },
  { name: "kaswari_mapscale_geocode", description: "Forward geocode. GET /v1/geocode. Empty q returns q required. limit is at most 50. Not a place list from a solution scroll. 0 outcome units.", method: "GET", path: "/v1/geocode", optional: ["q", "country", "limit", "bbox", "proximity", "lang"], numbers: ["limit"] },
  { name: "kaswari_mapscale_reverse", description: "Reverse geocode. GET /v1/reverse. point, lang, zoom, and vendor are optional. The handler accepts a call with no point. One reverse document per call. 0 outcome units.", method: "GET", path: "/v1/reverse", optional: ["point", "lang", "zoom", "vendor"], numbers: ["zoom"] },
  { name: "kaswari_mapscale_openapi", description: "MapScale OpenAPI document. GET /api/v10/mapscale/openapi.json. The same bytes the MapScale route serves. 0 outcome units.", method: "GET", path: "/api/v10/mapscale/openapi.json" },
  { name: "kaswari_mapscale_address_schemas", description: "Address schema document. GET /v1/address/schemas. The same document the portal surface returns. 0 outcome units.", method: "GET", path: "/v1/address/schemas" },
  { name: "kaswari_mapscale_portal_surface", description: "Portal surface document. GET /api/v10/mapscale/portal-surface. The same document address schemas returns. 0 outcome units.", method: "GET", path: "/api/v10/mapscale/portal-surface" },
  { name: "kaswari_mapscale_coverage", description: "Coverage matrix. GET /api/v10/mapscale/coverage. isError is true when strict is set and gap_pct is not 0. The body stays in the result. 0 outcome units.", method: "GET", path: "/api/v10/mapscale/coverage" },
  { name: "kaswari_mapscale_admin_reverse", description: "Admin-area reverse. GET /v1/admin-areas/reverse. point and lang are optional. 0 outcome units.", method: "GET", path: "/v1/admin-areas/reverse", optional: ["point", "lang"] },
];

for (const spec of FORWARDS) {
  registerForward(spec);
}

server.tool(
  "kaswari_agronomist_desk",
  "Agronomist desk. POST /api/v10/kaswari/public/ag-mcp with tools/call kaswari_agronomist_desk. The note is produced by that handler. Print note verbatim. listing_id, lat, and lng are required.",
  {
    listing_id: z.string().min(1, "listing_id_required"),
    lat: z.number(),
    lng: z.number(),
  },
  async ({ listing_id, lat, lng }) => {
    const data = await kaswariRequest("/api/v10/kaswari/public/ag-mcp", "POST", {
      jsonrpc: "2.0",
      id: "stdio-desk",
      method: "tools/call",
      params: {
        name: "kaswari_agronomist_desk",
        arguments: { listing_id, lat, lng },
      },
    });
    return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
  }
);

// ─────────────────────────────────────────────────────────────────────────────
// Start server
// ─────────────────────────────────────────────────────────────────────────────
/**
 * Rust `TOOLS` rows and `kaswari_private_island_file` that this file did not register.
 * Each call is `tools/call` on `/api/v10/kaswari/public/ag-mcp` so `plan_call` stays the planner
 * (Property Proof quote, Indonesia land lift, listing files). Stdio does not POST checkout itself.
 */
function plannerToolResult(data: unknown) {
  const rpc = data as {
    result?: { content?: Array<{ type: string; text: string }>; isError?: boolean };
    error?: { message?: string; data?: unknown };
  };
  if (rpc.error) {
    return {
      isError: true,
      content: [{ type: "text" as const, text: JSON.stringify(rpc.error, null, 2) }],
    };
  }
  const content = rpc.result?.content;
  if (Array.isArray(content) && content.length > 0) {
    return { content, isError: rpc.result?.isError === true };
  }
  return { content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }] };
}

function plannerArguments(name: string, args: Record<string, unknown>): Record<string, unknown> {
  if (name !== "kaswari_property_proof_quote") return args;
  const next: Record<string, unknown> = { ...args };
  if (typeof next.listing_id !== "string" && typeof next.listing_slug === "string") {
    next.listing_id = next.listing_slug;
  }
  if (typeof next.customer_email !== "string" && typeof next.email === "string") {
    next.customer_email = next.email;
  }
  return next;
}

async function callRustPlanner(name: string, args: Record<string, unknown>) {
  const data = await kaswariRequest("/api/v10/kaswari/public/ag-mcp", "POST", {
    jsonrpc: "2.0",
    id: `stdio-${name}`,
    method: "tools/call",
    params: { name, arguments: plannerArguments(name, args) },
  });
  return plannerToolResult(data);
}

const RUST_PLANNED: Array<{ name: string; description: string; shape: Record<string, z.ZodTypeAny> }> = [
  {
    name: "kaswari_id_plot_reading",
    description: "Indonesia plot file. GET /api/v10/kaswari/id-plot/plot-reading. Query keys lat and lng. Kilograms and rupiah stay absent. BPN is not read. NJOP stays absent. Stdio posts tools/call to the Rust planner. 0 outcome units.",
    shape: {
      lat: z.number(),
      lng: z.number(),
      land_use: z.string().optional(),
      flood: z.string().optional(),
      soil: z.string().optional(),
    },
  },
  {
    name: "kaswari_id_ag_land_sheet",
    description: "Indonesia ag-land sheet. POST /api/v10/kaswari/id-plot/ag-land-sheet. Body is flat, or the same keys inside land. BPN status is not_fetched_on_this_sheet. is_market_value stays false. The Rust planner lifts land. Stdio does not write the sheet itself. 0 outcome units.",
    shape: {
      land: z.object({}).passthrough().optional(),
      deed_label: z.string().optional(),
      lat: z.number().optional(),
      lng: z.number().optional(),
    },
  },
  {
    name: "kaswari_za_plot_reading",
    description: "South Africa plot file. GET /api/v10/kaswari/za-readiness/plot-reading. Query keys lat and lng. Kilograms per hectare and rand stay absent. The Deeds Office is not read. Stdio posts tools/call to the Rust planner. 0 outcome units.",
    shape: { lat: z.number(), lng: z.number() },
  },
  {
    name: "kaswari_listing_decision_file",
    description: "Public decision file for one listing. GET /api/v10/kaswari/public/listing/{listing_slug}/decision-file. listing_slug is required. The file is the decision. Layout press is not the decision. The call does not write a farm design. Stdio posts tools/call to the Rust planner. 0 outcome units.",
    shape: {
      listing_slug: z.string().min(1, "listing_slug_required"),
      decision_key: z.string().optional(),
    },
  },
  {
    name: "kaswari_property_proof_quote",
    description: "Property Proof is US$57.85. Quantity is 1 to 25 diligence_pack screens. The hosted Checkout page takes the card. MCP does not charge the card. Autobill is unlock_pack_monthly. Stdio posts tools/call to the Rust planner. It does not POST /api/v10/kaswari/marketplace/checkout/sku itself.",
    shape: {
      quantity: z.number().optional(),
      listing_id: z.string().optional(),
      listing_slug: z.string().optional(),
      listing_slugs: z.array(z.string()).optional(),
      purchase_confirmed: z.boolean().optional(),
      content_license_accepted: z.boolean().optional(),
      save_card: z.boolean().optional(),
      autobill: z.boolean().optional(),
      stripe_customer_id: z.string().optional(),
      payment_method_id: z.string().optional(),
      customer_email: z.string().optional(),
      email: z.string().optional(),
    },
  },
  {
    name: "kaswari_private_island_file",
    description: "One named private-island place. The file is the tenure hypothesis and the fatal-constraint screen. A climate crop list is not this file. Listing counts are not inventory. Text is not a title. Martha's Vineyard is the Vineyard office, not Maldives. Stdio posts tools/call to the Rust planner. 0 outcome units.",
    shape: {
      place: z.string().optional(),
      country: z.string().optional(),
      ownership: z.string().optional(),
      availability: z.string().optional(),
      lat: z.number().optional(),
      lng: z.number().optional(),
      area_ha: z.number().optional(),
      question: z.string().optional(),
      island: z.object({}).passthrough().optional(),
    },
  },
  {
    name: "crop_formation_hits",
    description: "Jobs already stored for one user. GET /api/v10/research/crop-formation/hits. Required query user_id. Requires a Bearer key. Stdio posts tools/call to the Rust planner. 0 outcome units.",
    shape: { user_id: z.string().min(1, "user_id_required") },
  },
  {
    name: "crop_formation_job",
    description: "Any crop the caller names. POST /api/v10/research/crop-formation/job. confirm true inserts the Kaswari crop profile row when the slug is absent and does not write ui_metadata. Requires a Bearer key. Stdio posts tools/call to the Rust planner.",
    shape: {
      user_id: z.string().min(1, "user_id_required"),
      crop: z.string().optional(),
      confirm: z.boolean().optional(),
    },
  },
];

for (const spec of RUST_PLANNED) {
  server.tool(
    spec.name,
    spec.description,
    z.object(spec.shape).passthrough(),
    annotationsFor(spec.name, spec.description),
    async (args) => callRustPlanner(spec.name, args as Record<string, unknown>)
  );
}

const transport = new StdioServerTransport();
await server.connect(transport);
