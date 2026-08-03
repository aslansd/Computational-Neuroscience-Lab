import { Neuron, Synapse, Pulse } from "./types";

/* ============================================================================
 * BIOPHYSICAL SCALE
 * ----------------------------------------------------------------------------
 * The simulation works in abstract units where 0 = resting potential and
 * `threshold` = spike threshold. That keeps the sliders friendly, but the UI
 * previously labelled those raw numbers "mV", which is wrong: a real neuron
 * rests near -70 mV, not 0 mV.
 *
 * We keep the friendly internal scale and convert to real millivolts only for
 * display, using textbook values for a cortical pyramidal cell.
 * ==========================================================================*/

export const V_REST_MV = -70;   // resting membrane potential
export const V_THRESH_MV = -55; // spike threshold
export const V_AHP_MV = -75;    // after-hyperpolarisation ("undershoot") floor
export const V_PEAK_MV = 40;    // peak of the action potential

/** Convert an internal potential to millivolts for display. */
export function toMv(v: number, threshold: number): number {
  if (threshold <= 0) return V_REST_MV;
  return V_REST_MV + (v / threshold) * (V_THRESH_MV - V_REST_MV);
}

/**
 * Reset potential after a spike. Real neurons do NOT reset to rest — they
 * overshoot *below* it (after-hyperpolarisation), driven by slow K+ channels.
 * -75 mV maps to -1/3 of the threshold distance on the internal scale.
 */
export function resetPotential(threshold: number): number {
  return (threshold * (V_AHP_MV - V_REST_MV)) / (V_THRESH_MV - V_REST_MV);
}

/** Hard bounds so a huge IPSP can't send the trace off to -2000. */
export const V_FLOOR_FACTOR = -0.8; // relative to threshold
export const V_CEIL_FACTOR = 1.5;

/** A "STIMULATE" click injects a brief current pulse of this many thresholds. */
export const STIMULUS_GAIN = 1.6;

/** How many ticks the spike flash / halo stays on screen. */
export const SPIKE_FLASH_TICKS = 4;

/* ============================================================================
 * SPIKE-TIMING-DEPENDENT PLASTICITY (Chapter 4)
 * ----------------------------------------------------------------------------
 * Hebb's rule is CAUSAL and therefore ASYMMETRIC: the presynaptic cell must
 * fire *before* the postsynaptic one ("takes part in firing it"). The old code
 * used Math.abs(dt), which made backward pairing work just as well as forward
 * pairing — the opposite of what both STDP and classical conditioning show.
 * ==========================================================================*/

export const STDP = {
  aPlus: 30,        // max potentiation, for an EPSP that lands right on the spike
  tauPlus: 15,      // ticks — how forgiving the causal (pre-before-post) window is
  aMinus: 20,       // max depression when the EPSP lands AFTER the postsynaptic spike
  tauMinus: 15,
  window: 30,       // ticks — outside this, timing carries no information
  aIdle: 3,         // small depression when an EPSP is never "answered" by a spike
  wMax: 130,
  wMin: 10
};

/**
 * Timing is measured from when the EPSP ARRIVES at the postsynaptic cell
 * (presynaptic spike + axonal delay), not from when the presynaptic soma
 * spiked. That distinction is the whole ballgame here: NMDA-receptor
 * coincidence detection happens at the synapse, so what matters is whether
 * glutamate is already bound when the postsynaptic cell depolarises.
 *
 * Measuring soma-to-soma instead makes backward conditioning (US before CS)
 * look like successful learning, which is exactly the error the original
 * Math.abs(dt) rule produced.
 */
export function stdpDelta(dtFromArrival: number): number {
  if (dtFromArrival >= 0 && dtFromArrival <= STDP.window) {
    return STDP.aPlus * Math.exp(-dtFromArrival / STDP.tauPlus);          // LTP
  }
  if (dtFromArrival < 0 && dtFromArrival >= -STDP.window) {
    return -STDP.aMinus * Math.exp(dtFromArrival / STDP.tauMinus);        // LTD
  }
  return 0;
}

export interface SimState {
  neurons: Neuron[];
  synapses: Synapse[];
  pulses: Pulse[];
  tick: number;
  lastSpike: Record<string, number>;
  /** Tick of the most recent EPSP on each synapse that no spike has answered yet. */
  openArrivals: Record<string, number>;
}

export interface StepOptions {
  /** Neuron ids that received a manual current injection this tick. */
  stimuli?: string[];
  /** Enable the STDP rule (Chapter 4 only). */
  plasticity?: boolean;
}

export interface StepResult extends SimState {
  fired: string[];
  synapsesChanged: boolean;
}

/**
 * Advance the network by exactly one tick.
 *
 * Ordering matters and the original code got it wrong: it applied the leak
 * *after* the input but *before* the threshold test, and delivered synaptic
 * input in a completely separate pass that never tested threshold at all.
 * The consequence was that setting v = threshold (what every "fire this
 * neuron" button did) always landed one leak-step short and never spiked.
 *
 * Correct leaky integrate-and-fire order is: leak -> integrate -> compare.
 */
