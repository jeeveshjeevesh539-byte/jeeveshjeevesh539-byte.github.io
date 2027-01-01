const ALLOWED_ORIGIN = "https://jeeveshjeevesh539-byte.github.io";
const MODEL = "@cf/google/gemma-4-26b-a4b-it";
const TYPES = new Set(["caption", "hashtags", "ideas", "bio", "hooks", "reel", "carousel", "youtube", "repurpose", "cta", "calendar", "brand", "design"]);

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
      "Vary": "Origin",
      "Cache-Control": "no-store"
    }
  });
}


async function trackPublicAccount(request, env) {
  const url = new URL(request.url);
  const platform = String(url.searchParams.get("platform") || "").toLowerCase();
  const rawUsername = String(url.searchParams.get("username") || "").trim().slice(0, 100);
  // Keep the leading @ for YouTube handles; the Data API forHandle parameter requires it.
  const username = platform === "youtube" ? rawUsername : rawUsername.replace(/^@/, "");
  if (!username || (platform !== "youtube" && !/^[a-z0-9._-]{1,100}$/i.test(username))) {
    return json({ error: platform === "youtube" ? "Enter a channel name, handle or channel ID." : "Enter a valid public username or handle." }, 400);
  }
  if (env.AI_LIMITER) {
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const decision = await env.AI_LIMITER.limit({ key: "tracker:" + ip });
    if (!decision.success) return json({ error: "Too many tracker searches. Please wait a minute and try again." }, 429);
  }

  if (platform === "youtube") {
    if (!env.YOUTUBE_API_KEY) return json({ platform, username, status: "setup_required", error: "YouTube public lookup is supported, but the Worker needs a YOUTUBE_API_KEY secret first." }, 503);
    const params = new URLSearchParams({
      part: "snippet,statistics,contentDetails",
      key: env.YOUTUBE_API_KEY
    });
    let data = {};
    if (/^UC[a-zA-Z0-9_-]{20,}$/.test(username)) {
      params.set("id", username);
      const response = await fetch("https://www.googleapis.com/youtube/v3/channels?" + params.toString());
      data = await response.json().catch(() => ({}));
      if (!response.ok) return json({ platform, username, status: "upstream_error", error: data.error?.message || "YouTube could not complete this lookup." }, 502);
    } else if (/^@[a-zA-Z0-9._-]+$/.test(username)) {
      params.set("forHandle", username);
      const response = await fetch("https://www.googleapis.com/youtube/v3/channels?" + params.toString());
      data = await response.json().catch(() => ({}));
      if (!response.ok) return json({ platform, username, status: "upstream_error", error: data.error?.message || "YouTube could not complete this lookup." }, 502);
    } else {
      // Search by display name, then fetch the selected channel's full public statistics.
      const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
      searchUrl.search = new URLSearchParams({ part: "snippet", type: "channel", q: username, maxResults: "10", key: env.YOUTUBE_API_KEY }).toString();
      const searchResponse = await fetch(searchUrl);
      const searchData = await searchResponse.json().catch(() => ({}));
      if (!searchResponse.ok) return json({ platform, username, status: "upstream_error", error: searchData.error?.message || "YouTube channel-name search failed." }, 502);
      const matches = (searchData.items || []).filter(item => item.id?.channelId);
      if (!matches.length) return json({ platform, username, status: "not_found", error: "No YouTube channel matched that name. Try its exact channel name or @handle." }, 404);
      const exact = matches.find(item => String(item.snippet?.title || "").trim().toLowerCase() === username.toLowerCase());
      const selected = exact || matches[0];
      params.set("id", selected.id.channelId);
      const channelResponse = await fetch("https://www.googleapis.com/youtube/v3/channels?" + params.toString());
      data = await channelResponse.json().catch(() => ({}));
      if (!channelResponse.ok) return json({ platform, username, status: "upstream_error", error: data.error?.message || "YouTube channel details could not be loaded." }, 502);
    }
    const channel = data.items?.[0];
    if (!channel) return json({ platform, username, status: "not_found", error: "No public YouTube channel was found. Try its exact channel name or @handle." }, 404);
    const stats = channel.statistics || {};
    let topPosts = [];
    const uploadsId = channel.contentDetails?.relatedPlaylists?.uploads;
    if (uploadsId) {
      const listUrl = new URL("https://www.googleapis.com/youtube/v3/playlistItems");
      listUrl.search = new URLSearchParams({ part: "contentDetails", playlistId: uploadsId, maxResults: "10", key: env.YOUTUBE_API_KEY }).toString();
      const listResponse = await fetch(listUrl);
      const listData = await listResponse.json().catch(() => ({}));
      const videoIds = (listData.items || []).map(item => item.contentDetails?.videoId).filter(Boolean);
      if (videoIds.length) {
        const videoUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
        videoUrl.search = new URLSearchParams({ part: "snippet,statistics", id: videoIds.join(","), key: env.YOUTUBE_API_KEY }).toString();
        const videoResponse = await fetch(videoUrl);
        const videoData = await videoResponse.json().catch(() => ({}));
        topPosts = (videoData.items || []).map(video => ({
          title: video.snippet?.title || "Untitled video",
          url: "https://www.youtube.com/watch?v=" + video.id,
          views: Number(video.statistics?.viewCount || 0),
          likes: Number(video.statistics?.likeCount || 0),
          comments: Number(video.statistics?.commentCount || 0),
          publishedAt: video.snippet?.publishedAt || ""
        })).sort((a, b) => b.views - a.views).slice(0, 5);
      }
    }
    return json({
      platform, status: "success", fetchedAt: new Date().toISOString(),
      profile: { name: channel.snippet?.title || username, username: channel.snippet?.customUrl || username, url: "https://www.youtube.com/channel/" + channel.id, image: channel.snippet?.thumbnails?.medium?.url || "" },
      metrics: [
        { label: "Subscribers", value: stats.hiddenSubscriberCount ? null : (stats.subscriberCount ?? null), note: stats.hiddenSubscriberCount ? "Hidden by channel owner" : "Public channel count" },
        { label: "Channel views", value: stats.viewCount ?? null, note: "Lifetime public total" },
        { label: "Videos", value: stats.videoCount ?? null, note: "Public upload count" }
      ],
      topPosts,
      source: "YouTube Data API v3",
      note: "Channel totals and the five most-viewed videos among the latest 10 uploads are public data, not private YouTube Studio analytics."
    });
  }

  if (platform === "x") {
    if (!env.X_BEARER_TOKEN) return json({ platform, username, status: "setup_required", error: "X public lookup needs an X API bearer token configured as the X_BEARER_TOKEN Worker secret. API access and usage may have charges." }, 503);
    const headers = { Authorization: "Bearer " + env.X_BEARER_TOKEN };
    const userUrl = "https://api.x.com/2/users/by/username/" + encodeURIComponent(username) + "?user.fields=public_metrics,description,profile_image_url,created_at";
    const userResponse = await fetch(userUrl, { headers });
    const userData = await userResponse.json().catch(() => ({}));
    if (!userResponse.ok || !userData.data) return json({ platform, username, status: "upstream_error", error: userData.detail || userData.title || "X could not complete this lookup. Check API access and username." }, userResponse.status === 404 ? 404 : 502);
    const user = userData.data;
    const postsResponse = await fetch("https://api.x.com/2/users/" + user.id + "/tweets?max_results=10&tweet.fields=public_metrics,created_at", { headers });
    const postsData = await postsResponse.json().catch(() => ({}));
    const posts = Array.isArray(postsData.data) ? postsData.data : [];
    const totals = posts.reduce((sum, post) => {
      const m = post.public_metrics || {};
      sum.likes += Number(m.like_count || 0);
      sum.replies += Number(m.reply_count || 0);
      sum.reposts += Number(m.retweet_count || 0);
      sum.quotes += Number(m.quote_count || 0);
      return sum;
    }, { likes: 0, replies: 0, reposts: 0, quotes: 0 });
    const pm = user.public_metrics || {};
    const topPosts = posts.map(post => {
      const m = post.public_metrics || {};
      return { title: post.text || "Public post", url: "https://x.com/" + user.username + "/status/" + post.id, likes: Number(m.like_count || 0), replies: Number(m.reply_count || 0), reposts: Number(m.retweet_count || 0), publishedAt: post.created_at || "" };
    }).sort((a, b) => (b.likes + b.replies + b.reposts) - (a.likes + a.replies + a.reposts)).slice(0, 5);
    return json({
      platform, status: "success", fetchedAt: new Date().toISOString(),
      profile: { name: user.name, username: user.username, url: "https://x.com/" + user.username, image: user.profile_image_url || "", description: user.description || "" },
      metrics: [
        { label: "Followers", value: pm.followers_count ?? null, note: "Public profile count" },
        { label: "Following", value: pm.following_count ?? null, note: "Public profile count" },
        { label: "Posts", value: pm.tweet_count ?? null, note: "Public profile count" },
        { label: "Likes on latest 10 posts", value: totals.likes, note: "Sum of public likes on returned posts" },
        { label: "Replies on latest 10 posts", value: totals.replies, note: "Sum of public replies" },
        { label: "Reposts on latest 10 posts", value: totals.reposts, note: "Sum of public reposts" }
      ],
      topPosts,
      source: "X API v2",
      note: postsData.errors?.length ? "Profile data loaded; some recent-post metrics were unavailable." : "Recent-post interaction totals cover up to the 10 latest returned public posts. They are not an engagement rate."
    });
  }

  const limitations = {
    instagram: "Instagram's official API does not provide unrestricted lookup of arbitrary personal public profiles. Business Discovery is limited to eligible professional accounts and requires an authorized Instagram professional account plus approved Meta permissions.",
    facebook: "Facebook's official API restricts public Page content access. Reading Pages you do not manage requires Meta approval for Page Public Content Access and the relevant permissions.",
    tiktok: "TikTok's public Research API is restricted to approved eligible researchers and is not a general public-profile lookup API. The Display API returns data for users who authorize the app.",
    linkedin: "LinkedIn does not offer a general public API for looking up arbitrary member profiles and their analytics. Most profile and analytics access is permission- or partner-restricted."
  };
  if (limitations[platform]) {
    return json({ platform, username, status: "restricted", error: limitations[platform], source: "Official platform API access rules" }, 200);
  }
  return json({ error: "Choose Instagram, YouTube, Facebook, TikTok, X or LinkedIn." }, 400);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "GET" && new URL(request.url).pathname === "/performance") {
      if (origin !== ALLOWED_ORIGIN) return json({ error: "Origin not allowed." }, 403);
      try {
        return await trackPublicAccount(request, env);
      } catch (error) {
        console.error("PostNova tracker error", error);
        return json({ error: "The tracker service is temporarily unavailable. Please try again later." }, 502);
      }
    }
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
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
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
