import { createContext, useContext } from 'react';
import type { DatabaseViewType, PageRecord } from '../../../shared/types.js';

/** Page-level services custom BlockNote blocks need while rendering. */
export interface EditorUIContextValue {
  pageId: string;
  pages: PageRecord[];
  locked: boolean;
  inlineComments: boolean;
  onOpenPage: (id: string) => void;
  onCreatePage: () => Promise<PageRecord | null>;
  onComment: () => void;
  onError: (message: string) => void;
  onNotice?: (message: string) => void;
  onCreateDatabase?: (type: DatabaseViewType) => Promise<void>;
  isPageLocked?: (pageId: string) => boolean;
  /** Prompt section unlock if `pageId` belongs to a locked section; returns true when blocked. */
  onRequireUnlockPage?: (pageId: string, onUnlocked: () => void, reason?: string) => boolean;
}

const fallback: EditorUIContextValue = {
  pageId: '',
  pages: [],
  locked: false,
  inlineComments: true,
  onOpenPage: () => undefined,
  onCreatePage: async () => null,
  onComment: () => undefined,
  onError: () => undefined,
};

export const EditorUIContext = createContext<EditorUIContextValue>(fallback);

export function useEditorUI(): EditorUIContextValue {
  return useContext(EditorUIContext);
}
