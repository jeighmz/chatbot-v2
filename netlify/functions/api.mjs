import Groq from "groq-sdk";
import { YoutubeTranscript } from "youtube-transcript";

const MEM0_API_BASE = "https://api.mem0.ai";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "Content-Type",
    },
  });
}

async function mem0Search(apiKey, query, userId) {
  const res = await fetch(`${MEM0_API_BASE}/v2/memories/search/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Token ${apiKey}`,
    },
    body: JSON.stringify({
      query,
      filters: { user_id: userId },
      top_k: 10,
    }),
  });
  if (!res.ok) {
    console.error("Mem0 search failed:", res.status);
    return [];
  }
  const data = await res.json();
  return Array.isArray(data) ? data : data.results || [];
}

async function mem0Add(apiKey, messages, userId) {
  await fetch(`${MEM0_API_BASE}/v1/memories/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      Authorization: `Token ${apiKey}`,
    },
    body: JSON.stringify({
      user_id: userId,
      messages,
    }),
  });
}

async function fetchYoutubeTranscript(videoId) {
  try {
    const items = await YoutubeTranscript.fetchTranscript(videoId);
    return items.map((t) => t.text).join(" ");
  } catch (e) {
    console.error("YouTube transcript error:", e);
    return null;
  }
}

const YOUTUBE_REGEX =
  /(?:https?:\/\/)?(?:www\.)?(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]+)/;

// Turn a Groq SDK / network error into a short, user-facing explanation.
function describeModelError(err, model) {
  const status = err?.status;
  const apiMsg = err?.error?.error?.message || err?.error?.message || err?.message || "";
  const code = err?.error?.error?.code || err?.code || "";
  if (code === "model_decommissioned" || /decommission/i.test(apiMsg))
    return `${model} has been retired by Groq. Please pick a different model.`;
  if (status === 404 || code === "model_not_found")
    return `${model} is not available on Groq right now. Please pick a different model.`;
  if (status === 401 || status === 403)
    return "Groq rejected the API key. Check GROQ_API_KEY on the server.";
  if (status === 413 || code === "context_length_exceeded" || /context length|too large/i.test(apiMsg))
    return `The request is too long for ${model}. Try a shorter message.`;
  if (status === 429)
    return `${model} is rate-limited right now. Wait a moment and try again.`;
  if (status >= 500)
    return `Groq had a server error for ${model} (HTTP ${status}). Try again shortly.`;
  if (err?.name === "APIConnectionTimeoutError" || /timed? ?out/i.test(apiMsg))
    return `${model} took too long to respond. Try again.`;
  if (err?.name === "APIConnectionError")
    return "Couldn't reach Groq. Check the network and try again.";
  return `${model} failed: ${apiMsg || "unknown error"}`;
}

function formatUsage(usage) {
  return usage
    ? {
        prompt_tokens: usage.prompt_tokens || 0,
        completion_tokens: usage.completion_tokens || 0,
        total_tokens: usage.total_tokens || 0,
      }
    : null;
}

// Runs one model and never throws: failures come back as { error } so one
// bad model doesn't take down the responses from the others.
async function runModel(groqClient, model, messages) {
  try {
    const completion = await groqClient.chat.completions.create({ messages, model });
    const text = completion?.choices?.[0]?.message?.content;
    if (!text || !text.trim()) {
      return {
        model,
        error: `${model} returned an empty response. Try again or pick another model.`,
        usage: formatUsage(completion?.usage),
      };
    }
    return { model, response: text, usage: formatUsage(completion.usage) };
  } catch (err) {
    console.error(`Groq error for ${model}:`, err?.status, err?.message);
    return { model, error: describeModelError(err, model), usage: null };
  }
}

async function handleChat(body, groqClient, mem0ApiKey) {
  const message = body.message || "";
  const selectedModels = body.models || [];
  const user_id = body.user_id || "default_user";
  const systemPrompt = body.system_prompt || "";
  const omitMemory = body.omitMemory === true;

  if (!message) return jsonResponse({ error: "Message is required" }, 400);
  if (!selectedModels.length)
    return jsonResponse({ error: "No models selected" }, 400);

  const ytMatch = message.match(YOUTUBE_REGEX);
  if (ytMatch) {
    const videoId = ytMatch[1];
    const transcript = await fetchYoutubeTranscript(videoId);
    if (!transcript)
      return jsonResponse({ error: "Failed to retrieve transcript" }, 500);

    const summarizationPrompt = `Summarize the key points of this YouTube video transcript:\n\n${transcript}`;
    const summaryMessages = [];
    if (systemPrompt) summaryMessages.push({ role: "system", content: systemPrompt });
    summaryMessages.push({ role: "user", content: summarizationPrompt });
    const results = await Promise.all(
      selectedModels.map((model) => runModel(groqClient, model, summaryMessages))
    );
    const responses = results.map((r) => ({
      ...r,
      retrieved_memory: [],
      chunks_sent: 0,
    }));
    return jsonResponse(responses);
  }

  let pastMemories = [];
  if (!omitMemory) {
    try {
      pastMemories = await mem0Search(mem0ApiKey, message, user_id);
    } catch (e) {
      console.error("Mem0 search error:", e);
    }
  }
  const history = [];
  if (systemPrompt) history.push({ role: "system", content: systemPrompt });
  const retrievedMemory = [];
  if (pastMemories && pastMemories.length) {
    for (const mem of pastMemories) {
      const score = mem.score ?? 1;
      if (score > 0.15) {
        const memoryText = mem.memory || mem.data?.memory;
        if (memoryText) {
          history.push({
            role: "system",
            content: `(Memory) ${memoryText}`,
          });
          retrievedMemory.push({
            memory: memoryText,
            score: Math.round(score * 1000) / 1000,
          });
        }
      }
    }
  }
  history.push({ role: "user", content: message });

  const results = await Promise.all(
    selectedModels.map((model) => runModel(groqClient, model, history))
  );
  const responses = results.map((r) => ({
    ...r,
    retrieved_memory: retrievedMemory,
    chunks_sent: retrievedMemory.length,
  }));

  if (!omitMemory) {
    // Only remember successful replies; a memory-store failure shouldn't
    // fail the chat request.
    for (const r of responses) {
      if (r.error) continue;
      try {
        await mem0Add(
          mem0ApiKey,
          [
            { role: "user", content: message },
            { role: "assistant", content: r.response },
          ],
          user_id
        );
      } catch (e) {
        console.error("Mem0 add error:", e);
      }
    }
  }
  return jsonResponse(responses);
}

async function handleYoutubeTranscript(body) {
  const videoId = body.videoId;
  if (!videoId)
    return jsonResponse({ error: "Invalid YouTube video ID" }, 400);
  const transcript = await fetchYoutubeTranscript(videoId);
  if (transcript) return jsonResponse({ transcript });
  return jsonResponse({ error: "Failed to retrieve transcript" }, 500);
}

export default async (req, context) => {
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Content-Type",
        "Access-Control-Max-Age": "86400",
      },
    });
  }

  const groqKey = Netlify.env.get("GROQ_API_KEY");
  const mem0Key = Netlify.env.get("MEM0_API_KEY");
  if (!groqKey || !mem0Key) {
    return jsonResponse(
      { error: "Server missing GROQ_API_KEY or MEM0_API_KEY" },
      500
    );
  }

  const groqClient = new Groq({ apiKey: groqKey });
  const pathname = new URL(req.url || req.headers.get("x-url") || "/").pathname;

  let body = {};
  if (req.method === "POST") {
    try {
      body = await req.json();
    } catch (_) {}
  }

  try {
    if (pathname === "/api/chat" && req.method === "POST") {
      return await handleChat(body, groqClient, mem0Key);
    }
    if (pathname === "/api/youtube-transcript" && req.method === "POST") {
      return await handleYoutubeTranscript(body);
    }
    return jsonResponse({ error: "Not found" }, 404);
  } catch (e) {
    console.error("API error:", e);
    return jsonResponse({ error: String(e.message || e) }, 500);
  }
};

export const config = {
  path: ["/api/chat", "/api/youtube-transcript"],
};
