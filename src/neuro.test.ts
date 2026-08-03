/**
 * Regression tests for the simulation model. Run with: npm run test:model
 * Each case corresponds to a bug that was previously shipping.
 */
import { stepSimulation, SimState, toMv, resetPotential, V_REST_MV, V_THRESH_MV } from "./neuro";
import { Neuron, Synapse } from "./types";

let failures = 0;
function check(label: string, actual: unknown, expected: unknown) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "  PASS" : "  FAIL"}  ${label}${ok ? "" : `  (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`}`);
}

const BASE = { v: 0, refractoryTimer: 0, pacemakerInterval: 0, pacemakerTimer: 0, lastFired: 0, x: 0, y: 0 };
const cell = (id: string, o: Partial<Neuron> = {}): Neuron => ({
  ...BASE, id, name: id, type: "excitatory", threshold: 100, leak: 2, refractoryDuration: 15, biasCurrent: 0, ...o
} as Neuron);

function run(neurons: Neuron[], synapses: Synapse[], ticks: number, stim: Record<number, string[]> = {}, plasticity = false) {
  let st: SimState = {
    neurons: JSON.parse(JSON.stringify(neurons)),
    synapses: JSON.parse(JSON.stringify(synapses)),
    pulses: [], tick: 0, lastSpike: {}, openArrivals: {}
  };
  const spikes: Record<string, number[]> = {};
  neurons.forEach((n) => (spikes[n.id] = []));
  for (let t = 1; t <= ticks; t++) {
    const r = stepSimulation(st, { stimuli: stim[t] ?? [], plasticity });
    st = r;
    r.fired.forEach((id) => spikes[id].push(t));
  }
  return { spikes, state: st };
}

console.log("\nStimulation fires the neuron regardless of leak rate");
for (const leak of [0, 1, 2, 3, 5]) {
  check(`leak=${leak} spikes once`, run([cell("n", { leak })], [], 20, { 3: ["n"] }).spikes["n"].length, 1);
}

console.log("\nRepetitive firing happens exactly when injected current beats the leak");
for (const bias of [1, 2, 3, 4, 6]) {
  const fired = run([cell("n", { leak: 2, biasCurrent: bias })], [], 900).spikes["n"].length > 1;
  check(`I_inj=${bias} vs leak=2 -> ${bias > 2 ? "fires" : "silent"}`, fired, bias > 2);
}

console.log("\nSynaptic summation: one weak EPSP is not enough, two together are");
const pair = [cell("a", { leak: 1 }), cell("b", { type: "output", leak: 1 })];
const weak: Synapse[] = [{ id: "s", from: "a", to: "b", weight: 60, delay: 10 }];
check("single stimulation -> B silent", run(pair, weak, 80, { 5: ["a"] }).spikes["b"].length, 0);
check("two stimulations -> B fires", run(pair, weak, 80, { 5: ["a"], 22: ["a"] }).spikes["b"].length, 1);
check("strong synapse -> B fires", run(pair, [{ ...weak[0], weight: 110 }], 80, { 5: ["a"] }).spikes["b"].length, 1);

console.log("\nCyclic inhibition needs broken symmetry to oscillate");
const ring = (vs: number[]) => vs.map((v, i) => cell("c" + (i + 1), { type: "inhibitory", threshold: 80, leak: 1, refractoryDuration: 20, biasCurrent: 4, v }));
const ringLinks: Synapse[] = [
  { id: "s1", from: "c1", to: "c2", weight: -120, delay: 10 },
  { id: "s2", from: "c2", to: "c3", weight: -120, delay: 10 },
  { id: "s3", from: "c3", to: "c1", weight: -120, delay: 10 }
];
const sym = run(ring([0, 0, 0]), ringLinks, 260).spikes;
check("identical start -> all fire in unison (the old bug)", sym["c1"][0] === sym["c2"][0] && sym["c2"][0] === sym["c3"][0], true);
const asym = run(ring([60, 30, 0]), ringLinks, 260).spikes;
check("staggered start -> phases differ", asym["c1"][0] !== asym["c2"][0] && asym["c2"][0] !== asym["c3"][0], true);

console.log("\nHebbian learning is causal: forward pairing potentiates, backward depresses");
const pav = [cell("sound"), cell("food"), cell("drool", { type: "output", leak: 3 })];
const pavLinks: Synapse[] = [
  { id: "l-sound", from: "sound", to: "drool", weight: 15, delay: 12 },
  { id: "l-food", from: "food", to: "drool", weight: 110, delay: 12 }
];
function train(order: "forward" | "backward", reps: number) {
  const stim: Record<number, string[]> = {};
  for (let i = 0; i < reps; i++) {
    const t = 10 + i * 60;
    if (order === "forward") { stim[t] = ["sound"]; stim[t + 4] = ["food"]; }
    else { stim[t] = ["food"]; stim[t + 4] = ["sound"]; }
  }
  const { state } = run(pav, pavLinks, 10 + reps * 60 + 40, stim, true);
  return state.synapses.find((s) => s.id === "l-sound")!.weight;
}
check("4 forward pairings cross the 100 threshold", train("forward", 4) >= 100, true);

// Rapid training must work too: trials spaced closer than the STDP window used
// to be scored as purely anti-causal and barely moved the weight.
function trainFast(reps: number, gap: number) {
  const stim: Record<number, string[]> = {};
  for (let i = 0; i < reps; i++) {
    const t = 10 + i * gap;
    stim[t] = ["sound"];
    stim[t + 4] = ["food"];
  }
  const { state } = run(pav, pavLinks, 10 + reps * gap + 40, stim, true);
  return state.synapses.find((s) => s.id === "l-sound")!.weight;
}
check("rapid pairing (26-tick gap) still trains", trainFast(6, 26) >= 100, true);
check("rapid pairing gains every trial", trainFast(3, 26) < trainFast(5, 26), true);
check("4 backward pairings weaken instead", train("backward", 4) < 15, true);
check("more forward pairings never weaken", train("forward", 3) < train("forward", 4), true);

console.log("\nTrained bell alone drives the response");
const w = train("forward", 4);
const bellOnly = run(pav, [{ ...pavLinks[0], weight: w }, pavLinks[1]], 60, { 10: ["sound"] }, true);
check("bell alone fires drool", bellOnly.spikes["drool"].length, 1);

console.log("\nVoltage mapping is honest");
check("0 maps to rest", Math.round(toMv(0, 100)), V_REST_MV);
check("threshold maps to -55 mV", Math.round(toMv(100, 100)), V_THRESH_MV);
check("reset undershoots below rest", resetPotential(100) < 0, true);

console.log(failures === 0 ? "\nAll model tests passed.\n" : `\n${failures} test(s) failed.\n`);
if (failures > 0) process.exit(1);
