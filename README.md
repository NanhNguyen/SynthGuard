# SynthGuard Run Explorer (Simulated Demo)

> **Simulated output. Not a real experiment.** All pipeline logic (disjoint splits, per-slot generate-score-decide loop, matched-size baselines, sealed holdout audit, and IDS utility/fidelity reporting) runs deterministically in a seeded Python simulator, but all numbers are synthetic. Never cite simulated numbers as experimental evidence.

## Architecture

SynthGuard Run Explorer separates orchestration and simulation into a single-source-of-truth Python backend (`backend/app/core`, FastAPI) and a thin React 18 + TypeScript + Vite frontend (`frontend/src`). Every experiment run executes modules **M0–M8** deterministically from a run seed via `numpy.random.SeedSequence` streams (`split`, `generate`, `risk`, `baselines`, `metrics`): **M0** validates `config.yaml`, assigns a `run_id`, tracks stage schedules, verifies SHA-256 checksums, and writes `manifest.json`; **M1** splits UNSW-NB15 rare attack classes (`Analysis`, `Backdoor`, `Shellcode`, `Worms`) into disjoint `D_G`, `D_S`, and sealed `D_H` partitions while keeping `IDS_TEST` untouched; **M2–M4** run the per-slot generate-score-decide loop against threshold `tau` and `max_attempts`, emitting `candidate_pool.parquet`, `candidate_risk.parquet`, `attempt_log.parquet`, `released.parquet`, and `released_risk.parquet`; **M5** builds matched-size baselines trimmed to the actually released count (`uniform_subsampling`, `noise`, and `dp` marked *Not implemented*); **M6** audits empirical privacy risk against sealed `D_H` without exposing holdout records; **M7** evaluates TRTR, TSTR, augmented, and baseline IDS utility plus data fidelity; and **M8** aggregates `metrics.json` and renders `scorecard.md`. The frontend never computes metrics locally and reads exclusively from the REST API, so real offline pipeline artifacts can later be swapped in by writing the same folder layout under `backend/runs/<run_id>/`.

## Setup

### Backend (Python 3.11+)

**macOS / Linux:**

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

**Windows (PowerShell):**

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### Frontend (Node 18+)

```bash
cd frontend
cp .env.example .env
npm install
```

## Running the demo

Start both backend (`http://localhost:8000`) and frontend (`http://localhost:5173`) together on macOS/Linux:

```bash
make dev
```

Or run them in two terminals (works on Windows, macOS, and Linux):

```bash
# Terminal 1 (backend)
cd backend && uvicorn app.main:app --reload --port 8000

# Terminal 2 (frontend)
cd frontend && npm run dev
```

Run tests and production build:

```bash
make test   # backend pytest suite
make build  # frontend tsc + vite build
```

## 3-minute demo script

1. **Launcher (`/`) — 30 s**: Point out the fixed simulation banner at the top. Click the **Underfilled rare class** preset (`tau = 0.32`, `max_attempts = 3`) and show the live `config.yaml` preview and equivalent `synthguard run --config config.yaml` command. Click **Start run**.
2. **Pipeline timeline (`/runs/:id`) — 30 s**: Watch the 12 sequence-diagram stages progress live with the overall progress bar and IBM Plex Mono CLI log streaming real `attempt_log` rows. Wait for all stages to complete.
3. **Data and splits (`/runs/:id/data`) — 25 s**: Show the stacked bar chart of `D_G`, `D_S`, and hatched sealed `D_H` (with lock icon), the separate `IDS_TEST` count, `"0 shared record hashes"`, and the `D_H` access log listing only `privacy_audit`.
4. **Generate, score, release (`/runs/:id/release`) — 45 s**: Point out the underfilled warning banner and `Worms` fill rate. Drag the **What-if `tau` slider** from `0.32` up to `0.65` and back down to `0.25` to show the 20-bin risk histogram and per-class counts updating live (*recalculated, not saved*), then click **Reset to run value**. Hover a dropped square in the saved-run slot grid and filter `attempt_log.parquet` by `Worms` / `DROPPED`.
5. **Baselines (`/runs/:id/baselines`) — 20 s**: Show that `uniform_subsampling` and `noise` are trimmed to the actually released count (not `N'`), and `DP` is transparently marked *Not implemented*.
6. **Audit and utility (`/runs/:id/evaluation`) — 20 s**: Highlight the empirical risk limits statement, the wider 95% confidence interval on `Worms` (`n_holdout = 26`, stress test), and the TRTR vs Augmented table showing that low fill rate reduces `Worms` recall.
7. **Scorecard & Artifacts (`/runs/:id/scorecard`, `/runs/:id/artifacts`) — 10 s**: Show the sticky section index, neutral key findings, and **Download scorecard.md** / **Download metrics.json**. Open **Artifacts**, select `released.parquet`, and show the highlighted `M4 → M5, M6, M7, M8` path in the M0–M8 dataflow diagram.
