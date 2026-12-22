/**
 * ============================================================================
 * Interactive Working Set Model and Thrashing Detection Simulator
 * ============================================================================
 * Client-Side Architecture (3 Layers):
 *   1. Data Layer: Default configurations, quick presets, and runtime state.
 *   2. Simulation Logic Layer: Pure functions for input validation, Working Set
 *      calculation W(t, Δ), FIFO page replacement, and thrashing detection.
 *   3. Presentation Layer: DOM rendering and event handlers for Tutorial,
 *      Configuration, Interactive Dashboard, SVG Chart, and Results Trace.
 *
 * Compatible with direct local file:// execution in Chrome and Edge (no ES
 * module imports, no frameworks, no network dependencies).
 * ============================================================================
 */

"use strict";

/* ==========================================================================
 * LAYER 1: DATA LAYER (DEFAULTS, PRESETS, AND STATE)
 * ========================================================================== */

const POLICY_INFO = {
  fifo: {
    label: "FIFO",
    fullName: "FIFO (First-In, First-Out)",
    subtitle: "FIFO replacement evicts the oldest loaded page when all frames are full.",
    victimTag: "Next FIFO Evict"
  },
  lru: {
    label: "LRU",
    fullName: "LRU (Least Recently Used)",
    subtitle: "LRU replacement evicts the resident page unused for the longest time.",
    victimTag: "Next LRU Evict"
  },
  optimal: {
    label: "Optimal",
    fullName: "Optimal (Belady's Algorithm)",
    subtitle: "Optimal replacement evicts the page not needed for the longest time ahead.",
    victimTag: "Optimal Evict"
  }
};

const DEFAULT_CONFIG = {
  referenceInput: "1, 2, 3, 2, 4, 1, 5, 2, 3, 4",
  frameCount: 3,
  windowSize: 4,
  thrashingThreshold: 3,
  policy: "fifo",
  playSpeedMs: 800
};

const SCENARIO_PRESETS = {
  normal: {
    label: "Normal Memory Demand",
    referenceInput: "1, 2, 1, 2, 1, 2",
    frameCount: 3,
    windowSize: 3,
    thrashingThreshold: 3
  },
  changing: {
    label: "Changing Working Set",
    referenceInput: "1, 2, 3, 2, 4, 1, 5, 2, 3",
    frameCount: 3,
    windowSize: 4,
    thrashingThreshold: 3
  },
  thrashing: {
    label: "Thrashing",
    referenceInput: "1, 2, 3, 4, 5, 6, 1, 2, 3, 4",
    frameCount: 2,
    windowSize: 4,
    thrashingThreshold: 3
  }
};

const LIMITS = {
  maxReferences: 50,
  maxPageNumber: 9999,
  maxFrames: 12,
  maxWindowSize: 20,
  maxThreshold: 20
};

/**
 * Creates a fresh simulation state object for a validated configuration.
 */
function createInitialState(config) {
  const frames = new Array(config.frameCount).fill(null);
  const frameStates = frames.map(function () {
    return { status: "empty", evictedPage: null };
  });
  const emptySteps = new Array(config.frameCount).fill(0);
  const frameMetaNotes = new Array(config.frameCount).fill("");

  return {
    config: {
      references: config.references.slice(),
      frameCount: config.frameCount,
      windowSize: config.windowSize,
      thrashingThreshold: config.thrashingThreshold,
      policy: config.policy || "fifo"
    },
    isInitialized: true,
    isComplete: false,
    currentStep: 0,
    frames: frames,
    fifoQueue: [],
    lruQueue: [],
    loadedStep: emptySteps.slice(),
    lastUsedStep: emptySteps.slice(),
    frameStates: frameStates,
    frameMetaNotes: frameMetaNotes,
    nextVictimIndex: null,
    windowStartIndex: -1,
    windowEndIndex: -1,
    windowSlice: [],
    workingSet: [],
    wss: 0,
    faults: 0,
    hits: 0,
    maxWss: 0,
    pressureCount: 0,
    consecutivePressure: 0,
    maxConsecutivePressure: 0,
    stepStatus: "normal",
    lastOutcome: null,
    lastNarration:
      "Simulation initialized (" +
      POLICY_INFO[config.policy || "fifo"].fullName +
      "). Click Next Step or Auto Play to process the first page reference.",
    refOutcomes: new Array(config.references.length).fill(null),
    traceLog: [],
    history: []
  };
}

/**
 * Captures a deep snapshot of simulation progress (excluding history) so
 * Previous Step restores exact frames, queues, counters, and streaks.
 */
function createSnapshot(state) {
  return {
    isInitialized: state.isInitialized,
    isComplete: state.isComplete,
    currentStep: state.currentStep,
    frames: state.frames.slice(),
    fifoQueue: state.fifoQueue.slice(),
    lruQueue: state.lruQueue.slice(),
    loadedStep: state.loadedStep.slice(),
    lastUsedStep: state.lastUsedStep.slice(),
    frameStates: state.frameStates.map(function (item) {
      return { status: item.status, evictedPage: item.evictedPage };
    }),
    frameMetaNotes: state.frameMetaNotes.slice(),
    nextVictimIndex: state.nextVictimIndex,
    windowStartIndex: state.windowStartIndex,
    windowEndIndex: state.windowEndIndex,
    windowSlice: state.windowSlice.slice(),
    workingSet: state.workingSet.slice(),
    wss: state.wss,
    faults: state.faults,
    hits: state.hits,
    maxWss: state.maxWss,
    pressureCount: state.pressureCount,
    consecutivePressure: state.consecutivePressure,
    maxConsecutivePressure: state.maxConsecutivePressure,
    stepStatus: state.stepStatus,
    lastOutcome: state.lastOutcome,
    lastNarration: state.lastNarration,
    refOutcomes: state.refOutcomes.slice(),
    traceLog: state.traceLog.map(function (entry) {
      return Object.assign({}, entry, {
        windowSlice: entry.windowSlice.slice(),
        workingSet: entry.workingSet.slice(),
        framesSnapshot: entry.framesSnapshot.slice()
      });
    })
  };
}

/* ==========================================================================
 * LAYER 2: PURE SIMULATION LOGIC LAYER
 * ========================================================================== */

/**
 * Validates and parses a positive integer parameter (Frames, Window, Threshold).
 */
function validatePositiveInteger(rawValue, fieldName, maxLimit) {
  const trimmed = String(rawValue === undefined || rawValue === null ? "" : rawValue).trim();

  if (!trimmed) {
    return { valid: false, error: fieldName + " cannot be empty." };
  }
  if (!/^\d+$/.test(trimmed)) {
    return { valid: false, error: fieldName + " must be a positive whole number." };
  }

  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    return { valid: false, error: fieldName + " must be at least 1." };
  }
  if (parsed > maxLimit) {
    return {
      valid: false,
      error: fieldName + " must be " + maxLimit + " or less for clear visual display."
    };
  }

  return { valid: true, value: parsed };
}

/**
 * Parses and validates all four simulation configuration inputs.
 * Rejects empty sequences, trailing/double commas, non-integers, and out-of-range values.
 */
