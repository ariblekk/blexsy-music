import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const { outputText } = ts.transpileModule(
  readFileSync(new URL("../src/hooks/use-screen-wake-lock.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } }
);

function setup({ active = true, supported = true, request } = {}) {
  const states = [true, false];
  const errors = [];
  const events = new Map();
  let effect;
  let index = 0;
  const context = {
    exports: {},
    require: () => ({
      useState: () => {
        const slot = index++;
        return [states[slot], (value) => {
          states[slot] = typeof value === "function" ? value(states[slot]) : value;
        }];
      },
      useEffect: (callback) => { effect = callback; },
    }),
    navigator: supported ? { wakeLock: { request } } : {},
    document: {
      visibilityState: "visible",
      addEventListener: (type, callback) => events.set(type, callback),
      removeEventListener: (type) => events.delete(type),
    },
  };
  vm.runInNewContext(outputText, context);
  const result = context.exports.useScreenWakeLock(active, (message) => errors.push(message));
  return { result, states, errors, events, document: context.document, cleanup: effect() };
}

let requests = 0;
let releases = 0;
let released;
const lock = {
  release: async () => { releases++; },
  addEventListener: (_, callback) => { released = callback; },
};
const request = async (type) => { assert.equal(type, "screen"); requests++; return lock; };
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };

const current = setup({ request });
await flush();
assert.equal(current.states[1], true);
await current.events.get("visibilitychange")();
assert.equal(requests, 1, "Visible events must not acquire duplicate locks");
released();
assert.equal(current.states[1], false);
current.document.visibilityState = "hidden";
await current.events.get("visibilitychange")();
assert.equal(requests, 1);
current.document.visibilityState = "visible";
await current.events.get("visibilitychange")();
assert.equal(requests, 2, "Reacquire after returning to visible document");
current.cleanup();
await flush();
assert.equal(releases, 1);
assert.equal(current.states[1], false);
assert.equal(current.events.size, 0);

let resolvePending;
const pending = setup({ request: () => new Promise((resolve) => { resolvePending = resolve; }) });
pending.cleanup();
resolvePending(lock);
await flush();
assert.equal(releases, 2, "Late requests must release after cleanup");
assert.equal(pending.states[1], false);

const failed = setup({ request: async () => { throw new Error("Denied"); } });
await flush();
assert.equal(failed.states[0], false);
assert.equal(failed.errors.length, 1);
failed.cleanup();
assert.equal(setup({ supported: false }).result.supported, false);
setup({ active: false, request });
assert.equal(requests, 2, "Inactive lyrics must not acquire wake lock");
console.log("Screen wake lock checks passed");
