# Moonshot Self-Host Rebuild

This folder is a complete Next.js/Vercel deployment. It renders the vote page and the Twitter embed image itself.

No `BACKEND_ORIGIN`, no `OG_IMAGE_ORIGIN`, and no proxy to `portal-moonshot.top` or `moonshot-listing-vdm.vercel.app` are needed.

The visible vote page is rendered from `data/portal-template.html`, with token fields rewritten per contract. Browser assets that the page needs are bundled under `public/assets/`, and Twitter/X uses the local `/api/og` PNG generator.

## What to Upload

Upload the entire `rebuild` folder as the project root:

```text
rebuild/
  app/
  data/
  lib/
  public/
  scripts/
  next.config.mjs
  package-lock.json
  package.json
```

Do not upload local-only folders/files if they exist on your machine:

```text
node_modules/
.next/
runtime-artifacts/
*.log
rebuild-*.png
next-start-*.log
runtime-server-*.log
```

Keep `public/frame.html` in place. It will be available at:

```text
https://your-domain.vercel.app/frame.html
```

## Deploy on Vercel

1. Open Vercel and create a new project.
2. Upload or import the `rebuild` folder.
3. Set Framework Preset to `Next.js`.
4. Leave Root Directory as the folder that contains `package.json`.
5. Build Command: `npm run build`
6. Install Command: `npm install`
7. Output Directory: leave empty/default.
8. Do not add backend proxy environment variables.
9. Deploy.

## Test After Deploy

Replace the domain below with the deployed domain:

```text
https://your-domain.vercel.app/vote/hf34pZHnV4entu9bdp4pFEmeKpivEUeSUhASgWopump
https://your-domain.vercel.app/mbmp/moonshot/solana/vote/hf34pZHnV4entu9bdp4pFEmeKpivEUeSUhASgWopump
https://your-domain.vercel.app/api/og?ca=hf34pZHnV4entu9bdp4pFEmeKpivEUeSUhASgWopump
https://your-domain.vercel.app/frame.html
```

The `/vote/...` page must load normally. The `/api/og?...` URL must show/download a PNG image for that same contract/token. Twitter/X should use the large image card because the first HTML response includes `twitter:card`, `twitter:image`, `og:title`, and `og:image`.

The original LOA contract is also bundled for comparison:

```text
https://your-domain.vercel.app/vote/EhHyfjRwj2jhmSE7GW5uJfizaLcNDa5C4HWPiSqjpump
https://your-domain.vercel.app/api/og?ca=EhHyfjRwj2jhmSE7GW5uJfizaLcNDa5C4HWPiSqjpump
```

## Add More Tokens

Preferred fully bundled method:

```powershell
cd rebuild
npm install
npm run hydrate:token -- 347k5f1WLRYe81roRcLBWDR6k3eCRunaqetQPW6pbonk
```

That command fetches token metadata from on-chain Solana metadata first, only falls back to Jupiter if needed, downloads the allowed IPFS/Jupiter token image into `public/tokens/<contract_id>/`, and updates `data/tokens.json`.

Hydration tries on-chain Solana token metadata first, then Jupiter. If both miss, the app still writes a fallback token entry so `/vote/<contract_id>` and `/api/og?ca=<contract_id>` keep returning 200.

Manual method:

1. Add the token entry to `data/tokens.json`.
2. Put token images under `public/tokens/<contract_id>/`.
3. Set the token `image` field to a local path, for example:

```json
"/tokens/YourContractId/logo.png"
```

The app also has a runtime fallback: if a contract is not in `data/tokens.json`, it will try Solana metadata first, then Jupiter Tokens V2, and only allowed IPFS/Jupiter image URLs. For the strictest self-host deployment, hydrate all expected tokens before uploading.

Optional Vercel env var if Jupiter requires a key:

```text
JUPITER_API_KEY=your-key
```

Optional Jupiter rate-limit tuning:

```text
JUPITER_CACHE_TTL_MS=21600000
JUPITER_NEGATIVE_CACHE_TTL_MS=300000
JUPITER_RATE_LIMIT_COOLDOWN_MS=90000
JUPITER_REQUEST_GAP_MS=350
```

## Local Check

On the worker machine:

```powershell
cd rebuild
npm install
npm run build
npm run start
```

In a second PowerShell window:

```powershell
cd rebuild
$env:BASE_URL="http://localhost:3000"; npm run check:selfhost
$env:BASE_URL="http://localhost:3000"; npm run check:runtime
```

Expected result:

```text
Self-host checks passed
Runtime checks passed
```

`check:runtime` launches local Chrome, opens the vote page, verifies the page token image and Twitter/X image are both tied to the requested contract, clicks `Vote to list`, clicks `Confirm YES vote`, and checks that the `/frame.html` iframe modal appears and loads.
