import React, { useState, useEffect, useRef } from "react";
import { Neuron, Synapse, Pulse, Chapter } from "../types";
import { 
  Play, Pause, RefreshCw, PlusCircle, MinusCircle, Zap, 
  Trash2, Link, Sliders, Activity, Info, AlertCircle, Sparkles, CheckCircle2
} from "lucide-react";
import { motion, AnimatePresence } from "motion/react";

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
  onChapterSuccess
}: SimulationCanvasProps) {
  // UI and Interaction State
  const [activeTool, setActiveTool] = useState<'select' | 'addExcitatory' | 'addInhibitory' | 'addPacemaker' | 'addSynapse'>('select');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedSynapseId, setSelectedSynapseId] = useState<string | null>(null);
  const [connectingStartId, setConnectingStartId] = useState<string | null>(null);
  const [simSpeed, setSimSpeed] = useState<number>(1); // Ticks per update loop
  const [isSuccessDismissed, setIsSuccessDismissed] = useState<boolean>(false);
  
  // Dragging state
  const [draggedNodeId, setDraggedNodeId] = useState<string | null>(null);
  const canvasRef = useRef<SVGSVGElement | null>(null);

  // Membrane Potential History for selected neuron (oscilloscope)
  const [potentialHistory, setPotentialHistory] = useState<number[]>([]);
  const maxHistoryPoints = 100;

  // Track firing logs for Hebbian learning
  const lastSpikeTimes = useRef<{ [neuronId: string]: number }>({});

  // Reset dismissed state when chapter changes
  useEffect(() => {
    setIsSuccessDismissed(false);
    setSelectedNodeId(null);
    setSelectedSynapseId(null);
    setConnectingStartId(null);
    setPotentialHistory([]);
    lastSpikeTimes.current = {};
  }, [currentChapter]);

  // Update selected neuron history
  useEffect(() => {
    if (selectedNodeId) {
      const selectedNode = neurons.find(n => n.id === selectedNodeId);
      if (selectedNode) {
        setPotentialHistory(prev => {
          const next = [...prev, selectedNode.v];
          if (next.length > maxHistoryPoints) {
            next.shift();
          }
          return next;
        });
      }
    } else {
      setPotentialHistory([]);
    }
  }, [ticksElapsed, selectedNodeId, neurons]);

  // Main Simulation Loop
  useEffect(() => {
    if (!isPlaying) return;

    const interval = setInterval(() => {
      // Run N iterations per step for speed settings
      for (let s = 0; s < simSpeed; s++) {
        setTicksElapsed(prevTicks => {
          const nextTicks = prevTicks + 1;

          setNeurons(prevNeurons => {
            // Pre-calculate which neurons are firing in this tick
            const firingStatus: { [id: string]: boolean } = {};
            const updatedNeurons = prevNeurons.map(neuron => {
              let nextV = neuron.v;
              let nextRefractoryTimer = neuron.refractoryTimer;
              let nextPacemakerTimer = neuron.pacemakerTimer;
              let willFire = false;

              // 1. Decrement refractory timer if in refractory state
              if (nextRefractoryTimer > 0) {
                nextRefractoryTimer--;
                nextV = 0; // Hold potential at 0
              } else {
                // 2. Add bias current
                nextV += neuron.biasCurrent;

                // 3. Leak potential back to 0
                if (nextV > 0) {
                  nextV = Math.max(0, nextV - neuron.leak);
                } else if (nextV < 0) {
                  nextV = Math.min(0, nextV + neuron.leak);
                }

                // 4. Pacemaker firing logic
                if (neuron.type === 'pacemaker' && neuron.pacemakerInterval > 0) {
                  nextPacemakerTimer--;
                  if (nextPacemakerTimer <= 0) {
                    nextPacemakerTimer = neuron.pacemakerInterval;
                    nextV = neuron.threshold; // Force fire!
                  }
                }

                // 5. Check fire condition
                if (nextV >= neuron.threshold) {
                  willFire = true;
                  nextV = 0;
                  nextRefractoryTimer = neuron.refractoryDuration;
                  lastSpikeTimes.current[neuron.id] = nextTicks;
                  firingStatus[neuron.id] = true;
                }
              }

              return {
                ...neuron,
                v: Math.max(-50, Math.min(150, nextV)), // bounds check
                refractoryTimer: nextRefractoryTimer,
                pacemakerTimer: nextPacemakerTimer,
                lastFired: willFire ? Date.now() : neuron.lastFired
              };
            });

            // If neurons fired, create pulses
            const newPulses: Pulse[] = [];
            updatedNeurons.forEach(n => {
              if (firingStatus[n.id]) {
                // Find all outgoing synapses
                synapses.forEach(syn => {
                  if (syn.from === n.id) {
                    newPulses.push({
                      id: `pulse-${n.id}-${syn.to}-${nextTicks}-${Math.random().toString(36).substr(2, 4)}`,
                      from: n.id,
                      to: syn.to,
                      weight: syn.weight,
                      step: 0,
                      totalSteps: syn.delay
                    });
                  }
                });
              }
            });

            if (newPulses.length > 0) {
              setPulses(prev => [...prev, ...newPulses]);
            }

            return updatedNeurons;
          });

          // 6. Update travelling pulses
          setPulses(prevPulses => {
            const arrivingPulses: Pulse[] = [];
            const remainingPulses: Pulse[] = [];

            prevPulses.forEach(p => {
              const nextStep = p.step + 1;
              if (nextStep >= p.totalSteps) {
                arrivingPulses.push(p);
              } else {
                remainingPulses.push({
                  ...p,
                  step: nextStep
                });
              }
            });

            // Deliver arriving pulses to target neurons
            if (arrivingPulses.length > 0) {
              setNeurons(prevNeurons => {
                return prevNeurons.map(neuron => {
                  // Sum up all incoming pulse weights arriving at this neuron in this tick
                  const arrivals = arrivingPulses.filter(ap => ap.to === neuron.id);
                  if (arrivals.length === 0 || neuron.refractoryTimer > 0) return neuron;

                  const totalWeight = arrivals.reduce((sum, ap) => sum + ap.weight, 0);
                  let nextV = neuron.v + totalWeight;

                  // Hebbian learning check (Chapter 4)
                  // If Neuron A's pulse arrives at B, and B spikes right after OR is triggered,
                  // we strengthen the connection weight between A and B!
                  if (currentChapter?.id === 4) {
                    arrivals.forEach(pulse => {
                      // Strengthen sound -> drool synapse if food also triggered drool
                      setSynapses(prevSynapses => {
                        return prevSynapses.map(syn => {
                          if (syn.from === pulse.from && syn.to === pulse.to && syn.from === "sound") {
                            // Food neuron is also fired or drool is firing soon
                            const foodSpikeTime = lastSpikeTimes.current["food"] || -999;
                            const soundSpikeTime = lastSpikeTimes.current["sound"] || -999;
                            
                            // If sound fired, and food fired within 15 ticks (pairing!)
                            if (Math.abs(soundSpikeTime - foodSpikeTime) <= 15) {
                              const newWeight = Math.min(120, syn.weight + 20);
                              return { ...syn, weight: newWeight };
                            }
                          }
                          return syn;
                        });
                      });
                    });
                  }

                  return {
                    ...neuron,
                    v: nextV
                  };
                });
              });
            }

            return remainingPulses;
          });

          return nextTicks;
        });
      }
    }, 60);

    return () => clearInterval(interval);
  }, [isPlaying, simSpeed, synapses, currentChapter]);

  // Check Chapter Success
  const isCompleted = currentChapter 
    ? currentChapter.successCondition(neurons, synapses, ticksElapsed)
    : false;

  useEffect(() => {
    if (isCompleted && onChapterSuccess && !isSuccessDismissed) {
      onChapterSuccess();
    }
  }, [isCompleted, isSuccessDismissed]);

  // Interactive node manipulation
  const injectCurrent = (nodeId: string) => {
    setNeurons(prev => prev.map(n => {
      if (n.id === nodeId) {
        // Boost potential past threshold to force an immediate spike!
        return { ...n, v: n.threshold, lastFired: Date.now() };
      }
      return n;
    }));

    // Trigger local simulation tick to calculate spike propagation immediately if paused
    if (!isPlaying) {
      setTimeout(() => {
        setNeurons(prev => prev.map(n => {
          if (n.id === nodeId) {
            // Find synapses
            const newPulses = synapses
              .filter(s => s.from === nodeId)
              .map(s => ({
                id: `pulse-${nodeId}-${s.to}-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
                from: nodeId,
                to: s.to,
                weight: s.weight,
                step: 0,
                totalSteps: s.delay
              }));
            setPulses(p => [...p, ...newPulses]);
            return { ...n, v: 0, refractoryTimer: n.refractoryDuration };
          }
          return n;
        }));
      }, 50);
    }
  };

  // Drag and Drop Logic
  const handleMouseDown = (e: React.MouseEvent, nodeId: string) => {
    e.stopPropagation();
    if (activeTool === 'addSynapse') {
      if (!connectingStartId) {
        setConnectingStartId(nodeId);
      } else if (connectingStartId !== nodeId) {
        // Create synapse from connectingStartId to nodeId
        const exists = synapses.some(s => s.from === connectingStartId && s.to === nodeId);
        if (!exists) {
          const fromNode = neurons.find(n => n.id === connectingStartId);
          // Excitatory is positive weight, Inhibitory is negative weight
          const defaultWeight = fromNode?.type === 'inhibitory' ? -60 : 60;
          const newSynapse: Synapse = {
            id: `syn-${connectingStartId}-${nodeId}-${Date.now()}`,
            from: connectingStartId,
            to: nodeId,
            weight: defaultWeight,
            delay: 10
          };
          setSynapses(prev => [...prev, newSynapse]);
          setSelectedSynapseId(newSynapse.id);
        }
        setConnectingStartId(null);
        setActiveTool('select');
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
    const x = Math.max(40, Math.min(rect.width - 40, e.clientX - rect.left));
    const y = Math.max(40, Math.min(rect.height - 40, e.clientY - rect.top));

    setNeurons(prev => prev.map(n => {
      if (n.id === draggedNodeId) {
        return { ...n, x: Math.round(x), y: Math.round(y) };
      }
      return n;
    }));
  };

  const handleMouseUp = () => {
    setDraggedNodeId(null);
  };

  const handleCanvasClick = (e: React.MouseEvent) => {
    if (!canvasRef.current) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const x = Math.round(e.clientX - rect.left);
    const y = Math.round(e.clientY - rect.top);

    // Deselect
    setSelectedNodeId(null);
    setSelectedSynapseId(null);
    setConnectingStartId(null);

    // Check if adding neuron
    if (activeTool === 'addExcitatory' || activeTool === 'addInhibitory' || activeTool === 'addPacemaker') {
      const type = activeTool === 'addExcitatory' ? 'excitatory' : activeTool === 'addInhibitory' ? 'inhibitory' : 'pacemaker';
      const count = neurons.filter(n => n.type === type).length + 1;
      const label = type === 'excitatory' ? `Excitatory ${count}` : type === 'inhibitory' ? `Inhibitory ${count}` : `Pacemaker ${count}`;

      const newNeuron: Neuron = {
        id: `node-${Date.now()}`,
        name: label,
        type: type,
        x,
        y,
        v: 0,
        threshold: 100,
        leak: type === 'pacemaker' ? 1 : 2,
        refractoryTimer: 0,
        refractoryDuration: 15,
        pacemakerInterval: type === 'pacemaker' ? 30 : 0,
        pacemakerTimer: type === 'pacemaker' ? 30 : 0,
        biasCurrent: 0,
        lastFired: 0
      };

      setNeurons(prev => [...prev, newNeuron]);
      setSelectedNodeId(newNeuron.id);
      setActiveTool('select');
    }
  };

  // Synapse weight modifier
  const toggleSynapseSign = (synId: string) => {
    setSynapses(prev => prev.map(s => {
      if (s.id === synId) {
        const newWeight = s.weight * -1; // Flip excitation/inhibition
        return { ...s, weight: newWeight };
      }
      return s;
    }));
  };

  // Preset loaders for Free Sandbox
  const loadPreset = (presetName: 'cpg' | 'chain' | 'epilepsy') => {
    if (presetName === 'cpg') {
      // 3-node ring mutual inhibition
      const nodes: Neuron[] = [
        { id: "p1", name: "Oscillator A", type: "inhibitory", x: 300, y: 150, v: 0, threshold: 80, leak: 1, refractoryTimer: 0, refractoryDuration: 15, pacemakerInterval: 0, pacemakerTimer: 0, biasCurrent: 5, lastFired: 0 },
        { id: "p2", name: "Oscillator B", type: "inhibitory", x: 450, y: 300, v: 0, threshold: 80, leak: 1, refractoryTimer: 0, refractoryDuration: 15, pacemakerInterval: 0, pacemakerTimer: 0, biasCurrent: 5, lastFired: 0 },
        { id: "p3", name: "Oscillator C", type: "inhibitory", x: 150, y: 300, v: 0, threshold: 80, leak: 1, refractoryTimer: 0, refractoryDuration: 15, pacemakerInterval: 0, pacemakerTimer: 0, biasCurrent: 5, lastFired: 0 }
      ];
      const links: Synapse[] = [
        { id: "pl1", from: "p1", to: "p2", weight: -100, delay: 10 },
        { id: "pl2", from: "p2", to: "p3", weight: -100, delay: 10 },
        { id: "pl3", from: "p3", to: "p1", weight: -100, delay: 10 }
      ];
      setNeurons(nodes);
      setSynapses(links);
      setPulses([]);
    } else if (presetName === 'chain') {
      // Feedforward chain
      const nodes: Neuron[] = [
        { id: "ch1", name: "Sensor", type: "pacemaker", x: 100, y: 250, v: 0, threshold: 100, leak: 2, refractoryTimer: 0, refractoryDuration: 15, pacemakerInterval: 40, pacemakerTimer: 40, biasCurrent: 0, lastFired: 0 },
        { id: "ch2", name: "Interneuron 1", type: "excitatory", x: 260, y: 250, v: 0, threshold: 100, leak: 2, refractoryTimer: 0, refractoryDuration: 15, pacemakerInterval: 0, pacemakerTimer: 0, biasCurrent: 0, lastFired: 0 },
        { id: "ch3", name: "Interneuron 2", type: "excitatory", x: 420, y: 250, v: 0, threshold: 100, leak: 2, refractoryTimer: 0, refractoryDuration: 15, pacemakerInterval: 0, pacemakerTimer: 0, biasCurrent: 0, lastFired: 0 },
        { id: "ch4", name: "Motor Output", type: "output", x: 580, y: 250, v: 0, threshold: 100, leak: 2, refractoryTimer: 0, refractoryDuration: 15, pacemakerInterval: 0, pacemakerTimer: 0, biasCurrent: 0, lastFired: 0 }
      ];
      const links: Synapse[] = [
        { id: "cl1", from: "ch1", to: "ch2", weight: 110, delay: 12 },
        { id: "cl2", from: "ch2", to: "ch3", weight: 110, delay: 12 },
        { id: "cl3", from: "ch3", to: "ch4", weight: 110, delay: 12 }
      ];
      setNeurons(nodes);
      setSynapses(links);
      setPulses([]);
    } else if (presetName === 'epilepsy') {
      // Feedback inhibition
      const nodes: Neuron[] = [
        { id: "ep1", name: "Pyramidal (EX)", type: "excitatory", x: 250, y: 250, v: 0, threshold: 90, leak: 1, refractoryTimer: 0, refractoryDuration: 10, pacemakerInterval: 0, pacemakerTimer: 0, biasCurrent: 6, lastFired: 0 },
        { id: "ep2", name: "Interneuron (IN)", type: "inhibitory", x: 450, y: 250, v: 0, threshold: 100, leak: 2, refractoryTimer: 0, refractoryDuration: 15, pacemakerInterval: 0, pacemakerTimer: 0, biasCurrent: 0, lastFired: 0 }
      ];
      const links: Synapse[] = [
        { id: "el1", from: "ep1", to: "ep2", weight: 120, delay: 8 },  // EX excites IN
        { id: "el2", from: "ep2", to: "ep1", weight: -150, delay: 8 }  // IN inhibits EX back!
      ];
      setNeurons(nodes);
      setSynapses(links);
      setPulses([]);
    }
    setTicksElapsed(0);
    setSelectedNodeId(null);
    setSelectedSynapseId(null);
  };

  const selectedNode = neurons.find(n => n.id === selectedNodeId);
  const selectedSynapse = synapses.find(s => s.id === selectedSynapseId);

  return (
    <div className="flex flex-col lg:flex-row gap-6 w-full items-stretch">
      {/* Simulation Board & Main Canvas */}
      <div className="flex-1 flex flex-col bg-white border-4 border-slate-900 rounded-3xl shadow-[6px_6px_0px_0px_rgba(15,23,42,1)] overflow-hidden">
        {/* Canvas Toolbar Header */}
        <div className="bg-amber-100 border-b-4 border-slate-900 p-4 flex flex-wrap justify-between items-center gap-3">
          {/* Playback Controls */}
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsPlaying(!isPlaying)}
              className={`p-2.5 rounded-xl border-3 border-slate-900 shadow-[2px_2px_0px_0px_rgba(15,23,42,1)] font-bold text-slate-900 hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_rgba(15,23,42,1)] transition-all cursor-pointer ${
                isPlaying ? "bg-amber-400" : "bg-emerald-400"
              }`}
              title={isPlaying ? "Pause Simulation" : "Start Simulation"}
            >
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5" />}
            </button>
            <button
              onClick={() => {
                setTicksElapsed(0);
                setPulses([]);
                if (currentChapter) {
                  setNeurons(JSON.parse(JSON.stringify(currentChapter.initialNodes)));
                  setSynapses(JSON.parse(JSON.stringify(currentChapter.initialLinks)));
                } else {
                  setNeurons([]);
                  setSynapses([]);
                }
              }}
              className="p-2.5 bg-rose-300 hover:bg-rose-400 text-slate-900 rounded-xl border-3 border-slate-900 shadow-[2px_2px_0px_0px_rgba(15,23,42,1)] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-[1px_1px_0px_0px_rgba(15,23,42,1)] transition-all cursor-pointer"
              title="Reset State"
            >
              <RefreshCw className="w-5 h-5" />
            </button>
            <div className="bg-slate-950 text-emerald-400 font-mono px-3 py-1.5 rounded-lg border-2 border-slate-900 text-xs shadow-inner">
              TICK: {ticksElapsed}
            </div>
          </div>

          {/* Sandbox Presets (Only if no chapter is active, meaning we are in free-play sandbox) */}
          {!currentChapter && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-700">Lab Presets:</span>
              <button
                onClick={() => loadPreset('cpg')}
                className="bg-purple-200 hover:bg-purple-300 px-2.5 py-1 text-xs rounded-lg border-2 border-slate-900 font-semibold cursor-pointer"
              >
                ♻️ Oscillator (CPG)
              </button>
              <button
                onClick={() => loadPreset('chain')}
                className="bg-yellow-200 hover:bg-yellow-300 px-2.5 py-1 text-xs rounded-lg border-2 border-slate-900 font-semibold cursor-pointer"
              >
                ⚡ Feedforward Chain
              </button>
              <button
                onClick={() => loadPreset('epilepsy')}
                className="bg-red-200 hover:bg-red-300 px-2.5 py-1 text-xs rounded-lg border-2 border-slate-900 font-semibold cursor-pointer"
              >
                🧠 Feedback Loop
              </button>
            </div>
          )}

          {/* Speed settings */}
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-slate-700">Speed:</span>
            {[1, 2, 4].map(spd => (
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

        {/* Builder Toolbar Options */}
        <div className="bg-slate-900 px-4 py-2 flex items-center gap-2 overflow-x-auto select-none border-b-2 border-slate-900">
          <span className="text-white text-xs font-mono uppercase mr-2 opacity-60">Tools:</span>
          
          {/* Select Tool */}
          <button
            onClick={() => { setActiveTool('select'); setConnectingStartId(null); }}
            className={`px-3 py-1 rounded-lg font-bold text-xs border-2 cursor-pointer ${
              activeTool === 'select' 
                ? "bg-amber-400 text-slate-950 border-amber-500" 
                : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
            }`}
          >
            Pointer / Drag
          </button>

          {/* Excitatory Tool */}
          {(!currentChapter || currentChapter.allowedTools.addExcitatory) && (
            <button
              onClick={() => { setActiveTool('addExcitatory'); setConnectingStartId(null); }}
              className={`px-3 py-1 rounded-lg font-bold text-xs border-2 flex items-center gap-1 cursor-pointer ${
                activeTool === 'addExcitatory' 
                  ? "bg-emerald-400 text-slate-950 border-emerald-500" 
                  : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5" /> +Excitatory Node
            </button>
          )}

          {/* Inhibitory Tool */}
          {(!currentChapter || currentChapter.allowedTools.addInhibitory) && (
            <button
              onClick={() => { setActiveTool('addInhibitory'); setConnectingStartId(null); }}
              className={`px-3 py-1 rounded-lg font-bold text-xs border-2 flex items-center gap-1 cursor-pointer ${
                activeTool === 'addInhibitory' 
                  ? "bg-sky-400 text-slate-950 border-sky-500" 
                  : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
              }`}
            >
              <MinusCircle className="w-3.5 h-3.5" /> -Inhibitory Node
            </button>
          )}

          {/* Pacemaker Tool */}
          {(!currentChapter || currentChapter.allowedTools.addPacemaker) && (
            <button
              onClick={() => { setActiveTool('addPacemaker'); setConnectingStartId(null); }}
              className={`px-3 py-1 rounded-lg font-bold text-xs border-2 flex items-center gap-1 cursor-pointer ${
                activeTool === 'addPacemaker' 
                  ? "bg-indigo-400 text-slate-950 border-indigo-500" 
                  : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Pacemaker Node
            </button>
          )}

          {/* Synapse Connection Tool */}
          {(!currentChapter || currentChapter.allowedTools.addSynapse) && (
            <button
              onClick={() => { setActiveTool('addSynapse'); setConnectingStartId(null); }}
              className={`px-3 py-1 rounded-lg font-bold text-xs border-2 flex items-center gap-1 cursor-pointer ${
                activeTool === 'addSynapse' 
                  ? "bg-amber-300 text-slate-950 border-amber-400" 
                  : "bg-slate-800 text-slate-300 border-slate-700 hover:bg-slate-700"
              }`}
            >
              <Link className="w-3.5 h-3.5" /> Add Synapse (A→B)
            </button>
          )}
        </div>

        {/* Sandbox Canvas Box */}
        <div className="relative flex-1 bg-amber-50/20 h-[480px] w-full select-none cursor-crosshair">
          {/* Success Banner Overlay */}
          <AnimatePresence>
            {isCompleted && !isSuccessDismissed && (
              <motion.div 
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                className="absolute top-4 left-4 right-4 z-20 bg-emerald-100 border-4 border-slate-900 rounded-2xl p-4 shadow-[4px_4px_0px_0px_rgba(15,23,42,1)] flex flex-col md:flex-row items-center gap-4"
              >
                <div className="bg-emerald-400 p-2 rounded-full border-2 border-slate-900">
                  <CheckCircle2 className="w-8 h-8 text-slate-900 animate-pulse" />
                </div>
                <div className="flex-1 text-center md:text-left">
                  <h4 className="text-lg font-black text-slate-900">Chapter Complete! 🎉</h4>
                  <p className="text-sm font-semibold text-slate-700 mt-1">{currentChapter?.successMessage}</p>
                </div>
                <button
                  onClick={() => setIsSuccessDismissed(true)}
                  className="bg-slate-900 hover:bg-slate-800 text-white font-bold px-4 py-2 rounded-xl text-xs cursor-pointer border-2 border-slate-900"
                >
                  Keep Playing
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Guide Overlay when building a synapse */}
          {connectingStartId && (
            <div className="absolute top-4 left-4 bg-yellow-200 border-2 border-slate-900 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-800 z-10 shadow-md">
              🔗 Clicking neuron "{neurons.find(n => n.id === connectingStartId)?.name}". Now click the DESTINATION neuron!
            </div>
          )}

          {/* Main SVG Simulation Canvas */}
          <svg
            ref={canvasRef}
            className="w-full h-full"
            onClick={handleCanvasClick}
            onMouseMove={handleMouseMove}
            onMouseUp={handleMouseUp}
            onMouseLeave={handleMouseUp}
          >
            {/* Blueprint Grid Pattern */}
            <defs>
              <pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse">
                <path d="M 40 0 L 0 0 0 40" fill="none" stroke="rgba(15,23,42,0.06)" strokeWidth="1.5" />
                <circle cx="0" cy="0" r="1.5" fill="rgba(15,23,42,0.15)" />
              </pattern>
              
              {/* Arrow markers for excitatory and inhibitory synapses */}
              <marker
                id="arrow-excitatory"
                viewBox="0 0 10 10"
                refX="26"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#10b981" />
              </marker>

              <marker
                id="arrow-inhibitory"
                viewBox="0 0 10 10"
                refX="26"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8" />
              </marker>
            </defs>

            {/* Grid Background */}
            <rect width="100%" height="100%" fill="url(#grid)" />

            {/* Render Synapse Connections */}
            {synapses.map(syn => {
              const fromNode = neurons.find(n => n.id === syn.from);
              const toNode = neurons.find(n => n.id === syn.to);
              if (!fromNode || !toNode) return null;

              // Calculate direction vectors to draw beautiful direct arrows
              const dx = toNode.x - fromNode.x;
              const dy = toNode.y - fromNode.y;
              const len = Math.sqrt(dx * dx + dy * dy);
              if (len === 0) return null;

              // Shorten line slightly to keep nodes and synapses distinct
              const padStart = 32;
              const padEnd = 32;
              const startX = fromNode.x + (dx / len) * padStart;
              const startY = fromNode.y + (dy / len) * padStart;
              const endX = toNode.x - (dx / len) * padEnd;
              const endY = toNode.y - (dy / len) * padEnd;

              const isExcitatory = syn.weight >= 0;
              const isSelected = selectedSynapseId === syn.id;
              
              // Synapse path description (glowing lines)
              return (
                <g key={syn.id}>
                  {/* Invisible fat line for easy hover clicking */}
                  <line
                    x1={startX}
                    y1={startY}
                    x2={endX}
                    y2={endY}
                    stroke="transparent"
                    strokeWidth="15"
                    className="cursor-pointer"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSelectedSynapseId(syn.id);
                      setSelectedNodeId(null);
                    }}
                  />

                  {/* Visual Connection line */}
                  <line
                    x1={startX}
                    y1={startY}
                    x2={endX}
                    y2={endY}
                    stroke={isSelected ? "#f59e0b" : isExcitatory ? "#10b981" : "#38bdf8"}
                    strokeWidth={isSelected ? "4" : "3"}
                    strokeDasharray={!isExcitatory ? "5,4" : undefined}
                    markerEnd={`url(#arrow-${isExcitatory ? 'excitatory' : 'inhibitory'})`}
                  />

                  {/* Synapse sign bubble (+ or -) */}
                  <g 
                    transform={`translate(${(startX + endX) / 2}, ${(startY + endY) / 2})`}
                    className="cursor-pointer select-none"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSynapseSign(syn.id);
                    }}
                  >
                    <circle 
                      r="10" 
                      fill={isExcitatory ? "#d1fae5" : "#e0f2fe"} 
                      stroke={isExcitatory ? "#10b981" : "#38bdf8"} 
                      strokeWidth="2" 
                    />
                    <text
                      y="3.5"
                      textAnchor="middle"
                      className="text-xs font-black fill-slate-900"
                    >
                      {isExcitatory ? `+${Math.round(syn.weight)}` : Math.round(syn.weight)}
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Render Moving Action Potential Pulses */}
            {pulses.map(pulse => {
              const fromNode = neurons.find(n => n.id === pulse.from);
              const toNode = neurons.find(n => n.id === pulse.to);
              if (!fromNode || !toNode) return null;

              // Calculate linear position based on progress steps
              const ratio = pulse.step / pulse.totalSteps;
              const px = fromNode.x + (toNode.x - fromNode.x) * ratio;
              const py = fromNode.y + (toNode.y - fromNode.y) * ratio;

              const isExcitatory = pulse.weight >= 0;

              return (
                <circle
                  key={pulse.id}
                  cx={px}
                  cy={py}
                  r="7"
                  fill={isExcitatory ? "#34d399" : "#38bdf8"}
                  stroke="#0f172a"
                  strokeWidth="1.5"
                  className="animate-pulse"
                />
              );
            })}

            {/* Render Neuron Nodes */}
            {neurons.map(node => {
              const isSelected = selectedNodeId === node.id;
              const isSpiking = (Date.now() - node.lastFired) < 180;
              const isRefractory = node.refractoryTimer > 0;
              
              // Compute potential fill ratio
              const chargeRatio = Math.max(0, Math.min(1, node.v / node.threshold));

              // Color definitions for visual types
              let colorBg = "bg-white";
              let strokeColor = "#0f172a";
              let chargeColor = "rgba(16, 185, 129, 0.25)"; // green-ish EPSP

              if (node.type === 'inhibitory') {
                chargeColor = "rgba(56, 189, 248, 0.25)"; // cool blue IPSP
              } else if (node.type === 'pacemaker') {
                chargeColor = "rgba(129, 140, 248, 0.25)"; // indigo pacemaker
              } else if (node.type === 'output') {
                chargeColor = "rgba(245, 158, 11, 0.25)"; // amber target
              }

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onMouseDown={(e) => handleMouseDown(e, node.id)}
                  className="cursor-pointer group select-none"
                >
                  {/* Action Potential Blast Ring (Yellow Halo) */}
                  {isSpiking && (
                    <circle
                      r="40"
                      fill="none"
                      stroke="#f59e0b"
                      strokeWidth="5"
                      className="animate-ping"
                      style={{ transformOrigin: "center" }}
                    />
                  )}

                  {/* Outer Core Circle */}
                  <circle
                    r="28"
                    fill={isSpiking ? "#fbbf24" : isRefractory ? "#f1f5f9" : "#ffffff"}
                    stroke={isSelected ? "#f59e0b" : strokeColor}
                    strokeWidth={isSelected ? "4" : "3"}
                    className="transition-colors duration-100"
                  />

                  {/* Charge/Membrane Potential Level Fill (Radial sweep/expansion effect) */}
                  {!isRefractory && !isSpiking && (
                    <circle
                      r={25 * chargeRatio}
                      fill={chargeColor}
                      pointerEvents="none"
                    />
                  )}

                  {/* Cartoonish Faces & Eyes (Nicky Case style!) */}
                  {isSpiking ? (
                    // Firing face: ^ _ ^ happy happy spikes!
                    <g transform="translate(0, -2)">
                      <path d="M -8 -3 Q -5 -7 -2 -3" fill="none" stroke="#0f172a" strokeWidth="2.5" />
                      <path d="M 2 -3 Q 5 -7 8 -3" fill="none" stroke="#0f172a" strokeWidth="2.5" />
                      <path d="M -5 5 Q 0 8 5 5" fill="none" stroke="#0f172a" strokeWidth="2.5" />
                    </g>
                  ) : isRefractory ? (
                    // Resting/Refractory face: sleeping o_o or zZz
                    <g transform="translate(0, -2)">
                      <line x1="-7" y1="-3" x2="-3" y2="-3" stroke="#94a3b8" strokeWidth="2" />
                      <line x1="3" y1="-3" x2="7" y2="-3" stroke="#94a3b8" strokeWidth="2" />
                      <line x1="-3" y1="4" x2="3" y2="4" stroke="#94a3b8" strokeWidth="2" />
                      {/* Floating Zzz */}
                      <text x="12" y="-12" className="text-[10px] font-black fill-slate-400 animate-pulse">Zz</text>
                    </g>
                  ) : (
                    // Regular charging face: wide awake looking around
                    <g transform="translate(0, -2)">
                      {/* Left Eye */}
                      <circle cx="-6" cy="-3" r="3" fill="#0f172a" />
                      {/* Right Eye */}
                      <circle cx="6" cy="-3" r="3" fill="#0f172a" />
                      {/* Smiling Mouth */}
                      <path d="M -4 4 Q 0 7 4 4" fill="none" stroke="#0f172a" strokeWidth="1.5" />
                    </g>
                  )}

                  {/* Pacemaker icon on top right */}
                  {node.type === 'pacemaker' && (
                    <g transform="translate(18, -18)">
                      <circle r="7" fill="#818cf8" stroke="#0f172a" strokeWidth="1.5" />
                      <path d="M 18 -21 L 18 -15 L 21 -15" fill="none" stroke="#0f172a" strokeWidth="1" />
                    </g>
                  )}

                  {/* Inhibitory node badge (-) */}
                  {node.type === 'inhibitory' && (
                    <g transform="translate(-18, -18)">
                      <circle r="7" fill="#38bdf8" stroke="#0f172a" strokeWidth="1.5" />
                      <line x1="-21" y1="-18" x2="-15" y2="-18" stroke="#0f172a" strokeWidth="2" />
                    </g>
                  )}

                  {/* Node Label Card */}
                  <g transform="translate(0, 42)">
                    <rect
                      x="-50"
                      y="-10"
                      width="100"
                      height="18"
                      rx="4"
                      fill="#f8fafc"
                      stroke="#0f172a"
                      strokeWidth="1.5"
                    />
                    <text
                      textAnchor="middle"
                      y="2"
                      className="text-[9px] font-black fill-slate-900 font-sans"
                    >
                      {node.name}
                    </text>
                  </g>

                  {/* Potential indicator number */}
                  <text
                    textAnchor="middle"
                    y="24"
                    className="text-[8px] font-mono font-bold fill-slate-500 bg-white"
                  >
                    V: {Math.round(node.v)}%
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>

      {/* Side Control Board & Oscilloscope Panel */}
      <div className="w-full lg:w-80 flex flex-col gap-6">
        {/* Selection Inspector / Controls Card */}
        <div className="bg-white border-4 border-slate-900 rounded-3xl p-5 shadow-[4px_4px_0px_0px_rgba(15,23,42,1)] flex flex-col gap-4">
          <div className="border-b-2 border-slate-200 pb-2 flex items-center justify-between">
            <h3 className="font-extrabold text-slate-900 flex items-center gap-2">
              <Sliders className="w-5 h-5 text-indigo-500" />
              Inspector Panel
            </h3>
            {selectedNodeId && (
              <button
                onClick={() => injectCurrent(selectedNodeId)}
                className="bg-amber-400 hover:bg-amber-500 text-slate-900 px-2.5 py-1 text-xs rounded-lg border-2 border-slate-900 font-bold flex items-center gap-1 cursor-pointer"
                title="Inject current to spike immediately!"
              >
                <Zap className="w-3 h-3 fill-slate-900" /> STIMULATE
              </button>
            )}
          </div>

          {selectedNode ? (
            <div className="flex flex-col gap-4">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase font-mono">Neuron Selected</span>
                <h4 className="text-lg font-black text-slate-800">{selectedNode.name}</h4>
                <div className="flex items-center gap-2 mt-1">
                  <span className={`text-xs px-2.5 py-0.5 rounded-full font-bold border ${
                    selectedNode.type === 'inhibitory' 
                      ? "bg-sky-100 text-sky-800 border-sky-300"
                      : selectedNode.type === 'pacemaker'
                      ? "bg-indigo-100 text-indigo-800 border-indigo-300"
                      : "bg-emerald-100 text-emerald-800 border-emerald-300"
                  }`}>
                    {selectedNode.type.toUpperCase()}
                  </span>
                </div>
              </div>

              {/* Slider for Bias/Input Current (Continuous stimulus) */}
              {(!currentChapter || currentChapter.allowedTools.editParams) && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-slate-700">Stimulus Current (I_inj)</span>
                    <span className="font-mono text-indigo-600 font-bold">+{selectedNode.biasCurrent}</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="15"
                    step="1"
                    value={selectedNode.biasCurrent}
                    onChange={(e) => {
                      const val = parseInt(e.target.value);
                      setNeurons(prev => prev.map(n => n.id === selectedNode.id ? { ...n, biasCurrent: val } : n));
                    }}
                    className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-200 rounded-lg appearance-none"
                  />
                  <p className="text-[10px] text-slate-500 font-medium">Constant electrical current injected into the cell body.</p>
                </div>
              )}

              {/* Slider for Leakage rate */}
              {(!currentChapter || currentChapter.allowedTools.editParams) && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-slate-700">Membrane Leakage (g_leak)</span>
                    <span className="font-mono text-indigo-600 font-bold">-{selectedNode.leak} / tick</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="8"
                    step="1"
                    value={selectedNode.leak}
                    onChange={(e) => {
                      const val = parseInt(e.target.value);
                      setNeurons(prev => prev.map(n => n.id === selectedNode.id ? { ...n, leak: val } : n));
                    }}
                    className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-200 rounded-lg appearance-none"
                  />
                  <p className="text-[10px] text-slate-500 font-medium">Resistance speed of charge draining back to rest potential.</p>
                </div>
              )}

              {/* Pacemaker Interval Slider */}
              {selectedNode.type === 'pacemaker' && (!currentChapter || currentChapter.allowedTools.editParams) && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs font-semibold">
                    <span className="text-slate-700">Pacemaker Rhythm</span>
                    <span className="font-mono text-indigo-600 font-bold">Every {selectedNode.pacemakerInterval} ticks</span>
                  </div>
                  <input
                    type="range"
                    min="15"
                    max="100"
                    step="5"
                    value={selectedNode.pacemakerInterval}
                    onChange={(e) => {
                      const val = parseInt(e.target.value);
                      setNeurons(prev => prev.map(n => n.id === selectedNode.id ? { ...n, pacemakerInterval: val, pacemakerTimer: val } : n));
                    }}
                    className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-200 rounded-lg appearance-none"
                  />
                </div>
              )}

              {/* Delete Node (Sandbox only) */}
              {!currentChapter && (
                <button
                  onClick={() => {
                    setNeurons(prev => prev.filter(n => n.id !== selectedNodeId));
                    setSynapses(prev => prev.filter(s => s.from !== selectedNodeId && s.to !== selectedNodeId));
                    setSelectedNodeId(null);
                  }}
                  className="bg-rose-100 hover:bg-rose-200 text-rose-700 border-2 border-rose-400 p-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 mt-2 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" /> Delete Neuron
                </button>
              )}
            </div>
          ) : selectedSynapse ? (
            <div className="flex flex-col gap-4">
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase font-mono">Synapse Selected</span>
                <h4 className="text-sm font-black text-slate-800">
                  {neurons.find(n => n.id === selectedSynapse.from)?.name || selectedSynapse.from} 
                  {" → "} 
                  {neurons.find(n => n.id === selectedSynapse.to)?.name || selectedSynapse.to}
                </h4>
              </div>

              {/* Synapse Weight slider */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-700">Synaptic Weight (Strength)</span>
                  <span className={`font-mono font-bold ${selectedSynapse.weight >= 0 ? "text-emerald-600" : "text-sky-600"}`}>
                    {selectedSynapse.weight >= 0 ? "+" : ""}{Math.round(selectedSynapse.weight)}
                  </span>
                </div>
                <input
                  type="range"
                  min="-150"
                  max="150"
                  step="10"
                  value={selectedSynapse.weight}
                  disabled={!!currentChapter} // lock in tutorials to prevent hacking
                  onChange={(e) => {
                    const val = parseInt(e.target.value);
                    setSynapses(prev => prev.map(s => s.id === selectedSynapseId ? { ...s, weight: val } : s));
                  }}
                  className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-200 rounded-lg appearance-none disabled:opacity-50"
                />
                <p className="text-[10px] text-slate-500 font-medium">Positive weight increases membrane potential (EXCITATORY), negative weight drops potential (INHIBITORY).</p>
              </div>

              {/* Synaptic Delay */}
              <div className="flex flex-col gap-1.5">
                <div className="flex justify-between text-xs font-semibold">
                  <span className="text-slate-700">Transmission Delay</span>
                  <span className="font-mono text-indigo-600 font-bold">{selectedSynapse.delay} ticks</span>
                </div>
                <input
                  type="range"
                  min="4"
                  max="30"
                  step="2"
                  value={selectedSynapse.delay}
                  disabled={!!currentChapter}
                  onChange={(e) => {
                    const val = parseInt(e.target.value);
                    setSynapses(prev => prev.map(s => s.id === selectedSynapseId ? { ...s, delay: val } : s));
                  }}
                  className="w-full accent-indigo-500 cursor-pointer h-2 bg-slate-200 rounded-lg appearance-none disabled:opacity-50"
                />
                <p className="text-[10px] text-slate-500 font-medium">Time taken for action potential to propagate down the axon.</p>
              </div>

              {/* Toggle Excitation / Inhibition badge */}
              {!currentChapter && (
                <button
                  onClick={() => toggleSynapseSign(selectedSynapse.id)}
                  className="bg-amber-100 hover:bg-amber-200 text-amber-800 border-2 border-amber-400 p-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  Toggle Excitatory / Inhibitory
                </button>
              )}

              {/* Delete Connection */}
              {!currentChapter && (
                <button
                  onClick={() => {
                    setSynapses(prev => prev.filter(s => s.id !== selectedSynapseId));
                    setSelectedSynapseId(null);
                  }}
                  className="bg-rose-100 hover:bg-rose-200 text-rose-700 border-2 border-rose-400 p-2 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" /> Remove Synapse
                </button>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center py-6 text-slate-400 text-center">
              <Info className="w-10 h-10 mb-2 opacity-50" />
              <p className="text-xs font-bold">No component selected.</p>
              <p className="text-[10px] max-w-[180px] mt-1 font-medium text-slate-500">Click on any neuron node or connection axon line to view and tweak parameters!</p>
            </div>
          )}
        </div>

        {/* Live Oscilloscope Oscillating Chart */}
        <div className="bg-slate-950 border-4 border-slate-900 rounded-3xl p-5 shadow-[4px_4px_0px_0px_rgba(15,23,42,1)] flex flex-col gap-3">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <h4 className="text-xs font-black text-white flex items-center gap-1.5 font-mono">
              <Activity className="w-4 h-4 text-emerald-400 animate-pulse" />
              OSCILLOSCOPE PROBE
            </h4>
            <span className="text-[9px] font-mono font-bold bg-slate-800 text-slate-300 px-1.5 py-0.5 rounded">
              Vm (mV)
            </span>
          </div>

          {selectedNode ? (
            <div className="flex flex-col gap-2">
              <div className="h-28 bg-slate-900 rounded-lg relative overflow-hidden border border-slate-800">
                {/* Horizontal Threshold Guideline */}
                <div 
                  className="absolute left-0 right-0 border-t border-dashed border-red-500/50 z-10"
                  style={{ top: `${100 - selectedNode.threshold}%` }}
                >
                  <span className="absolute right-1 text-[8px] font-mono text-red-400 font-bold -top-2">Threshold</span>
                </div>

                {/* Ground potential baseline (0) */}
                <div className="absolute left-0 right-0 border-t border-slate-800 z-0 bottom-[10%]" />

                {/* Oscilloscope Plot line */}
                {potentialHistory.length > 1 && (
                  <svg className="w-full h-full absolute inset-0">
                    <polyline
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="2"
                      points={potentialHistory.map((val, idx) => {
                        const x = (idx / (maxHistoryPoints - 1)) * 320; // scaled width
                        const y = 112 - (val / 110) * 90; // scaled height
                        return `${x},${y}`;
                      }).join(" ")}
                    />
                  </svg>
                )}
              </div>
              <div className="flex justify-between items-center text-[10px] text-slate-400 font-mono font-bold">
                <span>Selected: {selectedNode.name}</span>
                <span className="text-emerald-400">{Math.round(selectedNode.v)} mV</span>
              </div>
            </div>
          ) : (
            <div className="h-28 bg-slate-900 rounded-lg flex items-center justify-center border border-slate-800 text-slate-500 text-[10px] font-semibold text-center p-4">
              Connect a probe by selecting a neuron node to see its electrical membrane waves!
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
