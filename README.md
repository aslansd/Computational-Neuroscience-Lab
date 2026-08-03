# Computational Neuroscience Lab

An interactive, playable playground for computational neuroscience, in the spirit of
[Nicky Case](https://ncase.me/). Build spiking circuits, watch action potentials travel
down axons, and train a synapse with spike-timing-dependent plasticity.

Four guided chapters, then a free sandbox:

1. **The Lonely Neuron** — threshold, leak, and the refractory period
2. **The Synaptic Bridge** — excitation, inhibition, and summation
3. **The Pattern Dancers** — rhythm from cyclic inhibition
4. **Hebbian Learning** — Pavlovian conditioning via STDP

## The model

A **leaky integrate-and-fire (LIF)** network. Each tick, every neuron leaks charge
toward rest, integrates its injected and synaptic currents, and spikes if the result
crosses threshold — then undershoots below rest and enters an absolute refractory period.

Potentials are stored in abstract units where `0` is the resting potential and
`threshold` is the firing threshold. The UI converts to millivolts for display using
textbook values (rest −70 mV, threshold −55 mV, undershoot −75 mV). See `src/neuro.ts`,
which holds the entire model as a pure function and has no React in it.

```
npm test             # typecheck + both suites
npm run lint         # tsc --noEmit, strict
npm run test:model   # simulation model, one test per historic bug
npm run test:ui      # mounts the real App in jsdom and drives the DOM
```

The UI suite matters as much as the model one: the worst bugs this app has had were
in event wiring and React lifecycle, not in the neuroscience.

## Run locally

**Prerequisites:** Node.js 20+

```bash
npm install
cp .env.example .env      # then set GEMINI_API_KEY
npm run dev               # http://localhost:8080
```

The AI tutor is optional. Without `GEMINI_API_KEY` the app runs normally and the
chat panel falls back to canned answers.

## Environment

| Variable | Required | Notes |
| --- | --- | --- |
| `PORT` | no | Defaults to 8080. Cloud Run injects this. |
| `GEMINI_API_KEY` | no | Enables the AI tutor. |
| `GEMINI_MODEL` | no | Defaults to `gemini-3.5-flash`. |
| `NODE_ENV` | yes in prod | Must be `production` to serve the built bundle instead of starting Vite. |

## Deploying to Cloud Run

```bash
npm run build    # -> dist/client (static) + dist/server.cjs (server)
npm start        # NODE_ENV=production node dist/server.cjs
```

The server reads `process.env.PORT` and binds `0.0.0.0`, as
[the container runtime contract requires](https://cloud.google.com/run/docs/container-contract).
The client bundle is emitted to `dist/client` so that `dist/server.cjs` is never
exposed by `express.static`.
