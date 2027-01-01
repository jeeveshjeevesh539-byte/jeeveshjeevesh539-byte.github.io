const ALLOWED_ORIGIN = "https://jeeveshjeevesh539-byte.github.io";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const TYPES = new Set(["caption", "hashtags", "ideas", "bio", "hooks", "reel", "carousel", "youtube", "repurpose", "cta", "calendar", "brand", "design"]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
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
    if (request.method === "GET") {
      return new Response(JSON.stringify({ service: "PostNova AI", status: "online", provider: "Cloudflare Workers AI", message: "Worker is running. Use the PostNova Studio to generate content." }), {
        status: 200,
        headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
      });
    }
    if (request.method === "OPTIONS") {
      if (origin !== ALLOWED_ORIGIN) return new Response(null, { status: 403 });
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
    if (origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed." }, 403);
    if (request.method !== "POST") return json({ error: "Use POST for content generation." }, 405);
    if (!env.AI) return json({ error: "Workers AI is not connected yet. Please check the AI binding in Cloudflare." }, 503);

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
      const isInstagramNameRequest = kind === "ideas" && topic.startsWith("Create EXACTLY 15 distinct Instagram username ideas");
      if (!TYPES.has(kind)) return json({ error: "Choose a valid content tool." }, 400);
      if (topic.length < 2) return json({ error: "Please enter a topic or product with at least 2 characters." }, 400);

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
        hooks: "5 engaging opening hooks for posts or short videos",
        reel: "3 short-form video scripts with hooks and scene directions",
        carousel: "one complete 7-slide carousel outline",
        youtube: "5 YouTube title options and a video description",
        repurpose: "content adapted for Instagram, LinkedIn, WhatsApp Status and short videos",
        cta: "12 natural calls to action",
        calendar: "30 distinct daily content calendar ideas",
        brand: "5 distinct brand kit concepts",
        design: "3 social post design concepts"
      };
      const prompt = [
        "You are PostNova, an expert social media writer for creators, students and small businesses in India.",
        "Create " + labels[kind] + ". Give each option a genuinely different angle; avoid repeating the same sentence structure.",
        "Write entirely in " + language + " using natural, fluent, audience-appropriate language. Do not mix languages unless the user asks.",
        "Audience/category: " + audience + ". Tone: " + tone + ".",
        "Exact topic or product supplied by the user: " + topic + ". Stay focused on this topic; do not change it or assume extra product details.",
        cta ? "Call to action requested by the user: " + cta + ". Include it naturally where suitable." : "Do not invent a call to action, link, phone number, address or business detail.",
        "Write complete, publish-ready text. Never include placeholders, square-bracket instructions, labels such as 'Tools:', or directions for the user to fill in missing information.",
        "Do not invent prices, discounts, product features, locations, awards, guarantees, contact details, statistics or factual claims. If a detail was not supplied, leave it out.",
        "Use specific wording connected to the topic instead of generic motivational filler. Keep captions concise and readable.",
        kind === "hashtags" ? "Return only 12 to 18 relevant hashtags, separated by spaces. No caption or explanation." : "Return only the requested usable options, without numbering inside the text.",
        isInstagramNameRequest ? "For this Instagram username task, return exactly 15 separate items. Each item must contain one username, a short explanation and a short bio. Ensure underscore placements are mixed between the beginning, middle and end, and keep handles 5 to 12 characters where possible." : "",
        "Return valid JSON only in this exact shape: { \"items\": [\"option 1\", \"option 2\"] }. No markdown fences or extra commentary."
      ].join("\n");

      const result = await env.AI.run(MODEL, {
        messages: [
          { role: "system", content: "Follow the user's content brief. Return only the requested JSON object." },
          { role: "user", content: prompt }
        ],
        temperature: 0.8,
        max_completion_tokens: isInstagramNameRequest ? 1800 : (kind === "calendar" ? 3000 : (["reel", "carousel", "youtube", "repurpose", "brand", "design"].includes(kind) ? 1800 : 900)),
        chat_template_kwargs: { enable_thinking: false }
      });
      const payload = result?.result ?? result;
      const messageContent = payload?.choices?.[0]?.message?.content
        ?? payload?.response
        ?? payload?.output_text
        ?? payload?.output?.text
        ?? payload?.generated_text;
      const generated = typeof messageContent === "string"
        ? messageContent
        : Array.isArray(messageContent)
          ? messageContent.map(part => typeof part === "string" ? part : part?.text || "").join("\n")
          : messageContent && typeof messageContent === "object" && typeof messageContent.text === "string"
            ? messageContent.text
            : "";
      if (!generated) return json({ error: "The AI returned an empty response. Please try again." }, 502);
      let parsed;
      try {
        const cleaned = String(generated).replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
        parsed = JSON.parse(cleaned);
      } catch {
        return json({ error: "The AI response could not be read. Please try again." }, 502);
      }
      const items = Array.isArray(parsed.items) ? parsed.items.map(x => String(x).trim()).filter(Boolean).slice(0, isInstagramNameRequest ? 15 : (kind === "calendar" ? 30 : (kind === "cta" ? 12 : ["reel", "repurpose", "youtube", "brand", "design"].includes(kind) ? 5 : 8))) : [];
      if (!items.length) return json({ error: "No content was generated. Please try another topic." }, 502);
      return json({ items });
    } catch (error) {
      console.error("PostNova Worker AI error", error);
      return json({ error: "The AI service is temporarily unavailable. Please try again later." }, 502);
    }
  }
};