function parseAndValidateInputs(rawReferences, rawFrames, rawWindow, rawThreshold, rawPolicy) {
  const errors = [];
  const invalidFields = [];
  const trimmedRef = String(rawReferences === undefined || rawReferences === null ? "" : rawReferences).trim();
  const parsedRefs = [];
  const policyKey = rawPolicy === undefined || rawPolicy === null ? "fifo" : String(rawPolicy).trim().toLowerCase();

  if (!trimmedRef) {
    errors.push("Page Reference String cannot be empty. Enter comma-separated page numbers (e.g., 1, 2, 3, 2, 4).");
    invalidFields.push("references");
  } else {
    const tokens = trimmedRef.split(",");
    let refError = null;

    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i].trim();

      if (token === "") {
        refError = "Page Reference String contains an empty entry or trailing comma. Check your commas.";
        break;
      }

      if (!/^\d+$/.test(token)) {
        if (/\s/.test(token)) {
          refError = "Separate each page number with a comma (for example: 1, 2, 3, 4).";
        } else {
          refError =
            'Invalid page value "' +
            token +
            '". Use only non-negative whole numbers separated by commas.';
        }
        break;
      }

      const pageNum = Number(token);
      if (!Number.isSafeInteger(pageNum) || pageNum > LIMITS.maxPageNumber) {
        refError = "Page numbers must be whole numbers between 0 and " + LIMITS.maxPageNumber + ".";
        break;
      }

      parsedRefs.push(pageNum);
    }

    if (!refError && parsedRefs.length > LIMITS.maxReferences) {
      refError =
        "Please enter at most " +
        LIMITS.maxReferences +
        " page references (currently " +
        parsedRefs.length +
        ").";
    }

    if (refError) {
      errors.push(refError);
      invalidFields.push("references");
    }
  }

  const framesCheck = validatePositiveInteger(
    rawFrames,
    "Number of Memory Frames",
    LIMITS.maxFrames
  );
  if (!framesCheck.valid) {
    errors.push(framesCheck.error);
    invalidFields.push("frames");
  }

  const windowCheck = validatePositiveInteger(
    rawWindow,
    "Working Set Window Size (Δ)",
    LIMITS.maxWindowSize
  );
  if (!windowCheck.valid) {
    errors.push(windowCheck.error);
    invalidFields.push("windowSize");
  }

  const thresholdCheck = validatePositiveInteger(
    rawThreshold,
    "Thrashing Persistence Threshold",
    LIMITS.maxThreshold
  );
  if (!thresholdCheck.valid) {
    errors.push(thresholdCheck.error);
    invalidFields.push("thrashingThreshold");
  }

  if (!POLICY_INFO[policyKey]) {
    errors.push("Please select a valid page replacement algorithm (FIFO, LRU, or Optimal).");
    invalidFields.push("policy");
  }

  if (errors.length > 0) {
    return {
      valid: false,
      errors: errors,
      invalidFields: invalidFields,
      config: null
    };
  }

  return {
    valid: true,
    errors: [],
    invalidFields: [],
    config: {
      references: parsedRefs,
      frameCount: framesCheck.value,
      windowSize: windowCheck.value,
      thrashingThreshold: thresholdCheck.value,
      policy: policyKey
    }
  };
}

/**
 * Working Set Calculation:
 * Computes W(t, Δ) = distinct pages referenced in [max(1, t - Δ + 1) .. t]
 * and WSS(t) = |W(t, Δ)|.
 *
 * Kept strictly independent from FIFO frame replacement logic.
 */
function computeWorkingSet(references, stepNumber, windowSize) {
  const endIndex = stepNumber - 1;
  const startIndex = Math.max(0, endIndex - windowSize + 1);
  const windowSlice = references.slice(startIndex, endIndex + 1);

  // Deduplicate pages inside the window and sort ascending for readable set notation
  const distinctMap = new Set(windowSlice);
  const workingSet = Array.from(distinctMap).sort(function (a, b) {
    return a - b;
  });

  return {
    startIndex: startIndex,
    endIndex: endIndex,
    windowSlice: windowSlice,
    workingSet: workingSet,
    wss: workingSet.length
  };
}

/**
 * Optimal (Belady's) Victim Selection:
 * Scans future references from startLookaheadIndex onward and selects the
 * resident frame whose next use is farthest in the future (or never used again).
 * Ties among pages never used again are broken deterministically by FIFO load order.
 */
function findOptimalVictimFrame(frames, fifoQueue, references, startLookaheadIndex) {
  let victimIndex = fifoQueue.length > 0 ? fifoQueue[0] : 0;
  let farthestNextUse = -1;

  // Iterate in FIFO order so earlier-loaded pages win ties automatically
  const candidateOrder = fifoQueue.length === frames.length
    ? fifoQueue
    : frames.map(function (_, idx) { return idx; });

  for (let i = 0; i < candidateOrder.length; i += 1) {
    const frameIdx = candidateOrder[i];
    const page = frames[frameIdx];
    const nextUseIndex = references.indexOf(page, startLookaheadIndex);

    if (nextUseIndex === -1) {
      return frameIdx;
    }

    if (nextUseIndex > farthestNextUse) {
      farthestNextUse = nextUseIndex;
      victimIndex = frameIdx;
    }
  }

  return victimIndex;
}

/**
 * Selects which occupied frame index to evict according to the active policy.
 */
function selectVictimFrameIndex(policy, frames, fifoQueue, lruQueue, references, nextLookaheadIndex) {
  if (policy === "lru") {
    return lruQueue[0];
  }
  if (policy === "optimal") {
    return findOptimalVictimFrame(frames, fifoQueue, references, nextLookaheadIndex);
  }
  return fifoQueue[0];
}

/**
 * Builds concise per-frame metadata text matching the chosen algorithm.
 */
function buildFrameMetaNotes(policy, frames, loadedStep, lastUsedStep, references, nextLookaheadIndex) {
  return frames.map(function (page, idx) {
    if (page === null) {
      return "";
    }
    if (policy === "lru") {
      return "Last used at step " + lastUsedStep[idx];
    }
    if (policy === "optimal") {
      if (nextLookaheadIndex >= references.length) {
        return "End of sequence";
      }
      const nextUse = references.indexOf(page, nextLookaheadIndex);
      return nextUse === -1 ? "Not used again" : "Next use at step " + (nextUse + 1);
    }
    return "Loaded at step " + loadedStep[idx];
  });
}

/**
 * Unified Page Replacement Policy Engine (FIFO, LRU, or Optimal):
 * - On Page Hit: updates LRU recency when policy is LRU; keeps FIFO load queue unchanged.
 * - On Page Fault: fills an empty frame if available; otherwise evicts the policy victim.
 */
