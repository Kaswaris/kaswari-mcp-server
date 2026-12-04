# Security — Kaswari Ag MCP (stdio client)

## Threat model

This package runs on the **operator machine** as a stdio MCP child process. It forwards tool calls to Kaswari HTTPS APIs. It does not host tenant data locally.

## Credentials

- Set `KASWARI_API_KEY` in the environment. Use `kk_test_` for development. Never commit keys.
- The process exits at startup if `KASWARI_API_KEY` is empty (Agentforce-oriented default in README).

## Never commit

- `registry/mcp-publisher.pem` and `registry/mcp-publisher.key.hex` (MCP Registry publisher signing — gitignored)
- Any live Stripe, database, or fleet secret
- Customer PII or listing exports

## Hosted server

Production Streamable HTTP at `https://mcp.kaswari.ag/ag` is operated by Kaswari. Its implementation is not in this tree. Report abuse to hello@kaswari.ag.

## Dependency hygiene

Run `npm audit` before release. Pin `@modelcontextprotocol/sdk` per `package.json`.

## Disclosure

Email hello@kaswari.ag with steps to reproduce. Do not open public issues with live `kk_` keys.
