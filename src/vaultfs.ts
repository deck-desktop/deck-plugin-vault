// The vault on disk: its folder (the vault-root config), listing a directory the way the tree shows it, and every
// note in it. Shared by the PC tab (plugin.tsx) and the phone's view (mobile/), so both read the vault the same way.
import { configRead, configWrite, pickFolder, fsList, fsSearch, type FsEntry } from "../shim/bridge.js";
import { keepEntry, sortEntries, backlinkQuery, linksTo, type Note } from "./vault";

export const norm = (p: string) => p.replace(/\\/g, "/");
/** The folder holding a path. */
export const dirOf = (p: string) => norm(p).slice(0, norm(p).lastIndexOf("/"));

/** A path relative to the vault root, which is what a wikilink names. */
export function relTo(root: string, path: string): string {
  const r = norm(root).replace(/\/$/, "");
  const p = norm(path);
  return p.toLowerCase().startsWith(r.toLowerCase() + "/") ? p.slice(r.length + 1) : p;
}

/** List one directory, filtered and sorted the way the tree wants it. */
export async function listDir(dir: string): Promise<FsEntry[]> {
  const raw = await fsList(dir).catch((e) => { console.warn("[vault] folder list failed", e); return [] as FsEntry[]; });
  const kept = raw.filter((e) => keepEntry(e.name, e.dir));
  // sortEntries is written against `isDir` so it can be checked without Deck's FsEntry type.
  return sortEntries(kept.map((e) => ({ ...e, isDir: e.dir })));
}

/**
 * Every note in the vault, walked once.
 *
 * Needed in full because a wikilink is resolved by NAME, not by path — `[[Architecture]]` can
 * only be answered by knowing every note called that. Walked breadth-first with the directories
 * of each level listed concurrently: a vault is wide and shallow, so the depth is small and the
 * fan-out is what costs, and doing a level at a time turns hundreds of serial IPC calls into a
 * handful of rounds.
 *
 * ponytail: no caching between opens and no file watching. A vault of a few thousand notes walks
 * in well under a second, and the alternative is an index that goes stale the moment anything
 * else writes to the vault. Revisit if a vault ever gets big enough to feel it.
 */
export async function walkNotes(root: string): Promise<Note[]> {
  const out: Note[] = [];
  let level = [root];
  // A hard depth cap rather than a visited-set: a symlink loop inside a vault would otherwise
  // walk until it ran out of memory, and no real vault is twenty levels deep.
  for (let depth = 0; depth < 20 && level.length; depth++) {
    const listings = await Promise.all(level.map((d) => listDir(d)));
    const next: string[] = [];
    for (const entries of listings) {
      for (const e of entries) {
        if (e.dir) next.push(e.path);
        else out.push({ path: e.path, rel: relTo(root, e.path) });
      }
    }
    level = next;
  }
  return out;
}

/** The vault folder, "" when none is set. Its own config: a JSON string, `"C:\\Users\\me\\obsidian"`. */
export async function getVaultRoot(): Promise<string> {
  const t = await configRead("vault-root");
  try { return t.trim() ? String(JSON.parse(t)) : ""; } catch { return t.trim().replace(/^"|"$/g, ""); }
}
export const setVaultRoot = (dir: string) => configWrite("vault-root", dir.trim() ? JSON.stringify(dir.trim()) : "");

/** Pick the vault folder. The tab reloads on the change (config-changed). */
export async function chooseVault(): Promise<string> {
  const dir = await pickFolder().catch((e) => { console.warn("[vault] folder picker failed", e); return ""; });
  if (dir) await setVaultRoot(dir).catch((e) => console.warn("[vault] vault root save failed", e));
  return dir;
}

/**
 * Every note linking to `path`, resolved rather than merely matching.
 *
 * One function for both the count in the status bar and the list it opens: the count IS the
 * length of the list, and computing it two ways is how the two drift apart.
 */
export async function backlinksTo(root: string, path: string, notes: Note[]): Promise<{ note: Note; line: string }[]> {
  const rel = relTo(root, path);
  const target: Note = { path, rel };
  const hits = await fsSearch(root, backlinkQuery(rel), {
    caseSensitive: false, isRegex: false, wholeWord: false, includes: "*.md", excludes: "",
  }).catch((e) => { console.warn("[vault] backlink search failed", e); return []; });

  // fsSearch's query is a prefix, so every hit is re-checked by actually resolving its links —
  // otherwise [[Meeting Notes]] would come back as a backlink of [[Meeting]].
  const out: { note: Note; line: string }[] = [];
  const seen = new Set<string>();
  for (const h of hits as { path: string; line: number; text: string }[]) {
    const r = relTo(root, h.path);
    if (r === rel || seen.has(r)) continue; // a note linking to itself is not a backlink
    if (!linksTo(h.text, target, notes, r)) continue;
    seen.add(r);
    out.push({ note: { path: h.path, rel: r }, line: h.text.trim() });
  }
  return out;
}
