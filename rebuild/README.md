# Moonshot Full Self-Host Rebuild

Use `README-WORKERS.md` for the deployment steps.

Important paths:

- `/vote/<contract_id>` renders local vote HTML.
- `/<customer>/<app>/<chain>/vote/<contract_id>` renders the same local vote HTML.
- `/api/og?ca=<contract_id>` renders the Twitter/X PNG card locally.
- `/frame.html` serves the provided frame file from `public/frame.html`.
- `data/tokens.json` is the local token manifest.