function applyPageReplacement(options) {
  const policy = options.policy || "fifo";
  const nextFrames = options.frames.slice();
  const nextFifoQueue = options.fifoQueue.slice();
  const nextLruQueue = (options.lruQueue || []).slice();
  const nextLoadedStep = (options.loadedStep || new Array(nextFrames.length).fill(0)).slice();
  const nextLastUsedStep = (options.lastUsedStep || new Array(nextFrames.length).fill(0)).slice();
  const references = options.references || [];
  const stepNumber = options.stepNumber || 1;
  const page = options.page;
  const nextLookaheadIndex = stepNumber; // 0-based index of the step AFTER currentStep

  const existingIndex = nextFrames.indexOf(page);
  let isHit = false;
  let targetFrameIndex;
  let evictedPage = null;

  if (existingIndex !== -1) {
    isHit = true;
    targetFrameIndex = existingIndex;
    nextLastUsedStep[targetFrameIndex] = stepNumber;

    // Refresh recency in LRU queue (FIFO queue stays untouched)
    const lruPos = nextLruQueue.indexOf(targetFrameIndex);
    if (lruPos !== -1) {
      nextLruQueue.splice(lruPos, 1);
    }
    nextLruQueue.push(targetFrameIndex);
  } else {
    const freeIndex = nextFrames.indexOf(null);

    if (freeIndex !== -1) {
      targetFrameIndex = freeIndex;
      nextFrames[targetFrameIndex] = page;
      nextFifoQueue.push(targetFrameIndex);
      nextLruQueue.push(targetFrameIndex);
    } else {
      targetFrameIndex = selectVictimFrameIndex(
        policy,
        nextFrames,
        nextFifoQueue,
        nextLruQueue,
        references,
        nextLookaheadIndex
      );
      evictedPage = nextFrames[targetFrameIndex];
      nextFrames[targetFrameIndex] = page;

      const fifoPos = nextFifoQueue.indexOf(targetFrameIndex);
      if (fifoPos !== -1) {
        nextFifoQueue.splice(fifoPos, 1);
      }
      nextFifoQueue.push(targetFrameIndex);

      const lruPos = nextLruQueue.indexOf(targetFrameIndex);
      if (lruPos !== -1) {
        nextLruQueue.splice(lruPos, 1);
      }
      nextLruQueue.push(targetFrameIndex);
    }

    nextLoadedStep[targetFrameIndex] = stepNumber;
    nextLastUsedStep[targetFrameIndex] = stepNumber;
  }

  const frameStates = nextFrames.map(function (storedPage, idx) {
    if (storedPage === null) {
      return { status: "empty", evictedPage: null };
    }
    if (idx === targetFrameIndex) {
      return isHit
        ? { status: "hit", evictedPage: null }
        : { status: "newly_loaded", evictedPage: evictedPage };
    }
    return { status: "present", evictedPage: null };
  });

  const hasFreeSlot = nextFrames.indexOf(null) !== -1;
  let nextVictimIndex = null;
  if (!hasFreeSlot && nextFrames.length > 0) {
    if (policy === "optimal") {
      nextVictimIndex =
        nextLookaheadIndex < references.length
          ? findOptimalVictimFrame(nextFrames, nextFifoQueue, references, nextLookaheadIndex)
          : null;
    } else {
      nextVictimIndex = selectVictimFrameIndex(
        policy,
        nextFrames,
        nextFifoQueue,
        nextLruQueue,
        references,
        nextLookaheadIndex
      );
    }
  }

  return {
    isHit: isHit,
    targetFrameIndex: targetFrameIndex,
    evictedPage: evictedPage,
    frames: nextFrames,
    fifoQueue: nextFifoQueue,
    lruQueue: nextLruQueue,
    loadedStep: nextLoadedStep,
    lastUsedStep: nextLastUsedStep,
    frameStates: frameStates,
    frameMetaNotes: buildFrameMetaNotes(
      policy,
      nextFrames,
      nextLoadedStep,
      nextLastUsedStep,
      references,
      nextLookaheadIndex
    ),
    nextVictimIndex: nextVictimIndex
  };
}

/**
 * Convenience wrapper preserved for direct FIFO policy calls.
 */
function applyFifoReplacement(currentFrames, currentQueue, page) {
  return applyPageReplacement({
    policy: "fifo",
    frames: currentFrames,
    fifoQueue: currentQueue,
    page: page
  });
}

/**
 * Educational Memory Pressure & Thrashing Heuristic:
 * Compares working-set size WSS(t) against physical frame capacity F.
 * - WSS <= F: Normal memory demand (resets consecutive pressure streak).
 * - WSS > F for fewer than threshold steps: Memory Pressure.
 * - WSS > F for >= threshold consecutive steps: Potential Thrashing.
 */
function evaluateMemoryPressure(wss, frameCount, prevStreak, threshold) {
  if (wss <= frameCount) {
    return {
      isPressure: false,
      consecutivePressure: 0,
      status: "normal"
    };
  }

  const nextStreak = prevStreak + 1;
  return {
    isPressure: true,
    consecutivePressure: nextStreak,
    status: nextStreak >= threshold ? "thrashing" : "pressure"
  };
}

/**
 * Calculates Page Fault Rate as a percentage: (faults / processed) * 100.
 */
function calculateFaultRate(faults, processedCount) {
  if (processedCount === 0) {
    return 0;
  }
  return (faults / processedCount) * 100;
}

/**
 * Advances a simulation state forward by exactly one page reference step.
 * Used identically by both manual Next Step and Auto Play.
 */
function advanceSimulationStep(prevState) {
  const totalRefs = prevState.config.references.length;
  if (prevState.currentStep >= totalRefs) {
    return prevState;
  }

  const snapshot = createSnapshot(prevState);
  const nextHistory = prevState.history.concat([snapshot]);
  const nextStep = prevState.currentStep + 1;
  const page = prevState.config.references[nextStep - 1];

  // 1. Working Set calculation
  const wsResult = computeWorkingSet(
    prevState.config.references,
    nextStep,
    prevState.config.windowSize
  );

  // 2. Physical memory allocation / replacement using selected policy (FIFO, LRU, or Optimal)
  const policyKey = prevState.config.policy || "fifo";
  const policyMeta = POLICY_INFO[policyKey] || POLICY_INFO.fifo;
  const replacementResult = applyPageReplacement({
    policy: policyKey,
    frames: prevState.frames,
    fifoQueue: prevState.fifoQueue,
    lruQueue: prevState.lruQueue,
    loadedStep: prevState.loadedStep,
    lastUsedStep: prevState.lastUsedStep,
    references: prevState.config.references,
    stepNumber: nextStep,
    page: page
  });

  // 3. Fault & hit counters
  const nextHits = prevState.hits + (replacementResult.isHit ? 1 : 0);
  const nextFaults = prevState.faults + (replacementResult.isHit ? 0 : 1);
  const nextMaxWss = Math.max(prevState.maxWss, wsResult.wss);

  // 4. Memory pressure & thrashing detection
  const pressureResult = evaluateMemoryPressure(
    wsResult.wss,
    prevState.config.frameCount,
    prevState.consecutivePressure,
    prevState.config.thrashingThreshold
  );

  const nextPressureCount = prevState.pressureCount + (pressureResult.isPressure ? 1 : 0);
  const nextMaxConsecutive = Math.max(
    prevState.maxConsecutivePressure,
    pressureResult.consecutivePressure
  );

  // 5. Build clear step narration for students
  const frameLabel = "Frame " + (replacementResult.targetFrameIndex + 1);
  let narration = "Step " + nextStep + ": Accessed Page " + page + " -> ";

  if (replacementResult.isHit) {
    narration += "Page Hit! Already resident in " + frameLabel + ".";
  } else if (replacementResult.evictedPage !== null) {
    narration +=
      "Page Fault! All frames full, so " +
      policyMeta.label +
      " evicted Page " +
      replacementResult.evictedPage +
      " from " +
      frameLabel +
      " and loaded Page " +
      page +
      ".";
  } else {
    narration += "Page Fault! Loaded into free " + frameLabel + ".";
  }

  if (pressureResult.status === "thrashing") {
    narration +=
      " Potential Thrashing warning: WSS (" +
      wsResult.wss +
      ") exceeded " +
      prevState.config.frameCount +
      " frames for " +
      pressureResult.consecutivePressure +
      " consecutive steps.";
  } else if (pressureResult.status === "pressure") {
    narration +=
      " Memory Pressure: WSS (" +
      wsResult.wss +
      ") exceeds " +
      prevState.config.frameCount +
      " frames (streak " +
      pressureResult.consecutivePressure +
      " of " +
      prevState.config.thrashingThreshold +
      ").";
  }

  const nextRefOutcomes = prevState.refOutcomes.slice();
  nextRefOutcomes[nextStep - 1] = replacementResult.isHit ? "hit" : "fault";

  const traceEntry = {
    step: nextStep,
    page: page,
    windowSlice: wsResult.windowSlice.slice(),
    workingSet: wsResult.workingSet.slice(),
    wss: wsResult.wss,
    framesSnapshot: replacementResult.frames.slice(),
    isHit: replacementResult.isHit,
    evictedPage: replacementResult.evictedPage,
    targetFrameIndex: replacementResult.targetFrameIndex,
    status: pressureResult.status,
    consecutivePressure: pressureResult.consecutivePressure
  };

  return {
    config: prevState.config,
    isInitialized: true,
    isComplete: nextStep === totalRefs,
    currentStep: nextStep,
    frames: replacementResult.frames,
    fifoQueue: replacementResult.fifoQueue,
    lruQueue: replacementResult.lruQueue,
    loadedStep: replacementResult.loadedStep,
    lastUsedStep: replacementResult.lastUsedStep,
    frameStates: replacementResult.frameStates,
    frameMetaNotes: replacementResult.frameMetaNotes,
    nextVictimIndex: replacementResult.nextVictimIndex,
    windowStartIndex: wsResult.startIndex,
    windowEndIndex: wsResult.endIndex,
    windowSlice: wsResult.windowSlice,
    workingSet: wsResult.workingSet,
    wss: wsResult.wss,
    faults: nextFaults,
    hits: nextHits,
    maxWss: nextMaxWss,
    pressureCount: nextPressureCount,
    consecutivePressure: pressureResult.consecutivePressure,
    maxConsecutivePressure: nextMaxConsecutive,
    stepStatus: pressureResult.status,
    lastOutcome: replacementResult.isHit ? "hit" : "fault",
    lastNarration: narration,
    refOutcomes: nextRefOutcomes,
    traceLog: prevState.traceLog.concat([traceEntry]),
    history: nextHistory
  };
}

