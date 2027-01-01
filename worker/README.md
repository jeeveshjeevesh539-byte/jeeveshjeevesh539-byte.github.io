# PostNova AI Worker

This Worker is the private server-side bridge between the GitHub Pages site and the Gemini API. Never put the Gemini API key in HTML, browser JavaScript, or the GitHub repository.

## Deploy the Worker

1. Have a parent/guardian help manage the Google AI Studio and Cloudflare accounts and review any usage or billing settings.
2. In Cloudflare, open **Workers & Pages** and create a new Worker.
3. Paste the complete contents of `worker/index.js` into the Worker editor and deploy it.
4. Open the Worker settings and add a **secret** named `GEMINI_API_KEY`. Paste the Gemini API key directly into Cloudflare's secret field. Do not send it in chat, commit it to GitHub, or put it in the website.
5. Copy the Worker URL. It will look like `https://your-worker-name.your-account.workers.dev`.
6. In `studio.html`, replace the `AI_ENDPOINT` placeholder with that exact Worker URL, then commit the change to GitHub.
7. Open the deployed PostNova Studio page and test one generation.

## Security and launch checklist

- The Worker only accepts browser requests from the PostNova GitHub Pages origin.
- The Gemini key is read only from the server-side `GEMINI_API_KEY` secret.
- The Worker validates tool names and input lengths and limits response sizes.
- For a public launch, configure a Cloudflare Rate Limiting binding named `AI_LIMITER` on the Worker. The code checks this binding when present. Set a conservative per-IP limit and monitor usage.
- Keep an eye on provider usage limits. Do not enable paid billing or add a payment method without a parent/guardian reviewing it.
- CORS is not an authentication system. Before opening the service to broader traffic, add stronger abuse controls (rate limits, quotas, and monitoring).
- GitHub Pages hosts the frontend only; the Worker must be deployed separately for live AI generation to work.


## Public social performance tracker

The Worker also serves `GET /performance?platform=...&username=...`. The public tracker currently retrieves real public metrics for YouTube and X when the relevant server-side secrets are configured.

### Required / optional secrets

- `YOUTUBE_API_KEY`: enables public YouTube channel statistics and the most-viewed videos among the latest 10 uploads. A Google API key can be used for public YouTube Data API requests.
- `X_BEARER_TOKEN`: optional. Enables public X profile metrics and recent public-post counts. X API access is pay-per-use, so do not enable this unless a parent/guardian has reviewed the current pricing and usage. Leave it unset otherwise.

Add secrets in the Cloudflare Worker settings. Never put API keys or bearer tokens in HTML, browser JavaScript, or GitHub.

### Platforms without general public lookup

The page includes all six requested platform choices. The Worker deliberately returns an explanatory restriction instead of fake numbers for Instagram, Facebook, TikTok, and LinkedIn. Their official APIs limit arbitrary public-account lookups or require approved permissions, eligible research access, or authenticated member/organization access. Do not scrape pages or try to bypass those limits.

- Instagram: eligible professional-account Business Discovery only, with the required authorized account and Meta permissions.
- Facebook: public Page access can require Meta's Page Public Content Access feature and approval.
- TikTok: Research API access is restricted to approved eligible research projects; the standard Display API is for users who authorize the app.
- LinkedIn: member profile and analytics APIs are permission-restricted and are not a general anonymous public username lookup.

The tracker reports current API-returned totals only. It does not invent engagement rates or historical weekly/monthly growth. Historical growth would require storing genuine dated snapshots over time.

### Deploy the tracker changes

GitHub Pages publishes the new `performance.html` page from the repository. The Worker runs separately: after updating `worker/index.js`, deploy the complete Worker code in Cloudflare before testing the live lookup endpoint.

## API contract

Send a JSON POST body with:
`kind`, `language`, `audience`, `tone`, `topic`, and optional `cta`.

Supported `kind` values: `caption`, `hashtags`, `ideas`, `bio`, `hooks`.

Success response: `{ "items": ["...", "..."] }`.
