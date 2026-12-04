#!/usr/bin/env python3
"""Plugin-manifest guard for the Kaswari Ag stdio package.

Checks the Codex and Claude plugin files against the in-repo loader shape:
portable root plugin.json, compatibility .codex-plugin/plugin.json, Claude
marketplace, Agent Plugins mcp.json (type stdio, node ./bin/kaswari-mcp.mjs),
and the legacy .mcp.json launcher. The npm bin name is kaswari-mcp.

The public-edge card in mcp_public_edge.rs stays the chat prefix. This script
does not run cargo.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

PLUGIN_NAME = "kaswari-ag"
MARKETPLACE_NAME = "kaswari"
CHAT_PREFIX = "https://mcp.kaswari.ag/v1"
SCHEMA = "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"
BANNED_MARKET = "claude-plugins-official"


def fail(msg: str) -> None:
    print(f"error: {msg}", file=sys.stderr)


def load(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        fail(f"missing {path}")
        raise SystemExit(2)
    except json.JSONDecodeError as exc:
        fail(f"{path}: {exc}")
        raise SystemExit(2)


def server_entries(doc: object, label: str) -> dict:
    if not isinstance(doc, dict):
        fail(f"{label} is not an object")
        raise SystemExit(2)
    servers = doc.get("mcpServers")
    if not isinstance(servers, dict) or not servers:
        fail(f"{label} mcpServers is empty")
        raise SystemExit(2)
    return servers


def main() -> int:
    script = Path(__file__).resolve()
    pkg = script.parent.parent
    cup = script.parents[4]
    workspace = script.parents[5]
    errors: list[str] = []

    def check(cond: bool, msg: str) -> None:
        if not cond:
            errors.append(msg)

    root = load(pkg / "plugin.json")
    codex = load(pkg / ".codex-plugin" / "plugin.json")
    claude = load(pkg / ".claude-plugin" / "plugin.json")
    claude_market = load(pkg / ".claude-plugin" / "marketplace.json")
    codex_market = load(pkg / ".agents" / "plugins" / "marketplace.json")
    dot_mcp_text = (pkg / ".mcp.json").read_text(encoding="utf-8")
    mcp_text = (pkg / "mcp.json").read_text(encoding="utf-8")
    dot_mcp = json.loads(dot_mcp_text)
    mcp = json.loads(mcp_text)

    check(dot_mcp_text != mcp_text, "mcp.json and .mcp.json are the same document")
    check(
        isinstance(mcp, dict)
        and mcp.get("$schema") == "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
        "mcp.json schema",
    )
    portable = server_entries(mcp, "mcp.json").get("kaswari-agentforce")
    legacy = server_entries(dot_mcp, ".mcp.json").get("kaswari-agentforce")
    check(isinstance(portable, dict) and portable.get("type") == "stdio", "mcp.json type stdio")
    check(isinstance(portable, dict) and portable.get("command") == "node", "mcp.json command")
    check(
        isinstance(portable, dict) and portable.get("args") == ["./bin/kaswari-mcp.mjs"],
        "mcp.json args",
    )
    check(isinstance(portable, dict) and portable.get("cwd") == "${PLUGIN_ROOT}", "mcp.json cwd")
    check(isinstance(legacy, dict) and legacy.get("command") == "node", ".mcp.json command")
    check(
        isinstance(legacy, dict) and legacy.get("args") == ["bin/kaswari-mcp.mjs"],
        ".mcp.json args",
    )
    for label, cfg in (("mcp.json", portable), (".mcp.json", legacy)):
        if not isinstance(cfg, dict):
            continue
        check(cfg.get("url") in (None, ""), f"{label} sets a url")
        check("KASWARI_API_KEY" not in (cfg.get("env") or {}), f"{label} blanks KASWARI_API_KEY")
        check((cfg.get("env") or {}).get("KASWARI_API_URL") == "https://api.kaswari.ag", f"{label} api url")
    pkg_json = load(pkg / "package.json")
    check(
        isinstance(pkg_json, dict) and (pkg_json.get("bin") or {}).get("kaswari-mcp") == "bin/kaswari-mcp.mjs",
        "npm bin target",
    )
    launcher = (pkg / "bin" / "kaswari-mcp.mjs").read_text(encoding="utf-8")
    check("dist/index.js" in launcher and "npm run build" in launcher, "launcher build gate")

    for label, doc in (("plugin.json", root), (".codex-plugin/plugin.json", codex), (".claude-plugin/plugin.json", claude)):
        check(isinstance(doc, dict) and doc.get("name") == PLUGIN_NAME, f"{label} name is not {PLUGIN_NAME}")

    check(isinstance(root, dict) and root.get("$schema") == SCHEMA, "root plugin.json schema")
    ext = ((root.get("extensions") or {}).get("com.openai") or {}) if isinstance(root, dict) else {}
    check(ext.get("skills") == "./skills/", "extensions.com.openai skills")
    check(ext.get("mcpServers") == "./.mcp.json", "extensions.com.openai mcpServers")
    check(isinstance(codex, dict) and codex.get("skills") == "./skills/", "codex skills path")
    check(isinstance(codex, dict) and codex.get("mcpServers") == "./.mcp.json", "codex mcpServers path")
    interface = (codex.get("interface") or {}) if isinstance(codex, dict) else {}
    long_desc = str(interface.get("longDescription") or "")
    check("kk_live_" in long_desc and CHAT_PREFIX in long_desc, "codex interface omits bearer or chat prefix")
    check("authorization_endpoint" not in long_desc, "codex interface publishes authorization_endpoint")

    check(isinstance(claude_market, dict) and claude_market.get("name") == MARKETPLACE_NAME, "claude marketplace name")
    check(claude_market.get("name") != BANNED_MARKET, "claude marketplace is the official marketplace")
    plugins = claude_market.get("plugins") if isinstance(claude_market, dict) else None
    check(
        isinstance(plugins, list)
        and len(plugins) == 1
        and plugins[0].get("name") == PLUGIN_NAME
        and plugins[0].get("source") == "./",
        "claude marketplace entry",
    )

    check(isinstance(codex_market, dict) and codex_market.get("name") == MARKETPLACE_NAME, "codex marketplace name")
    codex_plugins = codex_market.get("plugins") if isinstance(codex_market, dict) else None
    source = (codex_plugins or [{}])[0].get("source") if isinstance(codex_plugins, list) and codex_plugins else {}
    check(
        isinstance(source, dict) and source.get("source") == "local" and source.get("path") == "./",
        "codex marketplace source",
    )
    check((codex_plugins or [{}])[0].get("name") == PLUGIN_NAME, "codex marketplace plugin name")

    for path in pkg.rglob("*.json"):
        text = path.read_text(encoding="utf-8")
        if "authorization_endpoint" in text or "token_endpoint" in text:
            errors.append(f"{path.relative_to(pkg)} publishes an OAuth endpoint")

    monorepo_root = cup / "rust_unified_backend"
    if not monorepo_root.is_dir():
        readme = (pkg / "README.md").read_text(encoding="utf-8")
        skill = (pkg / "skills/kaswari-ag/SKILL.md").read_text(encoding="utf-8")
        check("kaswari.ag" in readme and "Circadian_Unified_Platform" not in readme, "README is public-facing")
        check("cursor_spawn" not in skill, "skill must not reference monorepo spawn scripts")
        check("Kaswaris/kaswari-mcp-server" in (pkg / "package.json").read_text(encoding="utf-8"), "package.json repository URL")
        server = load(pkg / "registry/server.json")
        check(
            isinstance(server, dict)
            and server.get("name") == "ag.kaswari/kaswari-ag"
            and server.get("remotes", [{}])[0].get("url") == "https://mcp.kaswari.ag/ag",
            "registry/server.json remote",
        )
        if errors:
            for msg in errors:
                fail(msg)
            return 1
        print("ok: kaswari-ag plugin manifests (standalone public repo)")
        return 0

    # MONOREPO_BOUNDARY — full parity checks when embedded in Circadian_Unified_Platform
    edge = (cup / "rust_unified_backend/src/kaswari/developer_platform/mcp_public_edge.rs").read_text(encoding="utf-8")
    json_blobs = [line for line in edge.splitlines() if 'r#"' in line]
    check(len(json_blobs) >= 2, "public edge JSON blobs")
    blob = "\n".join(json_blobs)
    for needle in (
        "kaswari.mcp.public_edge.v1",
        '"oauth":false',
        '"entered_server_url_is_mcp":false',
        '"path":"/ag"',
        "oauth_not_used",
        '"ag_mcp_transport":"stdio"',
    ):
        check(needle in blob, f"public edge missing {needle}")
    prod = edge.split("#[cfg(test)]", 1)[0]
    check(
        '"remote_streamable_http":"unshipped"' not in prod,
        "production edge claims remote MCP is unshipped",
    )
    check("authorization_endpoint" not in blob, "public edge JSON publishes authorization_endpoint")
    check("token_endpoint" not in blob, "public edge JSON publishes token_endpoint")
    nginx = (cup / "deployment/foh/sites/mcp.kaswari.ag.nginx.conf").read_text(encoding="utf-8")
    check("authorization_endpoint" not in nginx and "token_endpoint" not in nginx, "nginx publishes an OAuth endpoint")
    check("oauth_not_used" in nginx and "location = /v1" in nginx, "nginx card locations")
    check("location = /ag" in nginx and "/api/v10/kaswari/public/ag-mcp" in nginx, "nginx /ag proxy")

    hosts = load(cup / "docs/kaswari-mcp-partner-hosts.json")
    assert isinstance(hosts, dict)
    check(hosts.get("hosts", {}).get("chatgpt_remote", {}).get("status") == "refused_false_oauth", "chatgpt_remote status")
    check(hosts.get("hosts", {}).get("chatgpt_remote", {}).get("entered_server_url_is_mcp") is False, "chatgpt url flag")
    check(hosts.get("hosts", {}).get("perplexity_remote", {}).get("status") == "unshipped", "perplexity_remote status")
    check(hosts.get("hosts", {}).get("claude_directory", {}).get("url") == "https://mcp.kaswari.ag/ag", "claude directory url")
    check(hosts.get("hosts", {}).get("claude_directory", {}).get("oauth") is False, "claude directory oauth")
    check(hosts.get("hosts", {}).get("codex", {}).get("config", "").endswith("kaswari-mcp-codex.json"), "codex config path replaced")
    for rel in hosts.get("hosts", {}).get("codex", {}).get("plugin_manifests", []):
        check((workspace / rel).is_file(), f"missing codex manifest {rel}")
    for rel in hosts.get("hosts", {}).get("claude_code", {}).get("plugin_manifests", []):
        check((workspace / rel).is_file(), f"missing claude manifest {rel}")

    codex_spawn = (cup / "docs/kaswari-mcp-codex.json").read_text(encoding="utf-8")
    claude_spawn = (cup / "r_d/kaswari360/claude-code/.mcp.json").read_text(encoding="utf-8")
    check("cursor_spawn_kaswari_mcp.sh" in codex_spawn, "in-repo codex spawn dropped")
    check("kaswari_fieldscope_mcp" in codex_spawn and "kaswari_fieldscope_mcp" in claude_spawn, "fieldscope spawn dropped")

    registry = (cup / "rust_unified_backend/src/kaswari/developer_platform/proposition_registry.rs").read_text(encoding="utf-8")
    check("KAD-P18" in registry and "KAD-P20" in registry and "KAD-P21" in registry, "KAD-P18, KAD-P20, or KAD-P21 missing")
    check("KAD-P01..KAD-P21" in registry, "id range")
    check("KAD-T08" in registry and "standing_constraint" in registry, "KAD-T08")

    readme = (pkg / "README.md").read_text(encoding="utf-8")
    skill = (pkg / "skills/kaswari-ag/SKILL.md").read_text(encoding="utf-8")
    check("codex plugin add" in readme and "codex plugin install" not in readme, "README install verb")
    check("kaswari-mcp" in skill and "apsim_oryza_dssat_ensemble_v1" in skill, "skill tools")
    check("csiro_apsim_io_equivalent" in skill, "skill simulation envelope")
    check(BANNED_MARKET not in (pkg / ".claude-plugin/marketplace.json").read_text(encoding="utf-8"), "official marketplace name")

    if errors:
        for msg in errors:
            fail(msg)
        return 1
    print("ok: kaswari-ag plugin manifests, stdio bin kaswari-mcp, public edge /ag")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
