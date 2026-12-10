# Smart Home Simulator

[![CI](https://github.com/Phlekies/smart-home-simulator/actions/workflows/ci.yml/badge.svg)](https://github.com/Phlekies/smart-home-simulator/actions/workflows/ci.yml)
![Python 3.11+](https://img.shields.io/badge/Python-3.11%2B-3776AB)
![FastAPI](https://img.shields.io/badge/API-FastAPI-009688)
![React 19](https://img.shields.io/badge/UI-React%2019%20%2B%20TypeScript-61DAFB)
![Three.js](https://img.shields.io/badge/3D-Three.js%20%2F%20R3F-000000)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

**Plan and verify Wi-Fi coverage for smart-home devices before you buy and install them.**

Draw your floor plan, place your router and planned devices, and inspect **two-way link budgets**, interactive **2D/3D coverage maps**, **signal-drop waterfall charts**, and **uncertainty scenarios** (unknown doors and wall materials) — all running locally in your browser with live updates as you edit.

![Smart Home Simulator Studio workspace: 2D floor plan with automatic coverage classification map, device health list, properties inspector, and tabbed analysis dock](docs/images/app-overview.png)

> **Resumen en español.** Aplicación web local para comprobar, antes de comprar e instalar domótica Wi-Fi 2.4 GHz, si cada dispositivo tendrá cobertura bidireccional suficiente en su ubicación prevista y qué cambios reducen el riesgo. Incluye editor 2D/3D interactivo, recálculo en tiempo real, mapas de cobertura por altura, gráfico de cascada del presupuesto de señal, escenarios de incertidumbre e informes exportables. Backend Python (FastAPI + Pydantic) e interfaz React 19 + TypeScript + Three.js, todo en `127.0.0.1`. Arranca con un solo comando: `python scripts/start.py`. ([Objetivo del producto](docs/PRODUCT_OBJECTIVE.md))

---

## Why this project exists

A router reaching a sensor does **not** mean the sensor can answer back: battery-powered IoT devices transmit much weaker than an access point. Most consumer heatmaps only plot downlink signal from the router and hide missing data behind optimistic colours.

**Smart Home Simulator** evaluates **both directions** of every link, decomposes exactly how much signal is lost to distance and each wall, keeps unknown values explicit (*no data* instead of a fake green check), and never presents an uncalibrated analytical prediction as a guarantee.

---

## Key Features

### Interactive Studio Workspace & Live Simulation
- Opens directly into an interactive 2.4 GHz demo apartment with live estimation and an automatic coverage map ready to explore.
- **Live mode** recalculates links automatically as you drag devices, move walls, or toggle doors, with an instant header switch between **Nominal**, **Best case**, and **Worst case** hypotheses.
- **Tabbed analysis dock** (`Diagnostics`, `Coverage Map`, `Scenarios`, `Optimize AP`, `Compare Positions`, `Report`) keeps the floor plan and results visible side by side.

### Two-Way Link Diagnostics & Budget Waterfall
- KPI summary cards classify every link from its *limiting margin* (the weaker direction) using a provisional 10 dB design reserve: **Favorable** (≥ 10 dB nominal and worst case), **Marginal** (0–10 dB or hypothesis-dependent), **Insufficient** (< 0 dB in either direction), and **No data**.
- Side-by-side **forward vs. reverse margin bars** expose link asymmetry at a glance, and each link expands into an interactive **SVG Link Budget Waterfall** highlighting the wall causing the largest attenuation.

![Two-way link diagnostics showing forward/reverse asymmetry and the interactive SVG link budget waterfall](docs/images/link-diagnostics.png)

*In the demo apartment, the router reaches the window sensor with +30.6 dB of margin, but the sensor's −20 dBm return link falls to −91.4 dBm (−1.4 dB margin) after crossing Drywall wall 7.*

### 2D CAD Floor-Plan Editor & Coverage Maps
- Draw walls by click or exact coordinates, drag wall endpoints with **vertex snapping** and **45°/90° angle lock (`Shift`)**, double-click doors to cycle their state (*open / closed / unknown*), and overlay a **scaled reference floor-plan image** (kept strictly local in the browser).
- Compute per-device, per-height coverage maps as cancellable background jobs with an interactive **mouse hover probe**, **coverage class layer**, optional visual smoothing, zoom/pan, PNG export, and fingerprint-verified saved maps.

### Interactive 3D View with Floating Coverage Slice
- Inspect the building in 3D (`React Three Fiber` + `Three.js`) with material-aware walls, a metric grid, **3D link rays** coloured by coverage class, **exact wall-crossing markers**, directional antenna lobes, floating device labels, and the **2D coverage map floating at its true elevation (`z`)** with live opacity control.

![Interactive 3D view with floating coverage map slice at z = 1.4 m, coloured 3D link rays, wall-crossing markers, and HUD controls](docs/images/view-3d.png)

### Uncertainty Scenarios, AP Placement Search & Reports
- **Scenarios:** Doors with an unknown state and materials with a declared loss range automatically generate nominal, best, and worst cases, flagging links whose classification flips between hypotheses.

![Scenario comparison for the security camera showing its classification flipping from Marginal to Insufficient in the worst case](docs/images/scenarios.png)

- **AP Placement Search:** Bounded exhaustive comparison over user-declared allowed positions and zones (including worst-case hypotheses and power/network constraints), displayed as interactive `#1..#5` pins on the 2D and 3D views.
- **Before/After Comparison & Reports:** Exact term-by-term signal difference when moving equipment, AP backhaul path verification, undo/redo history, local browser recovery, and exportable **Markdown/JSON installation reports**.

---

## Quick Start

**Requirements:** Python 3.11+ (Node.js 22 is only needed when running from a source checkout; prebuilt release zips include the compiled web UI).

```bash
git clone https://github.com/Phlekies/smart-home-simulator.git
cd smart-home-simulator
python scripts/start.py
```

`scripts/start.py` creates a local `.venv`, installs pinned dependencies, builds the frontend once if needed, and serves both the API and UI on **`http://127.0.0.1:8000/`**. Everything stays inside the project folder and listens on loopback only.

---

## How the RF Model Works

For each direction of a link, the analytical direct-path estimator computes:

```text
Pr = Pt + Gt(θ) + Gr + Gsys − PL(d) − Σ L_wall − L_pol
margin = Pr − receiver_sensitivity
```

| Term | Model |
| --- | --- |
| `PL(d)` | Free-space path loss at 1 m plus log-distance slope (`n`) |
| `L_wall` | Material penetration loss by band (2.4 / 5 GHz) and wall thickness; corner/junction crossings are independent of wall drawing direction |
| `Gt(θ)` | Omnidirectional, or `cos^k` main lobe with a side-lobe floor |
| `L_pol` | Polarisation mismatch loss, capped at 26 dB |

Links, map cells, and candidate AP locations are classified from their **limiting margin** (minimum of both directions) using a provisional, uncalibrated **10 dB design reserve** ([classification policy](docs/simulation/COVERAGE_CLASSIFICATION.md)). Every result carries the engine version and a canonical SHA-256 `input_hash` so stale outputs are automatically detected.

---

## Architecture & Engineering Highlights

```mermaid
flowchart LR
    subgraph browser["Browser (127.0.0.1)"]
        ui["React 19 + TypeScript<br/>2D CAD Editor, 3D View (Three.js),<br/>Live Diagnostics, Waterfall, Maps"]
    end
    subgraph service["Python Service"]
        api["FastAPI<br/>/api/simulations, /api/coverage-maps,<br/>/api/scenario-simulations, /api/reports…"]
        engine["Direct-Path RF Engine<br/>two-way budgets, geometry, antennas"]
        jobs["Async Map Jobs, LRU Cache,<br/>Placement Search, Scenarios, Reports"]
    end
    models["Pydantic v2 Models<br/>(single source of truth)"]
    contracts["JSON Schema + OpenAPI<br/>contracts/"]
    ts["Generated TypeScript Types<br/>apps/web/src/generated/"]

    ui -- "JSON over HTTP" --> api
    api --> engine
    api --> jobs
    models --> contracts --> ts
    models -.-> api
    ts -.-> ui
```

- **Contract-first pipeline:** Pydantic v2 models are the single source of truth; they generate JSON Schema, OpenAPI (`contracts/`), and TypeScript types (`apps/web/src/generated/`). CI fails if any generated contract drifts.
- **No silent fallbacks:** Requesting an unintegrated solver (`sionna-rt`, `ns-3`) returns HTTP `501` instead of silently substituting the direct-path estimator.
- **Numerical parity against v1 (Java):** A parity harness extracts the original Java engine from the `java-desktop-final` tag and compares 76 direct-path probes (antennas, polarisation, walls at 2.4 & 5.2 GHz): max delta `0.0022 dB` ([JAVA_PARITY.md](docs/simulation/JAVA_PARITY.md)).
- **Advanced engine evaluated, not assumed:** Sionna RT 2.2.0 was benchmarked on CPU in WSL2 against 18 analytical reference cases (`|Δ| < 0.001 dB`) and documented as a future candidate pending field measurements ([ADVANCED_ENGINE_EVALUATION.md](docs/simulation/ADVANCED_ENGINE_EVALUATION.md)).
- **Automated test suite across 3 OSes:** **472 Python tests** (physics, geometry, contracts, caching, scenarios, classification, reports, API) and **181 frontend tests** (editor geometry, undo/redo history, coverage maps, 2D/3D helpers, diagnostics waterfall) running in CI on **Linux, Windows, and macOS**.

---

## Project Structure

| Path | Description |
| --- | --- |
| [`services/simulator`](services/simulator) | FastAPI service, Pydantic models, RF estimator, async coverage jobs, scenarios, placement search, reports, calibration tools, and Java importer |
| [`apps/web`](apps/web) | React 19 + TypeScript + Vite 8 + Three.js studio interface, with pure domain logic and unit tests in `src/editor/` |
| [`contracts`](contracts) | Generated JSON Schemas and OpenAPI specification |
| [`scripts`](scripts) | One-command launcher (`start.py`), dev runner (`dev.py`), contract exporter, and local packager |
| [`examples`](examples) | Sample floor plans (smart apartment, office floor, warehouse) |
| [`docs`](docs) | Product objective, ADRs ([ARCHITECTURE.md](docs/migration/ARCHITECTURE.md)), RF model contracts, and benchmark evidence |

---

## Development & Testing

```bash
python -m venv .venv
.venv/bin/python -m pip install -r services/simulator/requirements-dev.lock.txt   # Windows: .venv\Scripts\python.exe
.venv/bin/python -m pip install --no-deps --no-build-isolation -e services/simulator
npm --prefix apps/web ci

# Run API (:8000) and Vite dev server (:5174)
.venv/bin/python scripts/dev.py

# Run full verification suite
.venv/bin/python -m pytest services/simulator/tests -q
.venv/bin/python scripts/export_contracts.py --check
npm --prefix apps/web test
npm --prefix apps/web run build
```

See [LOCAL_DEVELOPMENT.md](docs/migration/LOCAL_DEVELOPMENT.md) and [CONTRIBUTING.md](CONTRIBUTING.md) for details.

---

## Scope & Limitations

- **Direct path only:** no multipath reflections, diffraction, multi-floor slabs, or fast fading (single floor per project).
- **Uncalibrated:** analytical estimate not yet fitted against real home measurements; the measurement format and calibration protocol are ready in `docs/simulation/`.
- **Coverage only:** co-channel interference, airtime congestion, throughput, and smart-home ecosystem compatibility are outside the current scope.
- **Decision aid, not a guarantee:** a positive or *Favorable* margin is a technical prediction, not a promise that a device will work in every environment.

---

## Project Evolution

Started in 2025 as a Java/JavaFX desktop indoor-propagation simulator (`v1.0.0`, preserved in the [`java-desktop-final`](https://github.com/Phlekies/smart-home-simulator/tree/java-desktop-final) tag and [release v1.0.0](https://github.com/Phlekies/smart-home-simulator/releases/tag/v1.0.0)). In 2026 it was redesigned into a local web studio backed by a contract-first Python service (`v2.0.0+`), focused on practical pre-purchase Wi-Fi coverage decisions. See [CHANGELOG.md](CHANGELOG.md) for full release notes.

## License

Released under the [MIT License](LICENSE).
