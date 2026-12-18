// A small script the server adds to every HTML page of a built site. Inside the app's preview
// frame it reports the page's sections to the app around it and lets people pick an element,
// so a note can point at exactly one part of the page. The frame is sandboxed without
// same-origin access, so messages are the only channel; opened in its own tab the script does nothing.

const INSPECTOR = String.raw`(function () {
  if (window.parent === window) return;
  var SECTIONS = "header,nav,main,section,article,aside,footer,form";
  var NAMES = { header: "Kopfbereich", nav: "Navigation", main: "Inhalt", section: "Abschnitt", article: "Beitrag", aside: "Randspalte", footer: "Fußbereich", form: "Formular" };
  var items = [];
  var selectMode = false;
  var selected = null;
  var hovered = null;
  var timer = 0;

  function post(message) { window.parent.postMessage(message, "*"); }
  function clean(text) { return (text || "").replace(/\s+/g, " ").trim(); }
  function short(text, max) { text = clean(text); return text.length > max ? text.slice(0, max - 1) + "…" : text; }
  function pageName() { return location.pathname.split("/").pop() || "index.html"; }

  function box(color, style) {
    var el = document.createElement("div");
    el.setAttribute("data-ensemble", "");
    el.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;display:none;box-sizing:border-box;border-radius:3px;border:2px " + style + " " + color + ";";
    document.documentElement.appendChild(el);
    return el;
  }
  var selectBox = box("#3e63dd", "solid");
  var hoverBox = box("#3e63dd", "dashed");

  function place(frame, el) {
    if (!el || !el.isConnected) { frame.style.display = "none"; return; }
    var r = el.getBoundingClientRect();
    frame.style.display = "block";
    frame.style.left = r.left + "px";
    frame.style.top = r.top + "px";
    frame.style.width = r.width + "px";
    frame.style.height = r.height + "px";
  }
  function redraw() { place(selectBox, selected); place(hoverBox, selectMode ? hovered : null); }

  function sectionLabel(el) {
    var tag = el.tagName.toLowerCase();
    var aria = el.getAttribute("aria-label");
    if (aria) return short(aria, 48);
    if (tag === "header" || tag === "nav" || tag === "footer" || tag === "main") return NAMES[tag];
    var heading = el.querySelector("h1,h2,h3,h4,legend");
    var text = heading ? short(heading.textContent, 48) : "";
    return text || NAMES[tag] || tag;
  }

  function elementLabel(el) {
    var tag = el.tagName.toLowerCase();
    var text = short(el.innerText || el.textContent, 40);
    var quoted = text ? " „" + text + "“" : "";
    if (/^h[1-6]$/.test(tag)) return "Überschrift" + quoted;
    if (tag === "a") return "Link" + quoted;
    if (tag === "button" || (tag === "input" && /^(button|submit)$/.test(el.type))) return "Schaltfläche" + (quoted || (el.value ? " „" + short(el.value, 40) + "“" : ""));
    if (tag === "img") return "Bild" + (el.alt ? " „" + short(el.alt, 40) + "“" : "");
    if (tag === "input" || tag === "select" || tag === "textarea") return "Feld" + (el.name || el.placeholder ? " „" + short(el.name || el.placeholder, 40) + "“" : "");
    if (tag === "p" || tag === "span" || tag === "li" || tag === "label") return "Text" + quoted;
    if (items.indexOf(el) >= 0) return sectionLabel(el);
    return "Element" + quoted;
  }

  function sectionOf(el) {
    while (el && el !== document.documentElement) {
      var index = items.indexOf(el);
      if (index >= 0) return index;
      el = el.parentElement;
    }
    return -1;
  }

  function scan() {
    items = Array.prototype.slice.call(document.querySelectorAll(SECTIONS));
    var outline = items.map(function (el, id) {
      var depth = 0;
      for (var p = el.parentElement; p; p = p.parentElement) if (items.indexOf(p) >= 0) depth++;
      return { id: id, label: sectionLabel(el), tag: el.tagName.toLowerCase(), depth: depth };
    });
    post({ type: "ensemble:outline", page: pageName(), items: outline });
  }

  function select(el) {
    selected = el;
    redraw();
    if (!el) { post({ type: "ensemble:select", selection: null }); return; }
    var id = sectionOf(el);
    post({ type: "ensemble:select", selection: { id: id, label: elementLabel(el), section: id >= 0 ? sectionLabel(items[id]) : "", page: pageName() } });
  }

  function target(event) {
    var el = event.target;
    if (!el || el.nodeType !== 1 || el.hasAttribute("data-ensemble")) return null;
    return el === document.documentElement ? document.body : el;
  }

  // In select mode a click picks the element and never reaches the page (no navigation, no submit).
  document.addEventListener("click", function (event) {
    if (!selectMode) return;
    event.preventDefault();
    event.stopPropagation();
    var el = target(event);
    if (el) select(el);
  }, true);
  document.addEventListener("submit", function (event) { if (selectMode) { event.preventDefault(); event.stopPropagation(); } }, true);
  document.addEventListener("mouseover", function (event) { if (selectMode) { hovered = target(event); redraw(); } }, true);
  document.addEventListener("mouseleave", function () { hovered = null; redraw(); }, true);
  window.addEventListener("scroll", redraw, true);
  window.addEventListener("resize", redraw);

  window.addEventListener("message", function (event) {
    if (event.source !== window.parent || !event.data || typeof event.data.type !== "string") return;
    var data = event.data;
    if (data.type === "ensemble:mode") {
      selectMode = Boolean(data.select);
      document.documentElement.style.cursor = selectMode ? "default" : "";
      if (!selectMode) hovered = null;
      redraw();
    } else if (data.type === "ensemble:focus") {
      var el = items[data.id];
      if (el) { el.scrollIntoView({ block: "center", behavior: "smooth" }); select(el); setTimeout(redraw, 400); }
    } else if (data.type === "ensemble:clear") {
      selected = null;
      redraw();
    }
  });

  // Pages render from scripts (data.js, app.js), so the outline is sent again whenever the page changes.
  new MutationObserver(function (changes) {
    for (var i = 0; i < changes.length; i++) {
      var node = changes[i].target;
      if (node.nodeType === 1 && node.hasAttribute("data-ensemble")) continue;
      clearTimeout(timer);
      timer = setTimeout(function () { scan(); redraw(); }, 200);
      return;
    }
  }).observe(document.documentElement, { childList: true, subtree: true });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan);
  else scan();
})();`;

const TAG = `<script data-ensemble>${INSPECTOR}</script>`;

/** Adds the inspector before </body>, or at the end when the page has no closing body tag. */
export function withInspector(html: Buffer): Buffer {
  const text = html.toString("utf8");
  const at = text.toLowerCase().lastIndexOf("</body>");
  return Buffer.from(at >= 0 ? `${text.slice(0, at)}${TAG}\n${text.slice(at)}` : `${text}\n${TAG}`, "utf8");
}
