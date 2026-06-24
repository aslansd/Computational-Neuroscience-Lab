import { Chapter, Neuron, Synapse } from "../types";

export const CHAPTERS: Chapter[] = [
  {
    id: 1,
    title: "The Lonely Neuron",
    subtitle: "Understanding Spikes & Leakage",
    story: `Meet the **neuron**. It is a microscopic biological battery! It constantly pumps charged ions in and out, maintaining a **membrane potential** (like an electrical charge). 
    
    But this battery is **leaky**—charges slowly seep out over time. If you inject a little bit of electrical current, it charges up. If that charge crosses a critical **threshold**, it triggers a massive electrical explosion—a **spike** (Action Potential)! After a spike, it resets to zero and rests for a brief **refractory period**.`,
    task: "Inject current into the neuron by dragging the **Continuous Current (I_inj)** slider up. Can you get the neuron to fire **repetitively** (spike continuously)?",
    successCondition: (neurons) => {
      // Success if neuron's bias current is high enough to trigger repetitive firing
      const n = neurons[0];
      return n && n.biasCurrent > n.leak && n.biasCurrent >= 4;
    },
    successMessage: "Fantastic! You've made the neuron fire continuously! In the real brain, neurons use this **firing frequency** (how fast they spike) to encode information—like how loud a sound is or how hard you are pressing a button. This is called **frequency coding**!",
    initialNodes: [
      {
        id: "n1",
        name: "Neuron Alpha",
        type: "excitatory",
        x: 400,
        y: 250,
        v: 0,
        threshold: 100,
        leak: 2,
        refractoryTimer: 0,
        refractoryDuration: 15,
        pacemakerInterval: 0,
        pacemakerTimer: 0,
        biasCurrent: 0,
        lastFired: 0
      }
    ],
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
    subtitle: "Excitation vs. Inhibition",
    story: `Neurons don't live alone. They talk to each other across narrow gaps called **synapses** using chemical keys called neurotransmitters. 
    
    Some neurotransmitters are **Excitatory (+)**—they act like gas pedals, injecting positive charge into the next neuron to help it spike.
    Other neurotransmitters are **Inhibitory (-)**—they act like brakes, dragging the potential down to stop it from firing!`,
    task: "Connect **Neuron A** to the target **Neuron B**. Click the '+' icon on the connection line to make it an **Excitatory (+)** synapse. Then, click Neuron A to make it fire and see if you can trigger a spike in Neuron B!",
    successCondition: (neurons, synapses) => {
      // Target B must receive an excitatory synapse from A with weight > 0
      const edge = synapses.find(s => s.from === "a" && s.to === "b");
      return !!edge && edge.weight > 0;
    },
    successMessage: "Superb connection! A fired, sent a neurotransmitter surge across the synapse, and caused an **Excitatory Post-Synaptic Potential (EPSP)** that crossed B's threshold. You have successfully established a feedforward neural link!",
    initialNodes: [
      {
        id: "a",
        name: "Neuron A",
        type: "excitatory",
        x: 250,
        y: 250,
        v: 0,
        threshold: 100,
        leak: 1,
        refractoryTimer: 0,
        refractoryDuration: 15,
        pacemakerInterval: 0,
        pacemakerTimer: 0,
        biasCurrent: 0,
        lastFired: 0
      },
      {
        id: "b",
        name: "Neuron B",
        type: "output",
        x: 550,
        y: 250,
        v: 0,
        threshold: 100,
        leak: 2,
        refractoryTimer: 0,
        refractoryDuration: 15,
        pacemakerInterval: 0,
        pacemakerTimer: 0,
        biasCurrent: 0,
        lastFired: 0
      }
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
    subtitle: "Rhythm from Mutual Inhibition",
    story: `How does your spinal cord generate a rhythmic walking pattern, or how does your brainstem keep you breathing while you sleep, without any central 'clock' neuron?
    
    They use **Mutual Inhibition**! When two or more inhibitory neurons are wired in a circle suppressing each other, they take turns firing. When one fires, it silences the other. As the first one tires out (decays), the other is released from suppression and fires back!`,
    task: "We've built a circle of 3 inhibitory neurons. Click any of the neurons to trigger an initial spike, and watch the circular wave of suppression create a perpetual rhythmic dance!",
    successCondition: (neurons, synapses, ticksElapsed) => {
      // If we see mutual circular connections, and multiple spikes have propagated
      // We can check if we have a stable oscillator. For simplicity, if they trigger spikes
      // let's verify if they have completed the loop.
      const hasCircle = synapses.some(s => s.from === "c1" && s.to === "c2") &&
                        synapses.some(s => s.from === "c2" && s.to === "c3") &&
                        synapses.some(s => s.from === "c3" && s.to === "c1");
      return hasCircle && ticksElapsed > 50; // Show them the animation for a bit
    },
    successMessage: "Incredible, isn't it? Just by saying 'NO' in a circle, these neurons generate a beautiful, self-sustaining rhythmic clock! This circuit is called a **Central Pattern Generator (CPG)** and is how animals walk, fly, swim, and breathe!",
    initialNodes: [
      {
        id: "c1",
        name: "Dancer 1",
        type: "inhibitory",
        x: 400,
        y: 130,
        v: 0,
        threshold: 80,
        leak: 1,
        refractoryTimer: 0,
        refractoryDuration: 20,
        pacemakerInterval: 0,
        pacemakerTimer: 0,
        biasCurrent: 4, // Keeps them wanting to fire when released from inhibition!
        lastFired: 0
      },
      {
        id: "c2",
        name: "Dancer 2",
        type: "inhibitory",
        x: 520,
        y: 330,
        v: 0,
        threshold: 80,
        leak: 1,
        refractoryTimer: 0,
        refractoryDuration: 20,
        pacemakerInterval: 0,
        pacemakerTimer: 0,
        biasCurrent: 4,
        lastFired: 0
      },
      {
        id: "c3",
        name: "Dancer 3",
        type: "inhibitory",
        x: 280,
        y: 330,
        v: 0,
        threshold: 80,
        leak: 1,
        refractoryTimer: 0,
        refractoryDuration: 20,
        pacemakerInterval: 0,
        pacemakerTimer: 0,
        biasCurrent: 4,
        lastFired: 0
      }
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
    subtitle: "Neurons That Fire Together, Wire Together!",
    story: `How do memories form? In 1949, Donald Hebb guessed that if **Neuron A** repeatedly helps fire **Neuron B**, the connection (synapse) between them gets **stronger**. This is called **Hebbian Learning**.
    
    Let's train Pavlov's Dog! The smell of **Meat (Food)** strongly triggers the **Drool** neuron (weight 120, spikes instantly!). The sound of a **Bell** is weakly connected (weight 15, does nothing). If you ring the Bell and feed the dog at the exact same time, their neurons fire together, and the Bell synapse grows stronger!`,
    task: "Click the **🔔 Bell** button, then quickly click the **🍖 Meat** button immediately after (within a split second). Watch the synapse line from Bell to Drool grow thicker! Repeat this pairing 4-5 times until the Bell can trigger Drooling all on its own!",
    successCondition: (neurons, synapses) => {
      const bellToDrool = synapses.find(s => s.from === "sound" && s.to === "drool");
      return bellToDrool ? bellToDrool.weight >= 100 : false;
    },
    successMessage: "Hooray! The connection weight has passed 100%! Now, ringing the Bell alone triggers the Salivation neuron. You have literally trained a virtual brain and formed a memory! This process in your real brain is mediated by a receptor called **NMDA**, which acts as a coincidence detector!",
    initialNodes: [
      {
        id: "sound",
        name: "🔔 Bell (CS)",
        type: "excitatory",
        x: 250,
        y: 150,
        v: 0,
        threshold: 100,
        leak: 2,
        refractoryTimer: 0,
        refractoryDuration: 15,
        pacemakerInterval: 0,
        pacemakerTimer: 0,
        biasCurrent: 0,
        lastFired: 0
      },
      {
        id: "food",
        name: "🍖 Meat (US)",
        type: "excitatory",
        x: 250,
        y: 350,
        v: 0,
        threshold: 100,
        leak: 2,
        refractoryTimer: 0,
        refractoryDuration: 15,
        pacemakerInterval: 0,
        pacemakerTimer: 0,
        biasCurrent: 0,
        lastFired: 0
      },
      {
        id: "drool",
        name: "🤤 Drool (UR/CR)",
        type: "output",
        x: 550,
        y: 250,
        v: 0,
        threshold: 100,
        leak: 3,
        refractoryTimer: 0,
        refractoryDuration: 15,
        pacemakerInterval: 0,
        pacemakerTimer: 0,
        biasCurrent: 0,
        lastFired: 0
      }
    ],
    initialLinks: [
      { id: "l-sound", from: "sound", to: "drool", weight: 15, delay: 12 },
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
