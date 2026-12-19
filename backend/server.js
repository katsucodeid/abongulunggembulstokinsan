require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const fs = require("fs");
const path = require("path");
const { spawn, execFileSync } = require("child_process");

const app = express();
const PORT = Number(process.env.PORT || 8787);
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "data.json");
const FRONTEND_DIR = path.resolve(__dirname, "../frontend");
const REPO_DIR = path.resolve(__dirname, "..");
const GITHUB_REPO = process.env.GITHUB_REPO || "katsucodeid/abongulunggembulstokinsan";
const OUTLETS = ["Grand Wisata", "Bektim", "Harapan Indah"];
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) { console.error("JWT_SECRET belum diatur. Jalankan scripts/termux-install.sh."); process.exit(1); }
app.disable("x-powered-by");
// API and frontend are same-origin. Do not enable wildcard CORS: it exposes
// authenticated endpoints to arbitrary websites.
app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
app.use(express.json({ limit: "25mb" }));

// In-memory login throttle. Use a private VPN for access beyond trusted LAN.
const loginAttempts = new Map();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;
function loginThrottle(req, res, next) {
  const username = String(req.body?.username || "").trim().toLowerCase().slice(0, 100);
  const key = (req.ip || req.socket.remoteAddress || "unknown") + ":" + username;
  const now = Date.now();
  let entry = loginAttempts.get(key);
  if (!entry || now - entry.startedAt >= LOGIN_WINDOW_MS) {
    entry = { startedAt: now, count: 0 };
    loginAttempts.set(key, entry);
  }
  if (entry.count >= LOGIN_MAX_ATTEMPTS) {
    const retryAfter = Math.ceil((LOGIN_WINDOW_MS - (now - entry.startedAt)) / 1000);
    res.setHeader("Retry-After", String(Math.max(1, retryAfter)));
    return res.status(429).json({ error: "Terlalu banyak percobaan login. Coba lagi setelah 15 menit." });
  }
  req.loginThrottleKey = key;
  next();
}
function recordLoginFailure(req) {
  const entry = loginAttempts.get(req.loginThrottleKey);
  if (entry) entry.count++;
}
function clearLoginFailures(req) {
  if (req.loginThrottleKey) loginAttempts.delete(req.loginThrottleKey);
}

const itemDefs = {
  box3: { label: "Box isi 3", min: 500 },
  box5outer: { label: "Box isi 5 luar (Slongsong)", min: 500 },
  box5inner: { label: "Box isi 5 dalam (Tatakan Polos)", min: 500 },
  paper: { label: "Kertas Minyak", min: 500 },
  mika: { label: "Mika roti roll", min: null }
};
const initialStock = { box3: 3897, box5outer: 3463, box5inner: 3595, paper: 1722, mika: 210 };
const legacyDefaultStocks = [
  { box3: 0, box5outer: 0, box5inner: 3595, paper: 1722, mika: 210 },
  { box3: 3861, box5outer: 3427, box5inner: 3559, paper: 1686, mika: 210 }
];
let db;
let writeQueue = Promise.resolve();

