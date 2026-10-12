import "dotenv/config";
import { Pool } from "pg";

export const pool = new Pool({
  host: process.env.DATABASE_HOST,
  port: Number(process.env.DATABASE_PORT),
  database: process.env.DATABASE_NAME,
  user: process.env.DATABASE_USER,
  password: process.env.DATABASE_PASSWORD,
});

export async function probarConexion(): Promise<void> {
  const r = await pool.query(
    "SELECT current_database() AS base, NOW() AS ahora, (SELECT COUNT(*) FROM valia.estados_planilla) AS estados"
  );
  console.log("PostgreSQL OK:", r.rows[0]);
}