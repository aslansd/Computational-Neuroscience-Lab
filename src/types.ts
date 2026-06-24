export type NeuronType = 'excitatory' | 'inhibitory' | 'pacemaker' | 'input' | 'output';

export interface Neuron {
  id: string;
  name: string;
  type: NeuronType;
  x: number;
  y: number;
  v: number;               // Current membrane potential (0 to 100)
  threshold: number;       // Trigger threshold (usually 100)
  leak: number;            // Leak rate (amount subtracted per tick, e.g., 2)
  refractoryTimer: number; // Remaining ticks of refractory state
  refractoryDuration: number; // Length of refractory state in ticks (e.g. 15)
  pacemakerInterval: number;  // For pacemakers, how many ticks between spontaneous fires
  pacemakerTimer: number;     // Remaining ticks until pacemaker fires
  biasCurrent: number;     // Continuous injection current per tick
  lastFired: number;       // Timestamp of last fire (for animation effects)
}

export interface Synapse {
  id: string;
  from: string;            // Source neuron ID
  to: string;              // Destination neuron ID
  weight: number;          // Input current when spike arrives (positive or negative)
  delay: number;           // Transmission delay in ticks (default 5)
}

export interface Pulse {
  id: string;
  from: string;
  to: string;
  weight: number;
  step: number;            // Current tick step of transmission
  totalSteps: number;      // Total delay steps
}

export interface Message {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export interface Chapter {
  id: number;
  title: string;
  subtitle: string;
  story: string;
  task: string;
  successCondition: (neurons: Neuron[], synapses: Synapse[], ticksElapsed: number) => boolean;
  successMessage: string;
  initialNodes: Neuron[];
  initialLinks: Synapse[];
  allowedTools: {
    addExcitatory: boolean;
    addInhibitory: boolean;
    addPacemaker: boolean;
    addSynapse: boolean;
    editParams: boolean;
  };
}
