import express from "express";
import path from "path";
import fs from "fs";
import multer from "multer";
import sqlite3 from "sqlite3";
import session from "express-session";
import cookieParser from "cookie-parser";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const app = express();
const PORT = process.env.PORT || 3000;

// Ensure uploads dir exists
const UPLOAD_DIR = path.join(__dirname, "uploads");
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
app.use(cookieParser());
app.use(express.json({ limit: "2mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(
  session({
    secret: "sql-playground-secret",
    resave: false,
    saveUninitialized: true,
    cookie: { maxAge: 1000 * 60 * 60 * 2 }, // 2 hours
  })
);

// Static files
app.use(express.static(path.join(__dirname, "public")));

// Multer storage for storing data 
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, UPLOAD_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || ".db";
    const safe = path
      .basename(file.originalname, ext)
      .replace(/[^a-z0-9-_]/gi, "_");
    cb(null, `${Date.now()}_${safe}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 25 * 1024 * 1024 },
});

function openDb(dbPath) {
  return new sqlite3.Database(dbPath, sqlite3.OPEN_READWRITE, (err) => {
    if (err) console.error("Failed to open DB:", err.message);
  });
}

// Create a demo DB per session so user can try without uploading
app.post("/api/demo", async (req, res) => {
  try {
    const demoPath = path.join(UPLOAD_DIR, `demo_${req.sessionID}.db`);
    const exists = fs.existsSync(demoPath);
    const db = new sqlite3.Database(demoPath);
    if (!exists) {
      await runExec(
        db,
`
 PRAGMA journal_mode = WAL;
 CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 email TEXT UNIQUE,
 created_at TEXT DEFAULT (datetime('now'))
 );
 INSERT INTO users (name, email) VALUES
 ('Ada Lovelace', 'ada@math.example'),
 ('Alan Turing', 'alan@computing.example'),
 ('Grace Hopper', 'grace@navy.example');
 CREATE TABLE IF NOT EXISTS orders (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER,
 amount REAL,
 created_at TEXT DEFAULT (datetime('now')),
 FOREIGN KEY (user_id) REFERENCES users(id));
 INSERT INTO orders (user_id, amount) VALUES (1, 199.99), (2, 49.5), (1,
20.0);
 `
      );
    }
    db.close();
    req.session.dbPath = demoPath;
    res.json({ ok: true, dbPath: path.basename(demoPath) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Upload a SQLite DB file
app.post("/api/upload-db", upload.single("dbfile"), (req, res) => {
  if (!req.file) return res.status(400).json({ ok: false, error: "No file" });
  req.session.dbPath = req.file.path;
  res.json({
    ok: true,
    filename: req.file.originalname,
    savedAs: path.basename(req.file.path),
  });
});

// Get current DB info for this session
app.get("/api/db", (req, res) => {
  if (!req.session.dbPath) return res.json({ ok: true, attached: false });
  res.json({
    ok: true,
    attached: true,
    dbFile: path.basename(req.session.dbPath),
  });
});

// Execute a single SQL statement
app.post("/api/query", async (req, res) => {
  try {
    const { sql } = req.body;
    if (!sql || !sql.trim())
      return res.status(400).json({ ok: false, error: "Empty SQL" });
    if (!req.session.dbPath)
      return res
        .status(400)
        .json({
          ok: false,
          error: "No database attached. Upload or create a demo DB first.",
        });
    const statement = sql.trim();
    const db = openDb(req.session.dbPath);
    const head = statement.split(/\s+/)[0].toUpperCase();
    if (head === "SELECT" || head === "WITH") {
      db.all(statement, [], (err, rows) => {
        db.close();
        if (err) return res.status(400).json({ ok: false, error: err.message });
        const columns = rows.length
          ? Object.keys(rows[0])
          : inferColumnsFromSelect(statement);
        res.json({ ok: true, type: "rows", columns, rows });
      });
    } else {
      db.run(statement, function (err) {
        db.close();
        if (err) return res.status(400).json({ ok: false, error: err.message });
        res.json({
          ok: true,
          type: "result",
          changes: this.changes ?? 0,
          lastID: this.lastID ?? null,
        });
      });
    }
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  }
});

// Download the current DB file
app.get("/api/download", (req, res) => {
  if (!req.session.dbPath) return res.status(400).send("No database attached");
  res.download(req.session.dbPath, path.basename(req.session.dbPath));
});

// Helpers section
function runExec(db, sql) {
  return new Promise((resolve, reject) =>
    db.exec(sql, (err) => (err ? reject(err) : resolve()))
  );
}
function inferColumnsFromSelect(sql) {
  try {
    const m = sql.match(/^\s*select\s+(.+?)\s+from\s/i);
    if (!m) return [];
    return m[1]
      .split(",")
      .map((s) =>
        s
          .trim()
          .replace(/\s+as\s+.*/i, "")
          .replace(/[^a-zA-Z0-9_]/g, "")
      )
      .filter(Boolean);
  } catch {
    return [];
  }
}
app.listen(PORT, () => {
  console.log(`SQL Playground listening on http://localhost:${PORT}`);
});
