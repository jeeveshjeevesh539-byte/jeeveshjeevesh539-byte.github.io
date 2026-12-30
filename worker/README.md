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

## API contract

Send a JSON POST body with:
`kind`, `language`, `audience`, `tone`, `topic`, and optional `cta`.

Supported `kind` values: `caption`, `hashtags`, `ideas`, `bio`, `hooks`.

Success response: `{ "items": ["...", "..."] }`.
