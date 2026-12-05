# Deploying PeakShift to Vercel: plan for approval

Status: **this is a plan. Nothing has been created, linked, configured or deployed.** No code or config has been changed. Every change below is marked **to apply after approval**. Written 6 Dec 2026, from the repo at `retheme/scimplify` (94b47e6 plus uncommitted lane work).

**Summary**

- The built site (`web/dist`) goes on Vercel's CDN. `api/main.py` runs as **one** Python function for `/api/*`, in Mumbai (`bom1`).
- The function fits the size limit, with little room to spare. Measured Linux dependencies total 402 MB, plus 11 MB of data, about 414 MB against Vercel's 500 MB Python limit. Change 2.7 brings it down to about 302 MB.
- The real risks are cold starts and one slow computation, not size. The scenario cache needs 13–14 s to compute on a fresh instance (fixed by shipping the 8 KB cache file, 2.6). Python imports take about 4.4 s on this laptop, and the landing gives up on its story data after **6 s** (`web/src/landing/useStoryData.ts`, `TIMEOUT_MS = 6000`).
- The runbook below takes about 50 minutes. For the final, **keep `start.bat` on the laptop as the stage demo**. The Vercel URL is a copy to share with judges, and it should not be put on stage without a rehearsal.

---

## 1. Recommended architecture

```
browser ──► Vercel CDN (global) ── /, /assets/*, /favicon.svg ...  ◄── web/dist (built on Vercel: cd web && npm ci && npm run build)
        └─► /api/*  ── rewrite ──► Python function  api/main.py  (FastAPI app, region bom1, Fluid compute)
                                       reads src/peakshift + data/processed (read-only), scratch in /tmp
```

Why this shape:

