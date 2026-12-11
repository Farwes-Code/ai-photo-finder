'use client';

import { create } from 'zustand';

/**
 * Photo selection shared across pages of one gallery. Stored as a Set of photo
 * ids, so selecting on page 1 is still in effect when the user moves to page 3.
 * Only ids are kept; no image data is held in the browser.
 */
interface SelectionState {
  scopeKey: string | null;
  selected: Set<string>;
  setScope: (scopeKey: string) => void;
  toggle: (photoId: string) => void;
  selectMany: (photoIds: string[]) => void;
  deselectMany: (photoIds: string[]) => void;
  clear: () => void;
}

export const useSelectionStore = create<SelectionState>((set) => ({
  scopeKey: null,
  selected: new Set<string>(),
  setScope: (scopeKey) =>
    set((state) => (state.scopeKey === scopeKey ? state : { scopeKey, selected: new Set<string>() })),
  toggle: (photoId) =>
    set((state) => {
      const next = new Set(state.selected);
      if (next.has(photoId)) next.delete(photoId);
      else next.add(photoId);
      return { selected: next };
    }),
  selectMany: (photoIds) =>
    set((state) => {
      const next = new Set(state.selected);
      photoIds.forEach((id) => next.add(id));
      return { selected: next };
    }),
  deselectMany: (photoIds) =>
    set((state) => {
      const next = new Set(state.selected);
      photoIds.forEach((id) => next.delete(id));
      return { selected: next };
    }),
  clear: () => set({ selected: new Set<string>() }),
}));
