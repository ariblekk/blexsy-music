import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const { outputText } = ts.transpileModule(
  readFileSync(new URL("../src/hooks/use-active-lyric-visible.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } }
);
let effect;
let visible;
let callback;
let options;
let observed;
let disconnected = false;
const activeLine = {};
const container = {
  querySelector(selector) {
    assert.equal(selector, '[data-lyric-idx="3"]');
    return activeLine;
  },
};
const context = {
  exports: {},
  require: () => ({
    useState: () => [true, (value) => { visible = value; }],
    useEffect: (value) => { effect = value; },
  }),
  IntersectionObserver: class {
    constructor(handler, settings) { callback = handler; options = settings; }
    observe(element) { observed = element; }
    disconnect() { disconnected = true; }
  },
};
vm.runInNewContext(outputText, context);
const hook = context.exports.useActiveLyricVisible;
hook({ current: container }, 3, false);
assert.equal(effect(), undefined);
assert.equal(callback, undefined, "Automatic scroll must not watch for resume");
hook({ current: container }, 3, true);
const cleanup = effect();
assert.equal(visible, true);
assert.equal(observed, activeLine);
assert.equal(options.root, container);
assert.equal(options.rootMargin, "-28px 0px -36px 0px");
callback([{ isIntersecting: true }]);
assert.equal(visible, true, "Keep group hidden while active lyric is visible");
callback([{ isIntersecting: false }]);
assert.equal(visible, false, "Show group after active lyric leaves viewport");
callback([{ isIntersecting: true }]);
assert.equal(visible, true, "Hide group when active lyric returns");
cleanup();
assert.equal(disconnected, true);
console.log("Active lyric visibility checks passed");
