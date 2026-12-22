# Master Implementation Plan — Interactive Working Set Model & Thrashing Detection Simulator (`sim.md`)

> **Status:** Planning & Evaluation Phase (Pending User Review / Updates)  
> **Source Specification:** [prd.txt](file:///c:/Users/Asus/OneDrive/Desktop/ospp-sim/prd.txt)  
> **Target Stack:** Pure HTML5, CSS3, Vanilla JavaScript (Zero frameworks, zero backend, 100% offline-ready)

---

## 1. Operating Systems Context & Domain Connection

Before designing the interface and code, this plan grounds every requirement of `prd.txt` in the underlying Operating Systems theory studied in class so the simulator is both **mathematically faithful** and **easy to defend in a college viva**:

1. **Logical Paging & Physical Frames (Virtual Memory Foundation)**
   - A process's logical address space is divided into fixed-size **pages** ($0, 1, 2, \dots$), while physical RAM is divided into equal-sized **frames** ($F_0, F_1, \dots, F_{m-1}$).
   - Because physical memory is smaller than total virtual demand, only actively needed pages reside in frames at a given moment.
2. **Principle of Locality & Denning's Working Set Model (1968)**
   - Programs do not access memory randomly; they exhibit **temporal and spatial locality**, clustering references around a small subset of pages over short intervals.
   - Peter Denning formalized the **Working Set** $W(t, \Delta)$ at reference step $t$ with backward window size $\Delta$ as the set of **distinct pages** referenced in the most recent $\Delta$ memory references:
     $$W(t, \Delta) = \{ p \mid p \text{ was referenced in } [\max(1, t - \Delta + 1),\, t] \}$$
   - The **Working Set Size** is its cardinality: $WSS(t) = |W(t, \Delta)|$.
3. **Page Hits, Page Faults, and FIFO Page Replacement**
   - **Page Hit:** Requested page $r_t$ is already present in one of the $F$ physical frames.
   - **Page Fault:** Requested page $r_t$ is absent from physical memory; the OS must load it into a free frame, or—if all $F$ frames are occupied—evict a resident page using a replacement policy.
   - **Separation of Concerns (PRD Section 5B):** In this educational simulation, **Working Set calculation** strictly measures *recent logical page demand* over window $\Delta$, whereas **FIFO (First-In, First-Out)** independently manages *physical frame eviction* (oldest loaded page leaves first; a Page Hit does **not** alter FIFO queue order).
4. **Memory Pressure vs. Thrashing (Educational Heuristic)**
   - In real systems, **thrashing** happens when the sum of active processes' working sets exceeds available physical frames ($\sum WSS > F$), causing continuous page faults, disk/swap I/O saturation, and collapsing CPU utilization.
   - **Important Theoretical Distinction (PRD Section 5C & 14):** A single step where $WSS(t) > F$ shows **memory pressure** (the full working set cannot fit simultaneously in $F$ frames). Only when that condition persists across multiple consecutive references ($\ge K$, default $K = 3$) does this simulator flag **Potential Thrashing**. It is explicitly presented as a transparent educational approximation rather than a production kernel's thrashing detector (such as Page Fault Frequency tracking or Linux PSI).

---

## 2. Critical Evaluation & Architectural Decisions (Pre-Implementation Review)

Every detail of `prd.txt` was audited line-by-line to resolve subtle edge cases and design choices *before* writing code:

| Area | PRD Requirement / Tension | Evaluated Decision & Rationale |
| :--- | :--- | :--- |
| **1. Reference Design** | Section 8 mentions *"inspired by the supplied Banker's Algorithm Simulator reference website"*, which is not currently in the workspace. | Design a faithful **dark-navy + purple/violet** educational theme matching every bullet in Section 8. *(Open item for user: if you have screenshots/code of that Banker's Algorithm reference, share them before we build!)* |
| **2. Project Folder Structure** | Section 12 illustrates `Working-Set-Thrashing-Simulator/` containing `index.html`, `style.css`, `script.js`, `assets/images/`. Current repo folder is `ospp-sim/`. | Place `index.html`, `style.css`, `script.js`, and `assets/images/` directly at workspace root (`ospp-sim/`) OR inside `Working-Set-Thrashing-Simulator/` if needed for submission packaging. Default recommendation: workspace root so opening the project works immediately. |
| **3. Offline & `file://` Execution** | Section 3 & 11 require running locally on Windows in Chrome/Edge with no Node/backend/internet. | Avoid `<script type="module">` (which fails CORS on `file://` URLs), avoid external CDN fonts/icons/charts. Use standard `<script src="script.js" defer></script>`, local system font stacks, inline SVGs for dynamic UI, and local SVG assets in `assets/images/`. |
| **4. Multi-Section Navigation Flow** | 5 sections: Landing, Learn, Configure, Dashboard, Results. | Use a **sticky single-page layout with a clean top navbar** (`Overview`, `Learn`, `Configure`, `Simulator`, `Results`) and smooth anchor scrolling + guided action buttons (`Start Learning`, `Jump to Simulator`, `Run Simulation`). Keeps all sections accessible while preventing clutter. |
| **5. Page Number Domain** | Examples use `1..6`, while OS textbooks frequently use page `0` (e.g., `7, 0, 1, 2, 0, 3`). | Accept **non-negative integers** ($\ge 0$) in the Page Reference String (comma-separated), and **positive integers** ($\ge 1$) for Memory Frames, Window Size $\Delta$, and Thrashing Threshold $K$. |
| **6. Configurable Thrashing Threshold** | Section 5C specifies *"persist for a configurable number of consecutive references... Suggested initial threshold: 3"*. Section 3 only lists 3 main inputs. | Include a 4th clean configuration input in Section 3: **Thrashing Persistence Threshold ($K$)** defaulting to `3` (with helper text explaining its role). This ensures Section 5C is genuinely configurable, not hardcoded. |
| **7. Reset Button Semantics** | Section 3 has `Reset`; Section 4 has `Reset: Restart the simulation`; Section 14 says *"Make Reset restore the original configuration and clear all statistics."* | Clearly separate the two actions:<br>• **Section 3 ("Reset to Defaults"):** Restores default inputs (`1, 2, 3, 2, 4, 1, 5, 2, 3, 4`, Frames=`3`, $\Delta$=`4`, Threshold=`3`), clears errors, and clears/resets simulation state.<br>• **Section 4 ("Reset Simulation"):** Rewinds the *active* simulation back to Step `0`, clears frame contents/counters/history, and keeps the user's current configuration ready to replay. |
| **8. Final Results Status Rule** | What if thrashing triggered mid-run (e.g. steps 4–7) and stabilized by step 10? | Use **peak severity observed across the run**:<br>• **Green:** $0$ pressure steps ($WSS(t) \le F$ everywhere).<br>• **Yellow:** $\ge 1$ pressure step, but max consecutive streak $< K$.<br>• **Red:** Max consecutive pressure streak $\ge K$ at any point (if it stabilized by the final step, display an explicit note explaining both the peak episode and end-state recovery). |
| **9. Step Synchronization & Undo** | Section 4E requires `Next Step`, `Auto Play`, `Pause`, `Reset`, and `Previous Step` (if practical); Section 14 requires `Next Step` and `Auto Play` to update the same state. | Implement a **single pure step function** `executeNextStep()` called identically by both `Next Step` and the `Auto Play` interval timer, paired with an immutable **snapshot history stack** (`history[]`) so `Previous Step` restores exact prior frames, FIFO queue, counters, and pressure streaks with zero drift. |
| **10. Frame Numbering** | Frame cards need a frame number (`Frame 1` vs `Frame 0`). | Use **1-based display labels** (`Frame 1`, `Frame 2`, ..., `Frame N`) for beginner clarity while keeping internal arrays 0-indexed (`index 0..N-1`), clearly commented in `script.js`. |

---

## 3. System Architecture & File Organization

### 3.1 File Layout (PRD Section 12)
```text
ospp-sim/
├── prd.txt
├── sim.md
├── index.html          # Semantic 5-section structure, tutorial slides, forms, dashboard, results
├── style.css           # Dark-navy + violet design tokens, responsive grids, status themes, transitions
├── script.js           # 3-layer client-side JS: Data State, Simulation Engine, DOM Renderer
└── assets/
    └── images/
        └── hero-memory.svg   # Local vector illustration of Paging, Working Set Window & Frames
```

### 3.2 Three-Layer Client-Side Architecture (PRD Section 6)

#### Layer 1: Data Layer (`simState` & `history`)
Maintained entirely in memory in `script.js`:
```js
const DEFAULT_CONFIG = {
  referenceInput: "1, 2, 3, 2, 4, 1, 5, 2, 3, 4",
  frameCount: 3,
  windowSize: 4,
  thrashingThreshold: 3,
  playSpeedMs: 850
};

// Active runtime state
let simState = {
  config: {
    references: [],         // e.g. [1, 2, 3, ...]
    frameCount: 3,
    windowSize: 4,
    thrashingThreshold: 3
  },
  isInitialized: false,
  isComplete: false,
  currentStep: 0,           // 0 = before first step; 1..N = after step t
  frames: [],               // Array of length frameCount: null | pageNumber
  fifoQueue: [],            // Array of frame indices in insertion (load) order
  lastFrameEvents: [],      // Per-frame metadata: 'empty' | 'newly_loaded' | 'hit' | 'present' + evictedPage
  windowSlice: [],          // Recent <= delta references up to currentStep
  workingSet: [],           // Sorted distinct pages in windowSlice
  wss: 0,                   // workingSet.length
  faults: 0,
  hits: 0,
  maxWss: 0,
  pressureCount: 0,         // Total steps where wss > frameCount
  consecutivePressure: 0,   // Current active streak of wss > frameCount
  maxConsecutivePressure: 0,
  stepStatus: "normal",     // 'normal' | 'pressure' | 'thrashing'
  lastEventMessage: "",     // Human-readable explanation of step t
  traceLog: [],             // Array of per-step summary records for Results Table & Chart
  history: [],              // Deep snapshots at steps 0..currentStep-1 for Previous Step
  autoPlayTimerId: null     // setInterval ID when Auto Play is active
};
```

#### Layer 2: Simulation Logic Layer (Pure, Viva-Readable Functions)
1. **`parseAndValidateInputs(rawString, rawFrames, rawWindow, rawThreshold)`**
   - Splits `rawString` by `,`, trims each token, validates non-empty string, validates no empty tokens (e.g., rejects `1,,2` or `1, 2,`), validates every token matches `/^\d+$/` (non-negative integers).
   - Caps sequence length safely (e.g., `1` to `50` references) and frame/window bounds (e.g., `1` to `12` frames, `1` to `20` window size, `1` to `20` threshold) with explicit, helpful validation error messages so extreme inputs never freeze the browser.
2. **`computeWorkingSet(references, stepNumber, windowSize)`**
   - Computes 0-based bounds: `endIdx = stepNumber - 1`, `startIdx = Math.max(0, endIdx - windowSize + 1)`.
   - Extracts `windowSlice = references.slice(startIdx, endIdx + 1)`.
   - Deduplicates into `workingSet` (sorted numerically ascending for clear mathematical display).
   - Returns `{ startIdx, endIdx, windowSlice, workingSet, wss: workingSet.length }`.
3. **`applyFifoReplacement(frames, fifoQueue, page)`**
   - Clones `frames` and `fifoQueue` (immutability for clean snapshots).
   - Checks `existingFrameIdx = frames.indexOf(page)`:
     - **If `existingFrameIdx !== -1` (Page Hit):** `fifoQueue` stays unchanged; marks `existingFrameIdx` as `'hit'` (`Already Present — Hit`) and other occupied frames as `'present'` (`Already Present`).
     - **If `existingFrameIdx === -1` (Page Fault):**
       - Looks for free frame (`frames.indexOf(null)`).
       - If free frame exists: loads `page` there, appends `freeIdx` to `fifoQueue`, marks frame `'newly_loaded'`.
       - If all frames full: pops `victimIdx = nextQueue.shift()`, records `evictedPage = nextFrames[victimIdx]`, assigns `nextFrames[victimIdx] = page`, appends `victimIdx` to `nextQueue`, marks frame `'newly_loaded'` with `evictedPage`.
   - Identifies `nextEvictFrameIdx = nextFrames.includes(null) ? null : nextQueue[0]` to render a `"Next FIFO Evict"` indicator on the dashboard!
4. **`evaluateMemoryPressure(wss, frameCount, prevStreak, threshold)`**
   - If `wss > frameCount`: `streak = prevStreak + 1`; `status = streak >= threshold ? 'thrashing' : 'pressure'`.
   - Else: `streak = 0`; `status = 'normal'`.
5. **`executeNextStep()` & `stepBackward()` & `resetSimulation()`**
   - `executeNextStep()` snapshots current state into `history`, increments `currentStep`, executes Working Set + FIFO + Pressure logic, appends to `traceLog`, checks completion (`currentStep === references.length`), and calls `renderAll()`.
   - `stepBackward()` stops Auto Play if active, pops from `history`, restores exact prior state, and calls `renderAll()`.

#### Layer 3: Presentation Layer (DOM Controller & Renderers)
- **`TutorialController`**: Manages the 4-card interactive concept walkthrough (`Next`, `Previous`, step indicator pills, mini diagrams, and final `"Configure Simulation"` jump).
- **`ConfigController`**: Handles form validation feedback, `Load Example`, quick Test Case preset pills (Normal / Changing WS / Thrashing), `Run Simulation`, and `Reset to Defaults`.
- **`DashboardRenderer`**: Updates:
  - Progress bar & step badge (`Step t of N`)
  - Horizontal Page Reference Tape (processed Hit/Fault badges, current `t` highlight, upcoming dimmed pills, and sliding $\Delta$-window bracket/highlight!)
  - Memory Frame Cards (Frame #, stored page, `Newly Loaded` / `Already Present` / `Empty`, evicted page tag, `Next FIFO Victim` indicator)
  - Working Set Card (Window slice `[...]`, distinct set `{...}`, `WSS(t)` vs `Available Frames` meter, and Normal / Pressure / Potential Thrashing badge)
  - Counters Card (Processed, Faults, Hits, Fault Rate %, Consecutive Streak)
  - Step Explanation Banner (plain-English narration of step `t`)
  - Control button states (disabling `Previous` at step 0, disabling `Next`/`Auto Play` at step `N`, toggling `Auto Play` / `Pause`)
- **`ResultsRenderer`**: Unlocks full Results & Analysis when `isComplete === true` (and displays an informative placeholder while simulation is in progress or not yet run), rendering all 8 PRD summary metrics, status badge (Green/Yellow/Red), detailed reasoning + dynamic conclusion, an inline SVG chart (`WSS(t)` vs `Available Frames` capacity line), and a collapsible/scrollable Step-by-Step Execution Trace Table.

---

## 4. Hand-Verified Algorithm Check Against PRD Test Cases

All four PRD Section 9 test scenarios were traced manually to verify exact expected outputs before coding:

### Test Case 1: Normal Memory Demand
- **Inputs:** `1, 2, 1, 2, 1, 2` | Frames = `3` | $\Delta$ = `3` | Threshold = `3`
- **Step Trace:**
  - `t=1 (p=1)`: Win `[1]`, $W=\{1\}$, $WSS=1$, Fault, Frames `[1, -, -]`
  - `t=2 (p=2)`: Win `[1,2]`, $W=\{1,2\}$, $WSS=2$, Fault, Frames `[1, 2, -]`
  - `t=3..6 (1,2,1,2)`: $W=\{1,2\}$, $WSS=2 \le 3$, all Hits, Frames `[1, 2, -]`
- **Expected Summary:** Refs=`6`, Faults=`2`, Hits=`4`, Fault Rate=`33.3%`, Final $W=\{1,2\}$, Max $WSS=2$, Pressure Steps=`0`, Status = **Green (Normal)**.

### Test Case 2: Changing Working Set
- **Inputs:** `1, 2, 3, 2, 4, 1, 5, 2, 3` | Frames = `3` | $\Delta$ = `4` | Threshold = `3`
- **Step Trace Highlights:**
  - `t=1..3`: Faults loading `1, 2, 3` (`WSS`: `1 → 2 → 3`).
  - `t=4 (p=2)`: Hit! Win `[1,2,3,2]`, $W=\{1,2,3\}$, $WSS=3$. (FIFO queue remains `[F1, F2, F3]`).
  - `t=5 (p=4)`: Fault! Win `[2,3,2,4]`, $W=\{2,3,4\}$, $WSS=3$. FIFO evicts `1` from Frame 1 → `[4, 2, 3]`.
  - `t=6 (p=1)`: Fault! Win `[3,2,4,1]`, $W=\{1,2,3,4\}$, $WSS=4 > 3$ (**Pressure**, streak `1`). FIFO evicts `2` from Frame 2 → `[4, 1, 3]`.
  - `t=7 (p=5)`: Fault! Win `[2,4,1,5]`, $W=\{1,2,4,5\}$, $WSS=4 > 3$ (**Pressure**, streak `2`). FIFO evicts `3` from Frame 3 → `[4, 1, 5]`.
  - `t=8 (p=2)`: Fault! Win `[4,1,5,2]`, $W=\{1,2,4,5\}$, $WSS=4 > 3$ (**Potential Thrashing**, streak `3`). FIFO evicts `4` from Frame 1 → `[2, 1, 5]`.
  - `t=9 (p=3)`: Fault! Win `[1,5,2,3]`, $W=\{1,2,3,5\}$, $WSS=4 > 3$ (**Potential Thrashing**, streak `4`). FIFO evicts `1` from Frame 2 → `[2, 3, 5]`.
- **Expected Summary:** Refs=`9`, Faults=`8`, Hits=`1`, Fault Rate=`88.9%`, Final $W=\{1,2,3,5\}$, Max $WSS=4$, Pressure Steps=`4`, Status = **Red (Potential Thrashing)** (demonstrating dynamic working-set evolution and eventual thrashing escalation).

### Test Case 3: Memory Pressure & Thrashing
- **Inputs:** `1, 2, 3, 4, 5, 6, 1, 2, 3, 4` | Frames = `2` | $\Delta$ = `4` | Threshold = `3`
- **Step Trace:**
  - `t=1`: $WSS=1 \le 2$ (Normal, Fault)
  - `t=2`: $WSS=2 \le 2$ (Normal, Fault)
  - `t=3`: $WSS=3 > 2$ (Pressure, streak `1`, Fault)
  - `t=4`: $WSS=4 > 2$ (Pressure, streak `2`, Fault)
  - `t=5..10`: $WSS=4 > 2$ (Potential Thrashing, streak `3..8`, all Faults)
- **Expected Summary:** Refs=`10`, Faults=`10`, Hits=`0`, Fault Rate=`100.0%`, Final $W=\{1,2,3,4\}$, Max $WSS=4$, Pressure Steps=`8`, Max Streak=`8`, Status = **Red (Potential Thrashing)**.

### Test Case 4: Invalid Input Handling
- **Inputs:** Empty string `""`, spaces only `"   "`, trailing comma `"1, 2,"`, letters `"1, a, 3"`, decimals `"1, 2.5"`, negative `"-1, 2"`, Frames=`0` or `-2`, $\Delta$=`0`.
- **Expected Behavior:** Non-crashing inline error alert next to offending field(s), ARIA invalid state, simulation does not launch with corrupt state.

---

## 5. Detailed Section-by-Section UI & Visual Design Plan

### Visual Theme Tokens (`style.css`)
- **Canvas:** Deep dark navy (`#090d16`, elevated cards `#111827` / `#161f33`)
- **Accents:** Violet/Purple primary (`#8b5cf6` / `#7c3aed`), Indigo secondary (`#6366f1`), Lavender text highlights (`#c4b5fd`)
- **Borders & Glass Feel:** Subtle `1px solid rgba(139, 92, 246, 0.2)`, soft shadows, rounded `14px`–`18px` cards, smooth `200ms` transitions (respecting `prefers-reduced-motion`).
- **Semantic Badges:**
  - **Green (`#10b981`):** Page Hit, Normal Demand
  - **Yellow/Amber (`#f59e0b`):** Memory Pressure ($WSS > F$, below threshold)
  - **Red/Rose (`#ef4444`):** Page Fault, Newly Loaded, Potential Thrashing ($WSS > F$ for $\ge K$ steps)
  - **Violet (`#8b5cf6`):** Current Active Step & $\Delta$ Window Frame

### Layout of the 5 Sections (`index.html`)
1. **Top Navigation Bar (Sticky):** Brand icon + title + quick jump links (`Overview`, `Learn`, `Configure`, `Simulator`, `Results`) + live simulation state pill (`Idle` / `Running` / `Paused` / `Complete`).
2. **Section 1 — Landing Page (`#landing`):**
   - Hero split layout:
     - Left: Project title (`Working Set Model and Thrashing Simulator`), Subtitle (`Understanding Memory Management Through Interactive Simulation`), concise 2-sentence intro, primary CTA (`Start Learning`), secondary CTA (`Jump to Simulator`).
     - Right: Clean custom SVG illustration (`assets/images/hero-memory.svg`) depicting Virtual Pages → Sliding $\Delta$ Window → Physical Frames.
   - Bottom strip: 3-step overview cards (`1. Learn the Concept`, `2. Configure the Memory`, `3. Run the Simulation`).
3. **Section 2 — Learn the Concept (`#learn`):**
   - Interactive 4-card stepper with progress tabs (`A. Pages & Frames`, `B. Working Set Model`, `C. Page Faults`, `D. Thrashing`):
     - Each slide uses a crisp **mini visual diagram** + bullet takeaways + concrete micro-example (no walls of text).
     - Footer navigation: `Previous` button, step indicator (`Card 1 of 4`), and prominent `Next` button (changing to `Go to Configuration →` on Card 4).
4. **Section 3 — Configure the Simulation (`#configure`):**
   - Clean 2-column form card:
     - Input 1: **Page Reference String** (comma-separated, helper hint + character guidance).
     - Input 2: **Number of Memory Frames** (`number`, default `3`, min `1`).
     - Input 3: **Working Set Window Size ($\Delta$)** (`number`, default `4`, min `1`).
     - Input 4: **Thrashing Persistence Threshold ($K$)** (`number`, default `3`, min `1`, labeled as consecutive steps with $WSS > F$).
     - Inline validation feedback banner.
     - Action Row: `Run Simulation` (primary violet), `Load Example`, `Reset to Defaults`.
     - Quick Scenario Presets row: subtle pills for **Test Case 1 (Normal)**, **Test Case 2 (Changing WS)**, **Test Case 3 (Thrashing)** so demos and testing take one click.
5. **Section 4 — Interactive Simulation Dashboard (`#simulator`):**
   - **Execution Controls Bar + Progress Strip:** `Previous Step`, `Next Step`, `Auto Play` / `Pause`, `Reset Simulation`, plus playback speed selector (`0.5x`, `1x`, `2x`) and live `Step t / N` progress bar.
   - **Panel A — Page Reference Sequence Tape:** Horizontal scrollable track of reference tiles showing index `t`, page number, Hit/Fault dot, active `t` glow, dimmed upcoming pages, and a highlighted bracket/band marking the active $\Delta$ window `[max(1, t - Δ + 1) .. t]`.
   - **Step Narration Banner:** Live 1-line explanation of what happened at step `t` (e.g., *"Step 5: Accessed Page 4 → Page Fault! Evicted Page 2 (oldest in FIFO) from Frame 1."*).
   - **Main 2-Column Dashboard Grid:**
     - **Left — Panel B: Memory Frame Visualization:** Grid of Frame cards (`Frame 1` .. `Frame F`) displaying Frame Number, Stored Page (`Empty` if free), Status badge (`Newly Loaded`, `Already Present (Hit)`, `Already Present`), Eviction note if replaced, and `Next FIFO Victim` badge when full.
     - **Right — Panel C & D: Working Set + Counters:**
       - **Working Set Card:** Recent window references `[...]`, distinct Working Set `{...}`, `WSS(t)` vs `Available Frames` visual ratio bar, and live state badge (`Normal` / `Memory Pressure` / `Potential Thrashing` + consecutive streak counter).
       - **Statistics Card:** 4 metric tiles (`References Processed`, `Page Faults`, `Page Hits`, `Page Fault Rate %`).
6. **Section 5 — Results and Analysis (`#results`):**
   - Locked/waiting state before completion (with prompt to finish stepping or Auto Play), transitioning automatically to full report on completion:
   - **Final Status Banner (Green / Yellow / Red):** Clear title, explanation of *why* this status triggered (exact counts, max streak vs threshold $K$), and short narrative conclusion summarizing the run.
   - **8-Metric Summary Grid:** Total References, Total Faults, Total Hits, Page Fault Rate, Final Working Set, Maximum WSS Observed, Pressure Steps Count, Max Consecutive Pressure Streak.
   - **Visual Timeline Chart (Pure Inline SVG):** Plots `WSS(t)` step curve against a horizontal dashed `Available Frames (F)` threshold line, marking fault points and thrashing zones.
   - **Educational Heuristic Note:** Explicit callout explaining that $WSS(t) > F$ is a transparent educational heuristic, not an exact production OS kernel detector.
   - **Step-by-Step Execution Trace Table:** Scrollable verification table (`t`, `Page`, `Window`, `Working Set`, `WSS`, `Frames`, `Result`, `Memory Status`) for easy manual checking in a viva.

---

## 6. Step-by-Step Implementation Roadmap

Once this plan is approved (with any updates you provide), implementation will proceed in 7 disciplined phases:

1. **Phase 1 — Visual Asset & Base Structure (`assets/images/hero-memory.svg`, `index.html`, `style.css`):**
   - Build semantic HTML5 layout with all 5 sections and accessible ARIA attributes.
   - Create `assets/images/hero-memory.svg` and dark-navy/violet CSS design system with responsive breakpoints (desktop, tablet, mobile).
2. **Phase 2 — Pure Simulation Engine (`script.js` Core):**
   - Implement input parser/validator, `computeWorkingSet()`, `applyFifoReplacement()`, `evaluateMemoryPressure()`, and snapshot-based `executeNextStep()` / `stepBackward()` / `resetSimulation()`.
   - Add beginner-friendly JSDoc/block comments explaining the OS logic for college viva readability.
3. **Phase 3 — Interactive Tutorial (`Learn` Section):**
   - Wire the 4 concept cards, inline SVG micro-diagrams, `Next`/`Previous` navigation, and jump-to-config CTA.
4. **Phase 4 — Configuration & Validation Wiring (`Configure` Section):**
   - Wire `Run Simulation`, `Load Example`, `Reset to Defaults`, preset scenario chips, and live error validation.
5. **Phase 5 — Simulation Dashboard & Playback Controls (`Simulator` Section):**
   - Wire `DashboardRenderer` (Reference Tape + $\Delta$ Window span, Frame Cards + FIFO victim badge, Working Set display, Fault/Hit counters, Narration Banner) and Auto Play / Pause / Next / Previous / Reset synchronization.
6. **Phase 6 — Results, Analysis, SVG Chart & Trace Table (`Results` Section):**
   - Implement final verdict classification (Green/Yellow/Red), reasoning & conclusion generator, WSS-vs-Frames SVG chart, and execution trace table.
7. **Phase 7 — Comprehensive Testing & Verification:**
   - Verify all 4 PRD test cases + boundary cases in headless/live browser (Chrome/Edge) and via `file://` URL.
   - Verify zero console errors, responsive layout at desktop & mobile widths, and complete button/state coverage.

---

## 7. Verification & Viva Readiness Checklist

Before marking the finished project complete, every item below will be tested and verified:
- [ ] **PRD Test Case 1:** `1, 2, 1, 2, 1, 2` (`F=3, Δ=3`) → 2 faults, 4 hits, `33.3%`, max WSS `2`, Green status.
- [ ] **PRD Test Case 2:** `1, 2, 3, 2, 4, 1, 5, 2, 3` (`F=3, Δ=4`) → dynamic working set updates cleanly; FIFO hit on `t=4` does **not** alter eviction order; faults/hits/WSS match hand trace.
- [ ] **PRD Test Case 3:** `1, 2, 3, 4, 5, 6, 1, 2, 3, 4` (`F=2, Δ=4`) → 10 faults, `100%`, 8 pressure steps, Red Potential Thrashing warning triggers at step `5` (3rd consecutive pressure step).
- [ ] **PRD Test Case 4:** Empty input, trailing commas, non-numeric tokens, `Frames <= 0`, `Δ <= 0` → clean user-friendly error alerts, zero JS crashes.
- [ ] **Boundary Cases:** Page `0` in string (`0, 1, 0`), `Frames = 1`, `Δ = 1`, `Δ > sequence.length`, single-page sequence, `Previous Step` after Auto Play pause, `Reset` mid-run and post-run.
- [ ] **Offline & Browser Check:** Opens cleanly directly from `file://` in Chrome/Edge with no network calls and zero console errors.

---

## 8. Items Flagged for User Confirmation (Before Coding)

1. **Reference Website Visuals:** `prd.txt` references a *"supplied Banker's Algorithm Simulator reference website"* which is not present in the folder. Do you want to share a link/screenshot of it, or proceed with the planned dark-navy + purple/violet layout above?
2. **Directory Placement:** Should `index.html`, `style.css`, `script.js`, and `assets/` sit directly inside `ospp-sim/` (recommended), or inside a subfolder named `Working-Set-Thrashing-Simulator/`?
3. **Configurable Threshold & Presets:** Are you happy with exposing the configurable **Thrashing Persistence Threshold** (default `3`) and adding quick preset buttons for PRD Test Cases 1–3 alongside `Load Example`?
