// Run with: npm run test:unit (from frontend/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { speechBrowserProblem } from "./speech.js";

const brands = (...names) => ({ brands: names.map((brand) => ({ brand, version: "130" })) });

test("Google Chrome and Microsoft Edge are fine", () => {
  assert.equal(speechBrowserProblem({ userAgent: "Chrome/130", userAgentData: brands("Chromium", "Google Chrome", "Not?A_Brand") }), "");
  assert.equal(speechBrowserProblem({ userAgent: "Edg/130", userAgentData: brands("Chromium", "Microsoft Edge") }), "");
});

test("browsers without Google's recogniser are named", () => {
  assert.match(speechBrowserProblem({ brave: {}, userAgent: "Chrome/130", userAgentData: brands("Brave", "Chromium") }), /^Brave /);
  assert.match(speechBrowserProblem({ userAgent: "Chrome/130 OPR/115", userAgentData: brands("Chromium", "Opera") }), /^Opera /);
  assert.match(speechBrowserProblem({ userAgent: "Chrome/130 Vivaldi/7.0" }), /^Vivaldi /);
  assert.match(speechBrowserProblem({ userAgent: "Chrome/130", userAgentData: brands("Chromium", "Not?A_Brand") }), /^This browser /);
});

test("browsers that don't report brands are given the benefit of the doubt", () => {
  assert.equal(speechBrowserProblem({ userAgent: "Mozilla/5.0 Chrome/130" }), "");
});
