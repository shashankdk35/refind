const test = require("node:test");
const assert = require("node:assert/strict");
const { scoreMatch, bandFor } = require("../lib/matching");

test("scores a plausible lost/found pair and applies the 50% threshold", () => {
  const lost = {
    id: "lost-1", type: "lost", category: "electronics",
    title: "OnePlus white earbuds case",
    description: "Matte white earbuds charging case with a scratch on the hinge",
    brand: "OnePlus", color: "white", identifyingFeatures: "Small scratch on rear hinge",
    date: "2026-12-20", approxTime: "11:00", zone: "library",
    area: "Central Library", exactLocation: "Reading hall window tables"
  };
  const found = {
    id: "found-1", type: "found", category: "electronics",
    title: "White OnePlus earbuds charging case",
    description: "Found a matte white wireless earbuds case with a scratch near hinge",
    brand: "OnePlus", color: "white", identifyingFeatures: "Scratch near the back hinge",
    date: "2026-12-20", approxTime: "11:30", zone: "library",
    area: "Central Library", exactLocation: "Reading hall window tables"
  };
  const result = scoreMatch(lost, found);
  assert.ok(result.score >= 50);
  assert.equal(result.eligible, true);
  assert.equal(result.band, bandFor(result.score));
});

test("does not score two reports of the same type", () => {
  assert.equal(scoreMatch({ id: "a", type: "lost" }, { id: "b", type: "lost" }), null);
});

test("50 percent is the minimum possible-match band", () => {
  assert.equal(bandFor(49), null);
  assert.equal(bandFor(50), "possible");
  assert.equal(bandFor(70), "strong");
  assert.equal(bandFor(85), "very_strong");
});