/**
 * Steps backward to the previous snapshot stored in history.
 */
function rewindSimulationStep(currentState) {
  if (!currentState.history || currentState.history.length === 0) {
    return currentState;
  }

  const nextHistory = currentState.history.slice(0, -1);
  const previousSnapshot = currentState.history[currentState.history.length - 1];

  return Object.assign({}, previousSnapshot, {
    config: currentState.config,
    history: nextHistory
  });
}

/**
 * Generates final Results & Analysis summary metrics, Green/Yellow/Red verdict,
 * justification, and educational conclusion once simulation completes.
 */
function generateResultsAnalysis(state) {
  const totalRefs = state.config.references.length;
  const frameCount = state.config.frameCount;
  const threshold = state.config.thrashingThreshold;
  const policyKey = state.config.policy || "fifo";
  const policyMeta = POLICY_INFO[policyKey] || POLICY_INFO.fifo;
  const faultRate = calculateFaultRate(state.faults, totalRefs);
  const faultRateText = faultRate.toFixed(1) + "%";

  let statusColor = "green";
  let statusPill = "GREEN • NORMAL DEMAND";
  let statusTitle = "Memory demand is within available frame capacity.";
  let statusSummaryLabel = "Normal";
  let reason = "";
  let conclusion = "";

  if (state.maxConsecutivePressure >= threshold) {
    statusColor = "red";
    statusPill = "RED • POTENTIAL THRASHING";
    statusTitle = "Potential thrashing condition detected.";
    statusSummaryLabel = "Potential Thrashing";

    reason =
      "Working-set demand exceeded the " +
      frameCount +
      " available physical frames on " +
      state.pressureCount +
      " of " +
      totalRefs +
      " references, persisting for up to " +
      state.maxConsecutivePressure +
      " consecutive steps (reaching the configured threshold of " +
      threshold +
      "). Peak working-set size reached " +
      state.maxWss +
      " distinct pages.";

    if (state.consecutivePressure === 0) {
      reason +=
        " Note: Working-set demand dropped back within capacity by the final reference, though sustained pressure occurred earlier.";
    }

    conclusion =
      "Using " +
      policyMeta.fullName +
      ", the active working set outgrew available RAM frames (" +
      state.maxWss +
      " > " +
      frameCount +
      "), causing " +
      state.faults +
      " page faults (" +
      faultRateText +
      " fault rate). Allocating at least " +
      state.maxWss +
      " frames would cover peak working-set demand.";
  } else if (state.pressureCount > 0) {
    statusColor = "yellow";
    statusPill = "YELLOW • MEMORY PRESSURE";
    statusTitle = "Memory pressure detected.";
    statusSummaryLabel = "Memory Pressure";

    reason =
      "Working-set size exceeded " +
      frameCount +
      " available frames on " +
      state.pressureCount +
      " reference(s) (peak WSS = " +
      state.maxWss +
      "), but consecutive pressure lasted at most " +
      state.maxConsecutivePressure +
      " step(s), staying below the thrashing threshold of " +
      threshold +
      ".";

    conclusion =
      "Under " +
      policyMeta.fullName +
      ", brief working-set spikes caused " +
      state.faults +
      " page faults and " +
      state.hits +
      " page hits (" +
      faultRateText +
      " fault rate). Demand did not stay overloaded long enough to trigger the thrashing alert.";
  } else {
    reason =
      "Throughout all " +
      totalRefs +
      " references, the working-set size never exceeded the " +
      frameCount +
      " available physical frames (peak WSS = " +
      state.maxWss +
      " <= " +
      frameCount +
      ").";

    conclusion =
      "Under " +
      policyMeta.fullName +
      ", available physical memory comfortably held the process's working set, keeping locality intact with " +
      state.hits +
      " page hits and " +
      state.faults +
      " page faults (" +
      faultRateText +
      " fault rate) and zero memory pressure.";
  }

  return {
    policyKey: policyKey,
    policyLabel: policyMeta.label,
    totalRefs: totalRefs,
    faults: state.faults,
    hits: state.hits,
    faultRateText: faultRateText,
    finalWorkingSet: state.workingSet.slice(),
    maxWss: state.maxWss,
    pressureCount: state.pressureCount,
    maxConsecutivePressure: state.maxConsecutivePressure,
    statusColor: statusColor,
    statusPill: statusPill,
    statusTitle: statusTitle,
    statusSummaryLabel: statusSummaryLabel,
    reason: reason,
    conclusion: conclusion
  };
}

/* ==========================================================================
 * LAYER 3: PRESENTATION LAYER (DOM RENDERERS & CONTROLLERS)
 * ========================================================================== */

