# kaswari-mcp-server

Model Context Protocol (stdio) server for **Kaswari Ag** — agricultural property search, grow zones, comps, diligence, and developer APIs.

- **Docs:** https://kaswari.ag/developers  
- **Remote MCP (no install):** `https://mcp.kaswari.ag/ag`  
- **Registry:** `ag.kaswari/kaswari-ag`  
- **License:** MIT

## Quick start

```bash
npm install
npm run build
export KASWARI_API_KEY="kk_test_…"   # from https://kaswari.ag/developers — never commit
export KASWARI_API_URL="https://api.kaswari.ag"
npm start
```

## Cursor / Claude / Codex

Portable plugin config (`mcp.json` in this repo):

- **type:** `stdio`  
- **command:** `node`  
- **args:** `./bin/kaswari-mcp.mjs`  
- **cwd:** plugin root  

Set `KASWARI_API_KEY` in the host environment. The server does not read keys from files.

```bash
codex plugin add kaswari-ag@kaswari   # from plugin root
claude plugin validate . --strict
```

## Environment

| Variable | Purpose |
|----------|---------|
| `KASWARI_API_KEY` | Required. `kk_live_`, `kk_test_`, or Agentforce token |
| `KASWARI_API_URL` | API base (default `https://api.kaswari.ag`) |
| `KASWARI_ORGANIZATION_ID` | Optional → `X-Organization-ID` |

## Hosted connector

Clients that support **Streamable HTTP** can use `https://mcp.kaswari.ag/ag` instead of stdio. Public tools need no key; keyed tools use `Authorization: Bearer`.

Do **not** use `https://mcp.kaswari.ag/v1` as the MCP URL (chat prefix only).

## Verify

```bash
npm run verify:public
npm run build
```

## Security

See [SECURITY.md](./SECURITY.md). Report issues to hello@kaswari.ag — do not open public issues with live API keys.

## What this repo is

A thin **HTTP client** that exposes Kaswari APIs as MCP tools. Listing data and compute run on Kaswari infrastructure, not in this package.
