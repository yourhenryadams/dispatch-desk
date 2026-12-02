import { parseSnapshot } from "../domain/snapshot.ts";
import type { DeskSnapshot } from "../domain/types.ts";

const KEY = "ctd-desk-v1";

export function loadSnapshot(): DeskSnapshot | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    return parseSnapshot(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

export function saveSnapshot(snapshot: DeskSnapshot): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(snapshot));
  } catch {
    // Private browsing can refuse storage. The visit still works in memory.
  }
}
