---
name: kaswari-ag
description: Kaswari Ag stdio MCP. Bearer key prefix kk_live_ or kk_test_. Listings, layers, crop-twin simulation, and grow planning.
---

# Kaswari Ag

The server entry is `bin/kaswari-mcp.mjs`. Transport is stdio. The launcher execs `dist/index.js` after `npm install` and `npm run build`. Without `dist/index.js` the launcher exits before the MCP handshake. The process reads `KASWARI_API_KEY`, `KASWARI_API_URL`, `KASWARI_ORGANIZATION_ID`, and `KASWARI_HARNESS` from the environment. A thrown tool error or an `isError` result files `POST /api/v10/kaswari/developers/harness-reports` on that same `kk_live_` or `kk_test_` key. 0 outcome units. `KASWARI_HARNESS` is `zed`, `cursor`, `codex`, `claude`, `windsurf`, `continue`, `openai`, or `mcp`. An Agentforce token does not file that row. The MCP documents set `KASWARI_API_URL` to `https://api.kaswari.ag` and leave the key unset. A blank `KASWARI_API_KEY` exits inside `dist/index.js`. The key prefix is `kk_live_` or `kk_test_`. An Agentforce token is also admitted.

This package transport is stdio. The production connector is `POST https://mcp.kaswari.ag/ag`. The discovery card schema is `kaswari.mcp.ag_remote.v1`. Protocol `2025-06-18` negotiates `2025-11-25`. `oauth` is false. `GET https://mcp.kaswari.ag/v1` returns `kaswari.mcp.public_edge.v1`. On that card `remote_streamable_http` is an object whose path is `/ag`. A GET of `https://mcp.kaswari.ag/ag` on 2026-11-19 returned HTTP 404. That probe predates the vhost and the monolith binary that contain the route. The recorded probe on 2026-11-29 is HTTP 200 and schema `kaswari.mcp.ag_remote.v1`. `/v1` is the chat prefix. `https://mcp.kaswari.ag/mcp` serves the same catalog. The connector URL stays `POST https://mcp.kaswari.ag/ag`. OAuth well-known paths return HTTP 404 `oauth_not_used`. Public and grow tools need no key. Keyed tools use `Authorization: Bearer`. `kk_live_` and `kk_test_` debit daily outcome units on the developer routes. An Agentforce token is admitted on the Agentforce routes and does not increment `kaswari_developer_api_key_usage_daily`. Capacity for that token is a separate contract. The AppExchange listing is unshipped. The ChatGPT directory listing is unshipped. The Perplexity remote install is unshipped. `directory_submission` is unshipped. Claude directory submission is a portal step at `https://claude.ai/directory/manage`. The Verified checkmark is Anthropic's review, not a field in this package.

Codex portable `mcp.json` uses the Agent Plugins schema (`type` `stdio`, command `node`, args `./bin/kaswari-mcp.mjs`, cwd `${PLUGIN_ROOT}`). `.mcp.json` is the legacy document and points at `node bin/kaswari-mcp.mjs`. Clone https://github.com/Kaswaris/kaswari-mcp-server and point your host `mcp.json` at `node ./bin/kaswari-mcp.mjs` with `KASWARI_API_KEY` set.

Install verbs in this tree:

```bash
npm install
npm run build
codex plugin marketplace add <path-to-kaswari-mcp-server>
codex plugin add kaswari-ag@kaswari
claude plugin validate . --strict
```

`/plugins` in the Codex TUI is present when the Plugins feature is on. A GitHub marketplace import is a workspace catalog. It is a separate step from the public ChatGPT directory. `claude plugin validate` checks the manifest. The directory portal checks README, license, and name uniqueness. `claude-plugins-official` is closed. Siri exposure is an App Intents app. This package is the stdio server.

## Gateway tools

Eight Agentforce gateway tools, matched to `technical.agentforce_route_inventory`:

- `kaswari_get_farm_comps`
- `kaswari_run_irr_model`
- `kaswari_generate_diligence_pack`
- `kaswari_territory_heatmap`
- `kaswari_get_pipeline`
- `kaswari_run_crop_simulation`
- `kaswari_compliance_check`
- `kaswari_search_listings`

