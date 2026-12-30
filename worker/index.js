const ALLOWED_ORIGIN = "https://jeeveshjeevesh539-byte.github.io";
const MODEL = "gemini-3.8-flash";
const TYPES = new Set(["caption", "hashtags", "ideas", "bio", "hooks"]);

function json(data, status = 200, origin = ALLOWED_ORIGIN) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
      "Cache-Control": "no-store"
    }
  });
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    // Allow direct browser visits to verify that the Worker is deployed.
    if (request.method === "GET") {
      return new Response(JSON.stringify({ service: "PostNova AI", status: "online", message: "Worker is running. Use the PostNova Studio to generate content." }), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
    if (origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed." }, 403, ALLOWED_ORIGIN);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
          "Access-Control-Allow-Methods": "POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type",
          "Access-Control-Max-Age": "86400",
          "Vary": "Origin"
        }
      });
    }
    if (request.method !== "POST") return json({ error: "Use POST for content generation." }, 405);
    if (!env.GEMINI_API_KEY) return json({ error: "The AI service is not configured yet. The site owner must add the Gemini API key as a server secret." }, 503);

    try {
      const raw = await request.text();
      if (raw.length > 5000) return json({ error: "Request is too large. Please shorten your topic." }, 413);
      const input = JSON.parse(raw);
      const kind = String(input.kind || "");
      const language = String(input.language || "English").slice(0, 40);
      const audience = String(input.audience || "General audience").slice(0, 80);
      const tone = String(input.tone || "Friendly").slice(0, 40);
      const topic = String(input.topic || "").trim().slice(0, 300);
      const cta = String(input.cta || "").trim().slice(0, 180);
      if (!TYPES.has(kind)) return json({ error: "Choose a valid content tool." }, 400);
      if (topic.length < 2) return json({ error: "Please enter a topic or product with at least 2 characters." }, 400);

      // Optional Cloudflare Rate Limiting binding. Configure AI_LIMITER in wrangler.toml before launch.
      if (env.AI_LIMITER) {
        const ip = request.headers.get("CF-Connecting-IP") || "unknown";
        const decision = await env.AI_LIMITER.limit({ key: ip });
        if (!decision.success) return json({ error: "Too many requests. Please wait a minute and try again." }, 429);
      }

      const labels = {
        caption: "3 distinct social media captions",
        hashtags: "a focused set of 12 to 18 relevant hashtags",
        ideas: "5 specific, practical social media post ideas",
        bio: "3 concise profile bio options",
        hooks: "5 engaging opening hooks for posts or short videos"
      };
      const prompt = [
        "You are PostNova, a helpful social media content assistant for a broad Indian audience.",
        "Create " + labels[kind] + ".",
        "Write entirely in this language: " + language + ". Use natural, culturally respectful wording and do not mix languages unless the language naturally uses common borrowed words.",
        "Audience/category: " + audience + ". Tone: " + tone + ".",
        "Topic/product: " + topic + ".",
        "Optional call to action: " + (cta || "Choose an appropriate CTA only if it fits.") + ".",
        "Make the content original, useful, platform-friendly and ready to edit. Do not invent factual claims, prices, awards, guarantees, contact details or statistics. Avoid misleading engagement bait.",
        "For hashtags, return hashtags only, separated by spaces. For other tools, return complete usable options.",
        "Return valid JSON only in this exact shape: { \"items\": [\"option 1\", \"option 2\"] }. No markdown fences."
      ].join("\n");

      const upstream = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + MODEL + ":generateContent", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": env.GEMINI_API_KEY
        },
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.85,
            responseMimeType: "application/json",
            responseSchema: {
              type: "OBJECT",
              properties: { items: { type: "ARRAY", items: { type: "STRING" } } },
              required: ["items"]
            }
          }
        })
      });

      if (!upstream.ok) {
        const details = await upstream.text();
        console.error("Gemini API error", upstream.status, details.slice(0, 1000));
        return json({ error: upstream.status === 429 ? "The AI service is busy. Please try again shortly." : "The AI provider could not complete this request. Please try again later." }, 502);
      }
      const result = await upstream.json();
      const text = result.candidates?.[0]?.content?.parts?.map(part => part.text || "").join("");
      if (!text) return json({ error: "The AI returned an empty response. Please try again." }, 502);
      let parsed;
      try { parsed = JSON.parse(text); } catch { return json({ error: "The AI response could not be read. Please try again." }, 502); }
      const items = Array.isArray(parsed.items) ? parsed.items.map(x => String(x).trim()).filter(Boolean).slice(0, 8) : [];
      if (!items.length) return json({ error: "No content was generated. Please try another topic." }, 502);
      return json({ items });
    } catch (error) {
      console.error("PostNova worker error", error);
      return json({ error: "Something went wrong. Please try again." }, 500);
    }
  }
};