if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", function () {
    // Runtime UI state
    let appState = null;
    let autoPlayTimerId = null;
    let activeTutorialSlide = 0;

    // Cache DOM elements once
    const dom = {
      navToggle: document.getElementById("nav-toggle"),
      primaryNav: document.getElementById("primary-nav"),
      navStatusPill: document.getElementById("nav-status-pill"),

      // Tutorial
      tutorialTabs: Array.from(document.querySelectorAll("[data-tutorial-tab]")),
      tutorialSlides: Array.from(document.querySelectorAll("[data-tutorial-slide]")),
      tutorialDots: Array.from(document.querySelectorAll("[data-dot]")),
      tutorialStepLabel: document.getElementById("tutorial-step-label"),
      btnTutorialPrev: document.getElementById("btn-tutorial-prev"),
      btnTutorialNext: document.getElementById("btn-tutorial-next"),

      // Configuration
      configForm: document.getElementById("config-form"),
      inputReferences: document.getElementById("input-references"),
      inputFrames: document.getElementById("input-frames"),
      inputWindow: document.getElementById("input-window"),
      inputThreshold: document.getElementById("input-threshold"),
      policyInputs: Array.from(document.querySelectorAll('input[name="policy"]')),
      configError: document.getElementById("config-error"),
      presetButtons: Array.from(document.querySelectorAll("[data-preset]")),
      btnLoadExample: document.getElementById("btn-load-example"),
      btnConfigReset: document.getElementById("btn-config-reset"),

      // Dashboard
      simConfigBadges: document.getElementById("sim-config-badges"),
      dashboardPolicyTag: document.getElementById("dashboard-policy-tag"),
      framesPolicySubtitle: document.getElementById("frames-policy-subtitle"),
      btnPrevStep: document.getElementById("btn-prev-step"),
      btnNextStep: document.getElementById("btn-next-step"),
      btnAutoPlay: document.getElementById("btn-auto-play"),
      btnPause: document.getElementById("btn-pause"),
      btnSimReset: document.getElementById("btn-sim-reset"),
      selectPlaySpeed: document.getElementById("select-play-speed"),
      simStepLabel: document.getElementById("sim-step-label"),
      simProgressPct: document.getElementById("sim-progress-pct"),
      simProgressBar: document.getElementById("sim-progress-bar"),
      simProgressFill: document.getElementById("sim-progress-fill"),
      sequenceTrack: document.getElementById("reference-sequence-track"),
      stepNarration: document.getElementById("step-narration"),
      framesGrid: document.getElementById("frames-grid"),
      wsPressureBadge: document.getElementById("ws-pressure-badge"),
      wsWindowSlice: document.getElementById("ws-window-slice"),
      wsDistinctPills: document.getElementById("ws-distinct-pills"),
      wsCapacityText: document.getElementById("ws-capacity-text"),
      wsCapacityFill: document.getElementById("ws-capacity-fill"),
      wsStreakText: document.getElementById("ws-streak-text"),
      statProcessed: document.getElementById("stat-processed"),
      statFaults: document.getElementById("stat-faults"),
      statHits: document.getElementById("stat-hits"),
      statFaultRate: document.getElementById("stat-fault-rate"),

      // Results
      resultsPendingBanner: document.getElementById("results-pending-banner"),
      resultsContent: document.getElementById("results-content"),
      finalStatusBanner: document.getElementById("final-status-banner"),
      finalStatusPill: document.getElementById("final-status-pill"),
      finalStatusTitle: document.getElementById("final-status-title"),
      finalStatusReason: document.getElementById("final-status-reason"),
      finalConclusionText: document.getElementById("final-conclusion-text"),
      resTotalRefs: document.getElementById("res-total-refs"),
      resTotalFaults: document.getElementById("res-total-faults"),
      resTotalHits: document.getElementById("res-total-hits"),
      resFaultRate: document.getElementById("res-fault-rate"),
      resFinalWs: document.getElementById("res-final-ws"),
      resMaxWss: document.getElementById("res-max-wss"),
      resPressureCount: document.getElementById("res-pressure-count"),
      resStatusSummary: document.getElementById("res-status-summary"),
      wssChartContainer: document.getElementById("wss-chart-container"),
      traceTableSubtitle: document.getElementById("trace-table-subtitle"),
      traceTableBody: document.getElementById("trace-table-body")
    };

    /* ----------------------------------------------------------------------
     * Mobile Nav Toggle
     * ---------------------------------------------------------------------- */
    if (dom.navToggle && dom.primaryNav) {
      dom.navToggle.addEventListener("click", function () {
        const expanded = dom.primaryNav.classList.toggle("is-open");
        dom.navToggle.setAttribute("aria-expanded", String(expanded));
      });

      dom.primaryNav.addEventListener("click", function (event) {
        if (event.target.classList.contains("nav-link")) {
          dom.primaryNav.classList.remove("is-open");
          dom.navToggle.setAttribute("aria-expanded", "false");
        }
      });
    }

    /* ----------------------------------------------------------------------
     * Tutorial Stepper Controller
     * ---------------------------------------------------------------------- */
    function renderTutorialSlide(index) {
      const totalSlides = dom.tutorialSlides.length;
      activeTutorialSlide = Math.max(0, Math.min(index, totalSlides - 1));

      dom.tutorialSlides.forEach(function (slide, idx) {
        const isActive = idx === activeTutorialSlide;
        slide.classList.toggle("is-active", isActive);
        slide.hidden = !isActive;
      });

      dom.tutorialTabs.forEach(function (tab, idx) {
        const isActive = idx === activeTutorialSlide;
        tab.classList.toggle("is-active", isActive);
        tab.setAttribute("aria-selected", String(isActive));
      });

      dom.tutorialDots.forEach(function (dot, idx) {
        dot.classList.toggle("is-active", idx === activeTutorialSlide);
      });

      dom.tutorialStepLabel.textContent = "Concept " + (activeTutorialSlide + 1) + " of " + totalSlides;
      dom.btnTutorialPrev.disabled = activeTutorialSlide === 0;
      dom.btnTutorialNext.textContent =
        activeTutorialSlide === totalSlides - 1 ? "Go to Configure \u2192" : "Next \u2192";
    }

    dom.tutorialTabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        const targetIndex = Number(tab.getAttribute("data-tutorial-tab"));
        renderTutorialSlide(targetIndex);
      });
    });

    dom.btnTutorialPrev.addEventListener("click", function () {
      renderTutorialSlide(activeTutorialSlide - 1);
    });

    dom.btnTutorialNext.addEventListener("click", function () {
      if (activeTutorialSlide < dom.tutorialSlides.length - 1) {
        renderTutorialSlide(activeTutorialSlide + 1);
      } else {
        document.getElementById("configure").scrollIntoView({ behavior: "smooth" });
        dom.inputReferences.focus();
      }
    });

    /* ----------------------------------------------------------------------
     * Auto Play Management
     * ---------------------------------------------------------------------- */
    function stopAutoPlay() {
      if (autoPlayTimerId !== null) {
        clearInterval(autoPlayTimerId);
        autoPlayTimerId = null;
      }
    }

    function startAutoPlay() {
      if (!appState || appState.isComplete || autoPlayTimerId !== null) {
        return;
      }

      const delayMs = Number(dom.selectPlaySpeed.value) || DEFAULT_CONFIG.playSpeedMs;

      autoPlayTimerId = setInterval(function () {
        if (!appState || appState.isComplete) {
          stopAutoPlay();
          renderApplication();
          return;
        }

        appState = advanceSimulationStep(appState);

        if (appState.isComplete) {
          stopAutoPlay();
        }
        renderApplication();
      }, delayMs);

      renderApplication();
    }

    /* ----------------------------------------------------------------------
     * Configuration Helpers & Event Handlers
     * ---------------------------------------------------------------------- */
    function clearValidationErrors() {
      dom.configError.hidden = true;
      dom.configError.textContent = "";
      dom.inputReferences.classList.remove("input-invalid");
      dom.inputFrames.classList.remove("input-invalid");
      dom.inputWindow.classList.remove("input-invalid");
      dom.inputThreshold.classList.remove("input-invalid");
    }

    function showValidationErrors(errors, invalidFields) {
      const listItems = errors
        .map(function (msg) {
          return "<li>" + escapeHtml(msg) + "</li>";
        })
        .join("");

      dom.configError.innerHTML =
        "<strong>Please check your inputs:</strong><ul style='margin:0.4rem 0 0;padding-left:1.2rem'>" +
        listItems +
        "</ul>";
      dom.configError.hidden = false;

      if (invalidFields.indexOf("references") !== -1) {
        dom.inputReferences.classList.add("input-invalid");
      }
      if (invalidFields.indexOf("frames") !== -1) {
        dom.inputFrames.classList.add("input-invalid");
      }
      if (invalidFields.indexOf("windowSize") !== -1) {
        dom.inputWindow.classList.add("input-invalid");
      }
      if (invalidFields.indexOf("thrashingThreshold") !== -1) {
        dom.inputThreshold.classList.add("input-invalid");
      }
    }

    function getSelectedPolicy() {
      const selected = dom.policyInputs.find(function (inputEl) {
        return inputEl.checked;
      });
      return selected ? selected.value : DEFAULT_CONFIG.policy;
    }

    function applyFormValues(values, selectedPresetKey, preservePolicy) {
      dom.inputReferences.value = values.referenceInput;
      dom.inputFrames.value = String(values.frameCount);
      dom.inputWindow.value = String(values.windowSize);
      dom.inputThreshold.value = String(values.thrashingThreshold);

      if (!preservePolicy) {
        const targetPolicy = values.policy || DEFAULT_CONFIG.policy;
        dom.policyInputs.forEach(function (inputEl) {
          inputEl.checked = inputEl.value === targetPolicy;
        });
      }

      dom.presetButtons.forEach(function (btn) {
        const key = btn.getAttribute("data-preset");
        btn.classList.toggle("is-selected", Boolean(selectedPresetKey && key === selectedPresetKey));
      });

      clearValidationErrors();
    }

    function getRawInputValue(inputEl) {
      if (inputEl.validity && inputEl.validity.badInput) {
        return "invalid_number_text";
      }
      return inputEl.value;
    }

    function initializeSimulationFromForm(shouldScrollToDashboard) {
      stopAutoPlay();
      clearValidationErrors();

      const validation = parseAndValidateInputs(
        dom.inputReferences.value,
        getRawInputValue(dom.inputFrames),
        getRawInputValue(dom.inputWindow),
        getRawInputValue(dom.inputThreshold),
        getSelectedPolicy()
      );

      if (!validation.valid) {
        showValidationErrors(validation.errors, validation.invalidFields);
        return false;
      }

      appState = createInitialState(validation.config);
      renderApplication();

      if (shouldScrollToDashboard) {
        document.getElementById("simulator").scrollIntoView({ behavior: "smooth" });
      }
      return true;
    }

    dom.configForm.addEventListener("submit", function (event) {
      event.preventDefault();
      initializeSimulationFromForm(true);
    });

    dom.presetButtons.forEach(function (button) {
      button.addEventListener("click", function () {
        const presetKey = button.getAttribute("data-preset");
        const preset = SCENARIO_PRESETS[presetKey];
        if (!preset) {
          return;
        }
        applyFormValues(preset, presetKey, true);
        initializeSimulationFromForm(false);
      });
    });

    dom.btnLoadExample.addEventListener("click", function () {
      applyFormValues(DEFAULT_CONFIG, null, false);
      initializeSimulationFromForm(false);
    });

    // Section 3 Reset: restores original configuration defaults and clears statistics
    dom.btnConfigReset.addEventListener("click", function () {
      stopAutoPlay();
      dom.selectPlaySpeed.value = String(DEFAULT_CONFIG.playSpeedMs);
      applyFormValues(DEFAULT_CONFIG, null, false);
      initializeSimulationFromForm(false);
    });

    // Clear selected preset highlight if user manually edits any field
    [dom.inputReferences, dom.inputFrames, dom.inputWindow, dom.inputThreshold].forEach(function (inputEl) {
      inputEl.addEventListener("input", function () {
        dom.presetButtons.forEach(function (btn) {
          btn.classList.remove("is-selected");
        });
      });
    });

    dom.policyInputs.forEach(function (radioEl) {
      radioEl.addEventListener("change", function () {
        clearValidationErrors();
      });
    });

    /* ----------------------------------------------------------------------
     * Dashboard Execution Controls
     * ---------------------------------------------------------------------- */
    dom.btnNextStep.addEventListener("click", function () {
      if (!appState || appState.isComplete) {
        return;
      }
      stopAutoPlay();
      appState = advanceSimulationStep(appState);
      renderApplication();
    });

    dom.btnPrevStep.addEventListener("click", function () {
      if (!appState || appState.currentStep === 0) {
        return;
      }
      stopAutoPlay();
      appState = rewindSimulationStep(appState);
      renderApplication();
    });

    dom.btnAutoPlay.addEventListener("click", function () {
      startAutoPlay();
    });

    dom.btnPause.addEventListener("click", function () {
      stopAutoPlay();
      renderApplication();
    });

    // Section 4 Reset: restarts active simulation back to Step 0 while keeping current configuration
    dom.btnSimReset.addEventListener("click", function () {
      if (!appState) {
        return;
      }
      stopAutoPlay();
      appState = createInitialState(appState.config);
      renderApplication();
    });

    dom.selectPlaySpeed.addEventListener("change", function () {
      if (autoPlayTimerId !== null) {
        stopAutoPlay();
        startAutoPlay();
      }
    });

    /* ----------------------------------------------------------------------
     * DOM Rendering Functions
     * ---------------------------------------------------------------------- */
    function renderHeaderStatus() {
      const pill = dom.navStatusPill;
      pill.className = "status-pill";

      if (!appState || appState.currentStep === 0) {
        pill.classList.add("status-idle");
        pill.textContent = "Ready";
      } else if (autoPlayTimerId !== null) {
        pill.classList.add("status-playing");
        pill.textContent =
          "Auto Playing (" + appState.currentStep + "/" + appState.config.references.length + ")";
      } else if (appState.isComplete) {
        pill.classList.add("status-complete");
        pill.textContent = "Completed";
      } else {
        pill.classList.add("status-paused");
        pill.textContent =
          "Paused (" + appState.currentStep + "/" + appState.config.references.length + ")";
      }
    }

    function renderControlsAndProgress() {
      const total = appState.config.references.length;
      const step = appState.currentStep;
      const pct = total === 0 ? 0 : Math.round((step / total) * 100);
      const isPlaying = autoPlayTimerId !== null;
      const policyMeta = POLICY_INFO[appState.config.policy || "fifo"] || POLICY_INFO.fifo;

      dom.simConfigBadges.innerHTML =
        '<span class="meta-pill">Algorithm: <strong>' +
        policyMeta.label +
        "</strong></span>" +
        '<span class="meta-pill">Frames: <strong>' +
        appState.config.frameCount +
        "</strong></span>" +
        '<span class="meta-pill">Window &Delta;: <strong>' +
        appState.config.windowSize +
        "</strong></span>" +
        '<span class="meta-pill">Threshold: <strong>' +
        appState.config.thrashingThreshold +
        "</strong></span>";

      dom.dashboardPolicyTag.textContent = "Policy: " + policyMeta.label;
      dom.framesPolicySubtitle.textContent = policyMeta.subtitle;

      dom.simStepLabel.textContent = "Step " + step + " of " + total;
      dom.simProgressPct.textContent = pct + "%";
      dom.simProgressBar.setAttribute("aria-valuenow", String(pct));
      dom.simProgressFill.style.width = pct + "%";

      dom.btnPrevStep.disabled = step === 0;
      dom.btnNextStep.disabled = appState.isComplete || isPlaying;
      dom.btnAutoPlay.disabled = appState.isComplete || isPlaying;
      dom.btnPause.disabled = !isPlaying;
    }

    function renderSequenceTrack() {
      const refs = appState.config.references;
      const currentIdx = appState.currentStep - 1;
      const winStart = appState.windowStartIndex;
      const winEnd = appState.windowEndIndex;

      const html = refs
        .map(function (page, idx) {
          const classes = ["ref-node"];
          const outcome = appState.refOutcomes[idx];
          let outcomeText = "Queued";

          if (idx > currentIdx) {
            classes.push("is-upcoming");
          } else {
            if (outcome === "hit") {
              classes.push("is-processed-hit");
              outcomeText = "Hit";
            } else if (outcome === "fault") {
              classes.push("is-processed-fault");
              outcomeText = "Fault";
            }
          }

          if (winStart !== -1 && idx >= winStart && idx <= winEnd) {
            classes.push("is-in-window");
          }
          if (idx === currentIdx) {
            classes.push("is-current");
          }

          return (
            '<div class="' +
            classes.join(" ") +
            '" data-ref-index="' +
            idx +
            '">' +
            '<span class="ref-step-num">t=' +
            (idx + 1) +
            "</span>" +
            '<span class="ref-page-val">' +
            page +
            "</span>" +
            '<span class="ref-outcome">' +
            outcomeText +
            "</span>" +
            "</div>"
          );
        })
        .join("");

      dom.sequenceTrack.innerHTML = html;

      if (currentIdx >= 0) {
        const activeNode = dom.sequenceTrack.querySelector('[data-ref-index="' + currentIdx + '"]');
        if (activeNode) {
          const targetLeft =
            activeNode.offsetLeft -
            dom.sequenceTrack.clientWidth / 2 +
            activeNode.clientWidth / 2;
          if (typeof dom.sequenceTrack.scrollTo === "function") {
            dom.sequenceTrack.scrollTo({ left: Math.max(0, targetLeft), behavior: "smooth" });
          } else {
            dom.sequenceTrack.scrollLeft = Math.max(0, targetLeft);
          }
        }
      }
    }

    function renderNarration() {
      dom.stepNarration.className = "narration-banner";
      if (appState.lastOutcome === "hit") {
        dom.stepNarration.classList.add("is-hit");
      } else if (appState.lastOutcome === "fault") {
        dom.stepNarration.classList.add("is-fault");
      }
      dom.stepNarration.innerHTML = "";
      const textSpan = document.createElement("span");
      textSpan.textContent = appState.lastNarration;
      dom.stepNarration.appendChild(textSpan);

      if (appState.isComplete) {
        const jumpLink = document.createElement("a");
        jumpLink.href = "#results";
        jumpLink.className = "btn btn-primary narration-results-btn";
        jumpLink.textContent = "View Final Results \u2193";
        dom.stepNarration.appendChild(jumpLink);
      }
    }

    function renderFrames() {
      const policyMeta = POLICY_INFO[appState.config.policy || "fifo"] || POLICY_INFO.fifo;

      const html = appState.frames
        .map(function (page, idx) {
          const stateInfo = appState.frameStates[idx] || { status: "empty", evictedPage: null };
          const metaNote = (appState.frameMetaNotes && appState.frameMetaNotes[idx]) || "";
          const isNextVictim = appState.nextVictimIndex === idx;
          const cardClasses = ["frame-card"];
          let badgeClass = "badge-empty";
          let badgeLabel = "Empty";

          if (stateInfo.status === "newly_loaded") {
            cardClasses.push("frame-newly-loaded");
            badgeClass = "badge-loaded";
            badgeLabel = "Newly Loaded";
          } else if (stateInfo.status === "hit") {
            cardClasses.push("frame-hit");
            badgeClass = "badge-hit";
            badgeLabel = "Already Present (Hit)";
          } else if (stateInfo.status === "present") {
            badgeClass = "badge-present";
            badgeLabel = "Already Present";
          }

          const pageText = page === null ? "Empty" : "Page " + page;
          const pageDisplayClass = page === null ? "frame-page-display is-empty" : "frame-page-display";
          const victimTag = isNextVictim
            ? '<span class="fifo-victim-tag">' + policyMeta.victimTag + "</span>"
            : "";
          const evictNote =
            stateInfo.evictedPage !== null
              ? '<div class="frame-evict-note">Replaced Page ' + stateInfo.evictedPage + "</div>"
              : "";
          const metaNoteHtml = metaNote
            ? '<div class="frame-meta-note">' + escapeHtml(metaNote) + "</div>"
            : "";

          return (
            '<div class="' +
            cardClasses.join(" ") +
            '">' +
            '<div class="frame-top"><strong>Frame ' +
            (idx + 1) +
            "</strong>" +
            victimTag +
            "</div>" +
            '<div class="' +
            pageDisplayClass +
            '">' +
            pageText +
            "</div>" +
            '<span class="frame-status-badge ' +
            badgeClass +
            '">' +
            badgeLabel +
            "</span>" +
            evictNote +
            metaNoteHtml +
            "</div>"
          );
        })
        .join("");

      dom.framesGrid.innerHTML = html;
    }

    function renderWorkingSetAndCounters() {
      const total = appState.config.references.length;
      const frameCount = appState.config.frameCount;
      const threshold = appState.config.thrashingThreshold;

      // Window slice
      if (appState.windowSlice.length === 0) {
        dom.wsWindowSlice.textContent = "[ \u2014 ]";
        dom.wsDistinctPills.innerHTML = '<span class="empty-pill">{ \u2205 }</span>';
      } else {
        dom.wsWindowSlice.textContent = "[ " + appState.windowSlice.join(", ") + " ]";
        dom.wsDistinctPills.innerHTML = appState.workingSet
          .map(function (page) {
            return '<span class="ws-pill">P' + page + "</span>";
          })
          .join("");
      }

      // Capacity bar & pressure badge
      const ratioPct = Math.min(100, Math.round((appState.wss / frameCount) * 100));
      dom.wsCapacityText.textContent =
        "WSS: " + appState.wss + " / " + frameCount + " Frame" + (frameCount > 1 ? "s" : "");
      dom.wsCapacityFill.style.width = ratioPct + "%";

      dom.wsCapacityFill.className = "capacity-fill";
      dom.wsPressureBadge.className = "condition-badge";

      if (appState.stepStatus === "thrashing") {
        dom.wsCapacityFill.classList.add("fill-red");
        dom.wsPressureBadge.classList.add("badge-thrashing");
        dom.wsPressureBadge.textContent = "Potential Thrashing";
      } else if (appState.stepStatus === "pressure") {
        dom.wsCapacityFill.classList.add("fill-yellow");
        dom.wsPressureBadge.classList.add("badge-pressure");
        dom.wsPressureBadge.textContent = "Memory Pressure";
      } else {
        dom.wsCapacityFill.classList.add("fill-green");
        dom.wsPressureBadge.classList.add("badge-normal");
        dom.wsPressureBadge.textContent = "Normal Demand";
      }

      dom.wsStreakText.textContent = appState.consecutivePressure + " / " + threshold;

      // Counters
      const faultRate = calculateFaultRate(appState.faults, appState.currentStep);
      dom.statProcessed.textContent = appState.currentStep + " / " + total;
      dom.statFaults.textContent = String(appState.faults);
      dom.statHits.textContent = String(appState.hits);
      dom.statFaultRate.textContent = faultRate.toFixed(1) + "%";
    }

    function renderWssChart(traceLog, frameCount) {
      const width = 760;
      const height = 270;
      const padLeft = 52;
      const padRight = 24;
      const padTop = 24;
      const padBottom = 42;
      const plotW = width - padLeft - padRight;
      const plotH = height - padTop - padBottom;

      const maxTraceWss = traceLog.reduce(function (acc, item) {
        return Math.max(acc, item.wss);
      }, 1);
      const yMax = Math.max(frameCount + 1, maxTraceWss + 1, 2);
      const n = traceLog.length;

      function xPos(stepIndex) {
        if (n <= 1) {
          return padLeft + plotW / 2;
        }
        return padLeft + (stepIndex / (n - 1)) * plotW;
      }

      function yPos(val) {
        return padTop + plotH - (val / yMax) * plotH;
      }

      // Y-axis grid lines
      let gridLines = "";
      for (let y = 0; y <= yMax; y += 1) {
        const py = yPos(y).toFixed(1);
        gridLines +=
          '<line x1="' +
          padLeft +
          '" y1="' +
          py +
          '" x2="' +
          (width - padRight) +
          '" y2="' +
          py +
          '" stroke="rgba(15,23,42,0.09)" stroke-width="1" />' +
          '<text x="' +
          (padLeft - 10) +
          '" y="' +
          (Number(py) + 4) +
          '" fill="#64748b" font-size="11" font-family="Cascadia Mono, Consolas, monospace" text-anchor="end">' +
          y +
          "</text>";
      }

      // Frame capacity threshold dashed line
      const frameLineY = yPos(frameCount).toFixed(1);
      const capacityLine =
        '<line x1="' +
        padLeft +
        '" y1="' +
        frameLineY +
        '" x2="' +
        (width - padRight) +
        '" y2="' +
        frameLineY +
        '" stroke="#d97706" stroke-width="2" stroke-dasharray="6 4" />' +
        '<text x="' +
        (width - padRight - 4) +
        '" y="' +
        (Number(frameLineY) - 6) +
        '" fill="#92400e" font-size="11" font-weight="700" text-anchor="end">Available Frames = ' +
        frameCount +
        "</text>";

      // Polyline path & data points
      const points = traceLog
        .map(function (entry, idx) {
          return xPos(idx).toFixed(1) + "," + yPos(entry.wss).toFixed(1);
        })
        .join(" ");

      const pointCircles = traceLog
        .map(function (entry, idx) {
          const cx = xPos(idx).toFixed(1);
          const cy = yPos(entry.wss).toFixed(1);
          const fill = entry.isHit ? "#059669" : "#dc2626";
          const ring = entry.status === "thrashing" ? "#fca5a5" : "#ffffff";
          const labelStep = n <= 20 || idx % 2 === 0 || idx === n - 1;
          const xLabel = labelStep
            ? '<text x="' +
              cx +
              '" y="' +
              (height - 16) +
              '" fill="#64748b" font-size="11" font-family="Cascadia Mono, Consolas, monospace" text-anchor="middle">t' +
              entry.step +
              "</text>"
            : "";

          return (
            '<circle cx="' +
            cx +
            '" cy="' +
            cy +
            '" r="5.5" fill="' +
            fill +
            '" stroke="' +
            ring +
            '" stroke-width="2">' +
            "<title>Step " +
            entry.step +
            " (Page " +
            entry.page +
            "): WSS=" +
            entry.wss +
            " [" +
            (entry.isHit ? "Hit" : "Fault") +
            ", " +
            entry.status +
            "]</title></circle>" +
            xLabel
          );
        })
        .join("");

      const polylineHtml =
        n > 1
          ? '<polyline fill="none" stroke="#0f766e" stroke-width="3" stroke-linejoin="round" stroke-linecap="round" points="' +
            points +
            '" />'
          : "";

      dom.wssChartContainer.innerHTML =
        '<svg viewBox="0 0 ' +
        width +
        " " +
        height +
        '" role="img" aria-label="Chart comparing Working Set Size across simulation steps against available memory frames">' +
        gridLines +
        capacityLine +
        polylineHtml +
        pointCircles +
        '<text x="16" y="' +
        (padTop + plotH / 2) +
        '" fill="#475569" font-size="11" font-weight="600" text-anchor="middle" transform="rotate(-90 16 ' +
        (padTop + plotH / 2) +
        ')">WSS (Pages)</text>' +
        "</svg>";
    }

    function renderTraceTable(traceLog) {
      const rows = traceLog
        .map(function (entry) {
          const resultBadge = entry.isHit
            ? '<span class="mini-pill pill-green">HIT</span>'
            : '<span class="mini-pill pill-red">FAULT</span>';

          let statusBadge = '<span class="condition-badge badge-normal">Normal</span>';
          if (entry.status === "thrashing") {
            statusBadge = '<span class="condition-badge badge-thrashing">Potential Thrashing</span>';
          } else if (entry.status === "pressure") {
            statusBadge = '<span class="condition-badge badge-pressure">Memory Pressure</span>';
          }

          const framesFormatted = entry.framesSnapshot
            .map(function (val) {
              return val === null ? "-" : "P" + val;
            })
            .join(" | ");

          return (
            "<tr>" +
            '<td class="trace-mono">' +
            entry.step +
            "</td>" +
            '<td class="trace-mono"><strong>P' +
            entry.page +
            "</strong></td>" +
            '<td class="trace-mono">[' +
            entry.windowSlice.join(", ") +
            "]</td>" +
            '<td class="trace-mono">{' +
            entry.workingSet.join(", ") +
            "}</td>" +
            '<td class="trace-mono"><strong>' +
            entry.wss +
            "</strong></td>" +
            '<td class="trace-mono">[' +
            framesFormatted +
            "]</td>" +
            "<td>" +
            resultBadge +
            "</td>" +
            "<td>" +
            statusBadge +
            "</td>" +
            "</tr>"
          );
        })
        .join("");

      dom.traceTableBody.innerHTML = rows;
    }

    function renderResultsSection() {
      if (!appState || !appState.isComplete) {
        dom.resultsPendingBanner.hidden = false;
        dom.resultsContent.hidden = true;
        return;
      }

      dom.resultsPendingBanner.hidden = true;
      dom.resultsContent.hidden = false;

      const summary = generateResultsAnalysis(appState);

      dom.finalStatusBanner.className = "card final-status-card status-" + summary.statusColor;
      dom.finalStatusPill.textContent = summary.statusPill;
      dom.finalStatusTitle.textContent = summary.statusTitle;
      dom.finalStatusReason.textContent = summary.reason;
      dom.finalConclusionText.textContent = summary.conclusion;

      dom.resTotalRefs.textContent = String(summary.totalRefs);
      dom.resTotalFaults.textContent = String(summary.faults);
      dom.resTotalHits.textContent = String(summary.hits);
      dom.resFaultRate.textContent = summary.faultRateText;
      dom.resFinalWs.textContent =
        summary.finalWorkingSet.length > 0 ? "{ " + summary.finalWorkingSet.join(", ") + " }" : "{ \u2205 }";
      dom.resMaxWss.textContent = String(summary.maxWss);
      dom.resPressureCount.textContent =
        summary.pressureCount + " / " + summary.totalRefs + " steps";

      dom.resStatusSummary.className = "result-value";
      if (summary.statusColor === "red") {
        dom.resStatusSummary.classList.add("text-red");
      } else if (summary.statusColor === "yellow") {
        dom.resStatusSummary.classList.add("text-yellow");
      } else {
        dom.resStatusSummary.classList.add("text-green");
      }
      dom.resStatusSummary.textContent =
        summary.statusSummaryLabel + " (max streak " + summary.maxConsecutivePressure + ")";

      dom.traceTableSubtitle.textContent =
        "Complete log of working-set calculations, " +
        summary.policyLabel +
        " frame contents, hits/faults, and memory status.";

      renderWssChart(appState.traceLog, appState.config.frameCount);
      renderTraceTable(appState.traceLog);
    }

    function renderApplication() {
      if (!appState) {
        return;
      }
      renderHeaderStatus();
      renderControlsAndProgress();
      renderSequenceTrack();
      renderNarration();
      renderFrames();
      renderWorkingSetAndCounters();
      renderResultsSection();
    }

    function escapeHtml(text) {
      return String(text)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    }

    // Initialize Tutorial Slide 1 and default simulation ready to step
    renderTutorialSlide(0);
    applyFormValues(DEFAULT_CONFIG, null, false);
    initializeSimulationFromForm(false);
  });
}

// Export pure logic helpers for automated Node.js verification while remaining browser-safe
if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    POLICY_INFO: POLICY_INFO,
    DEFAULT_CONFIG: DEFAULT_CONFIG,
    SCENARIO_PRESETS: SCENARIO_PRESETS,
    createInitialState: createInitialState,
    parseAndValidateInputs: parseAndValidateInputs,
    computeWorkingSet: computeWorkingSet,
    applyPageReplacement: applyPageReplacement,
    applyFifoReplacement: applyFifoReplacement,
    evaluateMemoryPressure: evaluateMemoryPressure,
    calculateFaultRate: calculateFaultRate,
    advanceSimulationStep: advanceSimulationStep,
    rewindSimulationStep: rewindSimulationStep,
    generateResultsAnalysis: generateResultsAnalysis
  };
}