function freshDb() {
  return { version: 1, stock: { ...initialStock }, stockStartDate: "2026-11-11", users: [], transactions: [], processed: [] };
}
async function persist() {
  await fs.promises.mkdir(DATA_DIR, { recursive: true });
  // Unique temporary file prevents concurrent saves from overwriting one another.
  const tmp = DATA_FILE + "." + process.pid + "." + require("crypto").randomUUID() + ".tmp";
  try {
    await fs.promises.writeFile(tmp, JSON.stringify(db, null, 2), { mode: 0o600, flag: "wx" });
    await fs.promises.rename(tmp, DATA_FILE);
  } finally {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
  }
}
async function locked(fn) {
  const run = writeQueue.then(fn, fn);
  writeQueue = run.catch(() => {});
  return run;
}
function snapshot(user) {
  const production = (db.transactions || []).filter(tx => tx.type === "production");
  const variants = { ori: 0, beef: 0, spicy: 0, cheese: 0 };
  const outlets = {};
  let totalProduced = 0;
  for (const tx of production) {
    const lines = tx.lines || {};
    for (const key of Object.keys(variants)) {
      const quantity = Number(lines[key] || 0);
      if (Number.isSafeInteger(quantity) && quantity > 0) { variants[key] += quantity; totalProduced += quantity; }
    }
    const outlet = tx.location || "Outlet tidak diketahui";
    outlets[outlet] = (outlets[outlet] || 0) + Number(lines.total || 0);
  }
  const ranked = Object.entries(variants).sort((a, b) => b[1] - a[1]);
  const firstProductionAt = production.find(tx => tx.createdAt)?.createdAt || null;
  return { stock: { ...db.stock }, itemDefs, history: db.transactions.slice(-1000).reverse(),
    stats: { totalProduced, productionEntries: production.length, variants, outlets,
      topVariant: ranked[0]?.[1] > 0 ? ranked[0][0] : null,
      firstProductionAt, stockStartDate: db.stockStartDate || null,
      lastProductionAt: production.at(-1)?.createdAt || null },
    user: user ? { username: user.username, role: user.role } : null };
}
function auth(req, res, next) {
  try {
    const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (!token) throw new Error("missing");
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: "Sesi tidak valid. Login kembali saat internet/server tersedia." }); }
}
function adminOnly(req, res, next) {
  if (req.user.role !== "admin") return res.status(403).json({ error: "Khusus admin." });
  next();
}
function recordAudit(user, action, details = {}) {
  db.auditLog ||= [];
  db.auditLog.push({ id: require("crypto").randomUUID(), at: new Date().toISOString(), username: user?.username || "system", role: user?.role || "system", action, details });
  if (db.auditLog.length > 10000) db.auditLog = db.auditLog.slice(-10000);
}

