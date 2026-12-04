# GitHub upload — public v1 (Kaswaris)

Upload **this repository root** to https://github.com/Kaswaris/kaswari-mcp-server

## Include

- `src/`, `bin/`, `package.json`, `package-lock.json`, `tsconfig.json`
- `plugin.json`, `mcp.json`, `.mcp.json`, `.codex-plugin/`, `.claude-plugin/`, `.agents/`
- `registry/server.json`, `registry/mcp-registry-auth.txt` (not private keys)
- `README.md`, `SECURITY.md`, `llms-install.md`, `LICENSE`, `.gitignore`
- `skills/` (optional)
- `scripts/verify_plugin_manifests.py`, `scripts/verify_property_crops_honesty.py` (optional)

## Exclude (internal / monorepo only)

- `node_modules/`
- `registry/mcp-publisher.pem`, `registry/mcp-publisher.key.hex`
- `agentexchange-listing.json` (Salesforce ISV packet — internal)
- `scripts/verify_route_inventory.py`, `scripts/verify_mcp_offer_catalog.py` (need private backend tree)

## After upload

1. Add repo URL in GitHub **About** (short description from team copy).  
2. When ready for directories: **Settings → Change visibility → Public**.  
3. Paste `https://github.com/Kaswaris/kaswari-mcp-server` on cursor.directory / Cursor Marketplace.