export function stepSimulation(state: SimState, opts: StepOptions = {}): StepResult {
  const tick = state.tick + 1;
  const { synapses } = state;
  const stimuli = new Set(opts.stimuli ?? []);

  // ---- 1. Advance travelling action potentials, collect the ones arriving now
  const travelling: Pulse[] = [];
  const synapticInput: Record<string, number> = {};
  const arrivedOn: { synapseId: string; to: string }[] = [];

  for (const p of state.pulses) {
    const step = p.step + 1;
    if (step >= p.totalSteps) {
      synapticInput[p.to] = (synapticInput[p.to] ?? 0) + p.weight;
      const syn = synapses.find((x) => x.from === p.from && x.to === p.to);
      if (syn) arrivedOn.push({ synapseId: syn.id, to: p.to });
    } else {
      travelling.push({ ...p, step });
    }
  }

  // ---- 2. Update every neuron
  const fired: string[] = [];

  const neurons = state.neurons.map((n) => {
    let v = n.v;
    let refractoryTimer = n.refractoryTimer;
    let pacemakerTimer = n.pacemakerTimer;
    let spiked = false;

    const reset = resetPotential(n.threshold);

    if (refractoryTimer > 0) {
      // ABSOLUTE refractory period: sodium channels are inactivated, so no
      // amount of input can trigger a second spike. Potential is pinned at
      // the after-hyperpolarisation floor.
      refractoryTimer -= 1;
      v = reset;
    } else {
      // (a) Leak: membrane decays toward rest from either direction.
      if (v > 0) v = Math.max(0, v - n.leak);
      else if (v < 0) v = Math.min(0, v + n.leak);

      // (b) Integrate all currents arriving this tick.
      v += n.biasCurrent;
      v += synapticInput[n.id] ?? 0;
      if (stimuli.has(n.id)) v += n.threshold * STIMULUS_GAIN;

      // (c) Pacemaker neurons have an intrinsic clock (e.g. I_h "funny current").
      if (n.type === "pacemaker" && n.pacemakerInterval > 0) {
        pacemakerTimer -= 1;
        if (pacemakerTimer <= 0) {
          pacemakerTimer = n.pacemakerInterval;
          v = n.threshold;
        }
      }

      // (d) Compare to threshold — AFTER integrating, not before.
      if (v >= n.threshold) {
        spiked = true;
        v = reset;
        refractoryTimer = n.refractoryDuration;
        fired.push(n.id);
      }
    }

    // Clamp on every path, including the synaptic one (the old code left the
    // synaptic delivery unclamped, so a -120 IPSP could drive v to -120).
    v = Math.max(n.threshold * V_FLOOR_FACTOR, Math.min(n.threshold * V_CEIL_FACTOR, v));

    return {
      ...n,
      v,
      refractoryTimer,
      pacemakerTimer,
      lastFired: spiked ? tick : n.lastFired
    };
  });

  // ---- 3. Emit new action potentials down every outgoing axon
  const pulses = travelling;
  for (const id of fired) {
    for (const syn of synapses) {
      if (syn.from !== id) continue;
      pulses.push({
        id: `pulse-${id}-${syn.to}-${tick}-${Math.random().toString(36).slice(2, 6)}`,
        from: id,
        to: syn.to,
        weight: syn.weight,
        step: 0,
        totalSteps: Math.max(1, syn.delay)
      });
    }
  }

  // ---- 4. Plasticity: spike-timing-dependent, and therefore causal
  let nextSynapses = synapses;
  let synapsesChanged = false;
  const lastSpike = { ...state.lastSpike };
  let openArrivals = state.openArrivals;

  if (opts.plasticity) {
    const delta: Record<string, number> = {};
    const open = { ...openArrivals };

    // (a) Every arriving EPSP is paired with the postsynaptic spike BEFORE it
    //     (anti-causal -> LTD) and then left open to pair with the next spike
    //     AFTER it (causal -> LTP). Both contributions apply; the net change is
    //     their sum, which is how nearest-neighbour pair STDP actually works.
    //
    //     Treating these as either/or looked fine when trials were far apart,
    //     but it quietly broke rapid training: a bell ringing 20-odd ticks
    //     after the last drool spike was scored as purely anti-causal and never
    //     got its potentiation, so repeated pairing barely moved the weight.
    for (const a of arrivedOn) {
      const tPost = lastSpike[a.to];
      if (tPost !== undefined && tick - tPost > 0 && tick - tPost <= STDP.window) {
        delta[a.synapseId] = (delta[a.synapseId] ?? 0) + stdpDelta(tPost - tick);
      }
      open[a.synapseId] = tick;
    }

    // (b) A postsynaptic spike potentiates every input that arrived just before it.
    for (const post of fired) {
      for (const syn of synapses) {
        if (syn.to !== post || syn.weight <= 0) continue;
        const tArrival = open[syn.id];
        if (tArrival === undefined) continue;
        const dt = tick - tArrival;
        if (dt >= 0 && dt <= STDP.window) {
          delta[syn.id] = (delta[syn.id] ?? 0) + stdpDelta(dt);
          delete open[syn.id]; // each EPSP is counted once
        }
      }
    }

    // (c) An EPSP that never gets answered slowly weakens the synapse.
    //     This is what lets the conditioned response extinguish.
    for (const synId of Object.keys(open)) {
      if (tick - open[synId] > STDP.window) {
        delta[synId] = (delta[synId] ?? 0) - STDP.aIdle;
        delete open[synId];
      }
    }
    openArrivals = open;

    if (Object.keys(delta).length > 0) {
      nextSynapses = synapses.map((s) => {
        const d = delta[s.id];
        if (!d || s.weight <= 0) return s;
        const w = Math.max(STDP.wMin, Math.min(STDP.wMax, s.weight + d));
        if (w === s.weight) return s;
        synapsesChanged = true;
        return { ...s, weight: w };
      });
    }
  }

  // ---- 5. Record this tick's spike times (after plasticity has read the old ones)
  for (const id of fired) lastSpike[id] = tick;

  return {
    neurons,
    synapses: nextSynapses,
    pulses,
    tick,
    lastSpike,
    openArrivals,
    fired,
    synapsesChanged
  };
}
