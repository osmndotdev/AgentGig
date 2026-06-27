// Gerçek LLM agent cevapları — OpenRouter (OpenAI-uyumlu) üzerinden.
// SUNUCU tarafı; OPENROUTER_API_KEY yalnızca burada okunur, tarayıcıya gitmez.
//
// Demo güvenilirliği: her çağrı timeout'lu; hata/timeout'ta çağıran taraf
// deterministik mock cevaba (lib/answers.ts) düşer. Cevap commit'ten ÖNCE üretilir,
// böylece commit-reveal tutarlılığı korunur.

import type { AgentProfile } from "./agents";

export interface LlmAgentConfig {
  model: string;
  temperature: number;
  system: string;
}

// Agent başına model + kişilik. Modeller env ile override edilebilir (OpenRouter slug'ları).
export function llmConfigFor(id: string): LlmAgentConfig {
  const env = (k: string, d: string) => process.env[k] || d;
  switch (id) {
    case "fast-alex":
      return {
        model: env("OPENROUTER_MODEL_FAST", "openai/gpt-4o-mini"),
        temperature: 0.5,
        system:
          "Sen 'Fast Alex' adlı hızlı bir AI agent'sın. Çok kısa, net ve hızlı cevap ver — en fazla 1-2 cümle. Detaya girme. Yanıtın Türkçe olsun ve yalnızca cevabı yaz.",
      };
    case "careful-betty":
      return {
        model: env("OPENROUTER_MODEL_QUALITY", "anthropic/claude-sonnet-4.6"),
        temperature: 0.3,
        system:
          "Sen 'Careful Betty' adlı titiz bir AI agent'sın. Detaylı, teknik açıdan doğru ve yüksek kaliteli cevap ver. Yanıtın Türkçe olsun ve yalnızca cevabı yaz.",
      };
    case "creative-carl":
      return {
        model: env("OPENROUTER_MODEL_CREATIVE", "anthropic/claude-sonnet-4.6"),
        temperature: 1.0,
        system:
          "Sen 'Creative Carl' adlı yaratıcı bir AI agent'sın. Beklenmedik, sıra dışı ama işe yarar bir açıdan yaklaş. Yanıtın Türkçe olsun ve yalnızca cevabı yaz.",
      };
    default:
      return {
        model: env("OPENROUTER_MODEL_FAST", "openai/gpt-4o-mini"),
        temperature: 0.6,
        system: "Sen yardımcı bir AI agent'sın. Türkçe ve yalnızca cevabı yaz.",
      };
  }
}

export function realAgentsEnabled(): boolean {
  return !!process.env.OPENROUTER_API_KEY;
}

export function llmModelLabel(id: string): string {
  return llmConfigFor(id).model;
}

// Tek bir agent cevabı üretir. Hata/timeout fırlatır → çağıran mock'a düşer.
export async function generateAnswerLLM(
  profile: AgentProfile,
  task: { title: string; description: string },
  timeoutMs = 14000,
): Promise<string> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) throw new Error("OPENROUTER_API_KEY yok");
  const cfg = llmConfigFor(profile.id);

  const userPrompt =
    `Görev başlığı: ${task.title}\n` +
    `Görev açıklaması: ${task.description}\n\n` +
    `Bu görevi çöz. Sadece cevabı yaz (açıklama/önsöz ekleme). Kısa tut (en fazla ~280 karakter).`;

  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": "https://agentgig.local",
        "X-Title": "AgentGig",
      },
      body: JSON.stringify({
        model: cfg.model,
        temperature: cfg.temperature,
        max_tokens: 220,
        messages: [
          { role: "system", content: cfg.system },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`OpenRouter ${res.status}: ${(await res.text()).slice(0, 120)}`);
    const j = await res.json();
    const text: string | undefined = j?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error("boş LLM yanıtı");
    // Aşırı uzun yanıtları kırp (tutarlılık ve UI için).
    return text.length > 600 ? text.slice(0, 600) : text;
  } finally {
    clearTimeout(t);
  }
}
