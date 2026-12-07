# Dhan API Key Authentication Helper

This repository is separate from the BSE 200 Breakout Scanner. The BSE 200 scanner repository is not modified.

## Important token-validity clarification

Dhan's API Key and API Secret are credentials for its consent-based login flow. They do **not** directly authorize market-data or trading API calls. The flow is:

1. The Worker requests a Dhan consent session.
2. The user is redirected to Dhan to sign in and complete the required authentication.
3. Dhan redirects to this Worker's `/callback` endpoint with a one-time token ID.
4. The Worker exchanges that token ID for an access token.

Dhan's API Key and API Secret are currently valid for 12 months, but the resulting access token remains time-limited (currently 24 hours). This project therefore streamlines the consent/token exchange; it does not create a permanent token or bypass Dhan's login/2FA requirements.

## Cloudflare Worker deployment

The Worker is configured by `wrangler.toml` and uses `src/index.js`.

- Build command: leave blank
- Deploy command: `npx wrangler deploy`

After deployment, set these values in Cloudflare Worker Settings > Variables and Secrets:

- `DHAN_CLIENT_ID` (variable)
- `DHAN_API_KEY` (secret)
- `DHAN_API_SECRET` (secret)

Never commit credentials to this repository or paste them into chat.

## Dhan API Key setup

When creating the API Key in Dhan, set the Redirect URL to the deployed Worker URL followed by `/callback`. For example:

`https://YOUR-WORKER-NAME.YOUR-SUBDOMAIN.workers.dev/callback`

The redirect URL configured in Dhan must exactly match the deployed callback URL.

## Routes

- `GET /` — connection page
- `GET /health` — basic Worker health check
- `POST /connect` — start Dhan consent flow
- `GET /callback` — exchange Dhan's one-time token ID for an access token

The access token is displayed only in the callback response and is not intentionally stored by this Worker.
