import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const swPath = path.resolve(import.meta.dirname, "../public/sw.js");
const swSource = fs.readFileSync(swPath, "utf8");

const listeners = new Map();
const sandbox = {
  URL,
  caches: { open: async () => ({}), keys: async () => [], delete: async () => true },
  self: {
    location: { href: "https://batchnotes.example/sw.js?v=testbuild", origin: "https://batchnotes.example" },
    addEventListener(type, fn) {
      listeners.set(type, fn);
    },
    skipWaiting() {},
    clients: { claim: async () => {} },
  },
};

vm.runInNewContext(swSource, sandbox);

const makeReq = (url, { method = "GET", headers = {} } = {}) => ({
  url,
  method,
  headers: new Headers(headers),
});

// 1. Must bypass non-GET, /api/, cross-origin, Authorization, Range, and .pdf
assert.equal(sandbox.shouldBypass(makeReq("https://batchnotes.example/api/v1/notes"), new URL("https://batchnotes.example/api/v1/notes")), true);
assert.equal(sandbox.shouldBypass(makeReq("https://batchnotes.example/notes", { method: "POST" }), new URL("https://batchnotes.example/notes")), true);
assert.equal(sandbox.shouldBypass(makeReq("https://batchnotes-1.onrender.com/api/v1/health"), new URL("https://batchnotes-1.onrender.com/api/v1/health")), true);
assert.equal(sandbox.shouldBypass(makeReq("https://identitytoolkit.googleapis.com/v1/accounts:lookup"), new URL("https://identitytoolkit.googleapis.com/v1/accounts:lookup")), true);
assert.equal(sandbox.shouldBypass(makeReq("https://batchnotes.example/dashboard/", { headers: { Authorization: "Bearer secret" } }), new URL("https://batchnotes.example/dashboard/")), true);
assert.equal(sandbox.shouldBypass(makeReq("https://batchnotes.example/file.pdf"), new URL("https://batchnotes.example/file.pdf")), true);
assert.equal(sandbox.shouldBypass(makeReq("https://batchnotes.example/chunk.js", { headers: { Range: "bytes=0-10" } }), new URL("https://batchnotes.example/chunk.js")), true);

// 2. Must allow static hashed Next.js assets
assert.equal(sandbox.shouldBypass(makeReq("https://batchnotes.example/_next/static/chunks/main.js"), new URL("https://batchnotes.example/_next/static/chunks/main.js")), false);

// 3. Must reject PDF, no-store, private, or non-basic responses from caching
const makeResp = ({ ok = true, type = "basic", contentType = "application/javascript", cacheControl = "public, max-age=31536000" } = {}) => ({
  ok,
  type,
  headers: new Headers({ "content-type": contentType, "cache-control": cacheControl }),
});

assert.equal(sandbox.isCacheableStaticResponse(makeResp({ contentType: "application/pdf" })), false);
assert.equal(sandbox.isCacheableStaticResponse(makeResp({ cacheControl: "no-store" })), false);
assert.equal(sandbox.isCacheableStaticResponse(makeResp({ cacheControl: "private, max-age=60" })), false);
assert.equal(sandbox.isCacheableStaticResponse(makeResp({ type: "cors" })), false);
assert.equal(sandbox.isCacheableStaticResponse(makeResp()), true);

console.log("PASS: sw.js cache isolation verified (8 bypass checks + 5 response checks).");
