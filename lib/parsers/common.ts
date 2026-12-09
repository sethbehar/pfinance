import Papa from "papaparse";

export function stripBOM(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

export function clean(v: string | undefined | null): string | null {
  if (v === undefined || v === null) return null;
  const s = v.trim();
  return s === "" ? null : s;
}

/** Parse CSV text with a header row into records; every value is a raw string. */
export function parseCsv(text: string): { fields: string[]; rows: Record<string, string>[] } {
  const res = Papa.parse<Record<string, string>>(text, {
    header: true,
    delimiter: ",",
    skipEmptyLines: "greedy",
    transformHeader: (h) => h.trim(),
  });
  // Strict: a short/long row usually means a truncated or malformed export.
  if (res.errors.length) {
    const e = res.errors[0];
    throw new Error(`CSV parse error at row ${e.row ?? "?"}: ${e.message}`);
  }
  return { fields: res.meta.fields ?? [], rows: res.data };
}

/** Return just the header cells (first line) of a CSV text. */
export function headerCells(text: string): string[] {
  const firstLine = stripBOM(text).split(/\r?\n/, 1)[0] ?? "";
  const r = Papa.parse<string[]>(firstLine, { header: false });
  return (r.data[0] ?? []).map((c) => c.trim());
}
