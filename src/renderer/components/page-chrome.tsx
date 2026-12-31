import { useEffect, useState } from 'react';
import { api } from '../api';
import type { BacklinkRecord, BlockKind, BlockMoveOptions, DatabaseRecord, DatabaseViewType, NewBlockInput, PageDetail, PageRecord } from '../../shared/types.js';
import { PageIcon } from './PageIcon';
import { WorkspacePopover } from './RadixUI';

/**
 * Page-chrome helpers shared by the editor shell. This is the surviving subset
 * of the old editor-shared module after the BlockNote migration: cover gallery
 * constants, templates, backlinks and the Editor props contract.
 */

export const COVER_OPTIONS = [
  { name: 'Books', value: '/covers/notes-books.jpg' },
  { name: 'Graphic design', value: '/covers/graphic-design.jpg' },
  { name: 'Flutter', value: '/covers/flutter.jpg' },
  { name: 'Ideas', value: '/covers/ideas.jpg' },
  { name: 'Programming', value: '/covers/programming.jpg' },
  { name: 'Courses', value: '/covers/course-calculus.jpg' },
  { name: 'Computer science', value: '/covers/course-cs.jpg' },
  { name: 'Writing', value: '/covers/course-writing.jpg' },
];

// Authentic Notion Cover Gallery, extracted from Notion Desktop and bundled offline.
// Legacy cover URLs stay valid so existing vaults never break.
const gallery = (slug: string, count: number, label: string): Array<{ name: string; value: string }> =>
  Array.from({ length: count }, (_, index) => ({ name: `${label} ${index + 1}`, value: `/covers/gallery/${slug}-${String(index + 1).padStart(2, '0')}.jpg` }));

export const COVER_GRADIENTS = gallery('gradients', 7, 'Gradient');
export const COVER_JAMES_WEBB = gallery('webb', 4, 'James Webb Telescope');
export const COVER_NASA = gallery('nasa', 8, 'NASA Archive');
export const COVER_ARTEMIS = gallery('artemis', 4, 'Artemis II');
export const COVER_MET = gallery('met', 8, 'The MET Museum');
export const COVER_RIJKSMUSEUM = gallery('rijksmuseum', 6, 'Rijksmuseum');
export const COVER_WOODCUTS = gallery('woodcuts', 6, 'Japanese Prints');
export const COVER_HUDSON = gallery('hudsonriverschool', 4, 'Hudson River School');

/** Gallery sections in Notion's order (Color & Gradient is rendered with COVER_GRADIENTS). */
export const COVER_GALLERY_SECTIONS: Array<{ title: string; items: Array<{ name: string; value: string }> }> = [
  { title: 'James Webb Telescope', items: COVER_JAMES_WEBB },
  { title: 'NASA Archive', items: COVER_NASA },
  { title: 'Artemis II', items: COVER_ARTEMIS },
  { title: 'The MET Museum', items: COVER_MET },
  { title: 'Rijksmuseum', items: COVER_RIJKSMUSEUM },
  { title: 'Japanese Prints', items: COVER_WOODCUTS },
  { title: 'Hudson River School', items: COVER_HUDSON },
];

export const TEMPLATES: Array<{ name: string; description: string; blocks: NewBlockInput[] }> = [
  {
    name: 'Meeting notes', description: 'Agenda, decisions, and action items',
    blocks: [
      { kind: 'heading2', content: '<p>Meeting notes</p>' },
      { kind: 'paragraph', content: '<p>Date · Attendees</p>' },
      { kind: 'heading3', content: '<p>Agenda</p>' },
      { kind: 'bulleted', content: '<p>Topic one</p>' },
      { kind: 'heading3', content: '<p>Action items</p>' },
      { kind: 'checklist', content: '<p>Follow up</p>' },
    ],
  },
  {
    name: 'Project plan', description: 'Goals, milestones, and tasks',
    blocks: [
      { kind: 'heading2', content: '<p>Project plan</p>' },
      { kind: 'paragraph', content: '<p>What are we building, and why?</p>' },
      { kind: 'heading3', content: '<p>Milestones</p>' },
      { kind: 'checklist', content: '<p>Define the scope</p>' },
      { kind: 'checklist', content: '<p>Build the first version</p>' },
      { kind: 'checklist', content: '<p>Review and ship</p>' },
    ],
  },
  {
    name: 'Weekly review', description: 'Wins, lessons, and next week',
    blocks: [
      { kind: 'heading2', content: '<p>Weekly review</p>' },
      { kind: 'heading3', content: '<p>Wins</p>' },
      { kind: 'bulleted', content: '<p>Something that went well</p>' },
      { kind: 'heading3', content: '<p>Lessons</p>' },
      { kind: 'paragraph', content: '<p>What would I do differently?</p>' },
      { kind: 'heading3', content: '<p>Next week</p>' },
      { kind: 'checklist', content: '<p>Choose the most important task</p>' },
    ],
  },
];

