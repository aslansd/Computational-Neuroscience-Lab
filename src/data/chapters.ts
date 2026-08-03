import { Chapter, Neuron } from "../types";

/**
 * Shared defaults so a chapter only has to state what makes it different.
 * `lastFired` is a TICK number now (it used to be a Date.now() timestamp,
 * which made spike animations drift with wall-clock time at 2x/4x speed).
 * 0 means "has never fired".
 */
const NEURON_DEFAULTS: Omit<Neuron, "id" | "name" | "type" | "x" | "y"> = {
  v: 0,
  threshold: 100,
  leak: 2,
  refractoryTimer: 0,
  refractoryDuration: 15,
  pacemakerInterval: 0,
  pacemakerTimer: 0,
  biasCurrent: 0,
  lastFired: 0
};

const n = (
  id: string,
  name: string,
  type: Neuron["type"],
  x: number,
  y: number,
  overrides: Partial<Neuron> = {}
): Neuron => ({ ...NEURON_DEFAULTS, id, name, type, x, y, ...overrides });

export const CHAPTERS: Chapter[] = [
  {
    id: 1,
    title: "The Lonely Neuron",
    subtitle: "Threshold, Leak & the Refractory Period",
    story: `Meet the **neuron**. It's a tiny biological battery. Pumps in its membrane push sodium out and potassium in, and that ion imbalance holds the inside of the cell at about **-70 mV** — its **resting potential**. (Not zero! The sliders in this lab count *upward from rest*, so 0 here means -70 mV.)

But the membrane is **leaky**. Open "leak" channels let charge trickle back out, so any nudge you give it fades away. Push it up by about **15 mV** — to roughly **-55 mV**, the **threshold** — and voltage-gated sodium channels fly open all at once. That's the **spike**, or action potential.

Then two things happen that cartoons usually get wrong. The neuron doesn't settle back to rest — it **undershoots** below it (the **after-hyperpolarisation**, around -75 mV). And for a few milliseconds it's in the **absolute refractory period**: its sodium channels are inactivated, so *no* input can make it fire again, however strong. As it climbs back out it's merely harder to fire — the **relative refractory period**.`,
    task: "Select the neuron, then drag the **Stimulus Current (I_inj)** slider up. To make it fire over and over, your injected current has to beat the leak — so push **I_inj above the leak rate**. Watch what the spike rate does as you push it higher.",
    successCondition: (neurons) => {
      // Repetitive firing happens exactly when the injected current outruns the
      // leak. The old gate also demanded biasCurrent >= 4, which rejected a
      // neuron sitting at I_inj = 3 that was visibly spiking away.
      const cell = neurons[0];
      return !!cell && cell.biasCurrent > cell.leak;
    },
    successMessage:
      "That's it — current in has to beat charge leaking out. Notice that pushing I_inj higher doesn't make the spikes *bigger*, only more **frequent**: an action potential is all-or-nothing. That's why brains encode intensity as **firing rate** (rate coding) rather than amplitude. Plot rate against current and you get a neuron's **f-I curve**.",
    initialNodes: [n("n1", "Neuron Alpha", "excitatory", 400, 250, { leak: 2 })],
    initialLinks: [],
    allowedTools: {
      addExcitatory: false,
      addInhibitory: false,
      addPacemaker: false,
      addSynapse: false,
      editParams: true
    }
  },

  {
    id: 2,
    title: "The Synaptic Bridge",
    subtitle: "Excitation, Inhibition & Summation",
    story: `Neurons talk across a gap about 20 nanometres wide: the **synapse**. A spike arriving at the terminal dumps neurotransmitter across it. **Glutamate** is the brain's main excitatory signal — it opens channels that push the target *up* toward threshold, making an **EPSP**. **GABA** is the main inhibitory one, producing an **IPSP** that pushes down and away.

Here's the part cartoons leave out: **one EPSP is almost never enough**. A single cortical synapse moves its target by well under a millivolt, and the cell needs about 15 mV. A real neuron has to add up **tens to hundreds** of inputs — either many synapses firing at once (**spatial summation**) or the same synapse firing again before the last EPSP has leaked away (**temporal summation**). A neuron is a voting machine, not a domino.

(Not every synapse is chemical, by the way — **gap junctions** wire some neurons together electrically, with almost no delay.)`,
    task: "Use the **Add Synapse** tool to connect **A → B**. Now select A and hit **STIMULATE**. One +60 EPSP won't reach B's threshold of 100 — so make it happen: either **stimulate A twice in quick succession** so two EPSPs summate, or select the connection and **raise its weight**. Get B to spike.",
    successCondition: (neurons, synapses) => {
      // The old version passed the moment a positive-weight synapse existed —
      // even though B had never actually spiked, which is what the success
      // message claimed had happened.
      const edge = synapses.find((s) => s.from === "a" && s.to === "b");
      const b = neurons.find((cell) => cell.id === "b");
      return !!edge && edge.weight > 0 && !!b && b.lastFired > 0;
    },
    successMessage:
      "B spiked. If you did it with two stimulations, you just watched **temporal summation**: the second EPSP landed before the first had leaked away, and together they cleared threshold. This is why a neuron's **membrane time constant** matters so much — it sets how long the cell 'remembers' an input, and therefore how tight a coincidence has to be to count.",
    initialNodes: [
      n("a", "Neuron A", "excitatory", 250, 250, { leak: 1 }),
      n("b", "Neuron B", "output", 550, 250, { leak: 1 })
    ],
    initialLinks: [],
    allowedTools: {
      addExcitatory: false,
      addInhibitory: false,
      addPacemaker: false,
      addSynapse: true,
      editParams: true
    }
  },

  {
    id: 3,
    title: "The Pattern Dancers",
    subtitle: "Rhythm from Cyclic Inhibition",
    story: `Your spinal cord produces a walking rhythm, and your brainstem keeps you breathing while you're unconscious. Some of that timing comes from neurons that *pace themselves* — but a lot of it comes from circuits where **inhibition alone creates the beat**.

Two cells that inhibit **each other** form a **half-center oscillator**: whoever fires first silences the other, and they trade places. That reciprocal pairing is what "**mutual inhibition**" properly refers to. The ring in front of you is its cousin — **cyclic inhibition** — where each neuron silences only the *next* one around the loop, so activity chases itself in one direction.

Either way, silencing isn't enough on its own. Something has to let the suppressed cell **escape**: inhibition wearing off, **post-inhibitory rebound**, **spike-frequency adaptation**, or the inhibitory synapse itself fatiguing. And one more thing is needed: the cells must start out **slightly different**. A perfectly symmetric ring fires in perfect unison forever. Real neurons are never identical, so we've started these three at different voltages.`,
    task: "Press play and watch. The three neurons should hand off around the ring rather than firing together. Select one and watch its trace on the oscilloscope — see it get slammed downward each time its upstream neighbour fires.",
    successCondition: (neurons, synapses, ticksElapsed) => {
      const hasRing =
        synapses.some((s) => s.from === "c1" && s.to === "c2") &&
        synapses.some((s) => s.from === "c2" && s.to === "c3") &&
        synapses.some((s) => s.from === "c3" && s.to === "c1");
      if (!hasRing || ticksElapsed < 90) return false;
      // Require that they are genuinely out of phase, not merely that time passed.
      const fired = neurons.map((cell) => cell.lastFired);
      if (fired.length < 3 || fired.some((t) => t === 0)) return false;
      return Math.max(...fired) - Math.min(...fired) > 8;
    },
    successMessage:
      "No clock, no conductor — just 'no' travelling in a circle, and a rhythm falls out. Circuits like this are called **central pattern generators (CPGs)** and they drive walking, swimming, chewing and breathing. Real ones aren't purely network-driven, though: the **preBötzinger complex** that paces your breathing mixes network inhibition *with* genuine pacemaker neurons, which is part of why breathing is so hard to stop.",
    initialNodes: [
      // Symmetry is broken on purpose. With identical starting voltages all
      // three fire on the very same tick, forever, and there is no rhythm.
      n("c1", "Dancer 1", "inhibitory", 400, 130, { threshold: 80, leak: 1, refractoryDuration: 20, biasCurrent: 4, v: 60 }),
      n("c2", "Dancer 2", "inhibitory", 520, 330, { threshold: 80, leak: 1, refractoryDuration: 20, biasCurrent: 4, v: 30 }),
      n("c3", "Dancer 3", "inhibitory", 280, 330, { threshold: 80, leak: 1, refractoryDuration: 20, biasCurrent: 4, v: 0 })
    ],
    initialLinks: [
      { id: "s1", from: "c1", to: "c2", weight: -120, delay: 10 },
      { id: "s2", from: "c2", to: "c3", weight: -120, delay: 10 },
      { id: "s3", from: "c3", to: "c1", weight: -120, delay: 10 }
    ],
    allowedTools: {
      addExcitatory: false,
      addInhibitory: false,
      addPacemaker: false,
      addSynapse: false,
      editParams: false
    }
  },

  {
    id: 4,
    title: "Hebbian Learning",
    subtitle: "Fire Together, Wire Together — In That Order",
    story: `In 1949 Donald Hebb proposed that when neuron A "repeatedly or persistently takes part in firing" neuron B, the synapse from A to B grows stronger. Note the wording: A has to help *cause* B. **Order matters.**

Real synapses obey **spike-timing-dependent plasticity (STDP)**. If A's signal arrives *just before* B fires, the synapse strengthens (**LTP**). If it arrives *just after*, that same synapse **weakens** (**LTD**). Flip the timing by a few milliseconds and you flip the sign of learning.

Let's condition Pavlov's dog. **Meat (US)** is wired to **Drool** at weight **110** — above threshold, so it fires the cell every time. The **Bell (CS)** starts at weight **15**, far too weak to do anything on its own. Ring the bell *just before* the meat arrives, and the bell's synapse grows.`,
    task: "Hit **🔔 Bell**, then **🍖 Meat** right after — or use the **Pair** button to nail the timing. Repeat about **4 times** and watch the Bell→Drool line thicken past 100. Then try it backwards (Meat *then* Bell) and watch the same synapse get **weaker** instead.",
    successCondition: (_neurons, synapses) => {
      const bellToDrool = synapses.find((s) => s.from === "sound" && s.to === "drool");
      return !!bellToDrool && bellToDrool.weight >= 100;
    },
    successMessage:
      "The Bell can now fire the Drool neuron on its own — a **conditioned response**. In a real synapse the timing detector is the **NMDA receptor**: it's plugged by a magnesium ion that only pops out when the postsynaptic cell is already depolarised, so it opens *only* when glutamate arrival and postsynaptic firing coincide. Keep ringing the bell with no meat and the weight drifts back down — that's **extinction**. (Real salivary conditioning involves whole circuits, not one synapse; this is the mechanism in miniature.)",
    initialNodes: [
      n("sound", "🔔 Bell (CS)", "excitatory", 250, 150),
      n("food", "🍖 Meat (US)", "excitatory", 250, 350),
      n("drool", "🤤 Drool (UR/CR)", "output", 550, 250, { leak: 3 })
    ],
    initialLinks: [
      { id: "l-sound", from: "sound", to: "drool", weight: 15, delay: 12 },
      // The story text used to say 120 while the data said 110. Now they agree.
      { id: "l-food", from: "food", to: "drool", weight: 110, delay: 12 }
    ],
    allowedTools: {
      addExcitatory: false,
      addInhibitory: false,
      addPacemaker: false,
      addSynapse: false,
      editParams: false
    }
  }
];
