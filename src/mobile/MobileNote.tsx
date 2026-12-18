// One note on the phone, pushed over its folder: its name (renaming it renames the file), its text in Deck's live
// markdown editor with the vault's wikilinks (tapping one opens that note over this one, `[[` offers the notes), saved a
// moment after typing stops and when the screen closes. The notes linking here are a sheet away; Delete asks first
// and sends the file to the Recycle Bin.
import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { FileText, Link2, Trash2 } from "lucide-react";
import { fsRead, fsRename, fsTrash, fsWrite } from "../../shim/bridge.js";
import { Button, Group, MarkdownBar, Row, Sheet, toast, useNav } from "../../shim/mobile.js";
import { MarkdownLive } from "../../shim/ui.js";
import { nameError, noteTitle, resolveLink, wikiOptions, type Note } from "../vault";
import { backlinksTo, relTo } from "../vaultfs";
import { useVault, why } from "./vaultctx";

const SAVE_AFTER = 600;
/** How often the open note is read again for a change made elsewhere (the PC): the frame gets no file events. */
const CHECK_EVERY = 2500;

const nameOf = (p: string) => noteTitle(p.slice(p.replace(/\\/g, "/").lastIndexOf("/") + 1));

export function MobileNote({ path: first }: { path: string }) {
  const nav = useNav();
  const vault = useVault();
  const [path, setPath] = useState(first);
  const [title, setTitle] = useState(() => nameOf(first));
  const [text, setText] = useState<string | null>(null);
  const [sheet, setSheet] = useState<"delete" | "links" | null>(null);
  const [links, setLinks] = useState<{ note: Note; line: string }[] | null>(null);
  const [view, setView] = useState<Parameters<typeof MarkdownBar>[0]["view"]>(null);
  // What is on disk at which path, and a save waiting: the latest, for the timer, the poll and the close.
  const saved = useRef(""), pending = useRef<ReturnType<typeof setTimeout>>(undefined), now = useRef({ path, text });
  now.current = { path, text };
  const flush = () => {
    clearTimeout(pending.current);
    const { path: p, text: t } = now.current;
    if (t === null || t === saved.current) return;
    saved.current = t;
    fsWrite(p, t).catch((e) => toast(`Could not save ${nameOf(p)}: ${why(e)}`, "error"));
  };
  useEffect(() => {
    fsRead(first).then((t) => { saved.current = t; setText(t); }, (e) => { toast(`Could not read ${nameOf(first)}: ${why(e)}`, "error"); setText(""); });
    return flush;  // eslint-disable-line react-hooks/exhaustive-deps
  }, []);  // eslint-disable-line react-hooks/exhaustive-deps
  // A change made elsewhere: taken when nothing typed here waits to be saved (that edit is saved over it instead).
  useEffect(() => {
    const t = setInterval(() => {
      if (document.hidden || now.current.text === null || now.current.text !== saved.current) return;
      const p = now.current.path;
      fsRead(p).then((body) => {
        if (p !== now.current.path || body === saved.current || now.current.text !== saved.current) return;
        saved.current = body;
        setText(body);
      }, () => { /* a poll: the next one tries again */ });
    }, CHECK_EVERY);
    return () => clearInterval(t);
  }, []);
  const edit = (t: string) => { setText(t); clearTimeout(pending.current); pending.current = setTimeout(flush, SAVE_AFTER); };

  const rel = relTo(vault.root, path);
  const follow = useCallback((target: string) => {
    const hit = resolveLink(target, vault.notes, rel);
    if (hit) vault.open(nav, hit.path); else toast(`No note called "${target}"`, "error");
  }, [vault, nav, rel]);
  const exists = useCallback((target: string) => !!resolveLink(target, vault.notes, rel), [vault.notes, rel]);
  const options = useCallback((q: string) => wikiOptions(vault.notes, q), [vault.notes]);

  const rename = async () => {
    const to = title.trim();
    if (!to || to === nameOf(path)) { setTitle(nameOf(path)); return; }
    const bad = nameError(to);
    if (bad) { toast(bad, "error"); setTitle(nameOf(path)); return; }
    flush();
    try { const moved = await fsRename(path, `${to}.md`); setPath(moved); nav.title(to); vault.refresh(); }
    catch (e) { toast(`Could not rename it: ${why(e)}`, "error"); setTitle(nameOf(path)); }
  };
  const remove = async () => {
    clearTimeout(pending.current);
    saved.current = now.current.text ?? "";  // nothing left to save
    try { await fsTrash(path); setSheet(null); vault.refresh(); nav.back(); toast(`${nameOf(path)} went to the Recycle Bin`); }
    catch (e) { toast(`Could not delete it: ${why(e)}`, "error"); }
  };
  const showLinks = () => { setLinks(null); setSheet("links"); void backlinksTo(vault.root, path, vault.notes).then(setLinks); };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-subtle py-1.5 pl-4 pr-2">
        <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => void rename()} enterKeyHint="done"
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} aria-label="Name"
          className="min-w-0 flex-1 bg-transparent py-2 text-[18px] font-semibold text-text-primary outline-none" />
        <button onClick={showLinks} aria-label="Notes linking here" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-text-muted active:bg-white/10"><Link2 size={18} /></button>
        <button onClick={() => setSheet("delete")} aria-label="Delete this note" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-text-muted active:bg-white/10"><Trash2 size={18} /></button>
      </div>
      {text === null ? <p className="px-4 py-4 text-[14px] text-text-muted">Opening…</p> : (
        <div className="min-h-0 flex-1 px-1">
          <MarkdownLive value={text} path={path} onChange={edit} onView={setView} flush fontSize={16}
            onWikiLink={follow} resolveWikiLink={exists} wikiLinkOptions={options} />
        </div>
      )}
      <MarkdownBar view={view} />
      <AnimatePresence>
        {sheet === "delete" && (
          <Sheet title={`Delete ${nameOf(path)}?`} onClose={() => setSheet(null)}>
            <p className="px-5 pb-3 text-[14px] text-text-muted">It goes to the PC's Recycle Bin.</p>
            <div className="flex gap-2 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-1">
              <Button onClick={() => setSheet(null)} className="flex-1">Keep it</Button>
              <Button kind="danger" onClick={() => void remove()} className="flex-1">Delete</Button>
            </div>
          </Sheet>
        )}
        {sheet === "links" && (
          <Sheet title="Notes linking here" onClose={() => setSheet(null)}>
            <div className="max-h-[60vh] overflow-y-auto pb-[max(16px,env(safe-area-inset-bottom))]">
              {links === null ? <p className="px-5 py-3 text-[14px] text-text-muted">Looking…</p>
                : !links.length ? <p className="px-5 py-3 text-[14px] text-text-muted">No note links here.</p>
                : <Group>{links.map((l) => (
                  <Row key={l.note.rel} icon={<FileText size={19} />} label={noteTitle(l.note.rel)} note={l.line}
                    onClick={() => { setSheet(null); vault.open(nav, l.note.path); }} />
                ))}</Group>}
            </div>
          </Sheet>
        )}
      </AnimatePresence>
    </div>
  );
}
