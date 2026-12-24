const WEIGHTS = Object.freeze({
  category: 20,
  itemName: 15,
  description: 20,
  colorAndBrand: 15,
  identifyingCharacteristics: 15,
  locationProximity: 10,
  dateTimeCompatibility: 5
});

const ALIASES = {
  earbud: "earbuds", airpod: "earbuds", airpods: "earbuds",
  earphone: "earbuds", earphones: "earbuds", buds: "earbuds", tws: "earbuds",
  calc: "calculator", spectacles: "glasses", eyeglasses: "glasses",
  sunglasses: "glasses", flask: "bottle", sipper: "bottle",
  thermos: "bottle", tumbler: "bottle", labrecord: "notebook",
  register: "notebook", diary: "notebook", journal: "notebook",
  smartphone: "phone", mobile: "phone", adapter: "charger",
  keychain: "keys", rucksack: "backpack", smartwatch: "watch",
  fitnessband: "watch"
};

function text(value) {
  return typeof value === "string" ? value.trim() : value == null ? "" : String(value).trim();
}

function tokens(value) {
  return text(value).toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ALIASES[word] || word);
}

function similarity(a, b) {
  const left = [...new Set(tokens(a))];
  const right = [...new Set(tokens(b))];
  if (!left.length || !right.length) return 0;
  const shared = [];
  for (const word of left) {
    if (right.includes(word)) shared.push(word);
    else if (word.length >= 4 && right.some((candidate) =>
      candidate.length >= 4 && (candidate.startsWith(word) || word.startsWith(candidate)))) {
      shared.push(word);
    }
  }
  const unionSize = new Set([...left, ...right]).size;
  const jaccard = unionSize ? shared.length / unionSize : 0;
  const containment = shared.length / Math.min(left.length, right.length);
  return Math.min(1, jaccard * 0.4 + containment * 0.6);
}

function dateValue(value) {
  const input = text(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input)) return NaN;
  return Date.parse(input + "T00:00:00Z");
}

function timeValue(value) {
  const match = /^(\d{1,2}):(\d{2})$/.exec(text(value));
  if (!match) return NaN;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours > 23 || minutes > 59 ? NaN : hours * 60 + minutes;
}

function bandFor(score) {
  if (score >= 85) return "very_strong";
  if (score >= 70) return "strong";
  if (score >= 50) return "possible";
  return null;
}

function scoreMatch(first, second) {
  if (!first || !second || first.id === second.id || first.type === second.type) return null;
  const lost = first.type === "lost" ? first : second;
  const found = first.type === "found" ? first : second;
  if (lost.type !== "lost" || found.type !== "found") return null;

  const breakdown = {
    category: 0, itemName: 0, description: 0, colorAndBrand: 0,
    identifyingCharacteristics: 0, locationProximity: 0, dateTimeCompatibility: 0
  };
  const reasons = [];

  const lostCategory = text(lost.category).toLowerCase();
  const foundCategory = text(found.category).toLowerCase();
  if (lostCategory && foundCategory) {
    if (lostCategory === foundCategory) {
      breakdown.category = WEIGHTS.category;
      reasons.push("Exact category match");
    } else if ([["books", "stationery"], ["id_cards", "wallets"], ["electronics", "watches"], ["bottles", "bags"]]
      .some(([a, b]) => (lostCategory === a && foundCategory === b) || (lostCategory === b && foundCategory === a))) {
      breakdown.category = 8;
      reasons.push("Related item categories");
    }
  }

  const titleSimilarity = similarity(lost.title, found.title);
  breakdown.itemName = Math.round(titleSimilarity * WEIGHTS.itemName);
  if (titleSimilarity >= 0.4) reasons.push("Similar item name or title");

  const descriptionSimilarity = similarity(lost.description, found.description);
  breakdown.description = Math.round(descriptionSimilarity * WEIGHTS.description);
  if (descriptionSimilarity > 0 && tokens(lost.description).length >= 2 && tokens(found.description).length >= 2) {
    reasons.push("Shared description keywords");
  }

  const lostColor = text(lost.color).toLowerCase();
  const foundColor = text(found.color).toLowerCase();
  const lostSecondary = text(lost.secondaryColor).toLowerCase();
  const foundSecondary = text(found.secondaryColor).toLowerCase();
  if (lostColor && foundColor && lostColor === foundColor) {
    breakdown.colorAndBrand += 8;
    reasons.push("Same primary colour");
  } else if ((lostSecondary && foundSecondary && lostSecondary === foundSecondary) ||
    (lostSecondary && lostSecondary === foundColor) || (foundSecondary && foundSecondary === lostColor)) {
    breakdown.colorAndBrand += 6;
    reasons.push("Colour combination overlap");
  }
  const brandSimilarity = similarity(lost.brand, found.brand);
  if (brandSimilarity >= 0.4) {
    breakdown.colorAndBrand += Math.min(7, Math.round(brandSimilarity * 7));
    reasons.push("Matching or overlapping brand");
  }

  const featureSimilarity = similarity(lost.identifyingFeatures, found.identifyingFeatures);
  breakdown.identifyingCharacteristics = Math.round(featureSimilarity * WEIGHTS.identifyingCharacteristics);
  if (featureSimilarity >= 0.35) reasons.push("Shared identifying characteristics");

  const sameExact = text(lost.exactLocation).toLowerCase() &&
    text(lost.exactLocation).toLowerCase() === text(found.exactLocation).toLowerCase();
  const exactSimilarity = similarity(lost.exactLocation, found.exactLocation);
  if (sameExact || (lost.exactLocation && found.exactLocation && exactSimilarity >= 0.55)) {
    breakdown.locationProximity = 10;
    reasons.push("Same or strongly overlapping campus location");
  } else if (text(lost.area) && text(lost.area).toLowerCase() === text(found.area).toLowerCase()) {
    breakdown.locationProximity = 8;
    reasons.push("Same campus area");
  } else if (text(lost.zone) && text(lost.zone) === text(found.zone)) {
    breakdown.locationProximity = 5;
    reasons.push("Same campus zone");
  }

  const lostDate = dateValue(lost.date);
  const foundDate = dateValue(found.date);
  if (Number.isFinite(lostDate) && Number.isFinite(foundDate)) {
    const days = (foundDate - lostDate) / 86400000;
    if (days >= 0 && days <= 1) breakdown.dateTimeCompatibility += 3;
    else if (days > 1 && days <= 3) breakdown.dateTimeCompatibility += 2;
    else if (days > 3 && days <= 7) breakdown.dateTimeCompatibility += 1;
    else if (days >= -1 && days < 0) breakdown.dateTimeCompatibility += 1;
  }
  const lostTime = timeValue(lost.approxTime);
  const foundTime = timeValue(found.approxTime);
  if (Number.isFinite(lostTime) && Number.isFinite(foundTime)) {
    const minutesApart = Math.abs(foundTime - lostTime);
    if (minutesApart <= 60) breakdown.dateTimeCompatibility += 2;
    else if (minutesApart <= 180) breakdown.dateTimeCompatibility += 1;
  }
  breakdown.dateTimeCompatibility = Math.min(5, breakdown.dateTimeCompatibility);
  if (breakdown.dateTimeCompatibility > 0) reasons.push("Date and time are reasonably compatible");

  const score = Math.min(100, Object.values(breakdown).reduce((sum, value) => sum + value, 0));
  return {
    score,
    band: bandFor(score),
    breakdown,
    reasons,
    eligible: score >= 50
  };
}

module.exports = { WEIGHTS, scoreMatch, bandFor, similarity };