export interface EditorProps {
  detail: PageDetail;
  pages: PageRecord[];
  databases?: DatabaseRecord[];
  rowDatabaseId?: string;
  profileName: string;
  database: DatabaseRecord | null;
  saving: boolean;
  focusTitle: boolean;
  focusBlockId: string | null;
  onFocused: () => void;
  onDirtyChange: (dirty: boolean) => void;
  onTitleSave: (title: string, icon: string) => Promise<void>;
  onCoverSave: (cover: string | null, coverPosition: string | null) => Promise<void>;
  onInsert: (afterId: string | null, kind?: BlockKind, data?: Record<string, unknown>) => Promise<string | null>;
  onInsertBatch?: (blocks: NewBlockInput[]) => Promise<import('../../shared/types.js').BlockRecord[] | null>;
  onInsertBlocks: (blocks: NewBlockInput[]) => Promise<void>;
  onCreateChildPage: () => Promise<PageRecord | null>;
  onCreateDatabase: (viewType?: DatabaseViewType) => Promise<void>;
  onSaveBlock: (id: string, content: string, kind?: BlockKind, checked?: boolean, expectedRevision?: number, data?: Record<string, unknown>) => Promise<number>;
  onRecordEdit: (id: string, before: import('../../shared/types.js').BlockRecord, after: import('../../shared/types.js').BlockRecord) => void;
  onMoveBlock: (id: string, afterId: string | null, options?: BlockMoveOptions) => Promise<void>;
  onDeleteBlock: (id: string) => Promise<void>;
  onDuplicateBlock: (id: string) => Promise<void>;
  commentsRequest: { pageId: string; token: number } | null;
  onConsumeCommentsRequest?: () => void;
  onCommentCountChange: (count: number) => void;
  onOpenPage: (id: string) => void;
  onOpenDatabase?: (id: string) => void;
  onOpenPeek?: (id: string, mode: 'side' | 'center', nav?: string[], databaseId?: string) => void;
  /** Currently previewed peek page id (used to highlight the active row in embedded databases). */
  activePeekPageId?: string | null;
  /** Refresh the page list after the editor mutates a linked page. */
  onRefreshPages?: () => Promise<void> | void;
  /** Duplicate a page without navigating to it (page-block menu). */
  onDuplicatePage?: (id: string) => Promise<string | null>;
  onError: (message: string) => void;
  onNotice?: (message: string) => void;
  onDatabaseChanged: () => Promise<void>;
  onCustomizeLayout?: (anchor: { left: number; top: number }) => void;
  onImport?: () => void;
  /** Sidebar page dragged onto the editor: insert an inline page block at the drop slot. */
  onPageDrop?: (pageId: string, afterBlockId: string | null) => void;
  isPageLocked?: (pageId: string) => boolean;
  onRequireUnlockPage?: (pageId: string, onUnlocked: () => void, reason?: string) => boolean;
}

export function plainText(html: string): string {
  return html.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').trim();
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function Backlinks({ pageId, revision, mode = 'popover', onOpenPage, onError, isPageLocked }: {
  pageId: string;
  revision: number;
  mode?: 'popover' | 'expanded';
  onOpenPage: (id: string) => void;
  onError: (message: string) => void;
  onNotice?: (message: string) => void;
  isPageLocked?: (pageId: string) => boolean;
}): React.ReactElement | null {
  const [links, setLinks] = useState<BacklinkRecord[]>([]);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    let cancelled = false;
    // Debounce: every keystroke bumps the page revision, but backlinks only
    // need to refresh once the edit settles.
    const timer = window.setTimeout(() => {
      void api.backlinks(pageId).then((rows) => { if (!cancelled) setLinks(rows); })
        .catch((error) => { if (!cancelled) onError(error instanceof Error ? error.message : String(error)); });
    }, 700);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [pageId, revision, onError]);
  const visibleLinks = links.filter((link) => !isPageLocked?.(link.page.id));
  if (visibleLinks.length === 0) return null;
  if (mode === 'expanded') {
    return (
      <div className="backlinks-expanded" aria-label="Backlinks">
        <strong className="backlinks-expanded-title">{visibleLinks.length} backlink{visibleLinks.length === 1 ? '' : 's'}</strong>
        <div className="backlinks-expanded-list">
          {visibleLinks.map((link) => (
            <button type="button" key={`${link.page.id}:${link.blockId}`} onClick={() => onOpenPage(link.page.id)}>
              <PageIcon name={link.page.icon} size={15} />
              <span><b dir="auto">{link.page.title || 'Untitled'}</b>{link.snippet && <small dir="auto">{link.snippet}</small>}</span>
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="backlinks-wrap">
      <WorkspacePopover
        open={open}
        onOpenChange={setOpen}
        className="backlinks-popover"
        role="dialog"
        ariaLabel="Backlinks"
        side="bottom"
        align="start"
        trigger={<button type="button" className="backlinks-button" aria-expanded={open}>{visibleLinks.length} backlink{visibleLinks.length === 1 ? '' : 's'}</button>}
      >
        <strong>Linked to this page</strong>
        {visibleLinks.map((link) => (
          <button type="button" key={`${link.page.id}:${link.blockId}`} onClick={() => { setOpen(false); onOpenPage(link.page.id); }}>
            <PageIcon name={link.page.icon} size={16} />
            <span><b dir="auto">{link.page.title || 'Untitled'}</b><small dir="auto">{link.snippet}</small></span>
          </button>
        ))}
      </WorkspacePopover>
    </div>
  );
}

export function databaseDescription(database: DatabaseRecord): string {
  if (database.name === 'Notes & drafts') return 'Click through the different database tabs to see other views.';
  return database.description;
}
