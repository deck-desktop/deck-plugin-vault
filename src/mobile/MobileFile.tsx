// A file in the vault that is not a note, pushed over its folder, read-only as on the PC: a picture shown whole, a
// text file as it is. Anything else (video, audio, PDF, archives) has no viewer on the phone and says so.
import { useEffect, useState } from "react";
import { fsRead, fsReadBytes } from "../../shim/bridge.js";
import { extOf, viewerFor } from "../vault";
import { why } from "./vaultctx";

const MIME: Record<string, string> = { svg: "image/svg+xml", jpg: "image/jpeg", ico: "image/x-icon" };

export function MobileFile({ path }: { path: string }) {
  const kind = viewerFor(path);
  const [shown, setShown] = useState<{ url?: string; text?: string; err?: string } | null>(null);
  useEffect(() => {
    let live = true, url = "";
    if (kind === "image") {
      fsReadBytes(path).then((b) => {
        const ext = extOf(path);
        url = URL.createObjectURL(new Blob([b as BlobPart], { type: MIME[ext] ?? `image/${ext}` }));
        if (live) setShown({ url }); else URL.revokeObjectURL(url);
      }, (e) => { if (live) setShown({ err: why(e) }); });
    } else if (kind === "text") {
      fsRead(path).then((text) => { if (live) setShown({ text }); }, (e) => { if (live) setShown({ err: why(e) }); });
    }
    return () => { live = false; if (url) URL.revokeObjectURL(url); };
  }, [path, kind]);

  const note = (t: string) => <p className="px-5 py-5 text-[14px] leading-relaxed text-text-muted">{t}</p>;
  if (kind !== "image" && kind !== "text") return note("This kind of file opens on the PC only.");
  if (!shown) return note("Opening…");
  if (shown.err) return note(`Could not open it: ${shown.err}`);
  if (shown.url) return <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-3"><img src={shown.url} alt="" className="max-h-full max-w-full object-contain" /></div>;
  return <pre className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words px-4 py-3 font-mono text-[13px] text-text-secondary">{shown.text}</pre>;
}
