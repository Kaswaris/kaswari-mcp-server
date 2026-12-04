#!/usr/bin/env python3
"""
Offline parity guard for Kaswari MCP / AgentExchange metadata.

Validates:
  - `technical.agentforce_route_inventory` (8 rows, unique scopes + MCP names, GET/POST sanity)
  - `technical.tools` (8 entries): names + `required_scope` + `http` match inventory
  - `src/index.ts`: the eight Agentforce `server.tool("…")` names plus
    `const FORWARDS` names plus optional `technical.developer_route_inventory`
    extras (public listings / Ask protocol). Every forward name is a registered tool.
  - `technical.operator_documentation`: required keys present + non-empty; each `r_d/…` or `rust_unified_backend/…`
    file path exists under Circadian_Unified_Platform (skips `notes`, `npm …`, and free-text `§` tails for path checks)

Run from anywhere:
  python3 r_d/kaswari360/kaswari-mcp-server/scripts/verify_route_inventory.py

Exit 0 on success; non-zero on drift (CI-friendly).
"""
from __future__ import annotations

import json
import re
import sys
from pathlib import Path

EXPECTED_SCOPES = frozenset(
    {
        "agentforce:comps",
        "agentforce:irr_model",
        "agentforce:diligence_pack",
        "agentforce:territory_heatmap",
        "agentforce:pipeline",
        "agentforce:apsim_simulation",
        "agentforce:compliance",
        "agentforce:listings_search",
    }
)

MARKER = "/api/v1/agentforce"

# Must match `technical.operator_documentation` keys in agentexchange-listing.json (excluding `notes` only).
# When adding/removing keys in JSON, update this frozenset — `npm run verify:routes` enforces parity.
REQUIRED_OPERATOR_DOCUMENTATION_KEYS = frozenset(
    {
        "phase0_runbook",
        "phase1_runbook",
        "phase2_runbook",
        "phase3_runbook",
        "salesforce_integration",
        "data_bootstrap_scope",
        "data_bootstrap_schema_reference",
        "builders_fund_skeleton",
        "crm_brand_module",
        "agentforce_gateway_doc",
        "appexchange_submission_runbook",
        "agentic_submission_section",
        "mcp_metadata_parity_script",
        "mcp_metadata_parity_npm",
        "series_a_dataroom_index",
        "owasp_isv_self_precheck",
        "mcp_penetration_test_scope",
        "cross_tenant_test_plan",
        "p0_incident_log_template",
        "agentforce_http_smoke_script",
        "pilot_scope_agreement_template",
        "stakeholder_synthetic_comps_waiver",
        "stripe_webhook_go_live",
        "openapi_publishing",
        "crm_ui_deploy_checklist",
        "audit_sampling_runbook",
        "stripe_overage_automation",
        "deal_desk_fee_playbook",
        "usage_dashboard_spec",
    }
)


def split_gateway_http(http_field: str) -> tuple[str, str]:
    """`GET /api/v1/agentforce/comps` → ("GET", "/comps")."""
    s = http_field.strip()
    parts = s.split(None, 1)
    if len(parts) != 2:
        raise ValueError(f"bad http field (need METHOD path): {http_field!r}")
    method, url = parts[0].upper(), parts[1].strip()
    pos = url.find(MARKER)
    if pos < 0:
        raise ValueError(f"http field missing {MARKER}: {http_field!r}")
    suffix = url[pos + len(MARKER) :]
    if not suffix.startswith("/"):
        suffix = "/" + suffix
    return method, suffix