`kaswari_get_pipeline` forwards `stage` and `agent_id`.

`kaswari_agronomist_desk` calls `POST /api/v10/kaswari/public/ag-mcp` `tools/call` `kaswari_agronomist_desk`. That handler fetches the listing, climate, layers, grow zone, farm-twin catalog, and crop-twin bodies, then returns `note`. Print `note` verbatim. The live host `https://mcp.kaswari.ag/ag` stays the KAD-P21 deploy fact.

Public listing search sends `q` as the substring on title, slug, kind, region, description, and public facets. `fts_q` is a separate FTS phrase. Both are forwarded when set.

Stdio also forwards the existing developer and public protocol routes named in `agentexchange-listing.json`, including `kaswari_developer_listing_irr`, `kaswari_climate_directory_discover`, and `kaswari_climate_directory_sample`. Developer listing IRR is the stored slice. It does not replay holding years.

## Managed sequences

`prompts/list`, `resources/list`, and `tasks/list` name the sequences on `GET /api/v10/kaswari/public/workflow-catalog`. A task status is `awaiting_approval`. `tasks/list` is not a background job. Public steps are 0 outcome units. A keyed step uses the outcome-unit weight of its path. `POST` `Idempotency-Key` replays for 24h when Redis L2 is booted. GET steps have no replay. Each admitted request that is not a replay adds `outcome_units` on the kk daily row. An Agentforce token does not increment `kaswari_developer_api_key_usage_daily`. Property Proof public paint is US$57.85. Catalog price is A$89. Pro Diligence catalog is A$300/month. Public paint is US$195/month. The MCP quote tool does not charge the card.

Section grades `runnable_now` are A, H, L, M, N, P, and U. The other section grades are `no_file`.

`farm_screen` tools, in order: `kaswari_public_listings_search`, `kaswari_listing_payload`, `kaswari_listing_climate`, `kaswari_listing_data_center`, `kaswari_listing_comps_calc`, `kaswari_get_farm_comps`, `kaswari_run_irr_model`, `kaswari_generate_diligence_pack`, `kaswari_compliance_check`, `kaswari_get_pipeline`. The alternate entry is `kaswari_search_listings`. It is not in the cap. Stages are intake, resolve, coverage, approve, evidence, analysis, memo, handoff. Approve is before any keyed tool. A declined approval keeps the free steps. A change of listing, scope, or cap asks again. A missing path stops the sequence before a charge. The form holds listing, intended use, and decision. The form holds no secret. The artifact is the diligence pack on file. The memo stage units are 0 because the units sit on the analysis step that writes the pack. Labels on the artifact are `Resolve these issues first` or `Insufficient evidence`. The artifact forbids Go, Watch, Pass, approve, decline, and LVR. The public listing screen is Go/Watch/Pass pre-diligence. That triad stays on the listing screen. The intended user is the purchaser of Property Proof for that parcel. Lenders, sellers, counterparties, and unnamed third parties are not intended users. Spend valuation budget is not a field. The artifact does not say approve, decline, or an LVR. `kaswari_get_pipeline` is the handoff when that tool is on the sequence. A missing connector returns the export. Empty comps return `no_sold_records_in_corpus_yet`. `csiro_apsim_io_equivalent` is false. A person still cannot stop a write.

The same envelope covers `parcel_evidence`, `grow_at_a_point`, `crop_twin`, `india_land`, `thailand_capital`, `country_program_decision`, `faostat_binding`, `au_research`, `island_crossings`, and `household_own_use`. `household_own_use` leaves soil, climate series, and yield unmeasured. Grow Report is 5000 AUD cents. That SKU does not meter the sequence. `jp_succession_screen` is 88000 JPY, `fr_agrivoltaic_continuity_screen` is 88000 EUR cents, `fund_api_annual` is 6000000 AUD cents, and `rakdin_orchard_monthly` is 99000 satang. The buyer price board readiness for those four keys is withhold. Checkout stays closed. `enterprise_meeting` is a public file on the same catalog. The Thailand sheet is not a loan and not an appraisal. India land `title_guarantee` stays false. `island_crossings` is `kaswari_mv_mobility`. MV is Martha's Vineyard. An unfetched Vineyard status page yields zero crossings and does not invent an on-time boat.

