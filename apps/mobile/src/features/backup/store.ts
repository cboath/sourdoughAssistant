/**
 * `useImportSession`: the in-memory handoff of a picked file from the picker to `app/import.tsx`
 * (DS-04 section 0.4, SEC-01 M2). The modal takes no route params, so a deep link can never point
 * it at a file. Never persisted; cleared when the modal closes.
 */
import { create } from 'zustand';

export type ImportIntent = 'restore' | 'recipe' | 'undoRestore';

export interface ImportSession {
  intent: ImportIntent;
  /** A cache copy made by the document picker, or the safety copy for `undoRestore`. */
  uri: string;
  /** True for a cache copy the modal must delete on close. The safety copy is never deleted by it. */
  ownsFile: boolean;
  /** Undo from the success snackbar: skip the preview and the confirm (DS-04 section 11.6). */
  autoConfirm: boolean;
  startedAt: number;
}

interface ImportSessionState {
  session: ImportSession | null;
  begin(session: Omit<ImportSession, 'startedAt'>): void;
  clear(): void;
}

export const useImportSession = create<ImportSessionState>()((set) => ({
  session: null,
  begin: (session) => set({ session: { ...session, startedAt: Date.now() } }),
  clear: () => set({ session: null }),
}));
