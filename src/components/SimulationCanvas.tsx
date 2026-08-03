import React, { useState, useEffect, useRef, useCallback } from "react";
import { Neuron, Synapse, Pulse, Chapter, StimulusRequest } from "../types";
import {
  Play, Pause, RefreshCw, PlusCircle, MinusCircle, Zap,
  Trash2, Link, Sliders, Activity, Info, Sparkles, CheckCircle2
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import {
  stepSimulation, SimState, toMv,
  V_REST_MV, V_THRESH_MV, V_AHP_MV, V_PEAK_MV, SPIKE_FLASH_TICKS
} from "../neuro";

const TICK_MS = 60;
const CANVAS_W = 640;
const CANVAS_H = 480;

/* ---------------------------------------------------------------------------
 * Oscilloscope geometry. Everything — trace, threshold line, rest line — is
 * drawn in this one coordinate system, so they can no longer drift apart.
 * The old version positioned the threshold line with a CSS percentage and the
 * trace with a different pixel formula, so the two never lined up.
 * ------------------------------------------------------------------------ */
const SCOPE_W = 320;
const SCOPE_H = 112;
const SCOPE_MIN_MV = -85;
const SCOPE_MAX_MV = -45;
const scopeY = (mv: number) =>
  Math.max(2, Math.min(SCOPE_H - 2, SCOPE_H - ((mv - SCOPE_MIN_MV) / (SCOPE_MAX_MV - SCOPE_MIN_MV)) * SCOPE_H));

interface ScopeSample {
  mv: number;
  spiked: boolean;
}

interface SimulationCanvasProps {
  currentChapter: Chapter | null;
  neurons: Neuron[];
  synapses: Synapse[];
  pulses: Pulse[];
  setNeurons: React.Dispatch<React.SetStateAction<Neuron[]>>;
  setSynapses: React.Dispatch<React.SetStateAction<Synapse[]>>;
  setPulses: React.Dispatch<React.SetStateAction<Pulse[]>>;
  ticksElapsed: number;
  setTicksElapsed: React.Dispatch<React.SetStateAction<number>>;
  isPlaying: boolean;
  setIsPlaying: (playing: boolean) => void;
  onChapterSuccess?: () => void;
  /** Shared queue of manual current injections (Inspector + Pavlov buttons). */
  stimulusQueue: React.MutableRefObject<StimulusRequest[]>;
  onResetSandbox: () => void;
}

export default function SimulationCanvas({
  currentChapter,
  neurons,
  synapses,
  pulses,
  setNeurons,
  setSynapses,
  setPulses,
  ticksElapsed,
  setTicksElapsed,
  isPlaying,
  setIsPlaying,
  onChapterSuccess,
  stimulusQueue,
  onResetSandbox
}: SimulationCanvasProps) {
  const [activeTool, setActiveTool] =
    useState<"select" | "addExcitatory" | "addInhibitory" | "addPacemaker" | "addSynapse">("select");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedSynapseId, setSelectedSynapseId] = useState<string | null>(null);
  const [connectingStartId, setConnectingStartId] = useState<string | null>(null);
  const [simSpeed, setSimSpeed] = useState<number>(1);
  const [isSuccessDismissed, setIsSuccessDismissed] = useState<boolean>(false);
  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const [scope, setScope] = useState<ScopeSample[]>([]);

  const canvasRef = useRef<SVGSVGElement | null>(null);
  const maxHistoryPoints = 140;

  const canEditParams = !currentChapter || currentChapter.allowedTools.editParams;

  /* -----------------------------------------------------------------------
   * The simulation's own bookkeeping. Keeping it in a ref (rather than
   * threading it through React state) is what lets the tick be a single pure
   * function call. The old loop called setNeurons/setPulses/setSynapses from
   * *inside* a setTicksElapsed updater — updaters must be pure, and React 19's
   * StrictMode deliberately runs them twice, so every tick was applied twice in
   * development and Hebbian weights jumped in double steps.
   * -------------------------------------------------------------------- */
  const simRef = useRef<SimState>({
    neurons,
    synapses,
    pulses,
    tick: ticksElapsed,
    lastSpike: {},
    openArrivals: {}
  });

  // Keep the ref pointed at the latest committed props.
  simRef.current.neurons = neurons;
  simRef.current.synapses = synapses;
  simRef.current.pulses = pulses;
  simRef.current.tick = ticksElapsed;

  const selectedIdRef = useRef<string | null>(selectedNodeId);
  selectedIdRef.current = selectedNodeId;

  const scopeRef = useRef<ScopeSample[]>([]);

  useEffect(() => {
    setIsSuccessDismissed(false);
    setSelectedNodeId(null);
    setSelectedSynapseId(null);
    setConnectingStartId(null);
    scopeRef.current = [];
    setScope([]);
    simRef.current.lastSpike = {};
    simRef.current.openArrivals = {};
    stimulusQueue.current = [];
  }, [currentChapter, stimulusQueue]);

  useEffect(() => {
    scopeRef.current = [];
    setScope([]);
  }, [selectedNodeId]);

  /** Pull every stimulus whose countdown has expired. */
  const drainStimuli = useCallback((): string[] => {
    const due: string[] = [];
    const waiting: StimulusRequest[] = [];
    for (const s of stimulusQueue.current) {
      if (s.delay <= 0) due.push(s.id);
      else waiting.push({ ...s, delay: s.delay - 1 });
    }
    stimulusQueue.current = waiting;
    return due;
  }, [stimulusQueue]);

  // ---- The one and only simulation loop --------------------------------
  useEffect(() => {
    if (!isPlaying) return;

    const interval = setInterval(() => {
      let state: SimState = simRef.current;
      let synapsesChanged = false;
      const plasticity = currentChapter?.id === 4;

      for (let i = 0; i < simSpeed; i++) {
        const result = stepSimulation(state, { stimuli: drainStimuli(), plasticity });
        synapsesChanged = synapsesChanged || result.synapsesChanged;
        state = result;

        // Sample the probe exactly once per tick, so the time axis is uniform.
        const sel = selectedIdRef.current;
        if (sel) {
          const cell = state.neurons.find((c) => c.id === sel);
          if (cell) {
            scopeRef.current.push({
              mv: toMv(cell.v, cell.threshold),
              spiked: result.fired.includes(sel)
            });
            if (scopeRef.current.length > maxHistoryPoints) scopeRef.current.shift();
          }
        }
      }

      simRef.current = state;
      setNeurons(state.neurons);
      setPulses(state.pulses);
      setTicksElapsed(state.tick);
      if (synapsesChanged) setSynapses(state.synapses);
      if (selectedIdRef.current) setScope([...scopeRef.current]);
    }, TICK_MS);

    return () => clearInterval(interval);
  }, [isPlaying, simSpeed, currentChapter, drainStimuli, setNeurons, setPulses, setSynapses, setTicksElapsed]);

  // ---- Chapter completion ----------------------------------------------
  const isCompleted = currentChapter
    ? currentChapter.successCondition(neurons, synapses, ticksElapsed)
    : false;

  useEffect(() => {
    if (isCompleted && onChapterSuccess) onChapterSuccess();
  }, [isCompleted, onChapterSuccess]);

  /**
   * Inject a brief suprathreshold current pulse. This used to set v = threshold
   * directly, which never worked: the tick applied the leak before comparing to
   * threshold, so the neuron always landed one leak-step short and silently did
   * nothing on every chapter where leak > 0 (i.e. all of them).
   */
  const stimulate = (nodeId: string) => {
    stimulusQueue.current.push({ id: nodeId, delay: 0 });
    if (!isPlaying) setIsPlaying(true);
  };

  // ---- Interaction -------------------------------------------------------
  const handleNodeMouseDown = (e: React.MouseEvent, nodeId: string) => {
    e.stopPropagation();
    if (activeTool === "addSynapse") {
      if (!connectingStartId) {
        setConnectingStartId(nodeId);
      } else if (connectingStartId !== nodeId) {
        const exists = synapses.some((s) => s.from === connectingStartId && s.to === nodeId);
        if (!exists) {
          const fromNode = neurons.find((c) => c.id === connectingStartId);
          // Dale's principle: a neuron releases the same transmitter at all of
          // its terminals, so the sign of a synapse follows its SOURCE cell.
          const defaultWeight = fromNode?.type === "inhibitory" ? -60 : 60;
          const newSynapse: Synapse = {
            id: `syn-${connectingStartId}-${nodeId}-${Date.now()}`,
            from: connectingStartId,
            to: nodeId,
            weight: defaultWeight,
            delay: 10
          };
          setSynapses((prev) => [...prev, newSynapse]);
          setSelectedSynapseId(newSynapse.id);
          setSelectedNodeId(null);
        }
        setConnectingStartId(null);
        setActiveTool("select");
      }
    } else {
      setDraggedNodeId(nodeId);
      setSelectedNodeId(nodeId);
      setSelectedSynapseId(null);
    }
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!draggedNodeId || !canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    // The SVG uses a 640×480 logical viewBox, so convert browser pixels
    // back into simulation coordinates before moving a neuron.
    const x = Math.max(40, Math.min(CANVAS_W - 40, ((e.clientX - rect.left) / rect.width) * CANVAS_W));
    const y = Math.max(40, Math.min(CANVAS_H - 40, ((e.clientY - rect.top) / rect.height) * CANVAS_H));
    setNeurons((prev) =>
      prev.map((c) => (c.id === draggedNodeId ? { ...c, x: Math.round(x), y: Math.round(y) } : c))
    );
  };

  const handleMouseUp = () => setDraggedNodeId(null);

  const handleCanvasClick = (e: React.MouseEvent) => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    // Convert CSS pixels to the SVG's logical 640×480 coordinate system.
    const x = Math.round(((e.clientX - rect.left) / rect.width) * CANVAS_W);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * CANVAS_H);

    setSelectedNodeId(null);
    setSelectedSynapseId(null);
    setConnectingStartId(null);

    if (activeTool === "addExcitatory" || activeTool === "addInhibitory" || activeTool === "addPacemaker") {
      const type =
        activeTool === "addExcitatory" ? "excitatory" : activeTool === "addInhibitory" ? "inhibitory" : "pacemaker";
      const count = neurons.filter((c) => c.type === type).length + 1;
      const label =
        type === "excitatory" ? `Excitatory ${count}` : type === "inhibitory" ? `Inhibitory ${count}` : `Pacemaker ${count}`;

      const newNeuron: Neuron = {
        id: `node-${Date.now()}`,
        name: label,
        type,
        x,
        y,
        v: 0,
        threshold: 100,
        leak: type === "pacemaker" ? 1 : 2,
        refractoryTimer: 0,
        refractoryDuration: 15,
        pacemakerInterval: type === "pacemaker" ? 30 : 0,
        pacemakerTimer: type === "pacemaker" ? 30 : 0,
        biasCurrent: 0,
        lastFired: 0
      };
      setNeurons((prev) => [...prev, newNeuron]);
      setSelectedNodeId(newNeuron.id);
      setActiveTool("select");
    }
  };

  const toggleSynapseSign = (synId: string) => {
    if (!canEditParams) return;
    setSynapses((prev) => prev.map((s) => (s.id === synId ? { ...s, weight: s.weight * -1 } : s)));
  };

  // ---- Sandbox presets ---------------------------------------------------
  const loadPreset = (presetName: "cpg" | "chain" | "feedback" | "runaway") => {
    const b = {
      v: 0,
      refractoryTimer: 0,
      pacemakerInterval: 0,
      pacemakerTimer: 0,
      lastFired: 0
    };
    let nodes: Neuron[] = [];
    let links: Synapse[] = [];

    if (presetName === "cpg") {
      // Cyclic inhibition. Starting voltages are staggered on purpose: an
      // identical ring locks into synchrony and never oscillates.
      nodes = [
        { ...b, id: "p1", name: "Oscillator A", type: "inhibitory", x: 300, y: 150, threshold: 80, leak: 1, refractoryDuration: 15, biasCurrent: 5, v: 60 },
        { ...b, id: "p2", name: "Oscillator B", type: "inhibitory", x: 450, y: 300, threshold: 80, leak: 1, refractoryDuration: 15, biasCurrent: 5, v: 30 },
        { ...b, id: "p3", name: "Oscillator C", type: "inhibitory", x: 150, y: 300, threshold: 80, leak: 1, refractoryDuration: 15, biasCurrent: 5, v: 0 }
      ];
      links = [
        { id: "pl1", from: "p1", to: "p2", weight: -100, delay: 10 },
        { id: "pl2", from: "p2", to: "p3", weight: -100, delay: 10 },
        { id: "pl3", from: "p3", to: "p1", weight: -100, delay: 10 }
      ];
    } else if (presetName === "chain") {
      nodes = [
        { ...b, id: "ch1", name: "Sensor", type: "pacemaker", x: 100, y: 250, threshold: 100, leak: 2, refractoryDuration: 15, biasCurrent: 0, pacemakerInterval: 40, pacemakerTimer: 40 },
        { ...b, id: "ch2", name: "Interneuron 1", type: "excitatory", x: 260, y: 250, threshold: 100, leak: 2, refractoryDuration: 15, biasCurrent: 0 },
        { ...b, id: "ch3", name: "Interneuron 2", type: "excitatory", x: 420, y: 250, threshold: 100, leak: 2, refractoryDuration: 15, biasCurrent: 0 },
        { ...b, id: "ch4", name: "Motor Output", type: "output", x: 580, y: 250, threshold: 100, leak: 2, refractoryDuration: 15, biasCurrent: 0 }
      ];
      links = [
        { id: "cl1", from: "ch1", to: "ch2", weight: 110, delay: 12 },
        { id: "cl2", from: "ch2", to: "ch3", weight: 110, delay: 12 },
        { id: "cl3", from: "ch3", to: "ch4", weight: 110, delay: 12 }
      ];
    } else if (presetName === "feedback") {
      // Feedback (recurrent) inhibition — the brain's brake. This was labelled
      // "epilepsy" in the code, which had it backwards: this motif PREVENTS
      // runaway activity. See the "Runaway Excitation" preset for the opposite.
      nodes = [
        { ...b, id: "ep1", name: "Pyramidal (EX)", type: "excitatory", x: 250, y: 250, threshold: 90, leak: 1, refractoryDuration: 10, biasCurrent: 6 },
        { ...b, id: "ep2", name: "Interneuron (IN)", type: "inhibitory", x: 450, y: 250, threshold: 100, leak: 2, refractoryDuration: 15, biasCurrent: 0 }
      ];
      links = [
        { id: "el1", from: "ep1", to: "ep2", weight: 120, delay: 8 },
        { id: "el2", from: "ep2", to: "ep1", weight: -150, delay: 8 }
      ];
    } else {
      // Recurrent EXCITATION with no inhibitory brake: one spike ignites a
      // self-sustaining loop. This is the motif that actually resembles
      // seizure-like activity. Try adding an inhibitory neuron to tame it.
      nodes = [
        { ...b, id: "rx1", name: "Pyramidal 1", type: "excitatory", x: 260, y: 200, threshold: 100, leak: 2, refractoryDuration: 12, biasCurrent: 0 },
        { ...b, id: "rx2", name: "Pyramidal 2", type: "excitatory", x: 520, y: 200, threshold: 100, leak: 2, refractoryDuration: 12, biasCurrent: 0 },
        { ...b, id: "rx3", name: "Pyramidal 3", type: "excitatory", x: 390, y: 380, threshold: 100, leak: 2, refractoryDuration: 12, biasCurrent: 0 }
      ];
      links = [
        { id: "rl1", from: "rx1", to: "rx2", weight: 120, delay: 8 },
        { id: "rl2", from: "rx2", to: "rx3", weight: 120, delay: 8 },
        { id: "rl3", from: "rx3", to: "rx1", weight: 120, delay: 8 }
      ];
    }

    setNeurons(nodes);
    setSynapses(links);
    setPulses([]);
    setTicksElapsed(0);
    simRef.current.lastSpike = {};
    simRef.current.openArrivals = {};
    stimulusQueue.current = [];
    scopeRef.current = [];
    setScope([]);
    setSelectedNodeId(null);
    setSelectedSynapseId(null);
  };

  const handleReset = () => {
    setPulses([]);
    setTicksElapsed(0);
    simRef.current.lastSpike = {};
    simRef.current.openArrivals = {};
    stimulusQueue.current = [];
    scopeRef.current = [];
    setScope([]);
    if (currentChapter) {
      setNeurons(JSON.parse(JSON.stringify(currentChapter.initialNodes)));
      setSynapses(JSON.parse(JSON.stringify(currentChapter.initialLinks)));
    } else {
      onResetSandbox();
    }
  };

  const selectedNode = neurons.find((c) => c.id === selectedNodeId);
  const selectedSynapse = synapses.find((s) => s.id === selectedSynapseId);

  return (
    <div className="flex flex-col lg:flex-row gap-6 w-full items-stretch">
      <div className="flex-1 flex flex-col bg-white border-4 border-slate-900 rounded-3xl shadow-[6px_6px_0px_0px_rgba(15,23,42,1)] overflow-hidden">
        {/* Playback + presets */}
        <div className="bg-amber-100 border-b-4 border-slate-900 p-4 flex flex-wrap justify-between items-center gap-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              className={`p-2.5 rounded-xl border-3 border-slate-900 shadow-[2px_2px_0px_0px_rgba(15,23,42,1)] font-bold text-slate-900 hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_rgba(15,23,42,1)] transition-all cursor-pointer ${
                isPlaying ? "bg-amber-400" : "bg-emerald-400"
              }`}
              title={isPlaying ? "Pause simulation" : "Run simulation"}
              aria-label={isPlaying ? "Pause simulation" : "Run simulation"}
            >
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
            </button>
            <button
              onClick={handleReset}
              className="p-2.5 bg-rose-300 hover:bg-rose-400 text-slate-900 rounded-xl border-3 border-slate-900 shadow-[2px_2px_0px_0px_rgba(15,23,42,1)] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_rgba(15,23,42,1)] transition-all cursor-pointer"
              title="Reset this circuit to its starting state"
              aria-label="Reset circuit"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
            <div className="bg-slate-950 text-emerald-400 font-mono px-3 py-1.5 rounded-lg border-2 border-slate-900 text-xs shadow-inner">
              TICK: {ticksElapsed}
            </div>
          </div>

          {!currentChapter && (
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs font-bold text-slate-700">Lab presets:</span>
              <button onClick={() => loadPreset("cpg")} title="Three neurons inhibiting each other around a ring" className="bg-purple-200 hover:bg-purple-300 px-2.5 py-1 text-xs rounded-lg border-2 border-slate-900 font-semibold cursor-pointer">
                ♻️ Cyclic inhibition (CPG)
              </button>
              <button onClick={() => loadPreset("chain")} title="A pacemaker driving a feedforward chain" className="bg-yellow-200 hover:bg-yellow-300 px-2.5 py-1 text-xs rounded-lg border-2 border-slate-900 font-semibold cursor-pointer">
                ⚡ Feedforward chain
              </button>
              <button onClick={() => loadPreset("feedback")} title="A pyramidal cell recruiting an interneuron that shuts it back down" className="bg-sky-200 hover:bg-sky-300 px-2.5 py-1 text-xs rounded-lg border-2 border-slate-900 font-semibold cursor-pointer">
                🛑 Feedback inhibition
              </button>
              <button onClick={() => loadPreset("runaway")} title="Recurrent excitation with no brake — stimulate one cell and watch" className="bg-red-200 hover:bg-red-300 px-2.5 py-1 text-xs rounded-lg border-2 border-slate-900 font-semibold cursor-pointer">
                🔥 Runaway excitation
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-700">Speed:</span>
            {[1, 2, 4].map((spd) => (
              <button
                key={spd}
                onClick={() => setSimSpeed(spd)}
                className={`px-2.5 py-1 rounded-lg border-2 border-slate-900 text-xs font-bold cursor-pointer ${
                  simSpeed === spd ? "bg-slate-900 text-white" : "bg-white text-slate-800 hover:bg-slate-100"
                }`}
              >
                {spd}x
              </button>
            ))}
          </div>
        </div>

        {/* Build tools */}
        <div className="bg-slate-900 px-4 py-2 flex items-center gap-2 overflow-x-auto select-none border-b-2 border-slate-900">
          <span className="text-white text-xs font-mono uppercase mr-2 opacity-60">Tools:</span>
          <button
            onClick={() => { setActiveTool("select"); setConnectingStartId(null); }}
            className={`px-3 py-1 rounded-lg font-bold text-xs border-2 cursor-pointer ${
              activeTool === "select" ? "bg-amber-400 text-slate-950 border-amber-500" : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
            }`}
          >
            Pointer / Drag
          </button>

          {(!currentChapter || currentChapter.allowedTools.addExcitatory) && (
            <button
              onClick={() => { setActiveTool("addExcitatory"); setConnectingStartId(null); }}
              className={`px-3 py-1 rounded-lg font-bold text-xs border-2 flex items-center gap-1 cursor-pointer ${
                activeTool === "addExcitatory" ? "bg-emerald-400 text-slate-950 border-emerald-500" : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5" /> Excitatory node
            </button>
          )}

          {(!currentChapter || currentChapter.allowedTools.addInhibitory) && (
            <button
              onClick={() => { setActiveTool("addInhibitory"); setConnectingStartId(null); }}
              className={`px-3 py-1 rounded-lg font-bold text-xs border-2 flex items-center gap-1 cursor-pointer ${
                activeTool === "addInhibitory" ? "bg-sky-400 text-slate-950 border-sky-500" : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
              }`}
            >
              <MinusCircle className="w-3.5 h-3.5" /> Inhibitory node
            </button>
          )}

          {(!currentChapter || currentChapter.allowedTools.addPacemaker) && (
            <button
              onClick={() => { setActiveTool("addPacemaker"); setConnectingStartId(null); }}
              className={`px-3 py-1 rounded-lg font-bold text-xs border-2 flex items-center gap-1 cursor-pointer ${
                activeTool === "addPacemaker" ? "bg-indigo-400 text-slate-950 border-indigo-500" : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Pacemaker node
            </button>
          )}

          {(!currentChapter || currentChapter.allowedTools.addSynapse) && (
            <button
              onClick={() => { setActiveTool("addSynapse"); setConnectingStartId(null); }}
              className={`px-3 py-1 rounded-lg font-bold text-xs border-2 flex items-center gap-1 cursor-pointer ${
                activeTool === "addSynapse" ? "bg-amber-300 text-slate-950 border-amber-400" : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
              }`}
            >
              <Link className="w-3.5 h-3.5" /> Add synapse (A→B)
            </button>
          )}
        </div>

        {/* Canvas */}
        <div className="relative flex-1 bg-amber-50/20 h-[480px] w-full select-none cursor-crosshair">
          <AnimatePresence>
            {isCompleted && !isSuccessDismissed && (
              <motion.div
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="absolute top-4 left-4 right-4 z-20 bg-emerald-100 border-4 border-slate-900 rounded-2xl p-4 shadow-[4px_4px_0px_0px_rgba(15,23,42,1)] flex flex-col md:flex-row items-center gap-4"
              >
                <div className="bg-emerald-400 p-2 rounded-full border-2 border-slate-900">
                  <CheckCircle2 className="w-8 h-8 text-slate-900" />
                </div>
                <div className="flex-1 text-center md:text-left">
                  <h4 className="text-lg font-black text-slate-900">Chapter complete 🎉</h4>
                  <p
                    className="text-sm font-semibold text-slate-700 mt-1"
                    dangerouslySetInnerHTML={{
                      __html: (currentChapter?.successMessage ?? "")
                        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
                        .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
                    }}
                  />
                </div>
                <button
                  onClick={() => setIsSuccessDismissed(true)}
                  className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-4 py-2 rounded-xl text-xs cursor-pointer border-2 border-slate-900 shrink-0"
                >
                  Keep playing
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {connectingStartId && (
            <div className="absolute top-4 left-4 bg-yellow-200 border-2 border-slate-900 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-800 z-10 shadow-md">
              🔗 Starting at "{neurons.find((c) => c.id === connectingStartId)?.name}" — now click the destination neuron.
            </div>
          )}

          <svg
            ref={canvasRef}
            className="w-full h-full"
            viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
            preserveAspectRatio="none"
            onClick={handleCanvasClick}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
          >
            <defs>
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(15,23,42,0.06)" strokeWidth="1.5" />
                <circle cx="0" cy="0" r="1.5" fill="rgba(15,23,42,0.15)" />
              </pattern>

              {/* Excitatory terminals get an arrowhead; inhibitory ones get a
                  bar. That is the standard circuit-diagram convention, and it
                  keeps the two readable without relying on colour alone. */}
              <marker id="arrow-excitatory" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
              </marker>
              <marker id="bar-inhibitory" viewBox="0 0 10 10" refX="3" refY="5" markerWidth="6" markerHeight="6" orient="auto">
                <path d="M 2 0 L 4 0 L 4 10 L 2 10 z" fill="#38bdf8" />
              </marker>
            </defs>

            <rect width="100%" height="100%" fill="url(#grid)" />

            {/* Synapses */}
            {synapses.map((syn) => {
              const fromNode = neurons.find((c) => c.id === syn.from);
              const toNode = neurons.find((c) => c.id === syn.to);
              if (!fromNode || !toNode) return null;

              const dx = toNode.x - fromNode.x;
              const dy = toNode.y - fromNode.y;
              const len = Math.sqrt(dx * dx + dy * dy);
              if (len === 0) return null;

              const startX = fromNode.x + (dx / len) * 32;
              const startY = fromNode.y + (dy / len) * 32;
              const endX = toNode.x - (dx / len) * 36;
              const endY = toNode.y - (dy / len) * 36;

              const isExcitatory = syn.weight >= 0;
              const isSelected = selectedSynapseId === syn.id;
              // Line thickness tracks strength, so Hebbian growth is visible.
              const thickness = 2 + Math.min(4, Math.abs(syn.weight) / 35);

              return (
                <g key={syn.id}>
                  <line
                    x1={startX} y1={startY} x2={endX} y2={endY}
                    stroke="transparent" strokeWidth="15" className="cursor-pointer"
                    onClick={(e) => { e.stopPropagation(); setSelectedSynapseId(syn.id); setSelectedNodeId(null); }}
                  />
                  <line
                    x1={startX} y1={startY} x2={endX} y2={endY}
                    stroke={isSelected ? "#f59e0b" : isExcitatory ? "#10b981" : "#38bdf8"}
                    strokeWidth={isSelected ? thickness + 1.5 : thickness}
                    strokeDasharray={!isExcitatory ? "5,4" : undefined}
                    markerEnd={`url(#${isExcitatory ? "arrow-excitatory" : "bar-inhibitory"})`}
                  />
                  <g
                    transform={`translate(${(startX + endX) / 2}, ${(startY + endY) / 2})`}
                    className={canEditParams ? "cursor-pointer select-none" : "select-none"}
                    onClick={(e) => { e.stopPropagation(); if (canEditParams) toggleSynapseSign(syn.id); else { setSelectedSynapseId(syn.id); setSelectedNodeId(null); } }}
                  >
                    <circle r="11" fill={isExcitatory ? "#d1fae5" : "#e0f2fe"} stroke={isExcitatory ? "#10b981" : "#38bdf8"} strokeWidth="2" />
                    <text y="3.5" textAnchor="middle" className="text-[9px] font-black fill-slate-900">
                      {isExcitatory ? `+${Math.round(syn.weight)}` : Math.round(syn.weight)}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Travelling action potentials */}
            {pulses.map((pulse) => {
              const fromNode = neurons.find((c) => c.id === pulse.from);
              const toNode = neurons.find((c) => c.id === pulse.to);
              if (!fromNode || !toNode) return null;
              const ratio = pulse.totalSteps > 0 ? pulse.step / pulse.totalSteps : 0;
              return (
                <circle
                  key={pulse.id}
                  cx={fromNode.x + (toNode.x - fromNode.x) * ratio}
                  cy={fromNode.y + (toNode.y - fromNode.y) * ratio}
                  r="7"
                  fill={pulse.weight >= 0 ? "#34d399" : "#38bdf8"}
                  stroke="#0f172a"
                  strokeWidth="1.5"
                />
              );
            })}

            {/* Neurons */}
            {neurons.map((node) => {
              const isSelected = selectedNodeId === node.id;
              // Tied to sim ticks, not wall-clock, so it stays correct at 2x/4x.
              const isSpiking = node.lastFired > 0 && ticksElapsed - node.lastFired < SPIKE_FLASH_TICKS;
              const isRefractory = node.refractoryTimer > 0;
              const chargeRatio = Math.max(0, Math.min(1, node.v / node.threshold));

              let chargeColor = "rgba(16, 185, 129, 0.25)";
              if (node.type === "inhibitory") chargeColor = "rgba(56, 189, 248, 0.25)";
              else if (node.type === "pacemaker") chargeColor = "rgba(129, 140, 248, 0.25)";
              else if (node.type === "output") chargeColor = "rgba(245, 158, 11, 0.25)";

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onMouseDown={(e) => handleNodeMouseDown(e, node.id)}
                  // Without this the click bubbles to the canvas, which
                  // immediately deselects the neuron you just clicked — the
                  // Inspector could never be opened by clicking a node.
                  onClick={(e) => e.stopPropagation()}
                  className="cursor-pointer select-none"
                >
                  {isSpiking && (
                    <circle r="34" fill="none" stroke="#f59e0b" strokeWidth="5" opacity="0.7" />
                  )}

                  <circle
                    r="28"
                    fill={isSpiking ? "#fbbf24" : isRefractory ? "#f1f5f9" : "#ffffff"}
                    stroke={isSelected ? "#f59e0b" : "#0f172a"}
                    strokeWidth={isSelected ? "4" : "3"}
                  />

                  {!isRefractory && !isSpiking && (
                    <circle r={25 * chargeRatio} fill={chargeColor} pointerEvents="none" />
                  )}

                  {isSpiking ? (
                    <g transform="translate(0, -2)">
                      <path d="M -8 -3 Q -5 -7 -2 -3" fill="none" stroke="#0f172a" strokeWidth="2.5" />
                      <path d="M 2 -3 Q 5 -7 8 -3" fill="none" stroke="#0f172a" strokeWidth="2.5" />
                      <path d="M -5 5 Q 0 8 5 5" fill="none" stroke="#0f172a" strokeWidth="2.5" />
                    </g>
                  ) : isRefractory ? (
                    <g transform="translate(0, -2)">
                      <line x1="-7" y1="-3" x2="-3" y2="-3" stroke="#94a3b8" strokeWidth="2" />
                      <line x1="3" y1="-3" x2="7" y2="-3" stroke="#94a3b8" strokeWidth="2" />
                      <line x1="-3" y1="4" x2="3" y2="4" stroke="#94a3b8" strokeWidth="2" />
                      <text x="12" y="-12" className="text-[10px] font-black fill-slate-400">Zz</text>
                    </g>
                  ) : (
                    <g transform="translate(0, -2)">
                      <circle cx="-6" cy="-3" r="3" fill="#0f172a" />
                      <circle cx="6" cy="-3" r="3" fill="#0f172a" />
                      <path d="M -4 4 Q 0 7 4 4" fill="none" stroke="#0f172a" strokeWidth="1.5" />
                    </g>
                  )}

                  {/* Type badges. The glyphs used to repeat the group's own
                      translate in their own coordinates, so both the pacemaker
                      clock hands and the inhibitory minus sign were drawn tens
                      of pixels away from the circle they belonged to. */}
                  {node.type === "pacemaker" && (
                    <g transform="translate(19, -19)">
                      <circle r="7.5" fill="#818cf8" stroke="#0f172a" strokeWidth="1.5" />
                      <path d="M 0 -4 L 0 0 L 3 0" fill="none" stroke="#0f172a" strokeWidth="1.5" strokeLinecap="round" />
                    </g>
                  )}
                  {node.type === "inhibitory" && (
                    <g transform="translate(-19, -19)">
                      <circle r="7.5" fill="#38bdf8" stroke="#0f172a" strokeWidth="1.5" />
                      <line x1="-3.5" y1="0" x2="3.5" y2="0" stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" />
                    </g>
                  )}
                  {node.type === "excitatory" && (
                    <g transform="translate(-19, -19)">
                      <circle r="7.5" fill="#34d399" stroke="#0f172a" strokeWidth="1.5" />
                      <line x1="-3.5" y1="0" x2="3.5" y2="0" stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" />
                      <line x1="0" y1="-3.5" x2="0" y2="3.5" stroke="#0f172a" strokeWidth="2.5" strokeLinecap="round" />
                    </g>
                  )}

                  <g transform="translate(0, 42)">
                    <rect x="-52" y="-10" width="104" height="18" rx="4" fill="#f8fafc" stroke="#0f172a" strokeWidth="1.5" />
                    <text textAnchor="middle" y="2" className="text-[9px] font-black fill-slate-900 font-sans">
                      {node.name}
                    </text>
                  </g>

                  <text textAnchor="middle" y="24" className="text-[8px] font-mono font-bold fill-slate-500">
                    {Math.round(toMv(node.v, node.threshold))} mV
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Inspector + oscilloscope */}
      <div className="w-full lg:w-80 flex flex-col gap-6">
        <div className="bg-white border-4 border-slate-900 rounded-3xl p-5 shadow-[4px_4px_0px_0px_rgba(15,23,42,1)] flex flex-col gap-4">
          <div className="border-b-2 border-slate-200 pb-2 flex items-center justify-between">
            <h3 className="font-extrabold text-slate-900 flex items-center gap-2">
              <Sliders className="w-5 h-5 text-indigo-500" />
              Inspector
            </h3>
            {selectedNodeId && (
              <button
                onClick={() => stimulate(selectedNodeId)}
                className="bg-amber-400 hover:bg-amber-500 text-slate-900 px-2.5 py-1 text-xs rounded-lg border-2 border-slate-900 font-bold flex items-center gap-1 cursor-pointer"
                title="Inject a brief suprathreshold current pulse"
              >
                <Zap className="w-3 h-3 fill-slate-900" /> STIMULATE
              </button>
            )}
          </div>

          {selectedNode ? (
            <div className="flex flex-col gap-4">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase font-mono">Neuron selected</span>
                <h4 className="text-lg font-black text-slate-800">{selectedNode.name}</h4>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold border ${
                    selectedNode.type === "inhibitory"
                      ? "bg-sky-100 text-sky-800 border-sky-300"
                      : selectedNode.type === "pacemaker"
                      ? "bg-indigo-100 text-indigo-800 border-indigo-300"
                      : "bg-emerald-100 text-emerald-800 border-emerald-300"
                  }`}>
                    {selectedNode.type.toUpperCase()}
                  </span>
                  {selectedNode.refractoryTimer > 0 && (
                    <span className="text-xs px-2.5 py-0.5 rounded-full font-bold border bg-slate-100 text-slate-600 border-slate-300">
                      REFRACTORY
                    </span>
                  )}
                </div>
              </div>

              {canEditParams && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-slate-700">Stimulus current (I_inj)</span>
                    <span className="font-mono text-indigo-600 font-bold">+{selectedNode.biasCurrent}</span>
                  </div>
                  <input
                    type="range" min="0" max="15" step="1"
                    value={selectedNode.biasCurrent}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setNeurons((prev) => prev.map((c) => (c.id === selectedNode.id ? { ...c, biasCurrent: val } : c)));
                    }}
                    className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-200 rounded-lg appearance-none"
                  />
                  <p className="text-[10px] text-slate-500 font-medium">
                    Steady current injected into the cell body. Above the leak rate, the neuron fires repetitively.
                  </p>
                </div>
              )}

              {canEditParams && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-slate-700">Membrane leak</span>
                    <span className="font-mono text-indigo-600 font-bold">-{selectedNode.leak} / tick</span>
                  </div>
                  <input
                    type="range" min="0" max="8" step="1"
                    value={selectedNode.leak}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setNeurons((prev) => prev.map((c) => (c.id === selectedNode.id ? { ...c, leak: val } : c)));
                    }}
                    className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-200 rounded-lg appearance-none"
                  />
                  <p className="text-[10px] text-slate-500 font-medium">
                    How fast charge drains back to rest. Sets the membrane time constant — and so how long inputs can summate.
                  </p>
                </div>
              )}

              {selectedNode.type === "pacemaker" && canEditParams && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-slate-700">Intrinsic rhythm</span>
                    <span className="font-mono text-indigo-600 font-bold">every {selectedNode.pacemakerInterval} ticks</span>
                  </div>
                  <input
                    type="range" min="15" max="100" step="5"
                    value={selectedNode.pacemakerInterval}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setNeurons((prev) => prev.map((c) => (c.id === selectedNode.id ? { ...c, pacemakerInterval: val, pacemakerTimer: val } : c)));
                    }}
                    className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-200 rounded-lg appearance-none"
                  />
                </div>
              )}

              {!currentChapter && (
                <button
                  onClick={() => {
                    setNeurons((prev) => prev.filter((c) => c.id !== selectedNodeId));
                    setSynapses((prev) => prev.filter((s) => s.from !== selectedNodeId && s.to !== selectedNodeId));
                    setSelectedNodeId(null);
                  }}
                  className="bg-rose-100 hover:bg-rose-200 text-rose-700 border-2 border-rose-400 p-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 mt-2 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" /> Delete neuron
                </button>
              )}
            </div>
          ) : selectedSynapse ? (
            <div className="flex flex-col gap-4">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase font-mono">Synapse selected</span>
                <h4 className="text-sm font-black text-slate-800">
                  {neurons.find((c) => c.id === selectedSynapse.from)?.name || selectedSynapse.from}
                  {" → "}
                  {neurons.find((c) => c.id === selectedSynapse.to)?.name || selectedSynapse.to}
                </h4>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-700">Synaptic weight</span>
                  <span className={`font-mono font-bold ${selectedSynapse.weight >= 0 ? "text-emerald-600" : "text-sky-600"}`}>
                    {selectedSynapse.weight >= 0 ? "+" : ""}{Math.round(selectedSynapse.weight)}
                  </span>
                </div>
                <input
                  type="range" min="-150" max="150" step="5"
                  value={Math.round(selectedSynapse.weight)}
                  disabled={!canEditParams}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setSynapses((prev) => prev.map((s) => (s.id === selectedSynapseId ? { ...s, weight: val } : s)));
                  }}
                  className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-200 rounded-lg appearance-none disabled:opacity-50"
                />
                <p className="text-[10px] text-slate-500 font-medium">
                  How far one arriving spike moves the target. Positive = EPSP (excitatory), negative = IPSP (inhibitory).
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-700">Axonal delay</span>
                  <span className="font-mono text-indigo-600 font-bold">{selectedSynapse.delay} ticks</span>
                </div>
                <input
                  type="range" min="4" max="30" step="2"
                  value={selectedSynapse.delay}
                  disabled={!canEditParams}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setSynapses((prev) => prev.map((s) => (s.id === selectedSynapseId ? { ...s, delay: val } : s)));
                  }}
                  className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-200 rounded-lg appearance-none disabled:opacity-50"
                />
                <p className="text-[10px] text-slate-500 font-medium">
                  Conduction time down the axon plus the ~0.5 ms it takes to release transmitter.
                </p>
              </div>

              {!currentChapter && (
                <>
                  <button
                    onClick={() => toggleSynapseSign(selectedSynapse.id)}
                    className="bg-amber-100 hover:bg-amber-200 text-amber-800 border-2 border-amber-400 p-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    Flip excitatory / inhibitory
                  </button>
                  <button
                    onClick={() => {
                      setSynapses((prev) => prev.filter((s) => s.id !== selectedSynapseId));
                      setSelectedSynapseId(null);
                    }}
                    className="bg-rose-100 hover:bg-rose-200 text-rose-700 border-2 border-rose-400 p-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" /> Remove synapse
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center py-6 text-slate-400 text-center">
              <Info className="w-10 h-10 mb-2 opacity-50" />
              <p className="text-xs font-bold">Nothing selected.</p>
              <p className="text-[10px] max-w-[180px] mt-1 font-medium text-slate-500">
                Click a neuron or a connection to inspect and adjust it.
              </p>
            </div>
          )}
        </div>

        {/* Oscilloscope */}
        <div className="bg-slate-950 border-4 border-slate-900 rounded-3xl p-5 shadow-[4px_4px_0px_0px_rgba(15,23,42,1)] flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <h4 className="text-xs font-black text-white flex items-center gap-1.5 font-mono">
              <Activity className="w-4 h-4 text-emerald-400" />
              MEMBRANE PROBE
            </h4>
            <span className="text-[9px] font-mono font-bold bg-slate-800 text-slate-300 px-1.5 py-0.5 rounded">Vm (mV)</span>
          </div>

          {selectedNode ? (
            <div className="flex flex-col gap-2">
              <div className="h-28 bg-slate-900 rounded-lg relative overflow-hidden border border-slate-800">
                <svg className="w-full h-full" viewBox={`0 0 ${SCOPE_W} ${SCOPE_H}`} preserveAspectRatio="none">
                  {/* Threshold and rest are drawn in the SAME coordinate space
                      as the trace, so they always line up with it. */}
                  <line x1="0" y1={scopeY(V_THRESH_MV)} x2={SCOPE_W} y2={scopeY(V_THRESH_MV)}
                        stroke="#ef4444" strokeWidth="1" strokeDasharray="4,3" opacity="0.7" vectorEffect="non-scaling-stroke" />
                  <line x1="0" y1={scopeY(V_REST_MV)} x2={SCOPE_W} y2={scopeY(V_REST_MV)}
                        stroke="#475569" strokeWidth="1" vectorEffect="non-scaling-stroke" />
                  <line x1="0" y1={scopeY(V_AHP_MV)} x2={SCOPE_W} y2={scopeY(V_AHP_MV)}
                        stroke="#334155" strokeWidth="1" strokeDasharray="2,4" vectorEffect="non-scaling-stroke" />

                  {/* A spike: LIF does not model the action-potential waveform,
                      it only records that one happened — so we draw it as the
                      vertical event it is, up to +40 mV off the top of scale. */}
                  {scope.map((s, i) =>
                    s.spiked ? (
                      <line
                        key={`sp-${i}`}
                        x1={(i / (maxHistoryPoints - 1)) * SCOPE_W}
                        y1={scopeY(V_THRESH_MV)}
                        x2={(i / (maxHistoryPoints - 1)) * SCOPE_W}
                        y2={0}
                        stroke="#fbbf24"
                        strokeWidth="1.5"
                        vectorEffect="non-scaling-stroke"
                      />
                    ) : null
                  )}

                  {scope.length > 1 && (
                    <polyline
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                      points={scope
                        .map((s, i) => `${(i / (maxHistoryPoints - 1)) * SCOPE_W},${scopeY(s.mv)}`)
                        .join(" ")}
                    />
                  )}
                </svg>

                <span className="absolute right-1 text-[8px] font-mono text-red-400 font-bold" style={{ top: `${(scopeY(V_THRESH_MV) / SCOPE_H) * 100}%`, transform: "translateY(-100%)" }}>
                  threshold {V_THRESH_MV} mV
                </span>
                <span className="absolute right-1 text-[8px] font-mono text-slate-500 font-bold" style={{ top: `${(scopeY(V_REST_MV) / SCOPE_H) * 100}%` }}>
                  rest {V_REST_MV} mV
                </span>
                <span className="absolute left-1 top-0.5 text-[8px] font-mono text-amber-400 font-bold">
                  ↑ spike (peaks ~{V_PEAK_MV} mV)
                </span>
              </div>
              <div className="flex justify-between items-center text-[10px] text-slate-400 font-mono font-bold">
                <span className="truncate">{selectedNode.name}</span>
                <span className="text-emerald-400">{Math.round(toMv(selectedNode.v, selectedNode.threshold))} mV</span>
              </div>
              <p className="text-[9px] text-slate-500 font-medium leading-snug">
                Integrate-and-fire models don't reproduce the spike's shape — they record that threshold was crossed, then reset the
                cell to about {V_AHP_MV} mV.
              </p>
            </div>
          ) : (
            <div className="h-28 bg-slate-900 rounded-lg flex items-center justify-center border border-slate-800 text-slate-500 text-[10px] font-semibold text-center p-4">
              Select a neuron to attach the probe and watch its membrane potential.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