- **The landing keeps working when the API is down.** The HTML, JS and fonts come from the CDN, so the page and its "Data offline" state load even if the function is cold, slow or broken. The other two options both fail this:
  - Making the whole FastAPI app the site (Vercel's FastAPI preset) would send `index.html` through the Python function through the existing catch-all `spa()` route. Every first visit would then wait for a Python cold start.
  - A shim file such as `api/index.py` would not help either. Every `.py` in `api/` becomes its own function, so `api/main.py` would be built as a second ~414 MB function.
- **One function, no shim file.** In "file-based" mode, each `.py` file in `api/` becomes a function, and its top-level `app` (ASGI) is the handler ([docs](https://vercel.com/docs/functions/runtimes/python/api-directory)). `api/main.py` already lives there and already defines `app`. A rewrite sends every `/api/*` path to it, and FastAPI routes on the original path (see risk R7).
- **The framework is set to `vite` on purpose.** The root `requirements.txt` lists `fastapi`, so Vercel could auto-detect its FastAPI preset. That preset looks for `app.py`/`main.py`/`index.py` at the root or in `src/` or `app/` ([docs](https://vercel.com/docs/frameworks/backend/fastapi)). It would take precedence over `api/` functions, and the repo's `app/` folder holds the Streamlit app, which does not match. `"framework"` in `vercel.json` overrides detection ([docs](https://vercel.com/docs/project-configuration/vercel-json)).
- **Region `bom1` (Mumbai, ap-south-1).** Functions default to `iad1` (Washington). Hobby may choose any single region ([regions](https://vercel.com/docs/regions), [config](https://vercel.com/docs/functions/configuring-functions/region)). The audience is at IIM Mumbai, and the landing makes six API calls on load.
- **Fluid compute** is on by default for new projects (since 23 Apr 2025). It reuses warm instances, lets Python handle several requests per instance, and pre-warms production deployments ([docs](https://vercel.com/docs/fluid-compute)).
- **Not Vercel Services (yet).** Services is the officially recommended way to run a Python backend next to a frontend, but it is **Beta** ([docs](https://vercel.com/docs/services)). It is kept as fallback A2 in section 4.

---

## 2. Exact changes (all **to apply after approval**)

### 2.1 `vercel.json` (new, repo root): to apply after approval

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "framework": "vite",
  "installCommand": "cd web && npm ci",
  "buildCommand": "cd web && npm run build",
  "outputDirectory": "web/dist",
  "regions": ["bom1"],
  "functions": {
    "api/main.py": {
      "maxDuration": 60,
      "includeFiles": "{src/**,data/processed/**}",
      "excludeFiles": "{web/**,tests/**,specs/**,scripts/**,app/**,.impeccable/**,.claude/**,data/raw/**,*.md,start.bat,pytest.ini}"
    }
  },
  "rewrites": [
    { "source": "/api/:path*", "destination": "/api/main" }
  ],
  "headers": [
    {
      "source": "/assets/(.*)",
      "headers": [{ "key": "Cache-Control", "value": "public, max-age=31536000, immutable" }]
    }
  ]
}
```

Notes:

- `outputDirectory: web/dist` also means only the built site is served as static files. `src/`, `data/` and `api/` are never served as files.
- With Fluid compute, memory cannot be set in `vercel.json`. It is set in the dashboard, and the default is 2 GB / 1 vCPU. Locally the process peaks at **296 MB**.
- `maxDuration: 60` caps runaway requests. Hobby allows up to 300 s ([limits](https://vercel.com/docs/functions/limitations)).
- The app uses hash routes (`/#plan`, `/#play`) and `?beat=` on `/`, so no SPA catch-all rewrite is needed. Unknown paths return Vercel's 404, where the local server returned `index.html`.
- If the `vite` preset objects to `package.json` living in `web/`, set `"framework": null` ("Other"). All the build settings are already explicit.

### 2.2 Split the requirements: to apply after approval

`requirements.txt` currently mixes runtime, training and dev packages (lightgbm, scikit-learn, plotly, streamlit, pytest, uvicorn, httpx). Vercel would install all of them into the function.

The runtime set below comes from tracing the imports reachable from `api/main.py`. They are fastapi, pydantic, numpy, pandas, pyarrow (for `read_parquet`), scipy (module-level import in `evaluate.py`), PuLP + highspy (the LP), and requests (module-level import in `data/iex.py`, which `data/build.py` imports for `PROCESSED`). uvicorn is not needed on Vercel.

The versions are pinned to what `.venv` runs now. This keeps the solver identical and the scenario-cache hash stable (2.6).

The root file must be the slim one, because which manifest Vercel picks for `api/main.py` is unverified (R8). New `requirements.txt` (replaces the current file):

```text
# Runtime dependencies of the API (api/main.py -> src/peakshift). Vercel installs this file.
# Training, Streamlit, tests and the local server: pip install -r requirements-dev.txt
fastapi==0.165.1
pydantic==2.14.4
numpy==2.5.5
pandas==3.1.2
pyarrow==26.0.1
scipy==1.18.1
PuLP==4.3.1
highspy==1.16.1
requests==2.34.2
```

New `requirements-dev.txt`:

```text
-r requirements.txt
uvicorn>=0.55
httpx>=0.29
pytest>=8
lightgbm>=4.5
scikit-learn>=1.5
plotly>=5.24
streamlit>=1.40
```

If 2.7 is applied, delete the `scipy==1.18.1` line from `requirements.txt` and add `scipy>=1.13` to `requirements-dev.txt`.

### 2.3 `.python-version` (new, repo root): to apply after approval

```text
3.13
```

This matches `.venv` (3.13.15). Vercel's default is 3.12; 3.13 and 3.14 are supported ([docs](https://vercel.com/docs/functions/runtimes/python/python-version)). Linux cp313 wheels exist for every pinned package (checked by downloading them, see R1).

### 2.4 `.vercelignore` (new, repo root): to apply after approval

```text
# Not needed to build or run the deployment. Git deploys only see tracked files;
# this mainly keeps a CLI upload from sending the venv and local builds.
/.venv
/.pytest_cache
/.impeccable
/.claude
/data/raw
/web/node_modules
/web/dist-known-good
/tests
/specs
/app
/scripts
__pycache__
```

`web/dist` is deliberately **not** listed: the build creates it ([.vercelignore docs](https://vercel.com/docs/deployments/vercel-ignore)). The Python builder already skips `.git`, `node_modules`, `.venv`, `public` and `__pycache__` (seen in [`packages/python/src/index.ts`](https://github.com/vercel/vercel/blob/main/packages/python/src/index.ts)).

### 2.5 `api/main.py`: five small edits, to apply after approval

All five are no-ops locally: they key off `VERCEL`, which Vercel sets to `1` at build and run time ([docs](https://vercel.com/docs/environment-variables/system-environment-variables)). The tests and `start.bat` behave exactly as now.

(a) Add `import sys` to the stdlib imports. Then insert this block after the `from pydantic import ...` line and **before** `import peakshift.evaluate as _evaluate_mod`. Vercel sets no `PYTHONPATH`, and `peakshift` lives in `src/`:

```python
# Vercel sets no PYTHONPATH: make src/ importable from here (a no-op locally, where start.bat sets it).
_SRC = Path(__file__).resolve().parents[1] / "src"
if _SRC.is_dir() and str(_SRC) not in sys.path:
    sys.path.insert(0, str(_SRC))
```

(b) After `DEFAULT_CAP = 10000.0`:

```python
ON_VERCEL = bool(os.environ.get("VERCEL"))  # "1" on Vercel at build and run time
```

(c) In `scenario_nets()`: normalise line endings in the code hash, and read the shipped cache first. The filesystem is read-only outside `/tmp`, so writes keep going to `tempfile.gettempdir()`, which is `/tmp` on Linux.

```python
    for mod in (_dispatch_mod, _evaluate_mod):
        h.update(Path(mod.__file__).read_bytes().replace(b"\r\n", b"\n"))  # same hash on a CRLF checkout
    ...
    name = f"scenario_net_{h.hexdigest()[:32]}.npy"
    path = Path(tempfile.gettempdir()) / "peakshift-cache" / name  # scratch copy (/tmp on Vercel)
    for candidate in (PROCESSED / "cache" / name, path):  # shipped copy first (read-only on Vercel)
        try:
            cached = np.load(candidate, allow_pickle=False)
            if cached.shape == (len(dates),) and np.isfinite(cached).all():
                return cached
        except (OSError, ValueError, EOFError):
            pass
    # (compute and write to `path` exactly as now)
```

The working tree is LF today (`git ls-files --eol` shows `i/lf w/lf`), so the normalisation leaves today's hash unchanged.

(d) Turn off FastAPI's own static serving on Vercel, where the CDN serves the site and `/api/*` must only ever return JSON:

```python
if DIST.exists() and not ON_VERCEL:
```

(e) Make start-up lazy on Vercel. Otherwise a cold instance would run the whole `_warm()` before answering its first request:

```python
@app.on_event("startup")
def _warm() -> None:
    """..."""
    if ON_VERCEL:
        return  # lazy on Vercel: a cold start pays only for the request in hand
    prices(); forecasts(); ...
```

### 2.6 Ship the scenario cache (new file `data/processed/cache/scenario_net_<hash>.npy`, 7,944 bytes): to apply after approval

`game_longrun()` solves 977 LPs. That measured **12.5 s and 13.7 s** on this laptop with an empty cache, and **1.2–1.5 s** with the cache. On Vercel, every new instance starts with an empty `/tmp`.

The hash inputs are the battery, the bytes of `dispatch.py` and `evaluate.py`, the pulp and highspy versions, and the data. All of these are identical on Vercel given 2.2's pins and LF files. The same cache name (`scenario_net_047d64c63ab20defc192ad22ae9f1770.npy`) came out of an empty temp dir today and on 5 Dec, so the hash is deterministic.

Run this in PowerShell from the repo root **after** all code edits (including 2.7, which changes the hash), in a fresh shell because it changes `TEMP`:

```powershell
$t = Join-Path $env:TEMP "peakshift-ship"
if (Test-Path $t) { Remove-Item -Recurse -Force $t }
New-Item -ItemType Directory -Force $t, data\processed\cache | Out-Null
Get-ChildItem data\processed\cache -Filter *.npy | Remove-Item
$env:TMP = $t; $env:TEMP = $t; $env:PYTHONPATH = "src;."
.venv\Scripts\python.exe -c "import api.main as m; assert m.game_longrun() is not None"   # ~14 s
Copy-Item "$t\peakshift-cache\scenario_net_*.npy" data\processed\cache\
```

Commit the one `.npy` file; `.gitignore` does not exclude it. Re-run this step whenever `dispatch.py`, `evaluate.py`, the data, or the pulp/highspy pins change.

### 2.7 Recommended: import scipy lazily in `src/peakshift/evaluate.py` (to apply after approval)

scipy is used only by `diebold_mariano()` (`stats.norm.cdf`) and `rank_metrics()` (`stats.spearmanr`). The API calls neither, but the module-level `from scipy import stats` costs **1.35 s of import time** (measured, warm disk cache) and **112 MB** of bundle.

The change: delete line 15, `from scipy import stats`, and add `from scipy import stats` as the first line inside each of those two functions. Then move scipy to `requirements-dev.txt` (2.2).

This brings the bundle to about 302 MB and the measured import to about 3.0 s, comfortably under the landing's 6 s timeout. It changes `evaluate.py`, so do it before 2.6. `tests/test_evaluate.py` still exercises both functions.

### 2.8 Optional: CDN-cache the deterministic GET endpoints (to apply after approval)

Add to the `headers` array in 2.1:

```json
{ "source": "/api/(meta|market|proof)", "headers": [{ "key": "Cache-Control", "value": "public, s-maxage=86400, stale-while-revalidate=604800" }] },
{ "source": "/api/game/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, s-maxage=86400, stale-while-revalidate=604800" }] }
```

The data is frozen per deployment, and the CDN cache key includes the deployment URL and the query string. Only GET and HEAD responses are cached ([CDN cache](https://vercel.com/docs/caching/cdn-cache), [cache keys](https://vercel.com/docs/caching/cdn-cache/purge)).

`/api/day` is deliberately left uncached. The story prints "Five schedules solved and valued in {ms} ms on this machine" from that request's round trip (`DayStage.tsx`), and a cached reply would make that line untrue.

### 2.9 Text updates: to apply after approval

`README.md` "First-time setup" and the `start.bat` error message should say `pip install -r requirements-dev.txt`.

---

## 3. Risks, with numbers, and mitigations

**R1. Bundle size**
- Numbers: Linux cp313 wheels at the pinned versions, unzipped:
  - pyarrow 171.4 MB, scipy 111.9, numpy 52.8, pandas 43.5, highspy 7.8, pydantic-core 5.4, PuLP 2.4, everything else 7.2.
  - Total **402.4 MB** (126.5 MB as wheels; 42.4 MB of that is the packages' own `tests/` folders).
  - Plus `data/processed` 11.2 MB plus source under 0.1 MB, for **about 414 MB**.
  - The limit for Python is **500 MB** uncompressed ([docs](https://vercel.com/docs/functions/runtimes/python)). For comparison, the same set installed in the Windows `.venv` is 386.2 MB.
- Mitigation:
  1. Apply 2.7 (about 302 MB).
  2. If the build still reports over 500 MB: new projects are eligible for **Large Functions** (up to 5 GB, beta, Fluid only). Existing projects opt in by setting the env var `VERCEL_SUPPORT_LARGE_FUNCTIONS=1` ([limits](https://vercel.com/docs/functions/limitations)).
  3. Set `VERCEL_ANALYZE_BUILD_OUTPUT=1` on the first build to print the function size and its largest files.
  4. Do not try to drop pyarrow today: that means changing the data format.

**R2. Cold start against the landing's 6 s timeout**
- Numbers: the API's imports took **4.4 s** on this laptop (numpy+pandas+pyarrow 1.5, scipy.stats 1.35, fastapi+pulp+highspy 0.8, module-level data load 0.75), and 7.4 s on the very first run with a cold disk cache. Vercel's 1 vCPU Linux timing is unverified.
- What fails: a cold instance plus the story's `/api/day` can exceed **6 s**, and the story then shows "Data offline".
- Mitigation:
  - 2.7 (−1.35 s).
  - 2.5(e), so there is no `_warm()` on a cold start.
  - Fluid pre-warms production deployments only.
  - Run the **pre-warm** (runbook step 10) 5–10 min before anyone opens the URL.
  - Optional 2.8 takes meta, market, proof and game off the function after the first hit in each region.

**R3. Scenario cache on cold instances**
- Numbers: 12.5–13.7 s to compute, against 1.2–1.5 s cached. It is needed by `/api/game` (and by `_warm` locally).
- Mitigation: ship the cache (2.6). If the hash ever misses, the first `/api/game` on that instance takes ~14 s or more. It still finishes inside `maxDuration` 60 s, and later calls on that instance are fast.

**R4. Request timeouts**
- Numbers: Hobby allows 300 s by default and at most; Pro defaults to 300 s with up to 800 s. Measured warm latencies:
  - `/api/day` 0.05–0.10 s
  - `/api/game` 0.01 s
  - `POST /api/simulate` 0.04–0.05 s
  - `/api/market` 0.01 s
  - `/api/proof` 0.02 s (105 KB)
  - `POST /api/finance` **0.8–1.1 s** (tornado). The landing sends 2 at once, and Invest sends one per slider change.
- Mitigation: `maxDuration: 60` is far above the worst case. Responses are at most about 105 KB, well under the 4.5 MB response limit.

**R5. highspy, PuLP, pyarrow and scipy on Linux**
- Numbers: Linux x86_64 cp313 wheels exist for every pinned version, and all 25 runtime wheels downloaded. highspy 1.16.1 and pyarrow 26.0.1 are manylinux_2_28 (glibc 2.28 or newer). PuLP 4.3.1 ships a compiled cp313 wheel.
- Mitigation: Vercel's runtime glibc version is unverified. If the install fails, it fails visibly in the build log; then try `.python-version` 3.12 (all of these packages publish cp312 wheels, not checked for these exact versions).

**R6. Read-only filesystem**
- What it affects: only `scenario_nets()` writes, to `tempfile.gettempdir()` (`/tmp`), and it already tolerates an unwritable cache. Data is read relative to `ROOT` = `/var/task`-style project root, and Vercel's working directory is the project root ([docs](https://vercel.com/docs/functions/runtimes/python)).
- Mitigation: 2.5(c) reads the shipped copy first. `/tmp` size limit: unverified (we write 8 KB).

**R7. Rewrite and path**
- The assumption: FastAPI sees the original `/api/meta` after the rewrite to `/api/main`. Vercel's own Vite + FastAPI services example keeps the full `/svc/api/...` prefix in its FastAPI routes ([example](https://github.com/vercel/examples/tree/main/services/vite-fastapi)). This is **unverified** for file-based `api/` functions.
- Mitigation: the first check in the runbook is `curl /api/meta`. If it returns 404 JSON, switch to fallback A2 (Services).

**R8. Which manifest Vercel installs**
- Lookup order between `api/` and the root is unverified: the code lives in `@vercel/python-analysis`.
- Mitigation: 2.2 makes the root file the slim one, so the order does not matter.

**R9. Linux build of the web app**
- Numbers: all 145 relative imports in `web/src` match file-name case exactly, and Linux is case-sensitive. `package-lock.json` includes the linux-x64 native bindings (rolldown, lightningcss, the TypeScript 7 native binary, oxlint).
- Mitigation: re-check after the scroll-bar and 3-D battery lanes land. `npm ci` fails if `package.json` and `package-lock.json` disagree, so run `npm ci` locally before pushing. Fall back to `npm install` in `installCommand`.

**R10. The URL is public**
- Exposure: the production domain is public. The data is public IEX prices; no secrets, auth or database are involved. Anyone can call the API.
- Mitigation: preview URLs sit behind Vercel login under Standard Protection; Password Protection is not available on Hobby ([docs](https://vercel.com/docs/deployment-protection)). To hide everything, set the protection scope to "All Deployments" (available on Hobby), or pause the project.

**R11. Copy on a hosted site**
- What's wrong: "solved … in N ms **on this machine**" times the network plus the server, not the viewer's machine. On a cold start it can read in the thousands of ms.
- Mitigation: it is a wording decision for the main session; DEPLOY changes no UI.

---

## 4. Plan B

Try the options in this order:

1. If the build is too big: apply 2.7, then Large Functions.
2. If routing fails: A2.
3. If the function is too slow or blocked: B1.
4. Last resort: B2.

**A2. Same platform, Vercel Services (Beta)**
- What to do:
  - Replace `vercel.json` with the services form, unchanged otherwise (keep `.python-version`, `.vercelignore` and the requirements split).
  - Add a root shim `vercel_app.py`. It is named so that it does not trigger preset detection.
- Works: everything. The backend keeps the full `/api/...` path (the example shows this).
- Trade-offs: Beta. **Unverified**: whether a service may use root `./` while another service sits in `web/`, whether `api/main.py` would also be built as a file-based function, and where `regions` goes in services mode.

**B1. Static site on Vercel, API on another host**
- What to do:
  - In `vercel.json`, drop `functions` and set the rewrite to `{ "source": "/api/:path*", "destination": "https://<api-host>/api/:path*" }` (external rewrites are supported, [docs](https://vercel.com/docs/project-configuration/vercel-json)).
  - Add `/api` to `.vercelignore`, so no Python function is built.
  - Start command on the host: `uvicorn api.main:app --host 0.0.0.0 --port $PORT` with `PYTHONPATH=src:.`.
- Works: everything, with no frontend change; the browser sees one origin, so CORS is not needed.
- Trade-offs:
  - It is a second platform to set up.
  - **Render free** (0.1 CPU / 512 MB, sleeps after 15 min idle, about 1 min to wake, [docs](https://render.com/docs/free)) is too slow for the 6 s story timeout. A paid instance is needed (price unverified).
  - Fly.io has a Mumbai region (unverified, from memory) and needs a card.
  - Emergency: the laptop's own `start.bat` behind a quick tunnel. The laptop and the venue Wi-Fi must stay up, and the URL changes on every run.

**B2. Static JSON export, no Python at run time**
- What to do: precompute GET responses for the default battery (meta, proof, market, `day` and `game` for the featured days, or all 977 forecast days at about 38 KB each) into `web/public/api-static/`, then add rewrites from `/api/...` to those files.
- Works: the landing story, proof, market and the default console day.
- Does not work:
  - `POST /api/simulate`: game scoring is dead.
  - `POST /api/finance`: the landing business beat and Invest are dead.
  - Slider re-solves: a static rewrite ignores the query string, so **non-default batteries would silently show default numbers**.
- Trade-offs: zero cold start; about 45 min including a small export script; a misleading console unless the sliders are hidden.

Services shim for A2 (to apply only if A2 is chosen):

```python
"""Vercel Services entrypoint: put the repo root and src/ on the path and expose the FastAPI app."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
for p in (ROOT, ROOT / "src"):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

from api.main import app  # noqa: E402,F401
```

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "regions": ["bom1"],
  "services": {
    "web": { "root": "web/", "framework": "vite" },
    "api": { "root": "./", "entrypoint": "vercel_app:app",
             "functions": { "vercel_app.py": { "maxDuration": 60, "excludeFiles": "{web/**,tests/**,specs/**,scripts/**,app/**,.impeccable/**}" } } }
  },
  "rewrites": [
    { "source": "/api/:path*", "destination": { "service": "api" } },
    { "source": "/(.*)", "destination": { "service": "web" } }
  ]
}
```

---

## 5. Runbook (target: under 60 min)

Precondition: the other lanes (scroll bar, 3-D battery) are integrated, `npm run build` passes locally, and that commit is pushed.

1. **Approvals** (section 6). *5 min*
2. **Apply the changes** 2.1–2.5, 2.7 and 2.9 (2.8 optional) on the branch chosen in section 6. *10 min*
3. **Ship the cache and check locally.** *8 min*
   - Run 2.6.
   - `.venv\Scripts\python.exe -m pytest -q` (last recorded: 440 passed, 1 xfailed).
   - `cd web; npm ci; npm run build`.
   - Emulate Vercel in a fresh shell:
     - Set `$env:VERCEL="1"`, `$env:PYTHONPATH="src;."`, and a new empty `$env:TMP`.
     - Start `.venv\Scripts\python.exe -m uvicorn api.main:app --port 8010`.
     - Expect `/api/meta` 200, `/` 404 (static off), and `/api/game/2026-11-29?power=1&energy=2&rte=0.88&cycles=1&wear=500` in about 2 s, not about 14 s (proves the shipped cache is hit).
4. **Commit and push** (needs the user's OK). *2 min*
5. **Create the Vercel project.** *5 min*
   - Import `vansh-attention/peakshift`: grant the Vercel GitHub App access to this one repo; the owner must do this in a browser.
   - Set Production Branch per section 6. No env vars are required.
   - Optionally set `VERCEL_ANALYZE_BUILD_OUTPUT=1` for the first build.
6. **First deployment builds.** *6–10 min, unverified*
   - Watch the log for `npm ci`, `vite build`, the Python install and the function size.
   - If it is over 500 MB: set `VERCEL_SUPPORT_LARGE_FUNCTIONS=1`, or apply 2.7, and redeploy.
7. **Verify** with the checklist below. *10 min*
   - Preview URLs need a Vercel login. Use a logged-in browser, or the connector's protected-URL fetch, or a Protection Bypass for Automation secret (never paste it in chat).
8. **Go to production.** *2 min if the branch is already the production branch*
   - Otherwise "Promote to Production". That is a **full rebuild** ([docs](https://vercel.com/docs/deployments/promoting-a-deployment)) and adds 6–10 min, which is why section 6 suggests deploying straight from a production branch.
9. **Public check.** *3 min*
   - Open the production URL in an incognito window.
   - `curl.exe -sI https://<project>.vercel.app/api/meta` should show `x-vercel-id` containing `bom1`.
10. **Pre-warm** 5–10 min before anyone opens the URL. *1 min*

    ```powershell
    $U = "https://<project>.vercel.app"; $q = "power=1&energy=2&rte=0.88&cycles=1&wear=500"
    foreach ($p in "/api/meta","/api/proof","/api/market","/api/day/2026-12-02?$q","/api/game/2026-11-29?$q") { curl.exe -s -o NUL -w "%{http_code} %{time_total}s $p`n" "$U$p" }
    ```

11. **Record the URL** in README and HACKATHON.md ("Deployed:"). Commit with approval. *2 min*

Total: about 50 min. Steps 6 and 8 carry the most uncertainty.

**Verification checklist**

API (`curl.exe`; expected values are from the local API on 6 Dec):

- [ ] `GET /api/meta`: 200, with `demo_day` 2026-11-29, `story_day` 2026-12-02, `n_days` 1708, `data_end` 2026-12-03.
- [ ] `GET /api/day/2026-12-02?power=1&energy=2&rte=0.88&cycles=1&wear=500`: 200, `has_forecast` true. The same URL with `energy=4` returns 200 with different plans (a live LP).
- [ ] `GET /api/game/2026-11-29?…`: 200. `longrun.n_days` 977, `longrun.peakshift` 0.9769, `copy_yesterday` 0.9363, `copier_wins_share` 0.3367. Note the time on a cold start.
- [ ] `POST /api/simulate` with `{"date":"2026-11-29","intent":[0,…96 zeros]}`: 200, with `result.outcome` present.
- [ ] `GET /api/market` 200; `GET /api/proof` 200 (about 105 KB); `POST /api/finance` with `{}` 200, with `mixes.merchant` present.
- [ ] `GET /api/nope` returns 404 **JSON**; `GET /api/game/2020-01-01` returns 404 JSON.
- [ ] `GET /data/processed/proof.json` and `GET /src/peakshift/finance.py` return 404 (no source or data served as files).
- [ ] `GET /` returns 200 HTML; `/assets/*.js` returns 200 with `cache-control: … immutable`.

Landing:

- [ ] `/?beat=hero` renders.
- [ ] PgDn through the 2 Dec story: the ₹ scrub reaches ₹12,572, and the numbers fill in (no "Data offline").
- [ ] `/?beat=proof` shows 97.7% / 95.3% / 65.8%.
- [ ] The business beat shows IRR 19.4% against 8.7%.
- [ ] Repeat once with `?nolenis`.
- [ ] Presenter keys PgDn/PgUp/Home/End work.

Game:

- [ ] `/#play`: **D** then **R** on 29 Nov; PeakShift wins and the 977-day line follows.

Console:

- [ ] **C** opens `#plan` on 29 Nov; dragging Energy 2→4 re-solves.
- [ ] `#plan?d=2026-06-11` opens that day.
- [ ] `#proof`, `#thinks`, `#invest` (slider changes post to `/api/finance`) and `#market` all load.

Operations:

- [ ] Runtime errors are empty (dashboard or connector `get_runtime_errors`).

**Rollback**

- **The stage demo is not affected.** `start.bat`, `web/dist` and `web/dist-known-good` on the laptop stay as they are. The 2.5 edits are no-ops when `VERCEL` is unset. If in doubt, `git revert` the deploy commit.
- **Before the first good production deploy:** take the site offline by pausing the project, or by setting Deployment Protection to "All Deployments", or by deleting the project.
- **After a bad later deploy:** Instant Rollback in the dashboard. Hobby can only go back to the **immediately previous** production deployment. A rollback turns off auto-assignment of the production domain until you promote again ([docs](https://vercel.com/docs/instant-rollback)).

---

## 6. Decisions needed before anything happens

1. **Vercel account or team.** Personal Hobby (free) is enough. The function needs 1 vCPU and 2 GB, and Hobby's fixed size is exactly that. Pro is only needed for more memory, a duration over 300 s, multi-region or password protection.
   Hobby is for non-commercial use; a hackathon demo should qualify (unverified).
2. **Linking the private repo `vansh-attention/peakshift`.** It is private and owned by a personal account, not an organisation (checked with `gh`). Hobby can deploy private repos from personal accounts but not private org repos ([community answer](https://community.vercel.com/t/why-cant-hobby-accounts-deploy-from-organizations/10015)). Grant the Vercel GitHub App access to this repo only ([docs](https://vercel.com/docs/git/vercel-for-github)).
3. **Which branch deploys to production.** Pushes to the production branch go live automatically; other branches get preview deployments.
   - (a) **Recommended for today:** set Production Branch = `retheme/scimplify`. Fastest, and `main` stays untouched. Switch back to `main` after the event.
   - (b) Merge `retheme/scimplify` into `main` first.
   - (c) Preview first, then promote, which costs a second full build.
4. **Production or preview only.**
   - Preview URLs need a Vercel login under Standard Protection, so judges cannot open them.
   - Only the production domain (for example `<project>.vercel.app`, name to choose) is public.
5. **The URL will be public.** Anyone with the link can load the site and call the API. There are no secrets in the repo or the responses. Is that acceptable?
6. **Commits and pushes.** HACKATHON.md says to ask before every commit or push. The runbook needs one commit for the deploy changes and one for the URL note.
7. **Optional extras.** Apply 2.7 (recommended) and 2.8 (optional)?
8. **Who executes.** A Vercel connector is available in this session, so after approval the main session could do most of the work: create the project from the Git repo, watch deployments and logs, fetch protected preview URLs, promote and roll back. The GitHub App permission grant, and any Vercel login, need the user in a browser.

---

## Sources (Vercel docs read 6 Dec 2026)

- Python runtime (versions 3.12 default, 3.13 and 3.14; 500 MB limit; Large Functions; `excludeFiles`; cwd is the project root): https://vercel.com/docs/functions/runtimes/python
- Python version files: https://vercel.com/docs/functions/runtimes/python/python-version
- File-based functions in `/api` (one function per `.py`; `app` handler; preset precedence): https://vercel.com/docs/functions/runtimes/python/api-directory
- FastAPI on Vercel (entrypoint names, static promotion, lifespan, one function): https://vercel.com/docs/frameworks/backend/fastapi
- Services (Beta), config reference, Vite + FastAPI example: https://vercel.com/docs/services · https://vercel.com/docs/services/config-reference · https://github.com/vercel/examples/tree/main/services/vite-fastapi
- Limits (duration Hobby 300/300 s, Pro 300/800 s; memory Hobby 2 GB/1 vCPU, Pro up to 4 GB/2 vCPU; 4.5 MB bodies; size analysis): https://vercel.com/docs/functions/limitations
- Fluid compute (default since 23 Apr 2025; production pre-warming; Python concurrency): https://vercel.com/docs/fluid-compute
- Regions (`bom1` = Mumbai; default `iad1`; Hobby single region): https://vercel.com/docs/regions · https://vercel.com/docs/functions/configuring-functions/region
- `vercel.json` (`framework`, `buildCommand`, `outputDirectory`, `functions`, `includeFiles`/`excludeFiles`, `rewrites`, `regions`, `headers`): https://vercel.com/docs/project-configuration/vercel-json
- `.vercelignore`: https://vercel.com/docs/deployments/vercel-ignore
- System env vars (`VERCEL=1` at build and runtime, `VERCEL_ENV`, `VERCEL_REGION`): https://vercel.com/docs/environment-variables/system-environment-variables
- Deployment Protection: https://vercel.com/docs/deployment-protection
- Promote and rollback: https://vercel.com/docs/deployments/promoting-a-deployment · https://vercel.com/docs/instant-rollback
- CDN cache and cache keys: https://vercel.com/docs/caching/cdn-cache · https://vercel.com/docs/caching/cdn-cache/purge
- GitHub integration: https://vercel.com/docs/git/vercel-for-github
- Python builder source (default excludes, whole-repo glob, bytecode fill): https://github.com/vercel/vercel/blob/main/packages/python/src/index.ts
- Render free tier: https://render.com/docs/free

## Not verified

- That FastAPI receives the original `/api/...` path in file-based mode after the rewrite (R7).
- Which dependency manifest Vercel picks for `api/main.py` (R8; sidestepped by 2.2).
- How Vercel counts the bundle against 500 MB, and the real function size.
- Build time, cold-start time on Vercel's CPU, Fluid instance idle lifetime, and whether ASGI startup events run on Vercel (2.5(e) makes the last one moot).
- Vercel's runtime glibc version (R5) and the `/tmp` size.
- Hobby private-repo eligibility (community sources only), and Hobby's non-commercial terms as they apply to a hackathon.
- Plan A2 details (R7 fallback), Render paid prices and regions, and Fly.io's Mumbai region.
- All timings are from this Windows laptop, not Linux.
