import express from "express";
import path from "path";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
import { createServer as createViteServer } from "vite";

// Load environment variables
dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json());

// Initialize Gemini client safely
let ai: GoogleGenAI | null = null;
const apiKey = process.env.GEMINI_API_KEY;

if (apiKey) {
  ai = new GoogleGenAI({
    apiKey: apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });
} else {
  console.warn("GEMINI_API_KEY environment variable is not defined. AI Assistant will operate in simulation mode.");
}

// API Routes
app.get("/api/health", (req, res) => {
  res.json({ status: "ok", hasAi: !!ai });
});

// Chat endpoint for Nicky Case style Brain Lab Partner
app.post("/api/chat", async (req, res) => {
  const { messages, sandboxState, currentChapter } = req.body;

  if (!messages || !Array.isArray(messages)) {
    return res.status(400).json({ error: "Missing or invalid messages parameter." });
  }

  // Construct context string based on sandbox state
  let sandboxContext = "";
  if (sandboxState) {
    const { nodes = [], links = [] } = sandboxState;
    sandboxContext = `
The user is currently playing in the Brain Lab Sandbox.
Here is the active neural network structure they have built:
- Total Neurons: ${nodes.length}
${nodes.map((n: any) => `  * Neuron "${n.name}" (ID: ${n.id}): Type is ${n.type} (Threshold: ${n.threshold}, Leak rate: ${n.leak}, Continuous current: ${n.biasCurrent})`).join("\n")}
- Total Synapses (Connections): ${links.length}
${links.map((l: any) => `  * Synapse from "${nodes.find((n: any) => n.id === l.from)?.name || l.from}" to "${nodes.find((n: any) => n.id === l.to)?.name || l.to}" with weight ${l.weight} (delay: ${l.delay} ticks)`).join("\n")}
`;
  }

  let chapterContext = "";
  if (currentChapter) {
    chapterContext = `The user is currently studying Chapter ${currentChapter.id}: "${currentChapter.title}" (${currentChapter.subtitle}).`;
  }

  const systemInstruction = `
You are the "Brain Lab Partner", an enthusiastic, friendly, and expert computational neuroscience tutor.
Your teaching style is inspired by Nicky Case (https://ncase.me/):
- Explain complex neuronal mechanisms (membrane potential, action potentials, neurotransmitters, Hebbian plasticity, oscillators) using playful, intuitive, and highly relatable analogies rather than dry academic equations.
- Use simple, active, narrative language. Keep your tone warm, encouraging, and sparking curiosity.
- Break concepts down into bite-sized, readable paragraphs with bold key phrases for visual rhythm and high scan-readability.
- Keep responses concise, simple, and under 250 words.
- NEVER use self-praising or marketing jargon like "spectacular" or "revolutionary". Be a humble, helpful mentor.

${chapterContext}
${sandboxContext}

When analyzing the user's network or answering questions:
1. Explain what happens when signals travel through the circuit they've built (if they have nodes and links).
2. Connect their structure to real-world biology (e.g., "This acts like a reflex arc!" or "This is a mutual-inhibition oscillator!").
3. Give them one specific, exciting thing to change, test, or add next in their workspace.
`;

  if (!ai) {
    // Graceful fallback if no API key is set
    const lastUserMessage = messages[messages.length - 1]?.text || "";
    const fallbackResponses = [
      "Hello! I am your Brain Lab Partner. To unlock full AI-guided brain analysis, please connect your GEMINI_API_KEY in the Secrets panel. In the meantime, I can tell you that a network with excitatory neurons triggers positive signals (EPSPs), while inhibitory neurons say 'no' to keep things balanced!",
      "Fascinating setup! When neurons fire together, they wire together! Try pairing excitatory inputs to see how membrane potentials accumulate to cross the threshold.",
      "A great circuit! It reminds me of a Central Pattern Generator, which drives rhythmic actions like breathing or walking. Try adjusting the synaptic weights!"
    ];
    const text = lastUserMessage.toLowerCase().includes("sandbox") || lastUserMessage.toLowerCase().includes("analyze") 
      ? fallbackResponses[1] 
      : fallbackResponses[0];

    return res.json({ text });
  }

  try {
    // Map history to Google GenAI schema
    const contents = messages.map((m: any) => ({
      role: m.sender === 'user' ? 'user' : 'model',
      parts: [{ text: m.text }]
    }));

    // Generate content using the recommended model
    const response = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: contents,
      config: {
        systemInstruction: systemInstruction,
        temperature: 0.7,
      },
    });

    res.json({ text: response.text });
  } catch (error: any) {
    console.error("Gemini API Error:", error);
    res.status(500).json({ error: "Failed to generate AI response. " + error.message });
  }
});

// Vite & Static file serving setup
async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
