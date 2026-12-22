import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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

  console.log("Database schema created and 'demo' match seeded.");
  await pool.end();
}

initDb().catch((err) => {
  console.error("Failed to initialize database:", err);
  process.exit(1);
});