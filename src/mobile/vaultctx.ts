// What every screen of the phone view shares: the vault's folder, every note in it (for wikilinks and search) and how a
// file opens, so a pushed screen reaches them without each push passing them along.
import { createContext, useContext } from "react";
import type { useNav } from "../../shim/mobile.js";
import type { Note } from "../vault";

export type Nav = ReturnType<typeof useNav>;

export interface Vault {
  root: string;
  notes: Note[];
  /** Walk the vault again, after a note was made, renamed or deleted. */
  refresh: () => void;
  /** Push the screen for `path`: a note to write in, anything else to look at. */
  open: (nav: Nav, path: string) => void;
}

export const VaultContext = createContext<Vault>({ root: "", notes: [], refresh: () => {}, open: () => {} });
export const useVault = () => useContext(VaultContext);

/** A message toasts read well with: what the OS said, without the "Error:" in front. */
export const why = (e: unknown) => String((e as Error)?.message ?? e).replace(/^Error:\s*/, "");
