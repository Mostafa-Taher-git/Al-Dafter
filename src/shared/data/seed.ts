import { createHash } from 'node:crypto';
import type {
  BlockRecord, CellValue, DatabaseColumn, DatabaseRecord, DatabaseRowRecord,
  NewBlockInput, PageRecord, WorkspaceSnapshot,
} from '../types.js';
import { defaultPageLayout } from '../types.js';
import type { Vault } from './vault.js';

const COVERS = {
  notes: '/covers/notes-books.jpg',
  design: '/covers/graphic-design.jpg',
  flutter: '/covers/flutter.jpg',
  ideas: '/covers/ideas.jpg',
  programming: '/covers/programming.jpg',
  tasting: '/covers/tasting-cover.jpg',
} as const;

const REFERENCE_SEED_KEY = 'reference_workspace';
const REFERENCE_SEED_VALUE = 'starter-workspace-v2';
const SEED_TIMESTAMP = 1_767_225_600_000; // Fixed deterministic epoch so paired fresh installs never conflict or duplicate!
const BOARD_COLUMNS = ['Planning', 'Side Projects', 'Writing', 'Inbox'] as const;

/** Derive a deterministic RFC 4122-shaped UUID from a stable seed key so fresh devices merge starter items 1:1 instead of duplicating them on P2P pairing. */
function seedUuid(key: string): string {
  const hex = createHash('sha256').update(`al-dafter:seed:v2:${key}`).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

interface ReferencePage {
  key: string;
  title: string;
  icon: string;
  cover?: string;
  coverPosition?: string;
  blocks?: NewBlockInput[];
}

const REFERENCE_PAGES: ReferencePage[] = [
  { key: 'welcome', title: 'New page', icon: '📄' },
  { key: 'roadmap', title: 'The Timeline', icon: '🕒' },
  {
    key: 'programming',
    title: 'Programming',
    icon: '💻',
    cover: COVERS.programming,
    coverPosition: 'center 42%',
  },
  {
    key: 'study-hub',
    title: 'Studue Web',
    icon: '🌐',
    blocks: [
      { kind: 'paragraph', content: '<p>Click into a course card to view lecture notes, homework, and course details. Use the New button when you need to add new courses to your semester.</p>' },
    ],
  },
  {
    key: 'flutter',
    title: 'Flutter',
    icon: '💙',
    cover: COVERS.flutter,
    coverPosition: 'center 50%',
    blocks: [
      { kind: 'heading2', content: '<p>Course</p>' },
      { kind: 'bookmark', content: '<p><a href="https://docs.flutter.dev/">Flutter documentation &amp; guides</a></p>' },
      { kind: 'video', content: '<p><a href="https://www.youtube.com/watch?v=ZxK7S9XbW4A">Flutter widget of the week</a></p>' },
      { kind: 'callout', content: '<p>💡 Where we stopped — Module 4</p>' },
      { kind: 'file', content: '<p><a href="/files/flutter-roadmap.pdf">Flutter learning roadmap.pdf</a></p>' },
    ],
  },
  {
    key: 'testing-track',
    title: 'Testing Track',
    icon: '🧪',
    cover: COVERS.tasting,
    coverPosition: 'center 35%',
    blocks: [
      { kind: 'bookmark', content: '<p><a href="https://www.ministryoftesting.com/">Software Testing Resources</a></p>' },
      { kind: 'heading2', content: '<p>Syllabus</p>' },
      { kind: 'file', content: '<p><a href="/files/testing-checklist.pdf">Testing_Checklist_Guide.pdf</a></p>' },
      { kind: 'heading2', content: '<p>Video notes</p>' },
      { kind: 'video', content: '<p><a href="https://www.youtube.com/watch?v=JytQspLD-eg">Software Testing Fundamentals</a></p>' },
    ],
  },
  { key: 'projects', title: 'Projects', icon: '🗂️' },
  { key: 'work', title: 'Work', icon: '💼' },
  {
    key: 'learning-notes',
    title: 'Learning notes',
    icon: '📚',
    blocks: [
      { kind: 'heading2', content: '<p>Learning notebook</p>' },
      { kind: 'paragraph', content: '<p>A sample notebook for courses, papers, and experiments.</p>' },
      { kind: 'checklist', content: '<p>Summarize the latest paper</p>' },
      { kind: 'checklist', content: '<p>Build a small practice project</p>' },
    ],
  },
  {
    key: 'graphic-design',
    title: 'Graphic Design',
    icon: '🎨',
    cover: COVERS.design,
    coverPosition: 'center 38%',
    blocks: [
      { kind: 'heading2', content: '<p>Design queue</p>' },
      { kind: 'paragraph', content: '<p>Current experiments and the weekly routine behind them.</p>' },
      { kind: 'heading2', content: '<p>Weekly checklist</p>' },
      { kind: 'checklist', content: '<p>Sunday — collect visual references</p>' },
      { kind: 'checklist', content: '<p>Monday — sketch three directions</p>' },
      { kind: 'checklist', content: '<p>Tuesday — explore type and color</p>' },
      { kind: 'checklist', content: '<p>Wednesday — refine the strongest idea</p>' },
      { kind: 'checklist', content: '<p>Thursday — ask for feedback</p>' },
      { kind: 'checklist', content: '<p>Friday — export and share</p>' },
      { kind: 'checklist', content: '<p>Saturday — review and reset</p>' },
    ],
  },
  {
    key: 'notes-drafts',
    title: 'Notes & drafts',
    icon: '📝',
    cover: COVERS.notes,
    coverPosition: 'center 46%',
    blocks: [
      { kind: 'paragraph', content: '<p>Click through the different database tabs to see other views.</p>' },
    ],
  },
  { key: 'budget', title: 'Simple budget', icon: '💰' },
  {
    key: 'ideas',
    title: 'Ideas',
    icon: '💡',
    cover: COVERS.ideas,
    coverPosition: 'center 40%',
    blocks: [
      { kind: 'bulleted', content: '<p>🖥️ Desk setup</p>' },
      { kind: 'bulleted', content: '<p>📶 Local network notes</p>' },
      { kind: 'bulleted', content: '<p>✨ Future workflows</p>' },
      { kind: 'paragraph', content: '<p>A sample page for collecting setup ideas, workflow notes, and future projects.</p>' },
      { kind: 'heading2', content: '<p>Projects</p>' },
      { kind: 'paragraph', content: '<p>Add your next project here.</p>' },
      { kind: 'heading2', content: '<p>Devices</p>' },
      { kind: 'paragraph', content: '<p>Keep a list of devices and accessories.</p>' },
    ],
  },
];

export function seedReferenceWorkspace(vault: Vault): void {
  if (vault.getAppMeta(REFERENCE_SEED_KEY) === REFERENCE_SEED_VALUE) return;
  if (vault.listPages(true).length > 0) return;

  const pages: PageRecord[] = [];
  const blocks: BlockRecord[] = [];
  const databases: DatabaseRecord[] = [];
  const databaseRows: DatabaseRowRecord[] = [];
  const pageIdByTitle = new Map<string, string>();

  const makePage = (input: {
    id: string;
    title: string;
    icon: string;
    cover?: string | null;
    coverPosition?: string | null;
    parentId?: string | null;
    position: number;
    hiddenInTree?: boolean;
  }): PageRecord => ({
    id: input.id,
    title: input.title,
    icon: input.icon,
    cover: input.cover ?? null,
    coverPosition: input.coverPosition ?? null,
    parentId: input.parentId ?? null,
    position: input.position,
    favorite: false,
    fontStyle: 'default',
    smallText: false,
    fullWidth: false,
    locked: false,
    pageDiscussions: true,
    showBacklinks: true,
    layout: defaultPageLayout(),
    revision: 1,
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    trashedAt: null,
    hiddenInTree: Boolean(input.hiddenInTree),
  });

  REFERENCE_PAGES.forEach((reference, pageIndex) => {
    const pageId = seedUuid(`page:${reference.key}`);
    pageIdByTitle.set(reference.title, pageId);
    pages.push(makePage({
      id: pageId,
      title: reference.title,
      icon: reference.icon,
      cover: reference.cover,
      coverPosition: reference.coverPosition,
      position: pageIndex,
    }));
    (reference.blocks ?? []).forEach((block, blockIndex) => {
      blocks.push({
        id: seedUuid(`block:${reference.key}:${blockIndex}`),
        pageId,
        kind: block.kind,
        content: block.content ?? '',
        checked: Boolean(block.checked),
        data: block.data ?? {},
        position: blockIndex,
        revision: 1,
        createdAt: SEED_TIMESTAMP,
        updatedAt: SEED_TIMESTAMP,
      });
    });
  });

  // Inline subpage rows inside Programming
  const progId = pageIdByTitle.get('Programming');
  if (progId) {
    const childTitles = ['Studue Web', 'Flutter', 'Testing Track', 'Projects', 'Work'];
    childTitles.forEach((title, idx) => {
      const targetId = pageIdByTitle.get(title);
      if (!targetId) return;
      blocks.push({
        id: seedUuid(`block:programming:subpage:${idx}`),
        pageId: progId,
        kind: 'page',
        content: '',
        checked: false,
        data: { pageId: targetId },
        position: idx,
        revision: 1,
        createdAt: SEED_TIMESTAMP,
        updatedAt: SEED_TIMESTAMP,
      });
    });
  }

  const addSeedDatabase = (input: {
    key: string;
    name: string;
    description: string;
    icon: string;
    pageId: string;
    viewType: DatabaseRecord['viewType'];
    viewConfig: Record<string, unknown>;
    columns: DatabaseColumn[];
    position: number;
    rows: Array<{ key: string; cells: Record<string, CellValue>; icon?: string; cover?: string | null }>;
  }): void => {
    const dbId = seedUuid(`db:${input.key}`);
    databases.push({
      id: dbId,
      name: input.name,
      description: input.description,
      icon: input.icon,
      pageId: input.pageId,
      viewType: input.viewType,
      viewConfig: input.viewConfig,
      columns: input.columns,
      position: input.position,
      createdAt: SEED_TIMESTAMP,
      updatedAt: SEED_TIMESTAMP,
    });
    input.rows.forEach((rowInput, rowIndex) => {
      const rowId = seedUuid(`row:${input.key}:${rowInput.key}`);
      const rowPageId = seedUuid(`row-page:${input.key}:${rowInput.key}`);
      const title = typeof rowInput.cells.title === 'string' && rowInput.cells.title.trim() ? rowInput.cells.title.trim() : 'Untitled';
      pages.push(makePage({
        id: rowPageId,
        title,
        icon: rowInput.icon ?? 'file-text',
        cover: rowInput.cover ?? null,
        parentId: input.pageId,
        position: rowIndex,
        hiddenInTree: true,
      }));
      databaseRows.push({
        id: rowId,
        databaseId: dbId,
        pageId: rowPageId,
        cells: rowInput.cells,
        cover: rowInput.cover ?? null,
        icon: rowInput.icon ?? null,
        position: rowIndex,
        revision: 1,
        createdAt: SEED_TIMESTAMP,
        updatedAt: SEED_TIMESTAMP,
      });
    });
  };

  addSeedDatabase({
    key: 'notes-drafts',
    name: 'Notes & drafts',
    description: 'A sample board for planning, side projects, writing, and inbox drafts.',
    icon: '📝',
    pageId: pageIdByTitle.get('Notes & drafts')!,
    viewType: 'board',
    viewConfig: { groupBy: 'status', boardColumns: [...BOARD_COLUMNS], cardPreview: 'none' },
    columns: [
      { id: 'title', name: 'Title', type: 'text' },
      { id: 'status', name: 'Status', type: 'status', options: [...BOARD_COLUMNS] },
      { id: 'done', name: 'Done', type: 'checkbox' },
      { id: 'updated', name: 'Last edited', type: 'date' },
    ],
    position: 0,
    rows: [
      { key: 'sprint-notes', cells: { title: 'Weekly planning', status: 'Planning', done: false, updated: '2026-11-12' }, icon: '🗺️' },
      { key: 'game-ideas', cells: { title: 'Game ideas backlog', status: 'Planning', done: true, updated: '2026-11-12' }, icon: '🕹️' },
      { key: 'sample-story', cells: { title: 'Sample story', status: 'Side Projects', done: false, updated: '2026-11-12' }, icon: '📖' },
      { key: 'my-world', cells: { title: 'Short essay draft', status: 'Writing', done: false, updated: '2026-11-12' }, icon: '✍️' },
      { key: 'reading-inbox', cells: { title: 'Reading list', status: 'Inbox', done: true, updated: '2026-11-12' }, icon: '📥' },
    ],
  });

  addSeedDatabase({
    key: 'courses',
    name: 'Courses',
    description: 'Click a course card to view lecture notes, homework, and course details. Use the New button to add courses to your semester.',
    icon: '🌐',
    pageId: pageIdByTitle.get('Studue Web')!,
    viewType: 'gallery',
    viewConfig: { cover: 'cover', cardSize: 'medium', showStatus: true },
    columns: [
      { id: 'title', name: 'Course', type: 'text' },
      { id: 'year', name: 'Year', type: 'text' },
      { id: 'term', name: 'Term', type: 'status', options: ['Fall', 'Spring', 'Summer'] },
      { id: 'progress', name: 'Progress', type: 'number' },
      { id: 'done', name: 'Completed', type: 'checkbox' },
    ],
    position: 1,
    rows: [
      { key: 'calculus', cells: { title: 'Calculus I', teacher: 'MATH-UA 121', year: '2023', term: 'Fall', progress: 64, done: false }, cover: '/covers/course-calculus.jpg', icon: '📐' },
      { key: 'writing', cells: { title: 'Creative Writing: Intro Fiction & Poetry', teacher: 'CRWRI-UA 815', year: '2023', term: 'Fall', progress: 38, done: false }, cover: '/covers/course-writing.jpg', icon: '✍️' },
      { key: 'cs', cells: { title: 'Intro to Computer Programming', teacher: 'CSCI-UA 2', year: '2023', term: 'Fall', progress: 100, done: true }, cover: '/covers/course-cs.jpg', icon: '💻' },
    ],
  });

  addSeedDatabase({
    key: 'graphic-design',
    name: 'Graphic Design',
    description: 'A simple table for the current design queue.',
    icon: '🎨',
    pageId: pageIdByTitle.get('Graphic Design')!,
    viewType: 'table',
    viewConfig: { showCheckbox: true, freezeFirstColumn: true },
    columns: [
      { id: 'title', name: 'Task', type: 'text' },
      { id: 'status', name: 'Status', type: 'status', options: ['Ideas', 'In progress', 'Done'] },
      { id: 'due', name: 'Due', type: 'date' },
      { id: 'done', name: 'Done', type: 'checkbox' },
    ],
    position: 2,
    rows: [
      { key: 'logos', cells: { title: 'Logo explorations', status: 'Ideas', due: '', done: false } },
      { key: 'manipulation', cells: { title: 'Photo compositing', status: 'In progress', due: '', done: false } },
      { key: 'retouch', cells: { title: 'Color retouching', status: 'Done', due: '', done: true } },
      { key: 'review', cells: { title: 'Design review checklist', status: 'Ideas', due: '', done: false } },
    ],
  });

  const snapshot: WorkspaceSnapshot = {
    pages,
    blocks,
    databases,
    databaseRows,
    comments: [],
    assets: [],
  };
  vault.applyWorkspaceSnapshot(snapshot);
  vault.setAppMeta(REFERENCE_SEED_KEY, REFERENCE_SEED_VALUE);
}
