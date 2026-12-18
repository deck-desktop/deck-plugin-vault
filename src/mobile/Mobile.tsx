// The Vault's tab on Deck's phone app (the `Mobile` export), drawn with Deck's phone kit: the vault's folders as
// screens that stack, a search over every note's name, and a note opening over them to write in (MobileNote.tsx) or a
// picture or text file to look at (MobileFile.tsx). It runs on the phone in a sandboxed frame; every read and write
// goes to the PC, so it is the same vault the PC tab edits. The folder is the PC's (Settings > Plugins > Vault).
import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Folder, Image as ImageIcon, FileQuestion, Plus, Search } from "lucide-react";
import { fsCreateFile } from "../../shim/bridge.js";
import { Button, Group, Row, Stack, toast, useNav } from "../../shim/mobile.js";
import { isNote, noteTitle, viewerFor } from "../vault";
import { getVaultRoot, listDir, relTo, walkNotes } from "../vaultfs";
import { MobileNote } from "./MobileNote";
import { MobileFile } from "./MobileFile";
import { VaultContext, useVault, why, type Nav, type Vault } from "./vaultctx";

/** How often a folder on screen is listed again, for files made elsewhere (the frame gets no file events). */
const CHECK_EVERY = 5000;

type Entry = Awaited<ReturnType<typeof listDir>>[number];

const icon = (e: Entry) => {
  if (e.dir) return <Folder size={19} />;
  const kind = viewerFor(e.name);
  return kind === "markdown" ? <FileText size={19} /> : kind === "image" ? <ImageIcon size={19} /> : kind === "text" ? <FileText size={19} /> : <FileQuestion size={19} />;
};

/** The next free "Untitled" note name among `names`. */
const untitled = (names: string[]) => {
  const taken = new Set(names.map((n) => n.toLowerCase()));
  for (let i = 1; ; i++) { const n = i === 1 ? "Untitled.md" : `Untitled ${i}.md`; if (!taken.has(n.toLowerCase())) return n; }
};

/** One folder: its folders, then its files, and New note at the thumb. The vault's own folder also has the search. */
function FolderScreen({ dir, level }: { dir: string; level: number }) {
  const nav = useNav();
  const vault = useVault();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [query, setQuery] = useState("");
  const load = useCallback(async () => {
    const next = await listDir(dir);
    setEntries((old) => (old && JSON.stringify(old) === JSON.stringify(next) ? old : next));
  }, [dir]);
  useEffect(() => { void load(); }, [load]);
  // Only while this folder is the screen on top and the app is in front.
  useEffect(() => {
    if (nav.depth !== level) return;
    const t = setInterval(() => { if (!document.hidden) void load(); }, CHECK_EVERY);
    return () => clearInterval(t);
  }, [load, nav.depth, level]);

  const q = query.trim().toLowerCase();
  const found = useMemo(() => (q ? vault.notes.filter((n) => n.rel.toLowerCase().includes(q)).slice(0, 100) : null), [q, vault.notes]);

  const create = async () => {
    try {
      const path = await fsCreateFile(dir, untitled(entries?.map((e) => e.name) ?? []));
      void load();
      vault.refresh();
      vault.open(nav, path);
    } catch (e) { toast(`Could not make a note: ${why(e)}`, "error"); }
  };

  const top = level === 1;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {top && (
        <label className="mx-4 mb-1 mt-3 flex shrink-0 items-center gap-2 rounded-[14px] border border-subtle bg-white/[0.04] px-3">
          <Search size={17} className="shrink-0 text-text-muted" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes" enterKeyHint="search"
            className="min-w-0 flex-1 bg-transparent py-2.5 text-[16px] text-text-primary outline-none placeholder:text-text-muted" />
        </label>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        {found ? (
          !found.length ? <p className="px-5 py-5 text-[14px] text-text-muted">No note's name has “{query.trim()}”.</p>
            : <Group>{found.map((n) => {
              const at = n.rel.slice(0, n.rel.lastIndexOf("/"));
              return <Row key={n.rel} icon={isNote(n.rel) ? <FileText size={19} /> : <FileQuestion size={19} />} label={noteTitle(n.rel)} note={at || undefined} onClick={() => vault.open(nav, n.path)} />;
            })}</Group>
        ) : entries === null ? <p className="px-5 py-5 text-[14px] text-text-muted">Reading the folder…</p>
          : !entries.length ? <p className="px-5 py-5 text-[14px] text-text-muted">This folder is empty.</p>
          : <Group>{entries.map((e) => (
            <Row key={e.path} icon={icon(e)} label={e.dir ? e.name : noteTitle(e.name)} chevron={e.dir}
              onClick={() => (e.dir ? nav.push(<FolderScreen dir={e.path} level={nav.depth + 1} />, e.name) : vault.open(nav, e.path))} />
          ))}</Group>}
      </div>
      {!found && (
        <div className="shrink-0 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-2">
          <Button kind="primary" icon={<Plus size={18} />} onClick={() => void create()} className="w-full">New note</Button>
        </div>
      )}
    </div>
  );
}

export function Mobile() {
  const [root, setRoot] = useState<string | null>(null);
  const [notes, setNotes] = useState<Vault["notes"]>([]);
  useEffect(() => { getVaultRoot().then(setRoot, (e) => { toast(`Could not read the vault folder: ${why(e)}`, "error"); setRoot(""); }); }, []);
  const refresh = useCallback(() => {
    if (root) walkNotes(root).then((n) => setNotes((old) => (JSON.stringify(old) === JSON.stringify(n) ? old : n)), (e) => console.warn("[vault] note walk failed", e));
  }, [root]);
  useEffect(refresh, [refresh]);
  const open = useCallback((nav: Nav, path: string) => {
    const title = noteTitle(relTo(root ?? "", path));
    nav.push(isNote(path) ? <MobileNote path={path} /> : <MobileFile path={path} />, title.slice(title.lastIndexOf("/") + 1));
  }, [root]);
  const vault = useMemo<Vault>(() => ({ root: root ?? "", notes, refresh, open }), [root, notes, refresh, open]);

  if (root === null) return <p className="px-4 py-4 text-[14px] text-text-muted">Finding the vault…</p>;
  if (!root) return <p className="px-5 py-5 text-[14px] leading-relaxed text-text-muted">No vault folder is set. Choose one on the PC, in Deck's Settings › Plugins › Vault.</p>;
  return (
    <VaultContext.Provider value={vault}>
      <div className="flex h-full min-h-0 flex-col bg-app text-text-primary"><Stack root={<FolderScreen dir={root} level={1} />} /></div>
    </VaultContext.Provider>
  );
}
