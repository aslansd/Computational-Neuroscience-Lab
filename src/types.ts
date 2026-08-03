export type NeuronType = 'excitatory' | 'inhibitory' | 'pacemaker' | 'input' | 'output';

export interface Neuron {
  id: string;
  name: string;
  type: NeuronType;
  x: number;
  y: number;
  /**
   * Membrane potential in abstract units where 0 = the RESTING potential
   * (about -70 mV in a real cell) and `threshold` = the firing threshold
   * (about -55 mV). Goes negative after a spike: that is the
   * after-hyperpolarisation. Use toMv() in neuro.ts to display it honestly.
   */
  v: number;
  threshold: number;          // Firing threshold, in the same units as v
  leak: number;               // Charge lost per tick, pulling v back toward rest
  refractoryTimer: number;    // Ticks left in the ABSOLUTE refractory period
  refractoryDuration: number; // Length of the absolute refractory period, in ticks
  pacemakerInterval: number;  // Pacemakers only: ticks between spontaneous spikes
  pacemakerTimer: number;     // Pacemakers only: ticks until the next spike
  biasCurrent: number;        // Steady injected current, added every tick
  /**
   * Simulation TICK of the most recent spike; 0 means "never fired".
   * This used to hold Date.now(), which made spike animations drift out of
   * step with the simulation at 2x and 4x speed.
   */
  lastFired: number;
}

export interface Synapse {
  id: string;
  from: string;            // Source neuron ID
  to: string;              // Destination neuron ID
  weight: number;          // Input current when spike arrives (positive or negative)
  delay: number;           // Transmission delay in ticks (default 5)
}

/** A manual current injection, fired `delay` ticks from when it was queued. */
export interface StimulusRequest {
  id: string;
  delay: number;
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
