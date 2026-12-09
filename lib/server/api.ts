import { NextResponse } from "next/server";
import { MissingDatabaseUrlError, redact } from "../db/client";
import { ImportBlockedError } from "../services/imports";

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export class BadRequest extends Error {}

export async function readJson<T>(req: Request): Promise<T> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_UPLOAD_BYTES * 1.5) throw new BadRequest("Request too large");
  try {
    return (await req.json()) as T;
  } catch {
    throw new BadRequest("Invalid JSON body");
  }
}

export function handle(fn: () => Promise<unknown>) {
  return fn()
    .then((data) => NextResponse.json(data ?? { ok: true }))
    .catch((e: unknown) => {
      if (e instanceof BadRequest || e instanceof ImportBlockedError) return NextResponse.json({ error: e.message }, { status: 400 });
      if (e instanceof MissingDatabaseUrlError) return NextResponse.json({ error: e.message }, { status: 503 });
      const msg = redact(String((e as Error)?.message ?? e));
      console.error("[api]", msg);
      return NextResponse.json({ error: msg }, { status: 500 });
    });
}

export function str(v: unknown, name: string, max = 200): string {
  if (typeof v !== "string" || !v.trim() || v.length > max) throw new BadRequest(`Invalid ${name}`);
  return v.trim();
}
export function optStr(v: unknown, name: string, max = 200): string | null {
  if (v === undefined || v === null || v === "") return null;
  return str(v, name, max);
}
export function isoDate(v: unknown, name: string): string {
  const s = str(v, name, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(Date.parse(s))) throw new BadRequest(`Invalid ${name}`);
  return s;
}
export function decimalStr(v: unknown, name: string): string {
  const s = typeof v === "number" ? String(v) : str(v, name, 40);
  if (!/^-?\d+(\.\d+)?$/.test(s)) throw new BadRequest(`Invalid ${name}`);
  return s;
}
export function intId(v: unknown, name = "id"): number {
  const n = typeof v === "string" ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n <= 0) throw new BadRequest(`Invalid ${name}`);
  return n;
}
