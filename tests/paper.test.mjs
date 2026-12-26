import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const script = readFileSync(new URL("../app/src/apex/rest-workshop/shared-components/static-files/paper.js", import.meta.url), "utf8");

function page(localStorage, ready = true) {
  const handlers = {};
  const root = {plain: false};
  const host = {
    querySelector: () => root.button,
    prepend: button => {root.button = button;}
  };
  const listen = (event, fn) => {handlers[event] = fn;};
  const document = {
    readyState: ready ? "complete" : "loading",
    documentElement: {classList: {toggle(name, active) {
      assert.equal(name, "rw-plain");
      root.plain = active;
    }}},
    addEventListener: listen,
    querySelector: () => host,
    createElement: name => ({name, addEventListener: listen,
      setAttribute(key, value) {this[key] = value;}, append(child) {this.child = child;}})
  };
  runInNewContext(script, {document, window: {addEventListener: listen}, localStorage});
  return {root, handlers};
}

test("paper grid defaults on and the button cannot submit the APEX form", () => {
  const saved = new Map();
  const storage = {getItem: key => saved.get(key), setItem: (key, value) => saved.set(key,value)};
  const {root, handlers} = page(storage);
  assert.equal(root.button.type, "button");
  assert.equal(root.button["aria-label"], "Grid background");
  assert.equal(root.button["aria-pressed"], "true");
  assert.equal(saved.size, 0);
  handlers.click();
  assert.equal(root.plain, true);
  assert.equal(root.button["aria-pressed"], "false");
  assert.deepEqual([...saved], [["apexrest.rest-workshop.grid", "off"]]);
  const next = page(storage, false);
  assert.equal(next.root.plain, true);
  next.handlers.DOMContentLoaded();
  assert.equal(next.root.button["aria-pressed"], "false");
  next.handlers.click();
  assert.equal(next.root.plain, false);
  handlers.storage({key:"unrelated", newValue:"on"});
  assert.equal(root.plain, true);
  handlers.storage({key:"apexrest.rest-workshop.grid", newValue:"on"});
  assert.equal(root.plain, false);
});

test("restricted storage still allows the grid to change on this page", () => {
  const blocked = () => { throw new Error("storage unavailable"); };
  const {root, handlers} = page({getItem:blocked, setItem:blocked});
  assert.equal(root.plain, false);
  handlers.click();
  assert.equal(root.plain, true);
  handlers.click();
  assert.equal(root.plain, false);
});
