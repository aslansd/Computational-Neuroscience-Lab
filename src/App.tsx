import { useState, useEffect, useRef, useCallback } from "react";
import { Chapter, Neuron, Synapse, Pulse, Message, StimulusRequest } from "./types";
import { CHAPTERS } from "./data/chapters";
import NickyHeader from "./components/NickyHeader";
import SimulationCanvas from "./components/SimulationCanvas";
import {
  BookOpen, Brain, Send, HelpCircle, Sparkles, X, ArrowRight, Lightbulb
} from "lucide-react";

/**
 * Renders a very small subset of markdown (**bold**, `code`) safely.
 * The originals piped model output and user input straight into
 * dangerouslySetInnerHTML, so any HTML in a message was executed.
 */
function renderInlineMarkdown(raw: string): string {
  const escaped = String(raw ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
  return escaped
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/`(.+?)`/g, '<code class="bg-slate-200 px-1 py-0.5 rounded font-mono text-[10px]">$1</code>');
}

const SANDBOX_NODES = (): Neuron[] => [
  { id: "s1", name: "Sensory Node", type: "excitatory", x: 200, y: 250, v: 0, threshold: 100, leak: 2, refractoryTimer: 0, refractoryDuration: 15, pacemakerInterval: 0, pacemakerTimer: 0, biasCurrent: 0, lastFired: 0 },
  { id: "s2", name: "Motor Output", type: "output", x: 500, y: 250, v: 0, threshold: 100, leak: 2, refractoryTimer: 0, refractoryDuration: 15, pacemakerInterval: 0, pacemakerTimer: 0, biasCurrent: 0, lastFired: 0 }
];
const SANDBOX_LINKS = (): Synapse[] => [
  { id: "sl1", from: "s1", to: "s2", weight: 110, delay: 10 }
];

