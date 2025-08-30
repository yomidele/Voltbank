// Use the following to include this JavaScript file 
// <script src="script1.js"></script>
var i = 10;
import sqlite3 from "sqlite3";
import { readFileSync } from "fs";
import { resolve } from "path";
import { fileURLToPath } from "url";

sqlite3.verbose();

const __filename = fileURLToPath(import.meta.url);
const __dirname = __filename.substring(0, __filename.lastIndexOf("/"));

const DB_FILE = process.env.DB_FILE || "./bank.db";
const db = new sqlite3.Database(DB_FILE);

// Run schema on start
const schemaPath = resolve(__dirname, "schema.sql");
const schema = readFileSync(schemaPath, "utf-8");
db.exec(schema);

export function getDB() {
  return db;
}

// Helpers returning promises
export const run = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) return reject(err);
      resolve({ lastID: this.lastID, changes: this.changes });
    });
  });

export const get = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
  });

export const all = (sql, params = []) =>
  new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
  });