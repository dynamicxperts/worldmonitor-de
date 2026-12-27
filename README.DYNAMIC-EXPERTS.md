# worldmonitor-de

Dynamic Experts Inc public fork of [WorldMonitor](https://github.com/koala73/worldmonitor).

## License

**AGPL-3.0** (preserved from upstream). All modifications added in this fork are
also licensed AGPL-3.0. See `LICENSE` (inherited from upstream) and `NOTICE`
(modifications list) at the repo root.

## What this fork adds

A single variant + five panels that render Dynamic Experts platform data on the
WorldMonitor 3D globe surface:

| Path | Purpose |
|------|---------|
| `variants/dynamicexperts.com.config.ts` | Variant binding `dynamicexperts.com`, `sudoself.com`, `*.sudoself.com`, `globe.dynamicexperts.com`, `globe.sudoself.com` to the panel set below |
| `panels/dynamic-experts/jet-attribution-panel.tsx` | Beneficial-owner overlay for ADS-B aircraft contacts (calls `/v1/jet/owner-by-icao24/{hex}`) |
| `panels/dynamic-experts/mission-control-panel.tsx` | Compact Platform Status board (calls `/v1/mc/health` + `/v1/mc/intel`) |
| `panels/dynamic-experts/ultracrusty-panel.tsx` | Competitive Intelligence stories + competitor radar (calls `/v1/uc/top-stories` + `/v1/uc/competitors`) |
| `panels/dynamic-experts/war-room-panel.tsx` | Target Board with HQ-pinned competitor markers (calls `/v1/wr/targets` + `/v1/wr/suspects`) |
| `panels/dynamic-experts/magic-rock-highlights-panel.tsx` | Featured-highlights carousel (calls `/v1/mr/highlights`) |
| `lib/dynamic-experts-client.ts` | Typed fetch wrapper + response shapes for the routes above |
| `api/dynamic-experts.ts` | Server route that the wrapper calls. Holds the API token and checks who is asking |
| `shared/public-env-guard.js` | Stops a build that would publish a secret |

The five panels are in the source but not in the live build.

## How data reaches the page

The browser holds no API token. It calls our own server routes, and those call
the outbound API at **`https://wm-out.api.sudoself.com`** with a token that stays
on the server.

| Data | Server route | Server settings |
|------|--------------|-----------------|
| Ships | `/api/maritime/v1/get-vessel-snapshot` | `AIS_RELAY_URL`, `AIS_RELAY_TOKEN` |
| Military flights | `/api/military/v1/list-military-flights` | `MIL_RELAY_URL`, `MIL_RELAY_TOKEN` |
| The five panels | `/api/dynamic-experts` | `DYNAMIC_EXPERTS_API_TOKEN`, `WORLDMONITOR_VALID_KEYS` |

`/api/dynamic-experts` is off until both of its settings are present. It then
answers only a caller who sends one of the operator keys. `BYPASS_AUTH` does not
open it.

**Never put a token in a setting whose name starts with `VITE_`.** Vite copies
those settings into the page for every visitor. The build stops if such a name,
or its value, looks like a secret. The rule is in `shared/public-env-guard.js`
and its tests are in `tests/public-env-guard.test.mjs`.

## Deployed at

- `https://globe.dynamicexperts.com`
- `https://globe.sudoself.com`
- Embedded inside `sudoself.com` Magic Rock surface as an iframe.

## No secrets in source

The files this fork adds hold no tokens, no customer data and no proprietary
business logic. Tokens live in the server settings of the deployment.

## Upstream sync

Stay in lockstep with `koala73/worldmonitor` via standard fork-sync. Our additions
live mostly under `variants/`, `panels/dynamic-experts/`,
`lib/dynamic-experts-client.ts`, `api/dynamic-experts.ts` and
`shared/public-env-guard.js`. A few upstream files also carry small changes, so
expect the odd conflict. Keep the two guard calls in `vite.config.ts` when you
resolve one.
