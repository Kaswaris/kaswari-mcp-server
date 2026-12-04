# Kaswari Ag MCP — install (LLM / marketplace)

## Remote connector (no clone)

Paste in clients that accept Streamable HTTP:

- **URL:** `https://mcp.kaswari.ag/ag`
- **Auth:** none for public tools; `Authorization: Bearer <kk_live_ or kk_test_>` for keyed tools
- **Registry:** `ag.kaswari/kaswari-ag`

Do not use `https://mcp.kaswari.ag/v1` as the MCP connector (chat prefix only).

## Stdio (this repository)

```bash
npm install
npm run verify:routes
npm run build
export KASWARI_API_KEY='kk_test_…'   # never commit
export KASWARI_API_URL='https://api.kaswari.ag'
node dist/index.js
```

Codex / Claude Code portable config: `mcp.json` with `node ./bin/kaswari-mcp.mjs` and cwd `${PLUGIN_ROOT}`.

## Logo

Cline marketplace issue: attach a **400×400 PNG** from the Kaswari brand kit (not stored in this tree).

## Privacy & support

- Privacy: https://kaswari.ag/methodology#privacy  
- Developers: https://kaswari.ag/developers  
- Support: hello@kaswari.ag  