def main() -> int:
    script = Path(__file__).resolve()
    pkg = script.parent.parent
    listing = pkg / "agentexchange-listing.json"
    index_ts = pkg / "src" / "index.ts"
    if not listing.is_file():
        print(f"error: missing {listing}", file=sys.stderr)
        return 2
    if not index_ts.is_file():
        print(f"error: missing {index_ts}", file=sys.stderr)
        return 2

    data = json.loads(listing.read_text(encoding="utf-8"))
    tech = data.get("technical") or {}
    inv = tech.get("agentforce_route_inventory")
    catalog_tools = tech.get("tools")

    if tech.get("tools_count") != 8:
        print("error: technical.tools_count must be 8", file=sys.stderr)
        return 2
    if not isinstance(inv, list) or len(inv) != 8:
        print("error: technical.agentforce_route_inventory must be a JSON array of length 8", file=sys.stderr)
        return 2
    if not isinstance(catalog_tools, list) or len(catalog_tools) != 8:
        print("error: technical.tools must be a JSON array of length 8", file=sys.stderr)
        return 2

    scopes: set[str] = set()
    inv_by_tool: dict[str, dict] = {}
    for i, row in enumerate(inv):
        if not isinstance(row, dict):
            print(f"error: inventory row {i} is not an object", file=sys.stderr)
            return 2
        method = row.get("method")
        path = row.get("path_after_prefix")
        scope = row.get("required_scope")
        tool = row.get("mcp_tool")
        if method not in ("GET", "POST"):
            print(f"error: inventory row {i} bad method {method!r}", file=sys.stderr)
            return 2
        if not isinstance(path, str) or not path.startswith("/"):
            print(f"error: inventory row {i} bad path_after_prefix {path!r}", file=sys.stderr)
            return 2
        if scope not in EXPECTED_SCOPES:
            print(f"error: inventory row {i} unknown required_scope {scope!r}", file=sys.stderr)
            return 2
        if not isinstance(tool, str) or not tool.startswith("kaswari_"):
            print(f"error: inventory row {i} bad mcp_tool {tool!r}", file=sys.stderr)
            return 2
        if method == "POST" and path not in ("/simulation/apsim", "/listings/search"):
            print(f"error: unexpected POST path {path!r} (only APSIM + listings search are POST)", file=sys.stderr)
            return 2
        if method == "GET" and path in ("/simulation/apsim", "/listings/search"):
            print(f"error: path {path!r} must use POST", file=sys.stderr)
            return 2
        if scope in scopes:
            print(f"error: duplicate required_scope {scope!r}", file=sys.stderr)
            return 2
        if tool in inv_by_tool:
            print(f"error: duplicate mcp_tool {tool!r}", file=sys.stderr)
            return 2
        scopes.add(scope)
        inv_by_tool[tool] = row

    if scopes != EXPECTED_SCOPES:
        print(f"error: scope set mismatch {EXPECTED_SCOPES ^ scopes}", file=sys.stderr)
        return 2

    cat_names: set[str] = set()
    for j, t in enumerate(catalog_tools):
        if not isinstance(t, dict):
            print(f"error: tools[{j}] is not an object", file=sys.stderr)
            return 2
        name = t.get("name")
        if not isinstance(name, str):
            print(f"error: tools[{j}] missing name", file=sys.stderr)
            return 2
        if name in cat_names:
            print(f"error: duplicate tools[].name {name!r}", file=sys.stderr)
            return 2
        cat_names.add(name)
        if name not in inv_by_tool:
            print(f"error: tools[].name {name!r} not present in agentforce_route_inventory", file=sys.stderr)
            return 2
        row = inv_by_tool[name]
        if t.get("required_scope") != row["required_scope"]:
            print(
                f"error: tools[{j}] scope {t.get('required_scope')!r} != inventory {row['required_scope']!r}",
                file=sys.stderr,
            )
            return 2
        http_f = t.get("http")
        if not isinstance(http_f, str):
            print(f"error: tools[{j}] missing http", file=sys.stderr)
            return 2
        try:
            m, sfx = split_gateway_http(http_f)
        except ValueError as e:
            print(f"error: tools[{j}] {e}", file=sys.stderr)
            return 2
        if m != row["method"]:
            print(
                f"error: tools[{j}] http method {m!r} != inventory {row['method']!r} for {name}",
                file=sys.stderr,
            )
            return 2
        if sfx != row["path_after_prefix"]:
            print(
                f"error: tools[{j}] http path suffix {sfx!r} != inventory {row['path_after_prefix']!r} for {name}",
                file=sys.stderr,
            )
            return 2

    if cat_names != set(inv_by_tool.keys()):
        print("error: tools[] name set must equal inventory mcp_tool set", file=sys.stderr)
        return 2

    ts = index_ts.read_text(encoding="utf-8")
    # `server.tool(` then optional whitespace (including newlines) then `"tool_name"`
    ts_tools = re.findall(r'server\.tool\(\s*"([^"]+)"', ts)
    forward_start = ts.find("const FORWARDS")
    forward_end = ts.find("for (const spec of FORWARDS")
    forward_names = re.findall(
        r'\{\s*name:\s*"([^"]+)"',
        ts[forward_start:forward_end] if forward_start >= 0 and forward_end > forward_start else "",
    )
    extra_inv = tech.get("developer_route_inventory") or []
    extra_names: set[str] = set()
    if extra_inv:
        if not isinstance(extra_inv, list):
            print("error: technical.developer_route_inventory must be a JSON array", file=sys.stderr)
            return 2
        for i, row in enumerate(extra_inv):
            if not isinstance(row, dict):
                print(f"error: developer_route_inventory[{i}] is not an object", file=sys.stderr)
                return 2
            tool = row.get("mcp_tool")
            if not isinstance(tool, str) or not tool.startswith("kaswari_"):
                print(f"error: developer_route_inventory[{i}] bad mcp_tool {tool!r}", file=sys.stderr)
                return 2
            if tool in extra_names or tool in inv_by_tool:
                print(f"error: developer_route_inventory duplicate mcp_tool {tool!r}", file=sys.stderr)
                return 2
            extra_names.add(tool)

    alias_rows = tech.get("tool_aliases") or []
    if alias_rows:
        if not isinstance(alias_rows, list):
            print("error: technical.tool_aliases must be a JSON array", file=sys.stderr)
            return 2
        known = set(inv_by_tool) | extra_names
        for i, row in enumerate(alias_rows):
            if not isinstance(row, dict):
                print(f"error: tool_aliases[{i}] is not an object", file=sys.stderr)
                return 2
            tool = row.get("mcp_tool")
            alias_of = row.get("alias_of")
            if not isinstance(tool, str) or not tool:
                print(f"error: tool_aliases[{i}] bad mcp_tool {tool!r}", file=sys.stderr)
                return 2
            if tool in extra_names or tool in inv_by_tool:
                print(f"error: tool_aliases duplicate mcp_tool {tool!r}", file=sys.stderr)
                return 2
            if alias_of not in known:
                print(f"error: tool_aliases[{i}] alias_of {alias_of!r} is not a registered tool", file=sys.stderr)
                return 2
            extra_names.add(tool)

    if not cat_names.issubset(set(ts_tools)):
        print(
            f"error: index.ts missing Agentforce tools {cat_names - set(ts_tools)!r}",
            file=sys.stderr,
        )
        return 2
    registered = set(ts_tools) | set(forward_names)
    leftover = [t for t in registered if t not in cat_names]
    if set(leftover) != extra_names:
        print(
            f"error: index.ts extra tools {set(leftover)!r} != developer_route_inventory {extra_names!r}",
            file=sys.stderr,
        )
        return 2
    if len([t for t in ts_tools if t in cat_names]) != 8:
        print(
            f"error: expected 8 Agentforce server.tool registrations in index.ts, found {len([t for t in ts_tools if t in cat_names])}",
            file=sys.stderr,
        )
        return 2

    # Repo root: …/Circadian_Unified_Platform (scripts → mcp-server → kaswari360 → r_d → root)
    repo_root = script.parents[4]
    marker = repo_root / "r_d" / "kaswari360" / "kaswari-mcp-server"
    if not marker.is_dir():
        print(
            f"error: could not resolve repo root from {script} (expected r_d/kaswari360/kaswari-mcp-server under parents[4]={repo_root})",
            file=sys.stderr,
        )
        return 2

    od = tech.get("operator_documentation")
    if not isinstance(od, dict):
        print("error: technical.operator_documentation must be an object", file=sys.stderr)
        return 2

    missing_keys = REQUIRED_OPERATOR_DOCUMENTATION_KEYS - frozenset(od.keys())
    if missing_keys:
        print(
            f"error: operator_documentation missing keys: {sorted(missing_keys)}",
            file=sys.stderr,
        )
        return 2
    for rk in REQUIRED_OPERATOR_DOCUMENTATION_KEYS:
        val = od.get(rk)
        if not isinstance(val, str) or not val.strip():
            print(f"error: operator_documentation.{rk} must be a non-empty string", file=sys.stderr)
            return 2

    for key, raw in od.items():
        if key == "notes" or not isinstance(raw, str):
            continue
        s = raw.strip()
        if s.startswith("npm"):
            continue
        if "§" in s:
            s = s.split("§", 1)[0].strip()
        parts = s.split()
        if not parts:
            continue
        first = parts[0]
        if not (
            first.startswith("r_d/")
            or first.startswith("rust_unified_backend/")
        ):
            continue
        target = repo_root / first
        if not target.is_file():
            print(
                f"error: operator_documentation.{key} path missing: {first} (resolved {target})",
                file=sys.stderr,
            )
            return 2

    print(
        "ok: agentexchange (inventory + tools[] + index.ts) — 8 Agentforce routes/scopes/tools, HTTP parity; "
        f"developer extras {sorted(extra_names) if extra_names else 'none'}; "
        "operator_documentation required keys + file paths OK"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
