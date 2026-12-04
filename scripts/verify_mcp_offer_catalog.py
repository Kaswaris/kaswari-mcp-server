#!/usr/bin/env python3
"""Offer catalog for https://mcp.kaswari.ag/ag.

The registry document, the vhost proof, the paste plate, the Claude form,
the OpenAI ZIP, and the aggregator packet. A directory row is a separate receipt.
"""

from __future__ import annotations

import json
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
STDIO = ROOT / "r_d/kaswari360/kaswari-mcp-server"
REMOTE = ROOT / "r_d/kaswari360/kaswari-ag-remote"
REGISTRY = STDIO / "registry"
CONNECTOR = "https://mcp.kaswari.ag/ag"
FORBIDDEN = (
    "https://mcp.kaswari.ag/v1",
    "https://mcp.kaswari.ag/mcp",
    "https://api.perplexity.ai/mcp",
)
PROOF = "v=MCPv1; k=ed25519; p=Aeho3lNKMOCz5IPokhgSNjGkq86jJH7IcjdEvI/wrO0="


def load(path: Path) -> dict:
    return json.loads(path.read_text())


def main() -> None:
    server = load(REGISTRY / "server.json")
    assert server["name"] == "ag.kaswari/kaswari-ag"
    assert "com.kaswari" not in server["name"]
    assert 1 <= len(server["description"]) <= 100
    remote = server["remotes"][0]
    assert remote == {"type": "streamable-http", "url": CONNECTOR}
    assert server.get("websiteUrl") == "https://kaswari.ag/developers"
    proof = (REGISTRY / "mcp-registry-auth.txt").read_text().strip()
    assert proof == PROOF
    assert "authorization_endpoint" not in proof
    nginx = (
        ROOT / "deployment/foh/sites/kaswari.almanac.ai.nginx.conf"
    ).read_text()
    assert "location = /.well-known/mcp-registry-auth" in nginx
    assert proof in nginx
    gitignore = (REGISTRY / ".gitignore").read_text()
    assert "mcp-publisher.pem" in gitignore
    assert "mcp-publisher.key.hex" in gitignore

    plugin = load(REMOTE / "plugin.json")
    assert plugin["name"] == "kaswari-ag"
    openai = plugin["extensions"]["com.openai"]
    assert openai["auth"] == {"type": "none"}
    assert openai["mcpServers"] == "./mcp.json"
    long_desc = openai["interface"]["longDescription"]
    assert "A$89" in long_desc and "A$300/month" in long_desc
    assert "US$57.85" in long_desc and "US$195/month" in long_desc
    assert "OAuth stays unpublished" in long_desc
    mcp = load(REMOTE / "mcp.json")
    only = mcp["mcpServers"]["kaswari-ag"]
    assert only == {"type": "streamable-http", "url": CONNECTOR}
    assert "headers" not in only
    skill = (REMOTE / "skills/kaswari-ag/SKILL.md").read_text()
    assert CONNECTOR in skill
    assert "kk_live_" in skill
    assert "A$89" in skill and "A$300/month" in skill
    assert "US$57.85" in skill and "US$195/month" in skill

    stdio_plugin = load(STDIO / "plugin.json")
    stdio_long = stdio_plugin["extensions"]["com.openai"]["interface"]["longDescription"]
    assert "A$89" in stdio_long and "A$300/month" in stdio_long
    assert "US$57.85" in stdio_long and "US$195/month" in stdio_long
    stdio_codex = load(STDIO / ".codex-plugin/plugin.json")
    stdio_codex_long = stdio_codex["interface"]["longDescription"]
    assert "A$89" in stdio_codex_long and "A$300/month" in stdio_codex_long
    assert "US$57.85" in stdio_codex_long and "US$195/month" in stdio_codex_long
    stdio_skill = (STDIO / "skills/kaswari-ag/SKILL.md").read_text()
    assert "A$89" in stdio_skill and "A$300/month" in stdio_skill
    assert "US$57.85" in stdio_skill and "US$195/month" in stdio_skill

    archive = REMOTE / "kaswari-ag-remote.zip"
    with zipfile.ZipFile(archive) as zf:
        names = set(zf.namelist())
        assert names == {
            "plugin.json",
            "mcp.json",
            "skills/kaswari-ag/SKILL.md",
        }
        packed = json.loads(zf.read("mcp.json"))
        assert packed["mcpServers"]["kaswari-ag"]["url"] == CONNECTOR
        packed_plugin = json.loads(zf.read("plugin.json"))
        assert (
            packed_plugin["extensions"]["com.openai"]["interface"]["longDescription"]
            == long_desc
        )
        assert zf.read("skills/kaswari-ag/SKILL.md").decode() == skill

    claude = load(ROOT / "docs/research/mcp_briefs/claude-directory-submission.json")
    assert claude["connector_url"] == CONNECTOR
    assert claude["auth"] == "none"
    assert claude["oauth"] is False
    assert claude["directory_submission"] == "unshipped"
    assert set(claude["not_urls"]) >= set(FORBIDDEN[:2])

    filings = load(ROOT / "docs/research/mcp_briefs/aggregator-filings.json")
    assert filings["glama"]["claim"] == "unshipped"
    assert filings["mcpservers_org"]["url"] == CONNECTOR
    assert filings["mcpservers_org"]["filing"] == "shipped"
    assert filings["mcpservers_org"]["plan"] == "free"
    assert filings["mcpservers_org"]["paid_skip"] is False
    assert filings["mcpservers_org"]["auth"] == "none"
    assert "Kaswari Ag" in filings["mcpservers_org"]["receipt"]
    assert filings["mcpservers_org"]["review"] == "Review within 2 weeks."
    assert filings["smithery"]["self_publish"] == "skipped"
    assert filings["pulsemcp"]["submit"] == "skipped"

    hosts = load(ROOT / "docs/kaswari-mcp-partner-hosts.json")
    catalog = hosts["offer_catalog"]
    assert catalog["connector"] == CONNECTOR
    assert catalog["registry_name"] == "ag.kaswari/kaswari-ag"
    assert catalog["registry_row"] == "shipped"
    assert catalog["registry_version"] == "1.0.0"
    assert catalog["registry_status"] == "active"
    assert catalog["registry_published_at"] == "2026-11-30T05:38:48.0951Z"
    assert (
        catalog["registry_url"]
        == "https://registry.modelcontextprotocol.io/v0/servers/ag.kaswari%2Fkaswari-ag/versions/1.0.0"
    )
    assert catalog["oauth"] is False
    assert catalog["property_proof_aud"] == 89
    assert catalog["pro_diligence_aud_per_month"] == 300
    assert catalog["glama_claim"] == "unshipped"
    assert catalog["mcpservers_org_filing"] == "shipped"
    assert catalog["smithery_self_publish"] == "skipped"
    assert catalog["pulsemcp_submit"] == "skipped"
    assert hosts["hosts"]["perplexity_remote"]["status"] == "unshipped"
    assert catalog["claude_directory_submission"] == "unshipped"
    assert catalog["openai_plugin_submission"] == "unshipped"
    assert catalog["openai_plugin_portal"] == "https://platform.openai.com/plugins"
    assert hosts["hosts"]["claude_directory"]["directory_submission"] == "unshipped"

    plate = (
        ROOT / "r_d/kaswari-frontend-sync/src/components/developers/DevelopersMcpInstall.tsx"
    ).read_text()
    architecture = (
        ROOT / "r_d/kaswari-frontend-sync/src/lib/kaswari-developers/architecture.ts"
    ).read_text()
    assert f"AG_REMOTE_MCP_URL = '{CONNECTOR}'" in architecture
    for phrase in (
        "Settings, MCP, paste mcp.json",
        "Add custom connector",
        "Add MCP connector, Remote",
        "Developer mode paste",
        "AG_REMOTE_MCP_URL",
        "https://mcp.kaswari.ag/v1 is the chat prefix.",
        "https://mcp.kaswari.ag/mcp serves the same Kaswari catalog.",
    ):
        assert phrase in plate, phrase

    propositions = (
        ROOT / "rust_unified_backend/src/kaswari/developer_platform/proposition_registry.rs"
    ).read_text()
    assert "KAD-P23" in propositions
    assert "ag.kaswari/kaswari-ag" in propositions
    assert "KAD-P01..KAD-P21" in propositions

    blob = "\n".join(
        path.read_text()
        for path in (
            REGISTRY / "server.json",
            REMOTE / "plugin.json",
            REMOTE / "mcp.json",
            ROOT / "docs/research/mcp_briefs/claude-directory-submission.json",
            ROOT / "docs/research/mcp_briefs/aggregator-filings.json",
        )
    )
    assert "authorization_endpoint" not in blob
    assert "token_endpoint" not in blob
    for url in FORBIDDEN:
        assert f'"url": "{url}"' not in blob

    print("mcp offer catalog ok")


if __name__ == "__main__":
    main()
