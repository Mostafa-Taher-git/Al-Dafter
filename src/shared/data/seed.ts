import type { NewBlockInput } from '../types.js';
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
const REFERENCE_SEED_VALUE = 'notion-screenshots-v1';
const BOARD_COLUMNS = ['Games', 'Heroes Store', 'Writing', 'Gmail'] as const;

interface ReferencePage {
  title: string;
  icon: string;
  cover?: string;
  coverPosition?: string;
  blocks?: NewBlockInput[];
}

const REFERENCE_PAGES: ReferencePage[] = [
  { title: 'New page', icon: '📄' },
  { title: 'move Api keys', icon: '📥' },
  { title: 'The Timeline', icon: '🕒' },
  { title: 'الصلاح', icon: '🛡️' },
  {
    title: 'Programing',
    icon: '💻',
    cover: COVERS.programming,
    coverPosition: 'center 42%',
    blocks: [
      { kind: 'bulleted', content: '<p>🌐 Studue Web</p>' },
      { kind: 'bulleted', content: '<p>💙 Flutter</p>' },
      { kind: 'bulleted', content: '<p>🧪 Tasting Track</p>' },
      { kind: 'bulleted', content: '<p>☕ JAVA</p>' },
      { kind: 'bulleted', content: '<p>🗂️ Projects</p>' },
      { kind: 'bulleted', content: '<p>💼 Work</p>' },
      { kind: 'bulleted', content: '<p>🤖 AI Master</p>' },
    ],
  },
  {
    title: 'Studue Web',
    icon: '🌐',
    blocks: [
      { kind: 'paragraph', content: '<p>Click into a course card to view lecture notes, homework, and course details. Use the New course template when you need to add new courses to your semester.</p>' },
    ],
  },
  {
    title: 'Flutter',
    icon: '💙',
    cover: COVERS.flutter,
    coverPosition: 'center 50%',
    blocks: [
      { kind: 'heading2', content: '<p>Course</p>' },
      { kind: 'bookmark', content: '<p><a href="https://www.youtube.com/playlist?list=PL8ZeKCwr8uXbW2D0nG4lQ9fF2cYj7kQ2A">Flutter كامل من الصفر للمبتدئين بالعربي</a></p>' },
      { kind: 'video', content: '<p><a href="https://www.youtube.com/watch?v=ZxK7S9XbW4A">Flutter widget of the week</a></p>' },
      { kind: 'callout', content: '<p>💡 Where we stopped — 4</p>' },
      { kind: 'file', content: '<p><a href="/files/flutter-roadmap.pdf">Flutter learning roadmap.pdf</a></p>' },
    ],
  },
  {
    title: 'Tasting Track',
    icon: '🧪',
    cover: COVERS.tasting,
    coverPosition: 'center 35%',
    blocks: [
      { kind: 'bookmark', content: '<p><a href="https://www.ministryoftesting.com/">Nezam Testing Bootcamp November 2024</a></p>' },
      { kind: 'heading2', content: '<p>Syllabus</p>' },
      { kind: 'file', content: '<p><a href="/files/testing-checklist.pdf">ISTQB_CTFL_Syllabus-v4.0.pdf</a></p>' },
      { kind: 'heading2', content: '<p>Playlist in Youtube</p>' },
      { kind: 'paragraph', content: '<p>2022</p>' },
      { kind: 'video', content: '<p><a href="https://www.youtube.com/watch?v=JytQspLD-eg">ISTQB Foundation Level Chapter 1 | Arabic</a></p>' },
    ],
  },
  { title: 'JAVA', icon: '☕' },
  { title: 'Projects', icon: '🗂️' },
  { title: 'Work', icon: '💼' },
  {
    title: 'AI Master',
    icon: '🤖',
    blocks: [
      { kind: 'heading2', content: '<p>AI learning notes</p>' },
      { kind: 'paragraph', content: '<p>A personal notebook for courses, papers, and experiments. This is an ordinary content page.</p>' },
      { kind: 'checklist', content: '<p>Summarize the latest paper</p>' },
      { kind: 'checklist', content: '<p>Build a small practice project</p>' },
    ],
  },
  {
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
    title: 'Notes & drafts',
    icon: '📝',
    cover: COVERS.notes,
    coverPosition: 'center 46%',
    blocks: [
      { kind: 'paragraph', content: '<p>Click through the different database tabs to see other views.</p>' },
    ],
  },
  { title: 'Content Creator', icon: '✍️' },
  { title: 'Simple budgeta', icon: '💰' },
  {
    title: 'Ideas',
    icon: '💡',
    cover: COVERS.ideas,
    coverPosition: 'center 40%',
    blocks: [
      { kind: 'bulleted', content: '<p>🖥️ make server from my pc</p>' },
      { kind: 'bulleted', content: '<p>📶 Wifi</p>' },
      { kind: 'bulleted', content: '<p>💻 Dream pc</p>' },
      { kind: 'paragraph', content: '<p>i want to my liunx os setup with DWM, X11, Quickshell, including the ideas Omarchy inspired me to bring into my own workflow. like agent and why it work in Omarchy so replace all what i have now by what i want</p>' },
      { kind: 'heading2', content: '<p>Kick</p>' },
      { kind: 'paragraph', content: '<p>DHNONIEGPB6F73HL</p>' },
      { kind: 'heading2', content: '<p>Phone</p>' },
      { kind: 'paragraph', content: '<p>S23 Jailbreak</p>' },
    ],
  },
  { title: 'make server from my pc', icon: '🖥️' },
  { title: 'Wifi', icon: '📶' },
  { title: 'Dream pc', icon: '✨' },
];