require("./stock-corrections")(app, { auth, locked, persist, getDb: () => db, recordAudit, itemDefs });
function int(value, label) {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error(label + " harus bilangan bulat nol atau lebih.");
  return value;
}
function defaultPackaging(trays) { const count = Math.max(0, Math.floor(Number(trays) || 0)) * 2; return { box5: count, box3: count }; }
function packagingIsBalanced(trays, box5, box3) { return Number.isSafeInteger(box5) && box5 >= 0 && Number.isSafeInteger(box3) && box3 >= 0 && box5 * 5 + box3 * 3 === trays * 16; }
function operationChanges(op) {
  const p = op.payload || {};
  if (op.type === "stock-out") {
    if (!Object.hasOwn(itemDefs, p.item)) throw new Error("Barang tidak dikenal.");
    const quantity = int(p.quantity, "Jumlah pengurangan");
    if (quantity <= 0) throw new Error("Jumlah pengurangan harus lebih dari nol.");
    const note = String(p.note || "").trim();
    if (!note) throw new Error("Alasan pengurangan wajib diisi.");
    return { changes: { [p.item]: -quantity }, lines: { item: p.item, quantity, reason: note }, date: p.date, note, location: "" };
  }
  if (op.type === "stock-in") {
    if (!Object.hasOwn(itemDefs, p.item)) throw new Error("Barang tidak dikenal.");
    const packs = int(p.packs ?? 0, "Jumlah pack");
    const perPack = int(p.perPack ?? 0, "Isi per pack");
    const extra = int(p.extra ?? 0, "Tambahan pcs");
    const total = packs * perPack + extra;
    if (!Number.isSafeInteger(total) || total <= 0) throw new Error("Jumlah barang masuk harus lebih dari nol.");
    return { changes: { [p.item]: total }, lines: { item: p.item, packs, perPack, extra, total }, date: p.date, note: p.note || "", location: "" };
  }
  if (op.type === "production") {
    const ori = int(p.ori ?? 0, "Ori");
    const beef = int(p.beef ?? 0, "Beef");
    const spicy = int(p.spicy ?? 0, "Spicy");
    const cheese = int(p.cheese ?? 0, "Cheese");
    const quantities = { ori, beef, spicy, cheese };
    const total = ori + beef + spicy + cheese;
    if (!Number.isSafeInteger(total) || total <= 0) throw new Error("Jumlah loyang harus lebih dari nol.");
    const packaging = {};
    const changes = { box3: 0, box5outer: 0, box5inner: 0, paper: 0 };
    if (!p.packagingByVariant && p.custom?.enabled) {
      const box3 = int(p.custom.box3 ?? 0, "Box isi 3 khusus");
      const box5 = int(p.custom.box5 ?? 0, "Box isi 5 khusus");
      if (!packagingIsBalanced(total, box5, box3)) throw new Error("Kemasan khusus harus memuat tepat " + (total * 16) + " potong roti.");
      changes.box3 = -box3; changes.box5outer = -box5; changes.box5inner = -box5; changes.paper = -box5;
      for (const [variant, quantity] of Object.entries(quantities)) packaging[variant] = { enabled: false, box3: quantity * 2, box5: quantity * 2 };
    } else {
      for (const [variant, quantity] of Object.entries(quantities)) {
        const custom = p.packagingByVariant?.[variant];
        const normal = defaultPackaging(quantity);
        const box3 = custom?.enabled ? int(custom.box3 ?? 0, "Box isi 3 " + variant) : normal.box3;
        const box5 = custom?.enabled ? int(custom.box5 ?? 0, "Box isi 5 " + variant) : normal.box5;
        if (!packagingIsBalanced(quantity, box5, box3)) throw new Error("Kemasan " + variant + " harus memuat tepat " + (quantity * 16) + " potong roti. Periksa jumlah Box isi 5 dan Box isi 3.");
        packaging[variant] = { enabled: !!custom?.enabled, box3, box5 };
        changes.box3 -= box3; changes.box5outer -= box5; changes.box5inner -= box5; changes.paper -= box5;
      }
    }
    if (!OUTLETS.includes(p.location)) throw new Error("Pilih salah satu outlet yang tersedia.");
    const requestNote = String(p.requestNote || "").trim();
    return { changes, lines: { ori, beef, spicy, cheese, total, packagingByVariant: packaging, requestNote }, date: p.date, note: p.note || "", location: p.location };
  }
  throw new Error("Jenis transaksi tidak dikenal.");
}
async function applyOperation(op, username) {
  if (!op.id || typeof op.id !== "string" || op.id.length > 100) throw new Error("ID transaksi tidak valid.");
  if (db.processed.includes(op.id)) return { id: op.id, duplicate: true };
  const parsed = operationChanges(op);
  for (const [key, delta] of Object.entries(parsed.changes)) {
    if (!Object.hasOwn(itemDefs, key) || !Number.isSafeInteger(delta)) throw new Error("Perubahan stok tidak valid.");
    if (db.stock[key] + delta < 0) throw new Error("Stok " + itemDefs[key].label + " tidak mencukupi. Periksa stok server sebelum mengulang transaksi.");
  }
  for (const [key, delta] of Object.entries(parsed.changes)) db.stock[key] += delta;
  db.transactions.push({
    id: op.id, type: op.type, date: parsed.date || new Date().toISOString().slice(0, 10),
    location: parsed.location, note: parsed.note, lines: parsed.lines, changes: parsed.changes,
    createdBy: username, createdAt: new Date().toISOString()
  });
  recordAudit({ username, role: db.users.find(u => u.username === username)?.role || "staff" }, "transaction.create", { id: op.id, type: op.type, date: parsed.date, location: parsed.location });
  db.processed.push(op.id);
  if (db.processed.length > 5000) db.processed = db.processed.slice(-5000);
  return { id: op.id, accepted: true };
}

