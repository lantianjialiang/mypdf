import { create } from 'zustand';
import type { InsertPosition, PageState, Rect, SourceFile, TextPatch } from '../types';
import { cropProportionally, normalizeRotation } from '../lib/cropMath';

interface DocumentState {
  sources: SourceFile[];
  pages: PageState[];
  selectedIds: string[];
  currentId: string | null;
  anchorId: string | null;
  past: PageState[][];
  future: PageState[][];
  saved: PageState[];
  open: (sources: SourceFile[], pages: PageState[], append: boolean, position?: InsertPosition) => void;
  moveSource: (id: string, direction: -1 | 1) => void;
  patchText: (pageId: string, patch: TextPatch) => void;
  select: (id: string, mode?: 'add' | 'range') => void;
  selectAll: () => void;
  rotate: (delta: number) => void;
  crop: (reference: PageState, rect: Rect, scope: 'current' | 'selected' | 'all') => void;
  clearCrop: () => void;
  remove: (ids?: string[]) => boolean;
  reorder: (active: string, over: string) => void;
  insertBlank: (size: 'current' | 'a4' | 'letter') => void;
  undo: () => void;
  redo: () => void;
  markSaved: (pages: PageState[]) => void;
}

function selection(state: DocumentState, pages: PageState[]) {
  const oldIndex = state.pages.findIndex((page) => page.id === state.currentId);
  const currentId = pages.find((page) => page.id === state.currentId)?.id
    ?? pages[Math.min(Math.max(oldIndex, 0), pages.length - 1)]?.id ?? null;
  const ids = state.selectedIds.filter((id) => pages.some((page) => page.id === id));
  return { currentId, selectedIds: ids.length || !currentId ? ids : [currentId], anchorId: currentId };
}

function commit(state: DocumentState, pages: PageState[]) {
  if (pages.length === state.pages.length && pages.every((page, index) => page === state.pages[index])) return state;
  return { pages, ...selection(state, pages), past: [...state.past.slice(-99), state.pages], future: [] };
}

function targets(state: DocumentState) {
  return state.selectedIds.length ? state.selectedIds : state.currentId ? [state.currentId] : [];
}

const emptyPages: PageState[] = [];

