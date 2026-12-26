import {parser} from "@lezer/json";
import {checkJson, formatJson} from "./json.mjs";

// A small deterministic subset matching paths produced by the editor.
// No script expressions, wildcards or evaluation of user-provided code.
export function parsePath(path) {
  if (path[0] !== "$" || path.length > 2000) throw new Error("Use a JSON path starting with $ (up to 2,000 characters).");
  const parts = [];
  const step = /(?:\.([A-Za-z_][\w$]*)|\[(0|[1-9]\d*)\]|\[("(?:[^"\\]|\\.)*")\])/y;
  let index = 1;
  while (index < path.length) {
    step.lastIndex = index;
    const match = step.exec(path);
    if (!match) throw new Error("Use a JSON path such as $.items[0].name or $[\"order-id\"].");
    const [, key, number, quoted] = match;
    if (quoted && !checkJson(quoted).ok) throw new Error("Invalid quoted key in JSON path.");
    parts.push(quoted ? JSON.parse(quoted) : key ?? Number(number));
    index = step.lastIndex;
  }
  return parts;
}

function readValue(text, parts) {
  let node = parser.parse(text).topNode.firstChild;
  for (const part of parts) {
    if (!node) return null;
    let next;
    if (typeof part === "number" && node.name === "Array") {
      let i = 0;
      for (let child = node.firstChild; child; child = child.nextSibling) {
        if (["[","]",","].includes(child.name)) continue;
        if (i++ === part) {next = child; break;}
      }
    } else if (typeof part === "string" && node.name === "Object") {
      for (let item = node.firstChild; item; item = item.nextSibling) {
        if (item.name !== "Property") continue;
        const key = item.firstChild;
        if (JSON.parse(text.slice(key.from,key.to)) === part) {
          if (next) throw new Error("The requested key occurs more than once.");
          next = item.lastChild;
        }
      }
    }
    node = next;
  }
  return node ? text.slice(node.from, node.to) : null;
}

export function prepareChecks({status, path, expected}) {
  if (status && !/^[1-5]\d{2}$/.test(status)) throw new Error("Expected status must be between 100 and 599.");
  if (!path && expected) throw new Error("Enter a JSON path for the expected value.");
  if (expected && !checkJson(expected).ok) throw new Error('Use JSON for the expected value. Put strings in double quotes.');
  return {status, path, parts: path ? parsePath(path) : [], expected};
}

export function runChecks(checks, status, data) {
  const results = [];
  function result(pass, message) { results.push({pass,message}); }
  if (checks.status) result(Number(checks.status) === status,
    "Expected HTTP " + checks.status + ", received " + status + ".");
  if (checks.path) {
    if (data.truncated || data.text === null || !checkJson(data.text).ok) {
      result(false, "A complete JSON response is required for path checks.");
      return results;
    }
    try {
      const actual = readValue(data.text, checks.parts);
      if (actual === null) result(false, checks.path + " was not found.");
      else if (!checks.expected) result(true, checks.path + " exists.");
      else {
        const match = formatJson(actual,true) === formatJson(checks.expected,true);
        result(match, checks.path + (match ? " matches the expected value." : " differs from the expected value."));
      }
    } catch (error) {
      result(false,error.message);
    }
  }
  return results;
}
