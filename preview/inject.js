/**
 * preview/inject.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Injected into the <webview> after the website loads.
 * Manages two modes:
 *   INTERACT — website behaves exactly like Chrome (all events pass through)
 *   SELECT   — hover highlights editable elements, click sends element info up
 * Also handles live DOM preview updates sent from the parent renderer.
 * ─────────────────────────────────────────────────────────────────────────────
 */

(function () {
  "use strict";

  // ── Editable tags ────────────────────────────────────────────────────────

  const EDITABLE_TAGS = new Set([
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "p",
    "span",
    "a",
    "li",
    "label",
    "img",
    "input",
    "textarea",
  ]);

  // ── State ────────────────────────────────────────────────────────────────

  let mode = "interact"; // 'interact' | 'select'
  let hoveredEl = null;

  window.__cmsInjected = true;
  window.__cmsSelection = null;

  // ── Highlight overlay ────────────────────────────────────────────────────

  const badge = document.createElement("div");
  badge.id = "__cms_badge__";
  Object.assign(badge.style, {
    position: "fixed",
    top: "0",
    left: "0",
    padding: "3px 8px",
    background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
    color: "#fff",
    fontSize: "11px",
    fontFamily: "Inter, system-ui, sans-serif",
    fontWeight: "600",
    borderRadius: "0 0 6px 0",
    pointerEvents: "none",
    zIndex: "2147483647",
    opacity: "0",
    transition: "opacity 0.15s ease",
    letterSpacing: "0.05em",
    textTransform: "uppercase",
    boxShadow: "0 2px 8px rgba(99,102,241,0.4)",
  });
  document.body.appendChild(badge);

  function applyHighlight(el) {
    if (!el) return;
    el.style.outline = "2px solid #6366f1";
    el.style.outlineOffset = "2px";
    el.style.transition = "outline 0.15s ease";

    // Position badge near element
    const rect = el.getBoundingClientRect();
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : "";
    const cls =
      el.className && typeof el.className === "string"
        ? el.className
            .trim()
            .split(/\s+/)
            .map((c) => `.${c}`)
            .join("")
            .slice(0, 20)
        : "";

    badge.textContent = `${tag}${id || cls}`;
    badge.style.top = `${Math.max(0, rect.top + window.scrollY - 24)}px`;
    badge.style.left = `${rect.left + window.scrollX}px`;
    badge.style.opacity = "1";
  }

  function removeHighlight(el) {
    if (!el) return;
    el.style.outline = "";
    el.style.outlineOffset = "";
    badge.style.opacity = "0";
  }

  // ── CSS selector builder ─────────────────────────────────────────────────

  function buildSelector(el) {
    if (el.id) return `#${CSS.escape(el.id)}`;

    // Walk up to build a path
    const parts = [];
    let current = el;
    while (current && current !== document.body) {
      let part = current.tagName.toLowerCase();
      if (current.id) {
        parts.unshift(`#${CSS.escape(current.id)}`);
        break;
      }
      // nth-child among same-tag siblings
      const siblings = Array.from(current.parentElement?.children || []).filter(
        (s) => s.tagName === current.tagName,
      );
      if (siblings.length > 1) {
        const idx = siblings.indexOf(current) + 1;
        part += `:nth-of-type(${idx})`;
      }
      parts.unshift(part);
      current = current.parentElement;
    }
    return parts.join(" > ");
  }

  // ── Get element info ─────────────────────────────────────────────────────

  function getElementInfo(el) {
    const tag = el.tagName.toLowerCase();
    return {
      tag,
      selector: buildSelector(el),
      id: el.id || null,
      classes: typeof el.className === "string" ? el.className.trim() : "",
      // Text content
      text:
        tag !== "img" && tag !== "input" && tag !== "textarea"
          ? el.textContent.trim()
          : null,
      // Image
      src: tag === "img" ? el.getAttribute("src") : null,
      // Link
      href: tag === "a" ? el.getAttribute("href") : null,
      // Input
      placeholder:
        tag === "input" || tag === "textarea"
          ? el.getAttribute("placeholder")
          : null,
      value: tag === "input" || tag === "textarea" ? el.value : null,
      // Alt text
      alt: tag === "img" ? el.getAttribute("alt") || "" : null,
    };
  }

  // ── Event handlers ───────────────────────────────────────────────────────

  function getEditableElement(target, event) {
    let element = null;

    if (
      event &&
      typeof event.clientX === "number" &&
      typeof event.clientY === "number"
    ) {
      element = document.elementFromPoint(event.clientX, event.clientY);
    }

    if (!element && target) {
      element =
        target && target.nodeType === Node.ELEMENT_NODE
          ? target
          : target.parentElement;
    }

    return element && element.closest
      ? element.closest(
          "h1,h2,h3,h4,h5,h6,p,span,a,li,label,img,input,textarea",
        )
      : null;
  }

  function onMouseover(e) {
    if (mode !== "select") return;
    const el = getEditableElement(e.target, e);
    if (!el) return;
    if (hoveredEl && hoveredEl !== el) removeHighlight(hoveredEl);
    hoveredEl = el;
    applyHighlight(el);
  }

  function onMouseout(e) {
    if (mode !== "select") return;
    const el = getEditableElement(e.target, e);
    if (el && el === hoveredEl) {
      removeHighlight(el);
      hoveredEl = null;
    }
  }

  function onSelectAction(e) {
    if (mode !== "select") return;
    const el = getEditableElement(e.target, e);
    if (!el) return;

    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    const info = getElementInfo(el);
    window.__cmsSelection = info;

    const previous = document.querySelector("[data-cms-selected]");
    if (previous && previous !== el) {
      previous.removeAttribute("data-cms-selected");
    }
    el.setAttribute("data-cms-selected", "true");
  }

  document.addEventListener("mouseover", onMouseover, true);
  document.addEventListener("mouseout", onMouseout, true);
  document.addEventListener("mousedown", onSelectAction, true);
  document.addEventListener("pointerdown", onSelectAction, true);
  document.addEventListener("touchstart", onSelectAction, true);
  document.addEventListener("click", onSelectAction, true);

  // ── Live DOM update messages ─────────────────────────────────────────────

  window.addEventListener("message", (e) => {
    const { type, payload } = e.data || {};

    if (type === "cms-set-mode") {
      mode = payload; // 'select' | 'interact'
      if (mode === "interact" && hoveredEl) {
        removeHighlight(hoveredEl);
        hoveredEl = null;
      }
      return;
    }

    if (type === "cms-update-element") {
      /**
       * payload: { selector, property, newValue }
       * Live preview update — no file write.
       */
      const { selector, property, newValue } = payload;
      try {
        const el = document.querySelector(selector);
        if (!el) return;
        switch (property) {
          case "textContent":
            el.textContent = newValue;
            break;
          case "src":
            el.src = newValue;
            break;
          case "href":
            el.setAttribute("href", newValue);
            break;
          case "placeholder":
            el.setAttribute("placeholder", newValue);
            break;
          case "value":
            el.value = newValue;
            break;
          case "alt":
            el.alt = newValue;
            break;
          default:
            el.setAttribute(property, newValue);
        }
      } catch {
        /* selector may be invalid during typing */
      }
      return;
    }
  });

  // ── Signal ready ─────────────────────────────────────────────────────────
  window.postMessage({ type: "cms-inject-ready" }, "*");
})();