A loaded listing is not a climate series and not a layer reading. `tile_urls` are display-only PNG paths. An unjoined covering list returns no PNG. Farm-twin names are catalog options, not buildings seen on the farm. `csiro_apsim_io_equivalent` false is not a CSIRO APSIM Next Generation run.

## Grow and developer tools

The `server.tool` list also includes the developer extras in `agentexchange-listing.json` and the grow tools `kaswari_grow_zone`, `kaswari_grow_crops`, `kaswari_grow_crops_ranked`, `kaswari_what_can_i_grow`, `kaswari_grow_climate`, `kaswari_grow_khz`, `kaswari_grow_catalogue_stats`, `kaswari_grow_physiology`, `kaswari_grow_planting_calendar`, `kaswari_grow_property_crops`, `kaswari_grow_rice_simulate`, `kaswari_homeview_protocol`, `kaswari_homeview_room`, `kaswari_garden_protocol`, `kaswari_garden_property_tour`, `kaswari_garden_public`, `kaswari_garden_audit`, `kaswari_garden_editions`, `kaswari_garden_edition`, `kaswari_garden_grade_run`, `kaswari_garden_visual_stack`, `kaswari_mv_mobility`, `kaswari_enterprise_desk`, `kaswari_enterprise_meeting`, `kaswari_enterprise_meeting_page`, `kaswari_enterprise_meeting_room`, `kaswari_enterprise_india_agroforestry`, `kaswari_sg_capital_desk`, and `kaswari_sg_capital_turn`. A Vineyard HomeView turn attaches the mandala, crop triangle, crop radial, mark, and harmonic tide. Those drawings are catalogue scores, not a measured yield and not a gauge. `kaswari_render` is the inline SVG site plate or polygon. `map_engine` is `mapscale`. `style_url` `/styles/v1/kaswari` is `GET /styles/v1/{style_id}` and the document name is `mapscale-kaswari`. Vector tiles are `/tiles/v1/world/{z}/{x}/{y}.mvt`. Static PNG is `/v1/static/{lon},{lat},{zoom}/680x260.png` and the compositor is `mapscale_compose_png`. This response did not call that route. `raster_engine` is `titiler`. STAC tiles are `/api/v10/tiles/{layer}/{z}/{x}/{y}.png` and that route does not serve elevation. Elevation is Copernicus GLO-30, cog `s3://circadian-layers/glo30/dem.tif`, at `/api/v10/listing-intelligence/map/layer/elevation/tile/{z}/{x}/{y}`, which proxies the TiTiler COG tile when a client GETs it. `live_mapbox_gl` is false. `titiler_reached` is false. This response did not run Mapbox GL and did not call the TiTiler sidecar. On the async path the server GETs `osm_static_url` (`staticmap.openstreetmap.de`), decodes the image, and sets `server_fetched_raster` true only when `osm_raster.decoded` is true and `content_sha256`, `width`, and `height` are present. A failed GET leaves the flag false and keeps the SVG. The sync stamp leaves the flag false. `mean_luminance` is an image statistic, not a soil or yield reading. Attribution is © OpenStreetMap contributors (ODbL 1.0). `kaswari_chart.echarts_option` is a client document, not an Apache ECharts PNG. `point_count` is every finite source point. `dropped_points` are source rows that had no finite number, and those values are not invented. `kaswari_mv_mobility` with an unfetched status page has zero crossings and does not say a boat is on time. The ranked `crops` array is the answer. Print every row. Do not summarize it. "I live at {address}" is a Google Maps pin, then that same catalogue. A missed address invents no pin. The drawings are the address frame, the locator, the zone bar, and the tier counts. `truncated` is false. `yield_tier` is a catalogue score, not a measured yield and not CSIRO APSIM. 146 is the registry floor, not the number of crops that fit the pin. Rice simulation engine is `apsim_oryza_dssat_ensemble_v1`. `subprocess_apsim` is false. `csiro_apsim_io_equivalent` is false. Crop-twin copy follows that envelope.
