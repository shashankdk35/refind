const { randomUUID } = require("node:crypto");
const { getDatabase } = require("../lib/db");
const { scoreMatch } = require("../lib/matching");

const MAX_BODY_BYTES = 100 * 1024;
const ALLOWED_TYPES = new Set(["lost", "found"]);
const ALLOWED_STATUSES = new Set(["lost", "found", "held", "matched", "returned", "closed"]);

function setCors(req, res) {
  const configured = (process.env.CORS_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
  const origin = req.headers.origin;
  const allowed = configured.length === 0 || configured.includes("*") || (origin && configured.includes(origin));
  if (allowed) res.setHeader("Access-Control-Allow-Origin", configured.includes("*") || configured.length === 0 ? "*" : origin || "*");
  res.setHeader("Vary", "Origin");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-admin-key");
  res.setHeader("Access-Control-Max-Age", "86400");
}

function send(res, status, payload) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function getBody(req) {
  let body = {};
  if (req.body && typeof req.body === "object") body = req.body;
  else if (typeof req.body === "string") body = JSON.parse(req.body);
  if (Buffer.byteLength(JSON.stringify(body), "utf8") > MAX_BODY_BYTES) {
    const error = new Error("Request body is too large. Maximum size is 100 KB.");
    error.statusCode = 413;
    throw error;
  }
  return body;
}

function safeItem(item) {
  if (!item) return item;
  const { verificationHint, privateNotes, ...publicItem } = item;
  return publicItem;
}

function requireAdmin(req) {
  const key = process.env.ADMIN_API_KEY;
  return Boolean(key && req.headers["x-admin-key"] === key);
}

function cleanString(value, max = 500) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

module.exports = async function handler(req, res) {
  setCors(req, res);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");

  if (req.method === "OPTIONS") return send(res, 204, {});
  if (req.method !== "GET" && req.method !== "POST" && req.method !== "PATCH") {
    return send(res, 405, { error: "Method not allowed." });
  }

  const url = new URL(req.url, "http://localhost");
  const parts = url.pathname.replace(/^\/api\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);

  if (parts[0] === "health" && parts.length === 1 && req.method === "GET") {
    try {
      const db = await getDatabase();
      await db.command({ ping: 1 });
      return send(res, 200, { ok: true, service: "refind-api", database: "connected" });
    } catch (error) {
      return send(res, error.statusCode || 503, {
        ok: false,
        service: "refind-api",
        database: "unavailable",
        message: error.statusCode === 503 ? error.message : "Database connection failed."
      });
    }
  }

  try {
    const db = await getDatabase();
    const items = db.collection("items");

    if (parts[0] === "items" && parts.length === 1 && req.method === "GET") {
      const filter = { moderationStatus: "approved" };
      const type = url.searchParams.get("type");
      const category = url.searchParams.get("category");
      const area = url.searchParams.get("area");
      if (type && ALLOWED_TYPES.has(type)) filter.type = type;
      if (category) filter.category = category;
      if (area) filter.area = area;
      if (url.searchParams.get("includePending") === "true" && requireAdmin(req)) delete filter.moderationStatus;
      const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 50));
      const results = await items.find(filter).sort({ createdAt: -1 }).limit(limit).toArray();
      return send(res, 200, { items: results.map(safeItem), count: results.length });
    }

    if (parts[0] === "items" && parts.length === 1 && req.method === "POST") {
      const body = getBody(req);
      if (!ALLOWED_TYPES.has(body.type)) return send(res, 400, { error: "type must be 'lost' or 'found'." });
      const title = cleanString(body.title, 120);
      const category = cleanString(body.category, 60);
      if (!title || !category) return send(res, 400, { error: "title and category are required." });

      const now = new Date().toISOString();
      const item = {
        id: randomUUID(),
        type: body.type,
        status: body.type,
        title,
        category,
        brand: cleanString(body.brand, 80),
        color: cleanString(body.color, 40),
        secondaryColor: cleanString(body.secondaryColor, 40),
        description: cleanString(body.description, 2000),
        identifyingFeatures: cleanString(body.identifyingFeatures, 1000),
        verificationHint: cleanString(body.verificationHint, 500),
        date: cleanString(body.date, 10),
        approxTime: cleanString(body.approxTime, 5),
        zone: cleanString(body.zone, 100),
        area: cleanString(body.area, 160),
        exactLocation: cleanString(body.exactLocation, 200),
        photoUrl: cleanString(body.photoUrl, 1000),
        reporterId: cleanString(body.reporterId, 100) || "unverified",
        moderationStatus: "pending",
        createdAt: now,
        updatedAt: now
      };
      await items.insertOne(item);
      return send(res, 201, {
        item: safeItem(item),
        message: "Report received and awaiting review before it appears in public listings or matching."
      });
    }

    if (parts[0] === "items" && parts.length === 2 && req.method === "GET") {
      const item = await items.findOne({ id: parts[1], moderationStatus: "approved" });
      if (!item) return send(res, 404, { error: "Item not found." });
      return send(res, 200, { item: safeItem(item) });
    }

    if (parts[0] === "items" && parts.length === 3 && parts[2] === "moderation" && req.method === "PATCH") {
      if (!requireAdmin(req)) return send(res, 401, { error: "A valid x-admin-key is required." });
      const body = getBody(req);
      if (!["approved", "rejected", "removed"].includes(body.moderationStatus)) {
        return send(res, 400, { error: "moderationStatus must be approved, rejected, or removed." });
      }
      const result = await items.findOneAndUpdate(
        { id: parts[1] },
        { $set: { moderationStatus: body.moderationStatus, moderatedAt: new Date().toISOString(), updatedAt: new Date().toISOString() } },
        { returnDocument: "after" }
      );
      if (!result) return send(res, 404, { error: "Item not found." });
      return send(res, 200, { item: safeItem(result) });
    }

    if (parts[0] === "items" && parts.length === 3 && parts[2] === "status" && req.method === "PATCH") {
      if (!requireAdmin(req)) return send(res, 401, { error: "A valid x-admin-key is required." });
      const body = getBody(req);
      if (!ALLOWED_STATUSES.has(body.status)) return send(res, 400, { error: "Invalid item status." });
      const result = await items.findOneAndUpdate(
        { id: parts[1] },
        { $set: { status: body.status, updatedAt: new Date().toISOString() } },
        { returnDocument: "after" }
      );
      if (!result) return send(res, 404, { error: "Item not found." });
      return send(res, 200, { item: safeItem(result) });
    }

    if (parts[0] === "matches" && parts.length === 2 && req.method === "GET") {
      const item = await items.findOne({ id: parts[1], moderationStatus: "approved" });
      if (!item) return send(res, 404, { error: "Approved item not found." });
      const oppositeType = item.type === "lost" ? "found" : "lost";
      const candidates = await items.find({
        type: oppositeType,
        moderationStatus: "approved",
        status: { $nin: ["returned", "closed", "removed"] }
      }).limit(500).toArray();

      const matches = candidates
        .map((candidate) => ({ item: candidate, ...scoreMatch(item, candidate) }))
        .filter((match) => match.score >= 50)
        .sort((a, b) => b.score - a.score)
        .slice(0, 20)
        .map((match) => ({
          item: safeItem(match.item),
          score: match.score,
          band: match.band,
          breakdown: match.breakdown,
          reasons: match.reasons
        }));

      return send(res, 200, { item: safeItem(item), matches, threshold: 50 });
    }

    return send(res, 404, { error: "API route not found." });
  } catch (error) {
    console.error("ReFind API error:", error);
    return send(res, error.statusCode || 500, {
      error: error.statusCode === 503 ? error.message : "Unexpected server error."
    });
  }
};
