import { Router, type Request, type Response } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { pool } from "../db/pool.js";
import { requireAuth, signToken, type AuthUser } from "../middleware/auth.js";

const router = Router();

const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(100),
  email: z.email("Valid email is required"),
  password: z.string().min(6, "Password must be at least 6 characters").max(72),
});

const loginSchema = z.object({
  email: z.email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
});

// POST /api/auth/signup
router.post("/signup", async (req: Request, res: Response) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: z.flattenError(parsed.error).fieldErrors,
    });
    return;
  }

  const name = parsed.data.name;
  const email = parsed.data.email.toLowerCase();
  const passwordHash = await bcrypt.hash(parsed.data.password, 10);

  try {
    const result = await pool.query<AuthUser>(
      `INSERT INTO users (name, email, password_hash, role)
       VALUES ($1, $2, $3, 'fan')
       RETURNING id, name, email, role`,
      [name, email, passwordHash]
    );

    const user = result.rows[0];
    const token = signToken(user);

    res.status(201).json({ token, user });
  } catch (err) {
    // PostgreSQL error code 23505 = UNIQUE constraint violation (email already exists)
    if ((err as { code?: string }).code === "23505") {
      res.status(409).json({ error: "Email is already registered" });
      return;
    }
    throw err;
  }
});

// POST /api/auth/login
router.post("/login", async (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: "Validation failed",
      details: z.flattenError(parsed.error).fieldErrors,
    });
    return;
  }

  const email = parsed.data.email.toLowerCase();

  const result = await pool.query<AuthUser & { password_hash: string }>(
    `SELECT id, name, email, role, password_hash
     FROM users
     WHERE email = $1`,
    [email]
  );

  const row = result.rows[0];
  if (!row) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  const matches = await bcrypt.compare(parsed.data.password, row.password_hash);
  if (!matches) {
    res.status(401).json({ error: "Invalid email or password" });
    return;
  }

  // Never include password_hash in the response or JWT
  const user: AuthUser = {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
  };
  const token = signToken(user);

  res.json({ token, user });
});

// GET /api/auth/me (handy for testing requireAuth and restoring sessions on frontend)
router.get("/me", requireAuth, (req: Request, res: Response) => {
  res.json({ user: req.user });
});

export default router;