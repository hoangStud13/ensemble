import assert from "node:assert/strict";
import { describe, it } from "node:test";
import vm from "node:vm";
import { withInspector } from "../src/build/inspector";

const scriptOf = (html: string): string => /<script data-ensemble>([\s\S]*)<\/script>/.exec(html)?.[1] ?? "";

describe("inspector", () => {
  it("is added before </body> and is valid JavaScript", () => {
    const html = withInspector(Buffer.from("<html><body><main>Hallo</main></body></html>")).toString("utf8");
    assert.match(html, /<\/script>\n<\/body><\/html>$/);
    assert.doesNotThrow(() => new vm.Script(scriptOf(html)));
  });

  it("is appended when the page has no closing body tag", () => {
    const html = withInspector(Buffer.from("<h1>Hallo</h1>")).toString("utf8");
    assert.ok(html.startsWith("<h1>Hallo</h1>\n<script data-ensemble>"));
  });

  it("does nothing outside a frame", () => {
    const html = withInspector(Buffer.from("<body></body>")).toString("utf8");
    // window.parent === window: the script must return before touching the document.
    const window: Record<string, unknown> = {};
    window.parent = window;
    vm.runInNewContext(scriptOf(html), { window });
  });

  it("reports sections and picks an element inside a frame", () => {
    const html = withInspector(Buffer.from("<body></body>")).toString("utf8");
    const posted: { type: string; [k: string]: unknown }[] = [];
    const listeners: Record<string, (e: unknown) => void> = {};
    const winListeners: Record<string, (e: unknown) => void> = {};
    const el = (tag: string, text: string, parent: unknown = null, extra: object = {}) => ({
      tagName: tag.toUpperCase(), nodeType: 1, isConnected: true, textContent: text, innerText: text, parentElement: parent,
      getAttribute: () => null, hasAttribute: () => false, querySelector: () => null,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }), scrollIntoView: () => undefined, ...extra,
    });
    const root = { style: {}, appendChild: () => undefined };
    const header = el("header", "Bistro");
    const section = el("section", "Kontakt Adresse", null, { querySelector: () => ({ textContent: "Kontakt" }) });
    const button = el("button", "Zur Speisekarte", section);
    const document = {
      readyState: "complete", documentElement: root, body: {},
      createElement: () => ({ style: {}, setAttribute: () => undefined }),
      querySelectorAll: () => [header, section],
      addEventListener: (type: string, fn: (e: unknown) => void) => (listeners[type] = fn),
    };
    const parent = { postMessage: (m: { type: string }) => posted.push(m) };
    const window = { parent, addEventListener: (type: string, fn: (e: unknown) => void) => (winListeners[type] = fn) };
    class MutationObserver { observe() {} }
    vm.runInNewContext(scriptOf(html), { window, document, location: { pathname: "/sites/x/index.html" }, MutationObserver, setTimeout, clearTimeout });

    assert.deepEqual(JSON.parse(JSON.stringify(posted[0])), {
      type: "ensemble:outline", page: "index.html",
      items: [{ id: 0, label: "Kopfbereich", tag: "header", depth: 0 }, { id: 1, label: "Kontakt", tag: "section", depth: 0 }],
    });

    // Without select mode a click belongs to the page.
    let prevented = false;
    const click = { target: button, preventDefault: () => (prevented = true), stopPropagation: () => undefined };
    listeners.click!(click);
    assert.equal(prevented, false);

    // Messages that do not come from the app around the frame are ignored.
    winListeners.message!({ source: {}, data: { type: "ensemble:mode", select: true } });
    listeners.click!(click);
    assert.equal(prevented, false);

    winListeners.message!({ source: parent, data: { type: "ensemble:mode", select: true } });
    listeners.click!(click);
    assert.equal(prevented, true);
    assert.deepEqual(JSON.parse(JSON.stringify(posted.at(-1))), {
      type: "ensemble:select", selection: { id: 1, label: "Schaltfläche „Zur Speisekarte“", section: "Kontakt", page: "index.html" },
    });
  });
});
