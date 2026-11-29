#!/usr/bin/env node
/**
 * Apply supabase/migrations/*.sql to the project in NEXT_PUBLIC_SUPABASE_URL, in
 * filename order, through the Supabase Management API. The migrations only create
 * what is missing, so running this again is safe.
 *
 * Needs SUPABASE_ACCESS_TOKEN (a personal access token from
 * https://supabase.com/dashboard/account/tokens) in .env.local or the environment.
 *
 *   node scripts/supabase-migrate.mjs
 */
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

async function loadEnv(file) {
  try {
    for (const line of (await readFile(file, "utf8")).split("\n")) {
      const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
      if (match && !process.env[match[1]]) process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    }
  } catch {
    // No file: rely on the environment.
  }
}

await loadEnv(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = url?.match(/^https:\/\/([a-z0-9]+)\.supabase\.co/)?.[1];
if (!ref) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL (https://<ref>.supabase.co).");
if (!token) throw new Error("Set SUPABASE_ACCESS_TOKEN (https://supabase.com/dashboard/account/tokens).");

async function query(sql) {
  const response = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ query: sql }),
  });
  const body = await response.text();
  if (!response.ok) throw new Error(`Supabase ${response.status}: ${body}`);
  return body ? JSON.parse(body) : null;
}

const dir = path.join("supabase", "migrations");
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
for (const file of files) {
  process.stdout.write(`Applying ${file}… `);
  await query(await readFile(path.join(dir, file), "utf8"));
  console.log("done");
}

const tables = await query(
  "select table_name from information_schema.tables where table_schema = 'public' and table_name in ('profiles','company_profiles','interview_kits','kit_attempts') order by 1",
);
console.log("Tables now in place:", tables.map((t) => t.table_name).join(", "));
