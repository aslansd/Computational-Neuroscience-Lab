/**
 * End-to-end integration tests: mounts the real <App /> inside <StrictMode>
 * (exactly as main.tsx does) in jsdom and drives it through the actual DOM.
 *
 * These exist because the worst bugs in this app were not in the model — they
 * were in event wiring and React lifecycle, which unit-testing the model
 * cannot catch. Run with: npm run test:ui
 */
import { JSDOM } from "jsdom";

// ---- jsdom environment ----------------------------------------------------
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: "http://localhost/",
  pretendToBeVisual: true
});

const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
Object.defineProperty(g, "navigator", { value: dom.window.navigator, configurable: true, writable: true });
g.HTMLElement = dom.window.HTMLElement;
g.SVGElement = dom.window.SVGElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.getComputedStyle = dom.window.getComputedStyle;
g.requestAnimationFrame = (cb: FrameRequestCallback) => dom.window.setTimeout(() => cb(Date.now()), 16) as unknown as number;
g.cancelAnimationFrame = (id: number) => dom.window.clearTimeout(id);
g.IS_REACT_ACT_ENVIRONMENT = true;

dom.window.HTMLElement.prototype.scrollIntoView = function () {};
dom.window.matchMedia = dom.window.matchMedia || (((q: string) => ({
  matches: false, media: q, onchange: null,
  addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false
})) as any);
g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
g.fetch = async () => ({ ok: true, json: async () => ({ text: "stub" }) });

