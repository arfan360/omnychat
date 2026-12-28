/**
 * Lightweight Live Web Search Tool (Phase 2 — No Heavy DB).
 *
 * Provider priority (all zero-dependency `fetch` with strict 8s timeout):
 *   1. Tavily API (`TAVILY_API_KEY`) — cleanest AI search results
 *   2. Serper API (`SERPER_API_KEY`) — Google SERP JSON
 *   3. Free DuckDuckGo Instant Answer API (no key required)
 *
 * Honesty rule: never fabricates URLs or search results.
 */

export interface WebSearchResultItem {
  title: string;
  url: string;
  snippet: string;
}

export interface WebSearchResponse {
  provider: "tavily" | "serper" | "duckduckgo" | "none";
  query: string;
  results: WebSearchResultItem[];
  note?: string;
}

function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

export async function runLiveWebSearch(
  rawQuery: string,
  maxResults = 5
): Promise<WebSearchResponse> {
  const query = rawQuery.trim().slice(0, 300);
  if (!query) {
    return { provider: "none", query: "", results: [], note: "Empty query" };
  }

  const limit = Math.max(1, Math.min(8, maxResults));

  // 1. Tavily (if configured)
  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  if (tavilyKey) {
    try {
      const res = await fetch("https://api.tavily.com/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          api_key: tavilyKey,
          query,
          search_depth: "basic",
          max_results: limit,
        }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          results?: Array<{ title?: string; url?: string; content?: string }>;
        };
        const results = (data.results ?? [])
          .filter((r) => r.url && isSafeHttpUrl(r.url))
          .slice(0, limit)
          .map((r) => ({
            title: (r.title || r.url || "").slice(0, 140),
            url: r.url!,
            snippet: (r.content || "").slice(0, 300),
          }));
        return { provider: "tavily", query, results };
      }
    } catch {
      // Fall through cleanly to next provider
    }
  }

  // 2. Serper (if configured)
  const serperKey = process.env.SERPER_API_KEY?.trim();
  if (serperKey) {
    try {
      const res = await fetch("https://google.serper.dev/search", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-API-KEY": serperKey,
        },
        body: JSON.stringify({ q: query, num: limit }),
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          organic?: Array<{ title?: string; link?: string; snippet?: string }>;
        };
        const results = (data.organic ?? [])
          .filter((r) => r.link && isSafeHttpUrl(r.link))
          .slice(0, limit)
          .map((r) => ({
            title: (r.title || r.link || "").slice(0, 140),
            url: r.link!,
            snippet: (r.snippet || "").slice(0, 300),
          }));
        return { provider: "serper", query, results };
      }
    } catch {
      // Fall through cleanly to free fallback
    }
  }

  // 3. Free DuckDuckGo Instant Answer API (zero key needed)
  try {
    const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const data = (await res.json()) as {
        Heading?: string;
        AbstractText?: string;
        AbstractURL?: string;
        RelatedTopics?: Array<{
          Text?: string;
          FirstURL?: string;
          Topics?: Array<{ Text?: string; FirstURL?: string }>;
        }>;
      };
      const items: WebSearchResultItem[] = [];
      if (data.AbstractText && data.AbstractURL && isSafeHttpUrl(data.AbstractURL)) {
        items.push({
          title: data.Heading || query,
          url: data.AbstractURL,
          snippet: data.AbstractText.slice(0, 300),
        });
      }
      for (const topic of data.RelatedTopics ?? []) {
        if (items.length >= limit) break;
        if (topic.FirstURL && topic.Text && isSafeHttpUrl(topic.FirstURL)) {
          items.push({
            title: topic.Text.split(" - ")[0]?.slice(0, 100) || query,
            url: topic.FirstURL,
            snippet: topic.Text.slice(0, 260),
          });
        } else if (Array.isArray(topic.Topics)) {
          for (const sub of topic.Topics) {
            if (items.length >= limit) break;
            if (sub.FirstURL && sub.Text && isSafeHttpUrl(sub.FirstURL)) {
              items.push({
                title: sub.Text.split(" - ")[0]?.slice(0, 100) || query,
                url: sub.FirstURL,
                snippet: sub.Text.slice(0, 260),
              });
            }
          }
        }
      }
      return {
        provider: "duckduckgo",
        query,
        results: items,
        note:
          items.length === 0
            ? "No instant results found. Configure TAVILY_API_KEY or SERPER_API_KEY for full web search."
            : undefined,
      };
    }
  } catch {
    // Return honest empty result
  }

  return {
    provider: "none",
    query,
    results: [],
    note: "Live web search unavailable right now (network timeout or unconfigured provider).",
  };
}