export function seedReferenceWorkspace(vault: Vault): void {
  if (vault.getAppMeta(REFERENCE_SEED_KEY) === REFERENCE_SEED_VALUE) return;
  if (vault.listPages(true).length > 0) return;

  const pages = new Map<string, string>();
  for (const reference of REFERENCE_PAGES) {
    const page = vault.createPage({
      title: reference.title,
      icon: reference.icon,
      cover: reference.cover,
      coverPosition: reference.coverPosition,
    });
    pages.set(reference.title, page.page.id);
    if (reference.blocks?.length) vault.insertBlocks(page.page.id, reference.blocks);
  }

  const notesPageId = pages.get('Notes & drafts')!;
  const notes = vault.createDatabase({
    name: 'Notes & drafts',
    description: 'A board for game ideas, store work, writing, and email.',
    icon: '📝',
    pageId: notesPageId,
    viewType: 'board',
    viewConfig: { groupBy: 'status', boardColumns: [...BOARD_COLUMNS], cardPreview: 'none' },
    columns: [
      { id: 'title', name: 'Title', type: 'text' },
      { id: 'status', name: 'Status', type: 'status', options: [...BOARD_COLUMNS] },
      { id: 'done', name: 'Done', type: 'checkbox' },
      { id: 'updated', name: 'Last edited', type: 'date' },
    ],
  });
  const noteCards: Array<{ title: string; status: (typeof BOARD_COLUMNS)[number]; icon: string; done: boolean }> = [
    { title: 'Games Accounts', status: 'Games', icon: '🎮', done: false },
    { title: 'Game ideas backlog', status: 'Games', icon: '🕹️', done: true },
    { title: 'قصة البطل الفلسطيني', status: 'Heroes Store', icon: '🇵🇸', done: false },
    { title: 'My World', status: 'Writing', icon: '✍️', done: false },
    { title: 'Accounts', status: 'Gmail', icon: '📧', done: true },
  ];
  for (const card of noteCards) {
    vault.addDatabaseRow(notes.id, {
      title: card.title,
      status: card.status,
      done: card.done,
      updated: '2026-11-12',
    }, { icon: card.icon });
  }

  const studyPageId = pages.get('Studue Web')!;
  const study = vault.createDatabase({
    name: 'Studue Web',
    description: 'A small course library with progress at a glance.',
    icon: '🌐',
    pageId: studyPageId,
    viewType: 'gallery',
    viewConfig: { cover: 'cover', cardSize: 'medium', showStatus: true },
    columns: [
      { id: 'title', name: 'Course', type: 'text' },
      { id: 'year', name: 'Year', type: 'text' },
      { id: 'term', name: 'Term', type: 'status', options: ['Fall', 'Spring', 'Summer'] },
      { id: 'progress', name: 'Progress', type: 'number' },
      { id: 'done', name: 'Completed', type: 'checkbox' },
    ],
  });
  const courses = [
    { title: 'Calculus I', detail: 'MATH-UA 121', cover: '/covers/course-calculus.jpg', icon: '📐', progress: 64, year: '2023', term: 'Fall' },
    { title: 'Creative Writing: Intro Fiction & Poetry', detail: 'CRWRI-UA 815', cover: '/covers/course-writing.jpg', icon: '✍️', progress: 38, year: '2023', term: 'Fall' },
    { title: 'Intro to Computer Programming', detail: 'CSCI-UA 2', cover: '/covers/course-cs.jpg', icon: '💻', progress: 100, year: '2023', term: 'Fall' },
  ];
  for (const course of courses) {
    vault.addDatabaseRow(study.id, {
      title: course.title,
      teacher: course.detail,
      year: course.year,
      term: course.term,
      progress: course.progress,
      done: course.progress === 100,
    }, { cover: course.cover, icon: course.icon });
  }

  const designPageId = pages.get('Graphic Design')!;
  const design = vault.createDatabase({
    name: 'Graphic Design',
    description: 'A simple table for the current design queue.',
    icon: '🎨',
    pageId: designPageId,
    viewType: 'table',
    viewConfig: { showCheckbox: true, freezeFirstColumn: true },
    columns: [
      { id: 'title', name: 'Task', type: 'text' },
      { id: 'status', name: 'Status', type: 'status', options: ['Ideas', 'In progress', 'Done'] },
      { id: 'due', name: 'Due', type: 'date' },
      { id: 'done', name: 'Done', type: 'checkbox' },
    ],
  });
  const designTasks = [
    { title: 'Number of logos', status: 'Ideas', due: '', done: false },
    { title: 'Manipulation', status: 'In progress', due: '', done: false },
    { title: 'Retouch', status: 'Done', due: '', done: true },
    { title: 'Total of Design', status: 'Ideas', due: '', done: false },
  ];
  for (const task of designTasks) {
    vault.addDatabaseRow(design.id, {
      title: task.title,
      status: task.status,
      due: task.due,
      done: task.done,
    });
  }

  vault.setAppMeta(REFERENCE_SEED_KEY, REFERENCE_SEED_VALUE);
}
