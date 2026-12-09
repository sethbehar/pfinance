import { headerCells } from "./common";

export type FileKind = "transactions" | "positions" | "unknown";

export function detectFileKind(text: string): FileKind {
  const h = new Set(headerCells(text));
  if (h.has("Trade Date") && h.has("Account Number") && h.has("Type") && h.has("Amount USD")) return "transactions";
  if (h.has("Asset Class") && h.has("Quantity") && h.has("Cost") && h.has("As of")) return "positions";
  return "unknown";
}