// Temporary, unguessable print jobs for Thermer Browser / Website Print.
const thermalPrintJobs = new Map();
function thermalText(content,{bold=0,align=0,format=0}={}) {
  return { type: 0, content: String(content), bold, align, format };
}
app.post("/api/print/jobs", auth, (req, res) => {
  const date = String(req.body?.date || "");
  const location = String(req.body?.location || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !OUTLETS.includes(location)) {
    return res.status(400).json({ error: "Tanggal atau outlet cetak tidak valid." });
  }
  const rows = db.transactions.filter(tx => tx.type === "production" && tx.date === date && tx.location === location);
  if (!rows.length) return res.status(404).json({ error: "Tidak ada target produksi untuk outlet dan tanggal tersebut." });
  const totals = { ori: 0, beef: 0, spicy: 0, cheese: 0 };
  const packaging = Object.fromEntries(["ori", "beef", "cheese", "spicy"].map(key => [key, { box5: 0, box3: 0 }]));
  for (const tx of rows) {
    const lines = tx.lines || {};
    for (const key of ["ori", "beef", "spicy", "cheese"]) {
      totals[key] += Math.max(0, Number(lines[key]) || 0);
      const pack = lines.packagingByVariant?.[key] || {};
      packaging[key].box5 += Math.max(0, Number(pack.box5) || 0);
      packaging[key].box3 += Math.max(0, Number(pack.box3) || 0);
    }
  }
  const trays = totals.ori + totals.beef + totals.spicy + totals.cheese;
  const entries = [
    thermalText("ABON GULUNG GEMBUL", { bold: 1, align: 1, format: 1 }),
    thermalText("TARGET PRODUKSI", { bold: 1, align: 1, format: 1 }),
    thermalText("================================", { bold: 1 }),
    thermalText(" "),
    thermalText("OUTLET  : " + location, { bold: 1 }),
    thermalText("TANGGAL : " + date, { bold: 1 }),
    thermalText(" "),
    thermalText("--------------------------------"),
    thermalText("RINCIAN PRODUKSI", { bold: 1, align: 1 }),
    thermalText("--------------------------------"),
    thermalText(" "),
  ];
  // Only print variants that are actually present in this outlet's target.
  for (const [key, label] of [["ori", "ORI"], ["beef", "BEEF"], ["cheese", "CHEESE"], ["spicy", "SPICY"]]) {
    if (totals[key] <= 0) continue;
    entries.push(
      thermalText("[" + label + "]", { bold: 1, format: 1 }),
      thermalText("Jumlah loyang : " + totals[key]),
      thermalText("Box isi 5     : " + packaging[key].box5),
      thermalText("Box isi 3     : " + packaging[key].box3),
      thermalText(" ")
    );
  }
  entries.push(
    thermalText("================================", { bold: 1 }),
    thermalText("TOTAL LOYANG", { bold: 1, align: 1 }),
    thermalText(String(trays), { bold: 1, align: 1, format: 1 }),
    thermalText(" "),
    thermalText("Terima kasih", { align: 1 }),
    thermalText(" "),
    thermalText(" "),
    thermalText(" ")
  );
  const id = require("crypto").randomUUID();
  const now = Date.now();
  for (const [key, job] of thermalPrintJobs) if (job.expiresAt <= now) thermalPrintJobs.delete(key);
  while (thermalPrintJobs.size >= 100) thermalPrintJobs.delete(thermalPrintJobs.keys().next().value);
  thermalPrintJobs.set(id, { entries, expiresAt: now + 5 * 60 * 1000 });
  res.json({ path: "/api/print/response/" + id, expiresInSeconds: 300 });
});
app.get("/api/print/response/:id", (req, res) => {
  const job = thermalPrintJobs.get(req.params.id);
  if (!job || job.expiresAt <= Date.now()) {
    thermalPrintJobs.delete(req.params.id);
    return res.status(404).json({ error: "Struk tidak ditemukan atau tautan sudah kedaluwarsa." });
  }
  // Thermer expects a JSON object keyed by entry index (JSON_FORCE_OBJECT format).
  res.set("Cache-Control", "no-store, private");
  res.json(Object.fromEntries(job.entries.map((entry, index) => [String(index), entry])));
});
app.get("/api/health", (req, res) => res.json({ ok: true, service: "INSAN Stock Manager Local API", storage: "local-json", online: true }));
app.post("/api/auth/login", loginThrottle, async (req, res) => {
  const { username, password } = req.body || {};
  const user = db.users.find(x => x.username === username);
  if (!user || !(await bcrypt.compare(password || "", user.passwordHash))) { recordLoginFailure(req); return res.status(401).json({ error: "Username atau password salah." }); }
  clearLoginFailures(req);
  recordAudit({ username: user.username, role: user.role }, "auth.login");
  await persist();
  const token = jwt.sign({ id: user.id, username: user.username, role: user.role }, JWT_SECRET, { expiresIn: "30d" });
  res.json({ token, user: { username: user.username, role: user.role } });
});
app.get("/api/state", auth, (req, res) => res.json(snapshot(req.user)));
app.post("/api/sync", auth, async (req, res) => {
  const operations = Array.isArray(req.body?.operations) ? req.body.operations : [];
  if (!operations.length || operations.length > 100) return res.status(400).json({ error: "Kirim 1 sampai 100 transaksi per sinkronisasi." });
  const result = await locked(async () => {
    const previousDb = JSON.parse(JSON.stringify(db));
    try {
      const accepted = [], rejected = [];
      for (const op of operations) {
        try { accepted.push(await applyOperation(op, req.user.username)); }
        catch (e) { rejected.push({ id: op?.id || null, error: e.message }); }
      }
      await persist();
      return { accepted, rejected, state: snapshot(req.user) };
    } catch (error) {
      // Keep memory and disk consistent when the atomic database write fails.
      db = previousDb;
      throw error;
    }
  });
  res.json(result);
});
app.put("/api/transactions/:id", auth, async (req, res) => {
  try {
    const result = await locked(async () => {
      const previousDb = JSON.parse(JSON.stringify(db));
      try {
      const index = db.transactions.findIndex(x => x.id === req.params.id);
      if (index < 0) throw new Error("Target produksi tidak ditemukan.");
      const oldTx = db.transactions[index];
      if (oldTx.type !== "production") throw new Error("Hanya target produksi yang dapat diedit.");
      if (req.user.role !== "admin" && oldTx.createdBy !== req.user.username) throw new Error("Anda hanya dapat mengedit target yang dibuat sendiri.");
      const parsed = operationChanges({ type: "production", payload: req.body || {} });
      const nextChanges = parsed.changes || {};
      const keys = new Set([...Object.keys(oldTx.changes || {}), ...Object.keys(nextChanges)]);
      const deltas = {};
      for (const key of keys) {
        if (!Object.hasOwn(itemDefs, key)) throw new Error("Data perubahan stok lama tidak valid.");
        const delta = (nextChanges[key] || 0) - ((oldTx.changes || {})[key] || 0);
        if (!Number.isSafeInteger(delta) || !Number.isSafeInteger(db.stock[key] + delta) || db.stock[key] + delta < 0) throw new Error("Stok " + itemDefs[key].label + " tidak mencukupi untuk perubahan target.");
        deltas[key] = delta;
      }
      for (const [key, delta] of Object.entries(deltas)) db.stock[key] += delta;
      db.transactions[index] = { ...oldTx, date: parsed.date || oldTx.date, location: parsed.location, note: parsed.note, lines: parsed.lines, changes: nextChanges, updatedAt: new Date().toISOString(), updatedBy: req.user.username };
      recordAudit(req.user, "transaction.update", { id: oldTx.id, type: oldTx.type });
      await persist();
      return { ok: true, state: snapshot(req.user) };
      } catch (error) {
        db = previousDb;
        throw error;
      }
    });
    res.json(result);
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.delete("/api/transactions/:id", auth, adminOnly, async (req, res) => {
  try {
    const result = await locked(async () => {
      const previousDb = JSON.parse(JSON.stringify(db));
      try {
      const index = db.transactions.findIndex(x => x.id === req.params.id);
      if (index < 0) throw new Error("Transaksi tidak ditemukan atau sudah dihapus.");
      const tx = db.transactions[index];
      // The client must confirm the identity of the exact history card it selected.
      // Reject stale cards rather than deleting a different transaction after a refresh.
      const expected = req.body || {};
      if (expected.type && expected.type !== tx.type) throw new Error("Jenis transaksi berubah. Tidak ada data yang dihapus; muat ulang riwayat.");
      if (expected.date !== undefined && (expected.date || null) !== (tx.date || null)) throw new Error("Tanggal transaksi tidak cocok dengan pilihan. Muat ulang riwayat.");
      if (expected.location !== undefined && (expected.location || null) !== (tx.location || null)) throw new Error("Outlet target tidak cocok dengan pilihan. Tidak ada data yang dihapus.");
      if (expected.createdAt !== undefined && (expected.createdAt || null) !== (tx.createdAt || null)) throw new Error("Waktu pembuatan transaksi tidak cocok. Muat ulang riwayat.");
      if (expected.createdBy !== undefined && (expected.createdBy || null) !== (tx.createdBy || null)) throw new Error("Pembuat transaksi tidak cocok. Muat ulang riwayat.");
      if (tx.type === "stock-out" && db.transactions.some(t => t.type === "stock-correction" && t.lines?.targetTransactionId === tx.id)) throw new Error("Transaksi pengurangan ini sudah memiliki koreksi. Hapus/selesaikan catatan koreksinya terlebih dahulu sebelum menghapus transaksi awal.");
      for (const [key, delta] of Object.entries(tx.changes || {})) {
        if (!Object.hasOwn(itemDefs, key) || !Number.isSafeInteger(delta) || !Number.isSafeInteger(db.stock[key] - delta) || db.stock[key] - delta < 0) throw new Error("Pembatalan transaksi tidak aman. Periksa stok terlebih dahulu.");
      }
      for (const [key, delta] of Object.entries(tx.changes || {})) db.stock[key] -= delta;
      db.transactions.splice(index, 1);
      recordAudit(req.user, "transaction.delete", { id: tx.id, type: tx.type });
      db.processed = db.processed.filter(id => id !== tx.id);
      await persist();
      return { ok: true, state: snapshot(req.user) };
      } catch (error) {
        db = previousDb;
        throw error;
      }
    });
    res.json(result);
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.get("/api/update/check", auth, async (req, res) => {
  try {
    const current = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_DIR, encoding: "utf8" }).trim();
    const response = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/commits/main`, { headers: { "Accept": "application/vnd.github+json", "User-Agent": "INSAN-Stock-Manager" } });
    if (!response.ok) throw new Error("GitHub tidak dapat diperiksa saat ini.");
    const latest = await response.json();
    res.json({ current, latest: latest.sha, available: current !== latest.sha, message: latest.commit?.message?.split("\n")[0] || "Pembaruan tersedia", checkedAt: new Date().toISOString() });
  } catch (e) { res.status(503).json({ error: e.message || "Gagal memeriksa pembaruan." }); }
});
app.get("/api/update/commits", auth, async (req, res) => {
  try {
    const response = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/commits?sha=main&per_page=10`, {
      headers: { "Accept": "application/vnd.github+json", "User-Agent": "INSAN-Stock-Manager" }
    });
    if (!response.ok) throw new Error("GitHub tidak dapat diperiksa saat ini.");
    const rows = await response.json();
    const current = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO_DIR, encoding: "utf8" }).trim();
    res.json({
      current,
      commits: rows.map(item => ({
        sha: item.sha,
        shortSha: item.sha.slice(0, 7),
        message: item.commit?.message?.split("\n")[0] || "Pembaruan",
        date: item.commit?.committer?.date || item.commit?.author?.date || null,
        author: item.commit?.author?.name || "Kontributor",
        current: item.sha === current
      }))
    });
  } catch (e) {
    res.status(503).json({ error: e.message || "Gagal mengambil commit terbaru." });
  }
});
app.get("/api/update/history", auth, (req, res) => {
  try {
    const raw = execFileSync("git", ["log", "-8", "--pretty=format:%h%x1f%s%x1f%cs"], {
      cwd: REPO_DIR, encoding: "utf8", timeout: 5000
    });
    const commits = raw.split("\n").filter(Boolean).map(line => {
      const [sha, message, date] = line.split("\x1f");
      return { sha, message, date };
    });
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO_DIR, "backend", "package.json"), "utf8"));
    res.json({ version: pkg.version || "—", commits });
  } catch (e) {
    res.status(503).json({ error: "Riwayat perubahan belum dapat dibaca." });
  }
});
app.post("/api/update/apply", auth, adminOnly, async (req, res) => {
  try {
    const script = path.join(REPO_DIR, "scripts", "update-termux.sh");
    if (!fs.existsSync(script)) throw new Error("Skrip pembaruan tidak ditemukan. Perbarui repository secara manual.");
    const commitSha = String(req.body?.commitSha || "").trim();
    if (!/^[a-f0-9]{40}$/i.test(commitSha)) return res.status(400).json({ error: "Commit SHA tidak valid." });
    const child = spawn("bash", [script, String(process.pid), commitSha], { cwd: REPO_DIR, detached: true, stdio: "ignore" });
    child.unref();
    res.json({ ok: true, message: "Pembaruan dimulai. Server akan berhenti sebentar dan hidup kembali otomatis." });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get("/api/report", auth, (req, res) => {
  const s = db.stock, fmt = n => Number(n || 0).toLocaleString("id-ID");
  const report = `*INSAN*:
Box isi 3 : ${fmt(s.box3)}pcs
Box isi 5 luar : ${fmt(s.box5outer)}pcs
Box isi 5 dalam : ${fmt(s.box5inner)}pcs
Kertas Minyak: ${fmt(s.paper)}pcs
Mika roti roll : ${fmt(s.mika)}pcs`;
  // Return the complete manual stock-out history, not only the latest 1,000
  // transactions included in the regular dashboard snapshot.
  const manualStockOuts = (db.transactions || [])
    .filter(tx => tx.type === "stock-out")
    .slice()
    .sort((a, b) => String(a.createdAt || a.date || "").localeCompare(String(b.createdAt || b.date || "")))
    .map(tx => ({
      id: tx.id,
      date: tx.date || null,
      createdAt: tx.createdAt || null,
      createdBy: tx.createdBy || "-",
      item: tx.lines?.item || Object.keys(tx.changes || {}).find(key => (tx.changes || {})[key] < 0) || "",
      quantity: Number(tx.lines?.quantity || 0),
      reason: String(tx.lines?.reason || tx.note || "").trim(),
      note: String(tx.note || "").trim(),
      corrections: (db.transactions || [])
        .filter(correction => correction.type === "stock-correction" && correction.lines?.targetTransactionId === tx.id)
        .map(correction => ({
          date: correction.date || null,
          createdAt: correction.createdAt || null,
          createdBy: correction.createdBy || "-",
          originalQuantity: Number(correction.lines?.originalQuantity || 0),
          correctedQuantity: Number(correction.lines?.correctedQuantity || 0),
          returnedDelta: Number(correction.lines?.returnedDelta || 0),
          reason: String(correction.lines?.reason || correction.note || "").trim()
        }))
    }));
  res.json({ report, stock: s, stockStartDate: db.stockStartDate || null, manualStockOuts });
});
app.get("/api/users", auth, adminOnly, (req, res) => res.json({ users: db.users.map(({ username, role }) => ({ username, role })) }));
app.post("/api/users", auth, adminOnly, async (req, res) => {
  const username = String(req.body?.username || "").trim().toLowerCase();
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  const role = req.body?.role || "staff";
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    return res.status(400).json({ error: "Username harus 3–32 karakter dan hanya boleh berisi huruf, angka, titik, garis bawah, atau tanda hubung." });
  }
  if (password.length < 10 || password.length > 128) {
    return res.status(400).json({ error: "Password harus terdiri dari 10–128 karakter." });
  }
  if (!["admin", "staff"].includes(role)) {
    return res.status(400).json({ error: "Tingkat akun harus Admin atau Karyawan." });
  }
  try {
    await locked(async () => {
      if (db.users.some(x => String(x.username).toLowerCase() === username)) throw new Error("Username sudah digunakan.");
      db.users.push({ id: require("crypto").randomUUID(), username, passwordHash: await bcrypt.hash(password, 12), role });
      recordAudit(req.user, "user.create", { username, role });
      await persist();
    });
    res.status(201).json({ ok: true, username, role });
  } catch (e) {
    res.status(409).json({ error: e.message || "Akun gagal dibuat." });
  }
});

app.put("/api/users/:username/password", auth, adminOnly, async (req, res) => {
  const username = String(req.params.username || "").trim().toLowerCase();
  const password = typeof req.body?.password === "string" ? req.body.password : "";
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) return res.status(400).json({ error: "Username akun tidak valid." });
  if (password.length < 10 || password.length > 128) return res.status(400).json({ error: "Password baru harus terdiri dari 10–128 karakter." });
  try {
    await locked(async () => {
      const target = db.users.find(user => String(user.username).toLowerCase() === username);
      if (!target) {
        const error = new Error("Akun yang dipilih tidak ditemukan.");
        error.status = 404;
        throw error;
      }
      target.passwordHash = await bcrypt.hash(password, 12);
      recordAudit(req.user, "user.password.reset", { username });
      await persist();
    });
    res.json({ ok: true, username, message: "Password akun berhasil diperbarui." });
  } catch (e) {
    res.status(e.status || 500).json({ error: e.message || "Password akun gagal diperbarui." });
  }
});


require("./management")(app, { auth, adminOnly, locked, persist, getDb: () => db, setDb: value => { db = value; }, itemDefs });

// Serve repository-level logo and image assets from /img/*.
app.use("/img", express.static(path.join(REPO_DIR, "img"), { fallthrough: false, maxAge: "7d" }));
app.use(express.static(FRONTEND_DIR, { extensions: ["html"] }));
app.get("*", (req, res) => res.sendFile(path.join(FRONTEND_DIR, "index.html")));

async function start() {
  await fs.promises.mkdir(DATA_DIR, { recursive: true });
  try {
    db = JSON.parse(await fs.promises.readFile(DATA_FILE, "utf8"));
  } catch (err) {
    if (err.code === "ENOENT") {
      db = freshDb();
      console.log("Database belum ada; membuat database awal.");
    } else {
      // Never silently replace an unreadable or invalid existing database.
      throw new Error("Database gagal dibaca; data lama tidak akan ditimpa: " + err.message);
    }
  }
  db.stock = { ...initialStock, ...(db.stock || {}) };
  // One-time migration: replace only the untouched legacy opening balances.
  // Never overwrite a live inventory or any database with recorded transactions.
  const hasTransactions = Array.isArray(db.transactions) && db.transactions.length > 0;
  const matchesLegacyDefaults = legacyDefaultStocks.some(legacy => Object.keys(initialStock).every(key => db.stock[key] === legacy[key]));
  if (!hasTransactions && matchesLegacyDefaults) {
    db.stock = { ...initialStock };
    db.stockStartDate = "2026-11-11";
  }
  db.stockStartDate ||= "2026-11-11";
  db.users ||= []; db.transactions ||= []; db.processed ||= [];
  if (process.env.ADMIN_USERNAME && process.env.ADMIN_PASSWORD && !db.users.some(x => x.username === process.env.ADMIN_USERNAME)) {
    db.users.push({ id: require("crypto").randomUUID(), username: process.env.ADMIN_USERNAME, passwordHash: await bcrypt.hash(process.env.ADMIN_PASSWORD, 12), role: "admin" });
    console.log("Akun admin awal dibuat:", process.env.ADMIN_USERNAME);
  }
  await persist();
  const server = app.listen(PORT, "0.0.0.0", () => console.log(`INSAN Stock Manager aktif di http://0.0.0.0:${PORT}`));
  server.on("error", err => {
    if (err.code === "EADDRINUSE") {
      console.error(`Port ${PORT} sudah digunakan. Hentikan server INSAN yang lama (CTRL+C pada sesi Termux sebelumnya), lalu jalankan kembali scripts/start-termux.sh.`);
    } else {
      console.error("Server gagal dijalankan:", err);
    }
    process.exit(1);
  });
}
start().catch(err => { console.error(err); process.exit(1); });
