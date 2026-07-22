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
    "button",
    "strong",
    "b",
    "em",
    "u",
    "small",
    "mark",
    "img",
    "input",
    "textarea",
  ]);

  const DECORATIVE_TAGS = new Set([
    "img",
    "i",
    "svg",
    "script",
    "style",
    "link",
    "meta",
    "noscript",
    "canvas",
    "video",
    "audio",
    "iframe",
    "object",
    "source",
    "path",
    "circle",
    "rect",
    "polygon",
    "line",
    "polyline",
    "ellipse",
    "g",
    "br",
    "hr",
  ]);

  // ── State ────────────────────────────────────────────────────────────────

  let mode = "interact"; // 'interact' | 'select'
  let hoveredEl = null;
  let textEntryCounter = 0;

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

  function buildElementPath(el) {
    const path = [];
    let current = el;

    while (current && current !== document.body) {
      const parent = current.parentElement;
      if (!parent) break;
      const siblings = Array.from(parent.children || []);
      const index = siblings.indexOf(current);
      if (index >= 0) {
        path.unshift(index);
      }
      current = parent;
    }

    return path;
  }

  // ── Text-node helpers ──────────────────────────────────────────────────

  function hasMeaningfulText(node) {
    if (!node) return false;
    const text = node.textContent || "";
    const stripped = text.replace(/[\s\u200B-\u200D\uFEFF]/g, "");
    return stripped.length > 0;
  }

  function isDecorativeWrapper(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName.toLowerCase();
    if (DECORATIVE_TAGS.has(tag)) return true;
    if (tag === "span") {
      const hasImg = el.querySelector(
        "img,svg,script,style,canvas,video,audio,iframe,object",
      );
      return hasImg || !hasMeaningfulText(el);
    }
    return false;
  }

  function getEntryLabel(node, rootEl) {
    let current = node.parentElement;
    while (current && current !== rootEl) {
      const tag = current.tagName.toLowerCase();
      if (EDITABLE_TAGS.has(tag) && tag !== "span") {
        return `${tag} text`;
      }
      current = current.parentElement;
    }
    return "Text";
  }

  function collectTextEntries(rootEl) {
    if (!rootEl || rootEl.nodeType !== Node.ELEMENT_NODE) return [];

    const entries = [];

    function walk(node, path = []) {
      if (!node) return;

      if (node.nodeType === Node.TEXT_NODE) {
        const trimmed = (node.textContent || "").replace(/^\s+|\s+$/g, "");
        if (trimmed.length > 0) {
          entries.push({
            id: `text-${++textEntryCounter}`,
            text: trimmed,
            path: [...path],
            label: getEntryLabel(node.parentElement, rootEl),
          });
        }
        return;
      }

      if (node.nodeType !== Node.ELEMENT_NODE) return;
      if (node.closest && node.closest(".not-editable")) return;

      const tag = node.tagName.toLowerCase();
      if (DECORATIVE_TAGS.has(tag)) return;
      if (tag === "span" && isDecorativeWrapper(node)) return;

      Array.from(node.childNodes || []).forEach((child, index) => {
        walk(child, [...path, index]);
      });
    }

    walk(rootEl, []);
    return entries;
  }

  // ── Get element info ─────────────────────────────────────────────────────

  function getElementInfo(el) {
    const tag = el.tagName.toLowerCase();
    const textEntries = collectTextEntries(el);
    return {
      tag,
      selector: buildSelector(el),
      elementPath: buildElementPath(el),
      id: el.id || null,
      classes: typeof el.className === "string" ? el.className.trim() : "",
      // Text content
      text:
        tag !== "img" && tag !== "input" && tag !== "textarea"
          ? el.textContent.trim()
          : null,
      textEntries,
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

    if (!element || !element.closest) return null;

    const matched = element.closest(
      "h1,h2,h3,h4,h5,h6,p,span,a,li,label,button,strong,b,em,i,u,small,mark,img,input,textarea",
    );

    if (!matched) return null;
    if (matched.closest && matched.closest(".not-editable")) return null;
    if (
      matched.tagName &&
      matched.tagName.toLowerCase() === "span" &&
      isDecorativeWrapper(matched)
    ) {
      return null;
    }

    return matched;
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

    if (type === "cms-update-text-node") {
      const { selector, path = [], newValue } = payload;
      try {
        const root = document.querySelector(selector);
        if (!root) return;

        let current = root;
        for (const index of path) {
          if (!current || !current.childNodes || !current.childNodes[index]) {
            return;
          }
          current = current.childNodes[index];
        }

        if (current && current.nodeType === Node.TEXT_NODE) {
          current.textContent = newValue;
        }
      } catch {
        /* path may be invalid during typing */
      }
      return;
    }
  });

  // ── Signal ready ─────────────────────────────────────────────────────────
  window.postMessage({ type: "cms-inject-ready" }, "*");
})();
