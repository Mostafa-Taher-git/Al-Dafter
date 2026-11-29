import {
  BookOpen, CalendarDays, CheckSquare2, Database, FileText, Folder, Lightbulb,
  NotebookPen, Star, Table2, Target, Feather,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

const ICONS: Record<string, LucideIcon> = {
  'file-text': FileText,
  feather: Feather,
  notebook: NotebookPen,
  book: BookOpen,
  folder: Folder,
  idea: Lightbulb,
  task: CheckSquare2,
  calendar: CalendarDays,
  database: Database,
  table: Table2,
  target: Target,
  star: Star,
};

export const PAGE_ICON_OPTIONS = [
  { icon: '📄', label: 'Document', keywords: 'page file text' },
  { icon: '📝', label: 'Note', keywords: 'write memo' },
  { icon: '💡', label: 'Idea', keywords: 'light bulb' },
  { icon: '📚', label: 'Books', keywords: 'library reading' },
  { icon: '🎯', label: 'Target', keywords: 'goal focus' },
  { icon: '✅', label: 'Check', keywords: 'task done' },
  { icon: '📅', label: 'Calendar', keywords: 'date schedule' },
  { icon: '🗂️', label: 'Folder', keywords: 'files organize' },
  { icon: '💻', label: 'Computer', keywords: 'laptop code' },
  { icon: '🌐', label: 'Globe', keywords: 'web internet' },
  { icon: '💙', label: 'Blue heart', keywords: 'love favorite' },
  { icon: '🎧', label: 'Headphones', keywords: 'audio music' },
  { icon: '☕', label: 'Coffee', keywords: 'drink cafe' },
  { icon: '💼', label: 'Briefcase', keywords: 'work business' },
  { icon: '🎨', label: 'Art', keywords: 'design paint' },
  { icon: '✍️', label: 'Writing', keywords: 'pen author' },
  { icon: '💰', label: 'Money', keywords: 'finance budget' },
  { icon: '🖥️', label: 'Desktop', keywords: 'computer monitor' },
  { icon: '📶', label: 'Signal', keywords: 'network wifi' },
  { icon: '✨', label: 'Sparkles', keywords: 'magic new' },
  { icon: '🔑', label: 'Key', keywords: 'password secret' },
  { icon: '🕒', label: 'Clock', keywords: 'time history' },
  { icon: '🛡️', label: 'Shield', keywords: 'security safe' },
  { icon: '📥', label: 'Inbox', keywords: 'download import' },
  { icon: '🎮', label: 'Game', keywords: 'play controller' },
  { icon: '🦸', label: 'Hero', keywords: 'super person' },
  { icon: '🏪', label: 'Store', keywords: 'shop market' },
  { icon: '📰', label: 'News', keywords: 'article paper' },
  { icon: '📧', label: 'Email', keywords: 'mail message' },
  { icon: '💬', label: 'Chat', keywords: 'comment message' },
  { icon: '📐', label: 'Ruler', keywords: 'measure design' },
  { icon: '🧠', label: 'Brain', keywords: 'mind think' },
  { icon: '🏋️', label: 'Fitness', keywords: 'exercise gym' },
  { icon: '🍽️', label: 'Food', keywords: 'meal restaurant' },
  { icon: '🎬', label: 'Movie', keywords: 'film video' },
  { icon: '📍', label: 'Location', keywords: 'place pin map' },
  { icon: '🚀', label: 'Rocket', keywords: 'launch space ship' },
] as const;

export const PAGE_ICON_NAMES = PAGE_ICON_OPTIONS.map((option) => option.icon);

export function coverUrl(value: string): string {
  return value.startsWith('/covers/') ? value.slice(1) : value;
}

export function PageIcon({ name, size = 18 }: { name: string; size?: number }): React.ReactElement {
  if (!name) return <span className="page-icon-empty" style={{ width: size, height: size }} aria-hidden="true" />;
  if (/\p{Extended_Pictographic}/u.test(name)) {
    return (
      <span className="page-icon-emoji" style={{ fontSize: size, lineHeight: 1 }} aria-hidden="true">
        {name}
      </span>
    );
  }
  const Icon = ICONS[name] ?? FileText;
  return <Icon size={size} strokeWidth={1.7} aria-hidden="true" />;
}