// ---- test harness ---------------------------------------------------------
let failures = 0;
const results: string[] = [];
function check(label: string, ok: boolean, detail = "") {
  if (!ok) failures++;
  const line = `${ok ? "  PASS" : "  FAIL"}  ${label}${ok || !detail ? "" : `  (${detail})`}`;
  results.push(line);
  console.log(line);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const React = (await import("react")).default;
  const { StrictMode } = await import("react");
  const { createRoot } = await import("react-dom/client");
  const { act } = await import("react");
  const App = (await import("./App")).default;

  const container = document.getElementById("root")!;
  const root = createRoot(container);

  await act(async () => {
    root.render(React.createElement(StrictMode, null, React.createElement(App)));
  });

  const $$ = (sel: string) => Array.from(container.querySelectorAll(sel));
  const text = () => container.textContent ?? "";

  const byText = (sel: string, needle: string) =>
    $$(sel).find((el) => (el.textContent ?? "").trim().includes(needle));

  /** The clickable <g> for a neuron, found via its name label. */
  const neuronGroup = (name: string) => {
    const label = $$("text").find((t) => (t.textContent ?? "").trim() === name);
    return label?.parentElement?.parentElement as SVGGElement | undefined;
  };

  const click = async (el: Element | undefined) => {
    if (!el) throw new Error("element not found");
    await act(async () => {
      el.dispatchEvent(new dom.window.MouseEvent("mousedown", { bubbles: true }));
      el.dispatchEvent(new dom.window.MouseEvent("mouseup", { bubbles: true }));
      el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
  };

  const setRange = async (el: Element | undefined, value: string) => {
    if (!el) throw new Error("slider not found");
    const input = el as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, value);
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
      input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    });
  };

  const tickCount = () => {
    const m = text().match(/TICK:\s*(\d+)/);
    return m ? Number(m[1]) : -1;
  };

  const advance = async (ms: number) => {
    await act(async () => { await sleep(ms); });
  };

  // ======================================================================
  console.log("\nApp boots");
  check("mounts without throwing", container.children.length > 0);
  check("chapter 1 is loaded", text().includes("The Lonely Neuron"));
  check("story is split into paragraphs, not one blob", $$("p").length > 3, `${$$("p").length} <p> elements`);
  check("no literal ** left in the rendered page", !text().includes("**"));

  console.log("\nSimulation clock");
  const t0 = tickCount();
  await advance(700);
  const t1 = tickCount();
  const elapsed = t1 - t0;
  // ~11 ticks expected in 700 ms at 60 ms/tick. StrictMode used to double this.
  check("clock advances", elapsed > 4, `${elapsed} ticks`);
  check("clock is NOT double-stepping under StrictMode", elapsed < 18, `${elapsed} ticks in 700ms (expect ~11)`);

  console.log("\nBug A1: clicking a neuron opens the Inspector");
  await click(neuronGroup("Neuron Alpha"));
  check("Inspector shows the selected neuron", text().includes("Neuron selected"));
  check("I_inj slider is present", !!byText("div", "Stimulus current"));

  console.log("\nChapter 1: injected current above leak fires repetitively");
  const sliders = $$('input[type="range"]') as HTMLInputElement[];
  check("sliders rendered", sliders.length >= 2, `${sliders.length} sliders`);
  await setRange(sliders[0], "3"); // leak is 2, so 3 must be enough
  await advance(200);
  check("I_inj = 3 (just above leak) completes chapter 1", text().includes("Chapter complete"));

  console.log("\nBug A2: STIMULATE actually fires the neuron");
  await click(byText("button", "Keep playing"));
  await setRange(sliders[0], "0");
  await advance(1200); // let it settle back to rest
  const before = tickCount();
  await click(neuronGroup("Neuron Alpha"));
  const stim = byText("button", "STIMULATE");
  check("STIMULATE button exists", !!stim);
  await click(stim);
  await advance(400);
  const spiked = (container.querySelector("svg")?.innerHTML ?? "").includes("Zz") || text().includes("REFRACTORY");
  check("neuron spikes and enters refractory", spiked, `tick ${before} -> ${tickCount()}`);

  // ======================================================================
  console.log("\nChapter 2: the synapse tool can complete a connection (bug A1)");
  await click(byText("button", "Ch 2"));
  await advance(120);
  check("chapter 2 loaded", text().includes("The Synaptic Bridge"));

  await click(byText("button", "Add synapse"));
  await click(neuronGroup("Neuron A"));
  check("first click registers the source neuron", text().includes("now click the destination"));
  await click(neuronGroup("Neuron B"));
  await advance(120);
  const synapseCount = $$("line[marker-end]").length;
  check("synapse A->B was created", synapseCount >= 1, `${synapseCount} synapse lines`);

  console.log("\nChapter 2: one EPSP is not enough, two summate");
  await click(neuronGroup("Neuron A"));
  await click(byText("button", "STIMULATE"));
  await advance(1000);
  check("a single +60 EPSP does NOT fire B", !text().includes("Chapter complete"));
  await click(neuronGroup("Neuron A"));
  await click(byText("button", "STIMULATE"));
  await advance(700);
  await click(neuronGroup("Neuron A"));
  await click(byText("button", "STIMULATE"));
  await advance(1400);
  check("two EPSPs in quick succession fire B", text().includes("Chapter complete"));

  // ======================================================================
  console.log("\nChapter 3: the ring actually oscillates");
  await click(byText("button", "Ch 3"));
  await advance(120);
  check("chapter 3 loaded", text().includes("The Pattern Dancers"));
  await advance(7000); // needs > 90 ticks plus a phase spread
  check("neurons are out of phase (completes chapter 3)", text().includes("Chapter complete"));

  // ======================================================================
  console.log("\nChapter 4: forward pairing potentiates the bell synapse");
  await click(byText("button", "Ch 4"));
  await advance(120);
  check("chapter 4 loaded", text().includes("Hebbian Learning"));

  const weightOf = () => {
    const labels = $$("text").map((t) => (t.textContent ?? "").trim());
    const weights = labels.filter((l) => /^\+\d+$/.test(l)).map((l) => Number(l.slice(1)));
    return weights.length ? Math.min(...weights) : NaN; // bell is the weaker synapse
  };
  const startWeight = weightOf();
  check("bell synapse starts weak", startWeight >= 10 && startWeight <= 20, `weight ${startWeight}`);

  const pairBtn = byText("button", "Pair Bell + Meat");
  check("pair button exists", !!pairBtn);
  for (let i = 0; i < 5; i++) {
    await click(pairBtn);
    await advance(1600);
  }
  const trained = weightOf();
  check("pairing potentiates the bell synapse", trained > startWeight, `${startWeight} -> ${trained}`);
  check("chapter 4 completes", text().includes("Chapter complete"), `weight ${trained}`);

  console.log("\nSandbox");
  await click(byText("button", "Free Sandbox"));
  await advance(120);
  check("sandbox loads", text().includes("The Brain Laboratory"));
  await click(byText("button", "Runaway excitation"));
  await advance(120);
  check("runaway preset loads", text().includes("Pyramidal 1"));
  await click(byText("button", "Feedback inhibition"));
  await advance(120);
  check("feedback preset loads", text().includes("Interneuron (IN)"));

  await act(async () => { root.unmount(); });

  console.log(failures === 0 ? "\nAll UI integration tests passed.\n" : `\n${failures} UI test(s) failed.\n`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error("\nIntegration test crashed:", err);
  process.exit(1);
});
