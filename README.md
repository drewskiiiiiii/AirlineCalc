# Flight Plan to Retirement: military-to-airline retirement planner

Open the app and start on **Quick compare**: one page that compares leaving early with staying to 20. The detailed tools are under Advanced.

Live: https://drewskiiiiiii.github.io/airlinecalc/ (GitHub Pages). Or download `index.html` and open it in Chrome, Edge, Safari or Firefox. It works offline, needs no account, and saves to IndexedDB on your device.

## Layout
- `src/airlines.js`: airline benefits database (sources, effective/verified dates, data status per field). This is the only file to edit for contract changes. In the app you can also edit it, import/export it as JSON, or load an update from a URL.
- `src/engine.js`: calculation engine with no UI (military pension, BRS TSP, airline pay, 401(k)/IRS limits, growth, taxes, income, crossover, Monte Carlo). The methodology is in the header comment.
- `src/defaults.js`: default profile.
- `src/charts.js`: SVG charts. `src/store.js`: IndexedDB persistence. `src/app.js`: UI. `src/styles.css`.
- `src/tsp-import.js`: reads a TSP statement (PDF via the bundled pdf.js in `src/vendor/`, Apache-2.0, or pasted text) and proposes balances, allocation and contribution elections for you to review before saving.
- `test/engine.test.js`: known-case tests. Run with `node test/engine.test.js`.
- `build.py`: inlines `src/` into the single root `index.html` that GitHub Pages serves. Run `python3 build.py` after editing `src/`.

## Data status (verified 2026-12-10)
Delta, United, American and Southwest employer contribution rates come from secondary sources (planning firms and aviation news), not the CBAs themselves. Alaska's current contribution rate was not found publicly. The joint Alaska/Hawaiian contract vote runs through 2026-12-22, so Alaska is set to 0% and flagged "needs input". Pay tables use published first-year FO and 12-year captain rates. Intermediate years and some fleets are interpolated estimates. Replace them with the current pay tables.
