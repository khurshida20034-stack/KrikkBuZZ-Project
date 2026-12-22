import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { pool } from "./pool.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function initDb() {
  const schemaPath = path.join(__dirname, "schema.sql");
  const sql = fs.readFileSync(schemaPath, "utf8");

  await pool.query(sql);

  await pool.query(
    `INSERT INTO matches (id, title, team_a, team_b, status, current_innings)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO NOTHING`,
    ["demo", "India vs Australia - T20 Live Demo", "IND", "AUS", "live", 1]
  );

  // Seed one default admin account for server-side role testing
  const adminEmail = (process.env.ADMIN_EMAIL ?? "admin@krikbuzz.live").toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD ?? "admin123456";
  const adminHash = await bcrypt.hash(adminPassword, 10);

  await pool.query(
    `INSERT INTO users (name, email, password_hash, role)
     VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (email) DO NOTHING`,
    ["Match Admin", adminEmail, adminHash]
  );

  console.log(`Database ready. Seeded 'demo' match and admin (${adminEmail}).`);
  await pool.end();
}

initDb().catch((err) => {
  console.error("Failed to initialize database:", err);
  process.exit(1);
});