export default function App() {
  // Navigation & Chapter State
  const [currentChapter, setCurrentChapter] = useState<Chapter | null>(CHAPTERS[0]);
  
  // Simulation State
  const [neurons, setNeurons] = useState<Neuron[]>(JSON.parse(JSON.stringify(CHAPTERS[0].initialNodes)));
  const [synapses, setSynapses] = useState<Synapse[]>(JSON.parse(JSON.stringify(CHAPTERS[0].initialLinks)));
  const [pulses, setPulses] = useState<Pulse[]>([]);
  const [ticksElapsed, setTicksElapsed] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);

  // Chat State
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome",
      sender: "assistant",
      text: "Hello! I am your **Brain Lab Partner** 🧠. I'm here to help you understand how neurons work, how circuits think, and how Hebbian learning forms memories. You can ask me general questions, or click **Analyze Sandbox** once you build a custom circuit!",
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);
  const [inputValue, setInputValue] = useState("");
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(true);

  // Help Modal State
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  
  // Chapter completion banner helper
  const [completedChapters, setCompletedChapters] = useState<number[]>([]);

  // Auto-scroll chat to bottom
  const chatBottomRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Load Chapter helper
  const handleSelectChapter = (chapter: Chapter | null) => {
    setCurrentChapter(chapter);
    setTicksElapsed(0);
    setPulses([]);
    setIsPlaying(true);
    
    if (chapter) {
      setNeurons(JSON.parse(JSON.stringify(chapter.initialNodes)));
      setSynapses(JSON.parse(JSON.stringify(chapter.initialLinks)));
    } else {
      setNeurons(SANDBOX_NODES());
      setSynapses(SANDBOX_LINKS());
    }
  };

  /**
   * Manual current injections, drained by the simulation loop.
   * The old version set v = threshold directly, which never actually fired the
   * neuron (the tick subtracted the leak before testing threshold), and used a
   * 250 ms setTimeout for the CS-US gap, so the pairing interval silently
   * changed when you switched to 2x or 4x speed. Delays are in TICKS now.
   */
  const stimulusQueue = useRef<StimulusRequest[]>([]);
  const CS_US_GAP_TICKS = 4;

  const triggerPavlovAction = (action: "sound" | "food" | "pair") => {
    setIsPlaying(true);
    if (action === "sound") stimulusQueue.current.push({ id: "sound", delay: 0 });
    else if (action === "food") stimulusQueue.current.push({ id: "food", delay: 0 });
    else {
      stimulusQueue.current.push({ id: "sound", delay: 0 });
      stimulusQueue.current.push({ id: "food", delay: CS_US_GAP_TICKS });
    }
  };

  const resetSandbox = useCallback(() => {
    setNeurons(SANDBOX_NODES());
    setSynapses(SANDBOX_LINKS());
  }, []);

  // Chat request sender
  const handleSendMessage = async (textToSend?: string) => {
    const text = textToSend || inputValue;
    if (!text.trim() || isAiLoading) return;

    if (!textToSend) setInputValue("");

    const userMessage: Message = {
      id: `msg-${Date.now()}`,
      sender: "user",
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, userMessage]);
    setIsAiLoading(true);

    try {
      // Include current sandbox setup for analysis if requested or sandbox active
      const sandboxState = !currentChapter 
        ? { nodes: neurons, links: synapses }
        : null;

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          // Drop the local welcome bubble and any previous client-side error
          // notices: they are UI artefacts, not real conversation turns, and a
          // leading assistant turn is not something the model expects.
          messages: [...messages.filter((m) => m.id !== "welcome" && !m.id.endsWith("-err")), userMessage],
          sandboxState,
          currentChapter: currentChapter
            ? { id: currentChapter.id, title: currentChapter.title, subtitle: currentChapter.subtitle }
            : null
        })
      });

      if (!response.ok) {
        throw new Error("Failed to contact the Brain Lab Partner.");
      }

      const data = await response.json();
      
      setMessages(prev => [...prev, {
        id: `msg-${Date.now()}-ai`,
        sender: "assistant",
        text: data.text,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }]);
    } catch (err: any) {
      console.error(err);
      setMessages(prev => [...prev, {
        id: `msg-${Date.now()}-err`,
        sender: "assistant",
        text: "Oops! I had a synapses mismatch error. Make sure your local Express server is running and we have connectivity! Let's try again in a bit.",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      }]);
    } finally {
      setIsAiLoading(false);
    }
  };

  // Handle chapter completion trigger
  const handleChapterSuccess = useCallback(() => {
    if (currentChapter && !completedChapters.includes(currentChapter.id)) {
      setCompletedChapters(prev => [...prev, currentChapter.id]);
    }
  }, [currentChapter, completedChapters]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 flex flex-col font-sans">
      {/* Header component */}
      <NickyHeader onOpenHelp={() => setIsHelpOpen(true)} />

      {/* Main Workspace Layout */}
      <div className="flex-1 max-w-[1400px] mx-auto w-full px-4 py-6 md:px-8 grid grid-cols-1 xl:grid-cols-12 gap-8 items-stretch">
        
        {/* Left Side: Chapter & Interactive Explainer Panel (4 cols) */}
        <div className="xl:col-span-4 flex flex-col gap-6">
          
          {/* Chapter Selector Tabs */}
          <div className="bg-white border-4 border-slate-900 rounded-2xl p-2.5 shadow-[4px_4px_0px_0px_rgba(15,23,42,1)] flex gap-1.5 overflow-x-auto select-none">
            {CHAPTERS.map(ch => {
              const isCompleted = completedChapters.includes(ch.id);
              return (
                <button
                  key={ch.id}
                  onClick={() => handleSelectChapter(ch)}
                  className={`px-3 py-1.5 rounded-xl font-bold text-xs cursor-pointer border-2 transition-all flex items-center gap-1 shrink-0 ${
                    currentChapter?.id === ch.id
                      ? "bg-indigo-500 text-white border-slate-900"
                      : "bg-slate-100 hover:bg-slate-200 text-slate-700 border-transparent"
                  }`}
                >
                  Ch {ch.id}
                  {isCompleted && " ✅"}
                </button>
              );
            })}
            <button
              onClick={() => handleSelectChapter(null)}
              className={`px-3 py-1.5 rounded-xl font-bold text-xs cursor-pointer border-2 transition-all shrink-0 ${
                currentChapter === null
                  ? "bg-indigo-500 text-white border-slate-900"
                  : "bg-slate-100 hover:bg-slate-200 text-slate-700 border-transparent"
              }`}
            >
              🚀 Free Sandbox
            </button>
          </div>

          {/* Chapter Guide Storycard */}
          <div className="bg-white border-4 border-slate-900 rounded-3xl p-6 shadow-[5px_5px_0px_0px_rgba(15,23,42,1)] flex-1 flex flex-col gap-5 justify-between">
            {currentChapter ? (
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-2 text-indigo-600 font-bold text-xs font-mono tracking-widest uppercase">
                  <BookOpen className="w-4 h-4" />
                  Chapter {currentChapter.id} of {CHAPTERS.length}
                </div>
                <div>
                  <h2 className="text-xl font-black text-slate-900 leading-tight">
                    {currentChapter.title}
                  </h2>
                  <h3 className="text-sm font-semibold text-slate-500 mt-1">
                    {currentChapter.subtitle}
                  </h3>
                </div>

                <div className="text-sm text-slate-600 font-medium leading-relaxed border-t border-b border-slate-100 py-4 space-y-3">
                  {currentChapter.story
                    .split(/\n\s*\n/)
                    .map((para) => para.trim())
                    .filter(Boolean)
                    .map((para, i) => (
                      <p key={i} dangerouslySetInnerHTML={{ __html: renderInlineMarkdown(para) }} />
                    ))}
                </div>

                {/* Specific Training Controls for Pavlov Conditioning */}
                {currentChapter.id === 4 && (
                  <div className="bg-yellow-50 border-3 border-dashed border-yellow-400 p-4 rounded-2xl flex flex-col gap-3">
                    <span className="text-[10px] font-black text-yellow-800 uppercase font-mono tracking-wider">Classical Conditioning Controller:</span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => triggerPavlovAction('sound')}
                        className="bg-white hover:bg-slate-50 text-slate-900 font-bold py-1.5 px-2 rounded-xl text-xs border-2 border-slate-900 shadow-[2px_2px_0px_0px_rgba(15,23,42,1)] active:translate-y-0.5 cursor-pointer"
                      >
                        🔔 Ring Bell Only
                      </button>
                      <button
                        onClick={() => triggerPavlovAction('food')}
                        className="bg-white hover:bg-slate-50 text-slate-900 font-bold py-1.5 px-2 rounded-xl text-xs border-2 border-slate-900 shadow-[2px_2px_0px_0px_rgba(15,23,42,1)] active:translate-y-0.5 cursor-pointer"
                      >
                        🍖 Feed Meat Only
                      </button>
                    </div>
                    <button
                      onClick={() => triggerPavlovAction('pair')}
                      className="bg-amber-400 hover:bg-amber-500 text-slate-950 font-extrabold py-2 px-3 rounded-xl text-xs border-2 border-slate-900 shadow-[3px_3px_0px_0px_rgba(15,23,42,1)] active:translate-y-0.5 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-4 h-4 fill-slate-950" />
                      Pair Bell + Meat Together!
                    </button>
                    <span className="text-[9px] text-yellow-700 font-semibold text-center italic">Rings the bell, then delivers the meat {CS_US_GAP_TICKS} ticks later — the CS must come first.</span>
                  </div>
                )}

                <div className="bg-indigo-50 border-2 border-indigo-200 p-4 rounded-2xl">
                  <h4 className="text-xs font-black text-indigo-900 uppercase font-mono tracking-wider flex items-center gap-1">
                    <Lightbulb className="w-3.5 h-3.5" /> Your Objective:
                  </h4>
                  <p
                    className="text-xs font-bold text-slate-700 mt-1 leading-relaxed"
                    dangerouslySetInnerHTML={{ __html: renderInlineMarkdown(currentChapter.task) }}
                  />
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-2 text-indigo-600 font-bold text-xs font-mono tracking-widest uppercase">
                  <Brain className="w-4 h-4" />
                  Free-form Sandbox
                </div>
                <div>
                  <h2 className="text-xl font-black text-slate-900 leading-tight">
                    The Brain Laboratory
                  </h2>
                  <p className="text-sm font-semibold text-slate-500 mt-1">
                    Build anything you can imagine!
                  </p>
                </div>

                <div className="text-sm text-slate-600 font-medium leading-relaxed border-t border-b border-slate-100 py-4 space-y-3">
                  <p>Welcome to the ultimate sandbox playground! Here, you are the principal neuroscientist.</p>
                  <p>Feel free to:</p>
                  <ul className="list-disc pl-5 space-y-1.5 text-xs font-semibold text-slate-700">
                    <li>Add <strong>Excitatory</strong>, <strong>Inhibitory</strong>, or <strong>Pacemaker</strong> neurons anywhere.</li>
                    <li>Axon Synapses can be established by selecting the <strong>Synapse Tool</strong> and dragging connections.</li>
                    <li>Click connections to reverse their polarity (making excitatory inhibitory and vice-versa) or tweak the weights.</li>
                    <li>Use the <strong>AI Brain Companion</strong> sidebar to analyze the circuit design you create!</li>
                  </ul>
                </div>

                <div className="bg-amber-100 border-2 border-amber-300 p-4 rounded-2xl text-xs font-bold text-amber-900">
                  💡 Tip: Try clicking "CPG Oscillator" or "Feedback Loop" presets in the canvas toolbar to see complex structures instantly!
                </div>
              </div>
            )}

            {/* Next Chapter Button or Complete Banner */}
            {currentChapter && completedChapters.includes(currentChapter.id) && (
              <button
                onClick={() => {
                  const currentIndex = CHAPTERS.findIndex(c => c.id === currentChapter.id);
                  if (currentIndex < CHAPTERS.length - 1) {
                    handleSelectChapter(CHAPTERS[currentIndex + 1]);
                  } else {
                    handleSelectChapter(null); // Go to sandbox
                  }
                }}
                className="w-full bg-emerald-400 hover:bg-emerald-500 text-slate-900 font-black py-3 px-4 rounded-2xl border-3 border-slate-900 shadow-[3px_3px_0px_0px_rgba(15,23,42,1)] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[2px_2px_0px_0px_rgba(15,23,42,1)] transition-all flex items-center justify-center gap-2 mt-4 cursor-pointer text-sm"
              >
                Next Chapter: {CHAPTERS.find(c => c.id === currentChapter.id + 1)?.title || "Sandbox Lab"}
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Middle & Right Content Grid: (8 cols total, 5 for Canvas, 3 for Chatbot Sidebar) */}
        <div className="xl:col-span-8 flex flex-col lg:flex-row gap-6 items-stretch">
          
          {/* Simulation Playground View */}
          <div className="flex-1 flex flex-col">
            <SimulationCanvas
              currentChapter={currentChapter}
              neurons={neurons}
              synapses={synapses}
              pulses={pulses}
              setNeurons={setNeurons}
              setSynapses={setSynapses}
              setPulses={setPulses}
              ticksElapsed={ticksElapsed}
              setTicksElapsed={setTicksElapsed}
              isPlaying={isPlaying}
              setIsPlaying={setIsPlaying}
              onChapterSuccess={handleChapterSuccess}
              stimulusQueue={stimulusQueue}
              onResetSandbox={resetSandbox}
            />
          </div>

          {/* Collapsible Chatbot Sidebar Drawer (Nicky Case style AI Tutor) */}
          <div className={`w-full lg:w-80 flex flex-col bg-white border-4 border-slate-900 rounded-3xl shadow-[5px_5px_0px_0px_rgba(15,23,42,1)] overflow-hidden transition-all ${
            isChatOpen ? "h-[500px] lg:h-auto" : "h-14 lg:w-16 lg:h-auto"
          }`}>
            
            {/* Sidebar Toggle Header */}
            <div 
              onClick={() => setIsChatOpen(!isChatOpen)}
              className="bg-indigo-100 border-b-4 border-slate-900 p-4 flex items-center justify-between cursor-pointer select-none"
            >
              <div className="flex items-center gap-2">
                <Brain className="w-5 h-5 text-indigo-600" />
                <span className={`font-black text-xs text-slate-950 font-mono tracking-wider uppercase ${!isChatOpen && "lg:hidden"}`}>
                  Brain Lab Partner
                </span>
              </div>
              <button className="text-slate-700 hover:text-slate-900 font-bold text-xs">
                {isChatOpen ? <X className="w-4 h-4" /> : "OPEN"}
              </button>
            </div>

            {/* Chatbot conversation space */}
            {isChatOpen && (
              <div className="flex-1 flex flex-col h-0 justify-between">
                {/* Scrollable messages bubble list */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {messages.map((msg) => (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${msg.sender === 'user' ? "items-end" : "items-start"}`}
                    >
                      <div className={`max-w-[85%] rounded-2xl px-4 py-2.5 border-2 border-slate-900 text-xs font-semibold leading-relaxed shadow-[2px_2px_0px_0px_rgba(15,23,42,1)] ${
                        msg.sender === 'user'
                          ? "bg-slate-100 text-slate-800 rounded-tr-none"
                          : "bg-amber-50 text-slate-800 rounded-tl-none"
                      }`}
                      dangerouslySetInnerHTML={{ __html: renderInlineMarkdown(msg.text) }}
                      />
                      <span className="text-[9px] text-slate-400 mt-1 px-1 font-bold">{msg.timestamp}</span>
                    </div>
                  ))}
                  {isAiLoading && (
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-500 p-1">
                      <div className="w-2.5 h-2.5 bg-indigo-500 rounded-full animate-bounce" />
                      <div className="w-2.5 h-2.5 bg-indigo-500 rounded-full animate-bounce [animation-delay:0.2s]" />
                      <div className="w-2.5 h-2.5 bg-indigo-500 rounded-full animate-bounce [animation-delay:0.4s]" />
                      <span>Thinking synapses...</span>
                    </div>
                  )}
                  <div ref={chatBottomRef} />
                </div>

                {/* Pre-defined chips to help users ask great questions quickly */}
                <div className="bg-slate-50 p-3 border-t-2 border-slate-100 flex flex-col gap-2">
                  <span className="text-[10px] font-black text-slate-400 font-mono uppercase tracking-wider">Quick questions:</span>
                  <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto">
                    <button
                      onClick={() => handleSendMessage("How do action potentials work? Explain using a fun metaphor!")}
                      className="bg-white hover:bg-slate-100 text-slate-800 px-2 py-1 text-[10px] rounded-lg border border-slate-300 font-bold text-left cursor-pointer transition-all"
                    >
                      🔋 Action Potential Metaphor
                    </button>
                    <button
                      onClick={() => handleSendMessage("What does mutual inhibition mean in neurobiology?")}
                      className="bg-white hover:bg-slate-100 text-slate-800 px-2 py-1 text-[10px] rounded-lg border border-slate-300 font-bold text-left cursor-pointer transition-all"
                    >
                      ♻️ Explain Mutual Inhibition
                    </button>
                    <button
                      onClick={() => handleSendMessage("How does spike-timing-dependent plasticity relate to Pavlov's conditioning?")}
                      className="bg-white hover:bg-slate-100 text-slate-800 px-2 py-1 text-[10px] rounded-lg border border-slate-300 font-bold text-left cursor-pointer transition-all"
                    >
                      🐕 Explain Pavlov's conditioning
                    </button>
                    <button
                      onClick={() => handleSendMessage("Can you analyze my current sandbox neural network?")}
                      className="bg-indigo-50 hover:bg-indigo-100 text-indigo-800 px-2 py-1 text-[10px] rounded-lg border border-indigo-200 font-extrabold text-left cursor-pointer transition-all"
                    >
                      🔍 Analyze My Sandbox Setup
                    </button>
                  </div>
                </div>

                {/* Chat Input form */}
                <div className="bg-white p-3 border-t-4 border-slate-900 flex gap-2">
                  <input
                    type="text"
                    value={inputValue}
                    onChange={(e) => setInputValue(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") handleSendMessage(); }}
                    placeholder="Ask about computational neuroscience..."
                    className="flex-1 border-2 border-slate-900 rounded-xl px-3 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    onClick={() => handleSendMessage()}
                    className="bg-indigo-500 hover:bg-indigo-600 text-white p-2 rounded-xl border-2 border-slate-900 shadow-[2px_2px_0px_0px_rgba(15,23,42,1)] hover:shadow-[1px_1px_0px_0px_rgba(15,23,42,1)] hover:translate-x-[1px] hover:translate-y-[1px] cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>

        </div>

      </div>

      {/* How to Play Modal Overlay */}
      {isHelpOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border-4 border-slate-900 rounded-3xl max-w-lg w-full p-6 shadow-[8px_8px_0px_0px_rgba(15,23,42,1)] flex flex-col gap-4">
            <div className="flex justify-between items-center border-b-2 border-slate-200 pb-2">
              <h3 className="text-xl font-black text-slate-900 flex items-center gap-2">
                <HelpCircle className="w-6 h-6 text-indigo-500" />
                How to Play the Brain Lab
              </h3>
              <button
                onClick={() => setIsHelpOpen(false)}
                className="text-slate-500 hover:text-slate-800 font-bold cursor-pointer"
              >
                <X className="w-6 h-6" />
              </button>
            </div>

            <div className="text-sm text-slate-600 space-y-3 leading-relaxed max-h-96 overflow-y-auto">
              <p>
                This lab runs a <strong>leaky integrate-and-fire (LIF)</strong> network — the simplest spiking neuron model that
                still behaves like a neuron. It's a workhorse in computational neuroscience, though richer models
                (Hodgkin&ndash;Huxley, Izhikevich, AdEx) are used when the shape and biophysics of the spike matter.
              </p>
              <p className="text-xs text-slate-500">
                Voltages are shown in millivolts using textbook values: rest &minus;70&nbsp;mV, threshold &minus;55&nbsp;mV,
                undershoot &minus;75&nbsp;mV. Time is measured in ticks rather than milliseconds.
              </p>
              
              <div className="space-y-2 mt-4">
                <h4 className="font-extrabold text-slate-800 text-xs uppercase font-mono tracking-wider">🔬 The Core Principles:</h4>
                <ul className="list-disc pl-5 space-y-2 text-xs font-semibold text-slate-700">
                  <li><strong>Integrate:</strong> Each tick the cell adds up its injected current plus every synaptic input arriving right then.</li>
                  <li><strong>Fire:</strong> Cross threshold and it spikes — all-or-nothing — sending a pulse down every outgoing axon after that synapse's delay.</li>
                  <li><strong>Leak:</strong> Charge drains back toward rest between inputs. This is why two EPSPs only add up if they land close together in time.</li>
                  <li><strong>Refractory:</strong> Straight after a spike the cell undershoots below rest and enters the <em>absolute</em> refractory period, where no input at all can fire it. Climbing back out, it's in the <em>relative</em> refractory period: still excitable, just harder to push.</li>
                </ul>
              </div>

              <div className="space-y-2 mt-4">
                <h4 className="font-extrabold text-slate-800 text-xs uppercase font-mono tracking-wider">🛠️ How to interact:</h4>
                <ul className="list-disc pl-5 space-y-2 text-xs font-semibold text-slate-700">
                  <li><strong>Reposition:</strong> With "Pointer / Drag" active, hold and drag any neuron.</li>
                  <li><strong>Connect:</strong> Pick "Add synapse (A→B)", click the sender, then click the receiver.</li>
                  <li><strong>Adjust:</strong> Click a neuron or a connection to open it in the Inspector.</li>
                  <li><strong>Stimulate:</strong> Select a neuron and press <strong>STIMULATE</strong> to inject a current pulse and force one spike.</li>
                </ul>
              </div>
            </div>

            <button
              onClick={() => setIsHelpOpen(false)}
              className="bg-indigo-500 hover:bg-indigo-600 text-white font-bold py-2.5 px-4 rounded-xl border-2 border-slate-900 shadow-[3px_3px_0px_0px_rgba(15,23,42,1)] hover:shadow-[1px_1px_0px_0px_rgba(15,23,42,1)] cursor-pointer text-xs"
            >
              Let's Start!
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
