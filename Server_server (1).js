// Use the following to include this JavaScript file 
// <script src="script1.js"></script>
var i = 10;
import "dotenv/config";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { getDB, run, get, all } from "./db.js";

const app = express();
const PORT = process.env.PORT || 8080;
const JWT_SECRET = process.env.JWT_SECRET || "dev-insecure";
const db = getDB();

app.use(helmet());
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

// ---------- Utilities ----------
const toCents = (n) => Math.round(Number(n) * 100);
const fromCents = (c) => (c / 100);
const sanitizeEmail = (e) => String(e || "").trim().toLowerCase();

function luhnCheckDigit(numberWithoutCheck) {
  const arr = numberWithoutCheck.split("").map(Number).reverse();
  const sum = arr.reduce((acc, d, i) => {
    let v = d;
    if (i % 2 === 0) { // double every other starting at index 0 (from right)
      v = d * 2;
      if (v > 9) v -= 9;
    }
    return acc + v;
  }, 0);
  return (10 - (sum % 10)) % 10;
}

async function generateUniqueAccountNumber() {
  // Format: 10 digits, starts with 9, Luhn check on last digit
  // Body: '9' + 8 random digits = 9 digits; compute check to make 10th.
  for (let tries = 0; tries < 20; tries++) {
    let body = "9";
    for (let i = 0; i < 8; i++) body += Math.floor(Math.random() * 10);
    const check = luhnCheckDigit(body);
    const candidate = body + String(check);
    const exists = await get("SELECT id FROM users WHERE account_number = ?", [candidate]);
    if (!exists) return candidate;
  }
  throw new Error("Failed to generate unique account number after multiple tries.");
}

function signToken(user) {
  return jwt.sign(
    { sub: user.id, email: user.email, acct: user.account_number },
    JWT_SECRET,
    { expiresIn: "7d" }
  );
}

async function auth(req, res, next) {
  const h = req.headers.authorization || "";
  const token = h.startsWith("Bearer ") ? h.slice(7) : null;
  if (!token) return res.status(401).json({ error: "Missing token" });
  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = await get("SELECT id, name, email, account_number, balance_cents, created_at FROM users WHERE id = ?", [payload.sub]);
    if (!user) return res.status(401).json({ error: "Invalid token" });
    req.user = user;
    next();
  } catch (e) {
    return res.status(401).json({ error: "Invalid/expired token" });
  }
}

// ---------- Routes ----------

// Health
app.get("/api/health", (req, res) => res.json({ ok: true }));

// Register
app.post("/api/auth/register", async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const email = sanitizeEmail(req.body.email);
    const password = String(req.body.password || "");

    if (!name || !email || !password) return res.status(400).json({ error: "Name, email, password required" });
    if (password.length < 8) return res.status(400).json({ error: "Password must be at least 8 characters" });

    const exists = await get("SELECT id FROM users WHERE email = ?", [email]);
    if (exists) return res.status(409).json({ error: "Email already registered" });

    const accountNumber = await generateUniqueAccountNumber();
    const hash = await bcrypt.hash(password, 12);

    const { lastID } = await run(
      "INSERT INTO users (name, email, password_hash, account_number, balance_cents) VALUES (?, ?, ?, ?, 0)",
      [name, email, hash, accountNumber]
    );

    const user = await get("SELECT id, name, email, account_number, balance_cents, created_at FROM users WHERE id = ?", [lastID]);
    const token = signToken(user);
    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        accountNumber: user.account_number,
        balance: fromCents(user.balance_cents),
        createdAt: user.created_at
      }
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Registration failed" });
  }
});

// Login
app.post("/api/auth/login", async (req, res) => {
  try {
    const email = sanitizeEmail(req.body.email);
    const password = String(req.body.password || "");
    const user = await get("SELECT * FROM users WHERE email = ?", [email]);
    if (!user) return res.status(401).json({ error: "Invalid credentials" });
    const ok = await bcrypt.compare(password, user.password_hash);
    if (!ok) return res.status(401).json({ error: "Invalid credentials" });

    const token = signToken(user);
    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        accountNumber: user.account_number,
        balance: fromCents(user.balance_cents),
        createdAt: user.created_at
      }
    });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Login failed" });
  }
});

// Get my profile
app.get("/api/me", auth, (req, res) => {
  const u = req.user;
  res.json({
    id: u.id,
    name: u.name,
    email: u.email,
    accountNumber: u.account_number,
    balance: fromCents(u.balance_cents),
    createdAt: u.created_at
  });
});

// Deposit
app.post("/api/deposit", auth, async (req, res) => {
  try {
    const amount = Number(req.body.amount);
    if (!amount || amount <= 0) return res.status(400).json({ error: "Amount must be positive" });

    const amountCents = toCents(amount);
    const user = await get("SELECT id, balance_cents FROM users WHERE id = ?", [req.user.id]);

    const newBalance = user.balance_cents + amountCents;

    await run("UPDATE users SET balance_cents = ? WHERE id = ?", [newBalance, user.id]);
    await run(
      "INSERT INTO transactions (user_id, type, amount_cents, balance_after_cents, meta) VALUES (?, 'DEPOSIT', ?, ?, ?)",
      [user.id, amountCents, newBalance, JSON.stringify({ source: "manual" })]
    );

    res.json({ balance: fromCents(newBalance) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "Deposit failed" });
  }
});

// Transactions list
app.get("/api/transactions", auth, async (req, res) => {
  const tx = await all(
    "SELECT id, type, amount_cents, balance_after_cents, meta, created_at FROM transactions WHERE user_id = ? ORDER BY id DESC LIMIT 100",
    [req.user.id]
  );
  res.json(tx.map(t => ({
    id: t.id,
    type: t.type,
    amount: fromCents(t.amount_cents),
    balanceAfter: fromCents(t.balance_after_cents),
    meta: t.meta ? JSON.parse(t.meta) : null,
    createdAt: t.created_at
  })));
});

// Serve frontend (optional convenience)
app.use("/", express.static("../web"));

app.listen(PORT, () => {
  console.log(`Server listening on http://localhost:${PORT}`);
});