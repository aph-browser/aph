  // Sidebar footer (gear) hide/show -------------------------------------
  // sidebar-main's bottom bar (gear + empty space when tools=none) can be
  // hidden to reclaim the strip: pref aph.sidebar.hideFooter, HIDDEN by
  // default (an absent pref counts as hidden, so seed-once profiles that
  // predate the pref hide too). The palette's Settings view flips the pref;
  // a pref observer applies it live. The Aph menu's "Customize Sidebar…"
  // item stays the escape hatch.
  //
  // Mechanism: a host attribute + one-time shadow <style>, never an
  // inline style on Lit-managed nodes (re-renders would wipe it). Host
  // attributes survive re-renders — they live outside the shadow root —
  // and shadow CSS matches them via :host(). So hiding is a single
  // attribute flip; there is nothing to re-apply and no standing observer.
  // theme.css can't reach the shadow DOM, hence the injected style element.
  // Everything fails silent (house style).
  var SIDEBAR_FOOTER_PREF = "aph.sidebar.hideFooter";
  const SIDEBAR_FOOTER_STYLE_ID = "aph-footer-style";
  const SIDEBAR_FOOTER_ATTR = "data-aph-hide-footer";
  const SIDEBAR_FOOTER_CSS =
    ":host([" + SIDEBAR_FOOTER_ATTR + "]) .buttons-wrapper{display:none !important;}";
  let sidebarFooterPrefObserver = null;

  function sidebarFooterHidden() {
    try {
      return !!Services?.prefs?.getBoolPref?.(SIDEBAR_FOOTER_PREF);
    } catch (e) {
      return true;
    }
  }

  function sidebarFooterHost() {
    try {
      return document?.querySelector?.("sidebar-main") || null;
    } catch (e) {
      return null;
    }
  }

  // Inject once (guarded by id): :host([attr]) survives every Lit
  // re-render because the style element itself is static shadow content,
  // and the toggle below only touches the host attribute.
  function ensureSidebarFooterStyle(host) {
    const root = host?.shadowRoot;
    if (!root) {
      return;
    }
    let style = null;
    try {
      style = root.getElementById?.(SIDEBAR_FOOTER_STYLE_ID) || null;
    } catch (e) {}
    if (style) {
      return;
    }
    style = document.createElement("style");
    style.id = SIDEBAR_FOOTER_STYLE_ID;
    style.textContent = SIDEBAR_FOOTER_CSS;
    root.appendChild(style);
  }

  function applySidebarFooter() {
    try {
      const host = sidebarFooterHost();
      if (!host) {
        return false;
      }
      ensureSidebarFooterStyle(host);
      const hidden = sidebarFooterHidden();
      host.toggleAttribute(SIDEBAR_FOOTER_ATTR, hidden);
      return hidden;
    } catch (e) {
      return false;
    }
  }

  function cleanupSidebarFooter() {
    try {
      Services?.prefs?.removeObserver?.(SIDEBAR_FOOTER_PREF, sidebarFooterPrefObserver);
    } catch (e) {}
    sidebarFooterPrefObserver = null;
    // Leave no trace: drop the attribute and the injected style.
    try {
      const host = sidebarFooterHost();
      host?.removeAttribute?.(SIDEBAR_FOOTER_ATTR);
      host?.shadowRoot?.getElementById?.(SIDEBAR_FOOTER_STYLE_ID)?.remove?.();
    } catch (e) {}
  }

  function initSidebarFooter() {
    applySidebarFooter();
    try {
      sidebarFooterPrefObserver = { observe: applySidebarFooter };
      Services.prefs.addObserver(SIDEBAR_FOOTER_PREF, sidebarFooterPrefObserver);
    } catch (e) {
      sidebarFooterPrefObserver = null;
    }
    try {
      window.addEventListener("unload", cleanupSidebarFooter, { once: true });
    } catch (e) {}
  }

  if (document.readyState === "complete") {
    initSidebarFooter();
  } else {
    window.addEventListener("load", initSidebarFooter, { once: true });
  }