export const useDocStore = create<DocumentState>((set, get) => ({
  sources: [], pages: emptyPages, selectedIds: [], currentId: null, anchorId: null,
  past: [], future: [], saved: emptyPages,
  open: (sources, pages, append, position = 'end') => set((state) => {
    if (append && state.pages.length) {
      const currentIndex = state.pages.findIndex((page) => page.id === state.currentId);
      const index = position === 'end' || currentIndex < 0 ? state.pages.length : currentIndex + (position === 'after' ? 1 : 0);
      const currentId = pages[0]?.id ?? state.currentId;
      return {
        ...commit(state, [...state.pages.slice(0, index), ...pages, ...state.pages.slice(index)]),
        sources: [...state.sources, ...sources], currentId, anchorId: currentId, selectedIds: currentId ? [currentId] : [],
      };
    }
    const currentId = pages[0]?.id ?? null;
    return { sources, pages, currentId, anchorId: currentId, selectedIds: currentId ? [currentId] : [], past: [], future: [], saved: pages };
  }),
  moveSource: (id, direction) => set((state) => {
    const sourceIds = [...new Set(state.pages.map((page) => page.sourceId).filter(Boolean))];
    const neighbor = sourceIds[sourceIds.indexOf(id) + direction];
    if (!neighbor || !sourceIds.includes(id)) return state;
    const moved = state.pages.filter((page) => page.sourceId === id);
    const remaining = state.pages.filter((page) => page.sourceId !== id);
    const index = direction < 0
      ? remaining.findIndex((page) => page.sourceId === neighbor)
      : remaining.length - [...remaining].reverse().findIndex((page) => page.sourceId === neighbor);
    return commit(state, [...remaining.slice(0, index), ...moved, ...remaining.slice(index)]);
  }),
  patchText: (pageId, patch) => set((state) => commit(state, state.pages.map((page) =>
    page.id === pageId ? { ...page, textPatches: [...(page.textPatches ?? []).filter((item) => item.id !== patch.id), patch] } : page))),
  select: (id, mode) => set((state) => {
    if (mode === 'range') {
      const start = state.pages.findIndex((page) => page.id === (state.anchorId ?? id));
      const end = state.pages.findIndex((page) => page.id === id);
      if (start >= 0 && end >= 0) {
        return { currentId: id, selectedIds: state.pages.slice(Math.min(start, end), Math.max(start, end) + 1).map((page) => page.id) };
      }
    }
    const selectedIds = mode === 'add'
      ? state.selectedIds.includes(id) ? state.selectedIds.filter((item) => item !== id) : [...state.selectedIds, id]
      : [id];
    return { selectedIds, currentId: id, anchorId: id };
  }),
  selectAll: () => set((state) => ({ selectedIds: state.pages.map((page) => page.id) })),
  rotate: (delta) => set((state) => commit(state, state.pages.map((page) =>
    targets(state).includes(page.id) ? { ...page, rotation: normalizeRotation(page.rotation + delta) } : page))),
  crop: (reference, rect, scope) => set((state) => {
    const selected = scope === 'current' ? [reference.id] : targets(state);
    return commit(state, state.pages.map((page) => scope === 'all' || selected.includes(page.id)
      ? { ...page, crop: cropProportionally(rect, reference.box, page.box) } : page));
  }),
  clearCrop: () => set((state) => commit(state, state.pages.map((page) =>
    page.crop && targets(state).includes(page.id) ? { ...page, crop: null } : page))),
  remove: (ids = targets(get())) => {
    const state = get();
    const pages = state.pages.filter((page) => !ids.includes(page.id));
    if (!pages.length) return false;
    set(commit(state, pages));
    return true;
  },
  reorder: (active, over) => set((state) => {
    if (active === over) return state;
    const ids = state.selectedIds.includes(active) ? state.selectedIds : [active];
    if (ids.includes(over)) return state;
    const fromIndex = state.pages.findIndex((page) => page.id === active);
    const overIndex = state.pages.findIndex((page) => page.id === over);
    if (fromIndex < 0 || overIndex < 0) return state;
    const moved = state.pages.filter((page) => ids.includes(page.id));
    const remaining = state.pages.filter((page) => !ids.includes(page.id));
    const index = remaining.findIndex((page) => page.id === over) + (fromIndex < overIndex ? 1 : 0);
    return commit(state, [...remaining.slice(0, index), ...moved, ...remaining.slice(index)]);
  }),
  insertBlank: (size) => set((state) => {
    const currentIndex = state.pages.findIndex((page) => page.id === state.currentId);
    const current = state.pages[currentIndex];
    const original = current?.crop ?? current?.box;
    const orientation = current ? normalizeRotation(current.originalRotation + current.rotation) : 0;
    const blank = size === 'letter' ? { width: 612, height: 792 }
      : size === 'a4' || !original ? { width: 595.28, height: 841.89 }
      : orientation % 180 ? { width: original.height, height: original.width }
      : { width: original.width, height: original.height };
    const id = crypto.randomUUID();
    const page: PageState = {
      id, sourceId: '', sourceIndex: 0, rotation: 0, originalRotation: 0, crop: null,
      deleted: false, blank, box: { x: 0, y: 0, ...blank },
    };
    return { ...commit(state, [...state.pages.slice(0, currentIndex + 1), page, ...state.pages.slice(currentIndex + 1)]),
      currentId: id, anchorId: id, selectedIds: [id] };
  }),
  undo: () => set((state) => {
    const pages = state.past.at(-1);
    return pages ? { pages, ...selection(state, pages), past: state.past.slice(0, -1), future: [state.pages, ...state.future] } : state;
  }),
  redo: () => set((state) => {
    const pages = state.future[0];
    return pages ? { pages, ...selection(state, pages), past: [...state.past, state.pages], future: state.future.slice(1) } : state;
  }),
  markSaved: (pages) => set({ saved: pages }),
}));
