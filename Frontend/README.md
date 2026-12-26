# GistPin web client

Follow the [root quick start](../README.md#how-to-run) to run the UI with its Testnet API. The standalone Next development server does not serve the /api routes. Use Node 22.19.0.

The home page at / provides an interactive illustration without requesting location. The Leaflet dashboard runs at /map. Forwarded messages are checked at /check. Legacy pin and preview links redirect to /map with their query intact. The feed uses local API records or explicitly marked samples. The map requires network access for OpenStreetMap. Location access is optional.

Run `npm run lint`, `npm test` and `npm run build` in this directory. The static export in out/ is served by the [demo server](../Backend/orbit/index.cjs). No client secrets are required.
