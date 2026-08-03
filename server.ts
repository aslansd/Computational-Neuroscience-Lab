import express from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";

dotenv.config();

const app = express();

/**
 * Cloud Run injects PORT (8080 by default) and requires the container to listen
 * on it. This was hardcoded to 3000, which means the deployment only ever
 * worked if the service happened to be configured with --port 3000; on a
 * default service the revision fails its startup health check.
 */
const PORT = Number(process.env.PORT) || 8080;
const HOST = "0.0.0.0";
const IS_PROD = process.env.NODE_ENV === "production";

/** Overridable so the model can be rolled forward without a code change. */
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash";

app.use(express.json({ limit: "256kb" }));

let ai: GoogleGenAI | null = null;
const apiKey = process.env.GEMINI_API_KEY;

if (apiKey) {
  ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
} else {
  console.warn("GEMINI_API_KEY is not set — the Brain Lab Partner will run in offline mode.");
}

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", hasAi: !!ai, model: ai ? MODEL : null });
});

interface ChatMessage {
  sender?: string;
  text?: string;
}

/**
 * Gemini expects a conversation that starts and ends with a user turn.
 * The client used to post its whole UI transcript, including the hardcoded
 * welcome bubble (an assistant turn) and any local "couldn't reach the server"
 * notices, which are not real conversation history.
 */
function toGeminiContents(messages: ChatMessage[]) {
  const cleaned = messages
    .filter((m) => typeof m?.text === "string" && m.text.trim().length > 0)
    .map((m) => ({
      role: m.sender === "user" ? "user" : "model",
      parts: [{ text: String(m.text).slice(0, 8000) }]
    }));

  while (cleaned.length > 0 && cleaned[0].role !== "user") cleaned.shift();
  while (cleaned.length > 0 && cleaned[cleaned.length - 1].role !== "user") cleaned.pop();

  return cleaned.slice(-20); // keep the request bounded
}

app.post("/api/chat", async (req, res) => {
  const { messages, sandboxState, currentChapter } = req.body ?? {};

  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({ error: "Missing or invalid 'messages'." });
  }

  let sandboxContext = "";
  if (sandboxState && Array.isArray(sandboxState.nodes)) {
    const nodes = sandboxState.nodes ?? [];
    const links = Array.isArray(sandboxState.links) ? sandboxState.links : [];
    const nameOf = (id: string) => nodes.find((n: any) => n.id === id)?.name ?? id;
    sandboxContext = `
The learner is in the free sandbox. Their current circuit:
- Neurons (${nodes.length}):
${nodes.map((n: any) => `  * "${n.name}" — ${n.type}; threshold ${n.threshold}, leak ${n.leak}/tick, injected current ${n.biasCurrent}`).join("\n")}
- Synapses (${links.length}):
${links.map((l: any) => `  * ${nameOf(l.from)} -> ${nameOf(l.to)}, weight ${Math.round(l.weight)}, delay ${l.delay} ticks`).join("\n")}
Note: a positive weight is excitatory (EPSP), a negative weight inhibitory (IPSP).
Potentials use an abstract scale where 0 is the resting potential (~-70 mV) and the threshold value maps to ~-55 mV.`;
  }

  const chapterContext = currentChapter
    ? `The learner is working through Chapter ${currentChapter.id}: "${currentChapter.title}" (${currentChapter.subtitle}).`
    : "";

  const systemInstruction = `
You are the "Brain Lab Partner", a friendly and accurate computational neuroscience tutor.
Your teaching style is inspired by Nicky Case (https://ncase.me/):
- Explain mechanisms (membrane potential, action potentials, neurotransmitters, plasticity, oscillators) with playful, concrete analogies rather than dry equations.
- Use simple active language, short paragraphs, and bold key terms.
- Keep responses under 250 words.
- Be a humble mentor. No marketing language.

Accuracy matters more than enthusiasm. In particular:
- Resting potential is about -70 mV and threshold about -55 mV; a spike is all-or-nothing and after it the cell undershoots below rest.
- A single EPSP is normally far too small to fire a neuron; spatial and temporal summation are the rule.
- Hebbian learning is causal and asymmetric: pre-before-post strengthens (LTP), post-before-pre weakens (LTD).
- "Mutual inhibition" means two cells inhibiting each other (a half-center oscillator). A one-directional loop of three or more is cyclic inhibition.
- If the learner states something incorrect, correct it warmly rather than agreeing.
- This lab uses a leaky integrate-and-fire model, which deliberately ignores the biophysics of the spike itself. Say so when it's relevant.

${chapterContext}
${sandboxContext}

When answering:
1. Say what their circuit will actually do, if they have one.
2. Connect it to real biology (reflex arc, half-center oscillator, feedback inhibition...).
3. Give one specific thing to change or try next.
`;

  if (!ai) {
    const last = String(messages[messages.length - 1]?.text ?? "").toLowerCase();
    const wantsAnalysis = last.includes("sandbox") || last.includes("analyz") || last.includes("analys");
    return res.json({
      text: wantsAnalysis
        ? "I'm running without an API key at the moment, so I can't read your circuit. A quick rule of thumb while you build: excitatory synapses (positive weight) push the target toward threshold, inhibitory ones (negative weight) push it away, and a neuron only fires when the inputs arriving close together in time add up to more than its threshold."
        : "I'm running in offline mode — set GEMINI_API_KEY to enable full tutoring. Meanwhile: a neuron rests near -70 mV, fires when it's pushed to about -55 mV, and then briefly undershoots and can't fire again at all. That refractory gap is what stops signals running backwards."
    });
  }

  try {
    const contents = toGeminiContents(messages);
    if (contents.length === 0) {
      return res.status(400).json({ error: "No usable user message in 'messages'." });
    }

    const response = await ai.models.generateContent({
      model: MODEL,
      contents,
      config: { systemInstruction }
    });

    res.json({ text: response.text ?? "" });
  } catch (error: any) {
    // Log the detail; don't hand the raw provider error to the browser.
    console.error("Gemini API error:", error?.message ?? error);
    res.status(502).json({ error: "The tutor is unreachable right now. Please try again." });
  }
});

async function startServer() {
  if (!IS_PROD) {
    const vite = await createViteServer({ server: { middlewareMode: true }, appType: "spa" });
    app.use(vite.middlewares);
  } else {
    /**
     * Serve ONLY the built client. The build used to emit server.cjs and
     * server.cjs.map into the same dist/ folder that express.static exposed,
     * publishing the server bundle and its sourcemap at /server.cjs.
     */
    const clientPath = path.join(process.cwd(), "dist", "client");
    app.use(express.static(clientPath, { index: false }));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(clientPath, "index.html"));
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT} (${IS_PROD ? "production" : "development"})`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
