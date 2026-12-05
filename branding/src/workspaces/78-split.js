  // Native dual split-view (Firefox 149+ tab-split-view-wrapper engine).
  // Aph only drives stock entry points: creation through
  // gBrowser.addTabSplitView, teardown through wrapper.unsplitTabs, and
  // the native tab picker through BrowserCommands.addTabSplitView — the
  // same calls the tab context menu makes. Selected-tab guards mirror
  // BrowserCommands.addTabSplitView (unpinned, visible, unsplit).
  // Workspace contract: splits are same-workspace and session-scoped.
  // beginWorkspaceSwitch dissolves every split first (separateSplits),
  // so a tab hidden by the switch can never keep painting inside the
  // content card; both tabs stay open, each tagged to its own
  // workspace. Nothing here persists: stock session restore owns split
  // wrappers, Aph owns visibility. All guards fail closed — when in
  // doubt, no split. (Never name anything splitWorkspaceCommands: that
  // identifier is banned by tests_py/test_assets.py as dead code.)

  const SPLIT_PREF = "browser.tabs.splitView.enabled";
  // Last-viewed read for the split partner pick: SessionStore custom tab
  // value "aphLastViewed" (ms epoch, stamped by the workspaces bundle on
  // TabSelect/TabOpen). Missing reads as 0 (never viewed).
  const SPLIT_LAST_VIEWED_KEY = "aphLastViewed";

  function splitLog(msg) {
    try {
      Services.console.logStringMessage(`[AphSplit] ${msg}`);
    } catch (e) {}
  }

  // Stock entry point present (pinned Firefox 157 ships the engine).
  function nativeSplitAvailable() {
    return typeof gBrowser?.addTabSplitView === "function";
  }

  // Stock default is on (pinned-build firefox.js); unreadable prefs read
  // as on — function presence above is the real gate.
  function splitPrefOn() {
    try {
      return Services?.prefs?.getBoolPref?.(SPLIT_PREF, true) ?? true;
    } catch (e) {
      return true;
    }
  }

  function readSplitLastViewed(tab) {
    try {
      const n = Number(SessionStore.getCustomTabValue(tab, SPLIT_LAST_VIEWED_KEY));
      return Number.isFinite(n) && n > 0 ? n : 0;
    } catch (e) {
      return 0;
    }
  }

  function selectedSplitView() {
    return gBrowser?.selectedTab?.splitview || null;
  }

  // Every live split wrapper in this window (unique). Wrappers die with
  // their last tab (native MutationObserver), so this never goes stale.
  function collectSplitViews() {
    const out = [];
    for (const t of Array.from(gBrowser?.tabs || [])) {
      const w = t?.splitview;
      if (w && !out.includes(w)) {
        out.push(w);
      }
    }
    return out;
  }

  function unsplitWrapper(wrapper, trigger) {
    try {
      if (wrapper && typeof wrapper.unsplitTabs === "function") {
        wrapper.unsplitTabs(trigger);
        return true;
      }
    } catch (e) {}
    return false;
  }

  // Dissolve every split in the window (both tabs stay open). Runs first
  // in beginWorkspaceSwitch so hidden tabs never paint; returns how many
  // dissolved (console callers can confirm what ran).
  function dissolveSplitsForSwitch() {
    let n = 0;
    for (const w of collectSplitViews()) {
      if (unsplitWrapper(w, "aph_switch")) {
        n++;
      }
    }
    return n;
  }

  // Dissolve only splits touching `tabs` (workspace-send path: a pair
  // must not straddle workspaces — the sent tab hides on reconcile).
  function separateSplitsOf(tabs) {
    let n = 0;
    try {
      const targets = new Set();
      for (const t of tabs || []) {
        if (t && !t.closing) {
          targets.add(t);
        }
      }
      if (!targets.size) {
        return 0;
      }
      for (const w of collectSplitViews()) {
        if ((w.tabs || []).some((t) => targets.has(t)) && unsplitWrapper(w, "aph_send")) {
          n++;
        }
      }
    } catch (e) {}
    return n;
  }

  // Most-recently-viewed same-workspace partner for the selected tab:
  // visible, unpinned, unsplit, settled (no restoring/tagless tabs — same
  // fail-closed rule as bulk close), never about:opentabs pickers.
  // Highest aphLastViewed wins; strictly-greater keeps strip order on
  // ties; unviewed tabs sort last. Null when there is no partner.
  function splitCandidate() {
    try {
      if (!isValidId(current)) {
        return null;
      }
      const sel = gBrowser?.selectedTab || null;
      if (!sel) {
        return null;
      }
      let best = null;
      let bestViewed = -1;
      for (const t of Array.from(gBrowser?.tabs || [])) {
        if (!t || t.closing || t === sel || t.pinned || t.hidden || t.splitview) {
          continue;
        }
        if (typeof isRestoringTab === "function" && isRestoringTab(t)) {
          continue;
        }
        const tag = typeof rawWs === "function" ? rawWs(t) : null;
        if (tag !== current) {
          continue;
        }
        const spec = t.linkedBrowser?.currentURI?.spec || "";
        if (!spec || spec === "about:opentabs") {
          continue;
        }
        const viewed = readSplitLastViewed(t);
        if (viewed > bestViewed) {
          bestViewed = viewed;
          best = t;
        }
      }
      return best;
    } catch (e) {
      return null;
    }
  }

  // Selected tab may anchor a split (mirrors stock addTabSplitView).
  function canSmartSplit() {
    if (!nativeSplitAvailable() || !splitPrefOn()) {
      return false;
    }
    const sel = gBrowser?.selectedTab || null;
    return !!sel && !sel.closing && !sel.hidden && !sel.pinned && !sel.splitview;
  }

  // Hotkey/palette toggle: separate when the selected tab is split,
  // else side-by-side with the MRU same-workspace tab, else the native
  // tab picker. Always returns an {action} object (noop carries reason).
  function splitToggle() {
    try {
      const active = selectedSplitView();
      if (active) {
        const ok = unsplitWrapper(active, "aph_hotkey");
        return { action: ok ? "separated" : "noop", reason: ok ? "" : "separate-failed" };
      }
      if (!canSmartSplit()) {
        return { action: "noop", reason: "not-splittable" };
      }
      const sel = gBrowser?.selectedTab || null;
      if (!sel) {
        return { action: "noop", reason: "no-selected" };
      }
      const partner = splitCandidate();
      if (partner) {
        try {
          gBrowser.addTabSplitView([sel, partner], {
            insertBefore: sel,
            trigger: "aph_hotkey",
          });
        } catch (e) {
          return { action: "noop", reason: "split-failed" };
        }
        splitLog(`split ws=${current} with=${readSplitLastViewed(partner)}`);
        return { action: "split" };
      }
      try {
        if (typeof BrowserCommands?.addTabSplitView === "function") {
          BrowserCommands.addTabSplitView();
          return { action: "picker" };
        }
      } catch (e) {}
      return { action: "noop", reason: "no-partner" };
    } catch (e) {
      return { action: "noop", reason: "error" };
    }
  }

  function separateActiveSplit() {
    return unsplitWrapper(selectedSplitView(), "aph_palette");
  }

  function reverseActiveSplit() {
    try {
      const active = selectedSplitView();
      if (active && typeof active.reverseTabs === "function") {
        active.reverseTabs("aph_palette");
        return true;
      }
    } catch (e) {}
    return false;
  }

  // Palette row state (read-only): whether the selected tab is split,
  // whether a smart split is possible, and the partner title for the
  // "Split with Last Tab" row.
  function splitState() {
    const state = { inSplit: false, canSplit: false, candidateTitle: "", candidateUrl: "" };
    try {
      state.inSplit = !!selectedSplitView();
      if (state.inSplit || !canSmartSplit()) {
        return state;
      }
      state.canSplit = true;
      const partner = splitCandidate();
      if (partner) {
        state.candidateUrl = partner.linkedBrowser?.currentURI?.spec || "";
        state.candidateTitle = partner.label || state.candidateUrl || "Untitled";
      }
    } catch (e) {}
    return state;
  }
