import {
  ArrowRight, BookOpen, Brain, Briefcase, CalendarDays, Check, CheckSquare2, Clock3, Code, Coffee,
  Database, Dumbbell, Feather, Film, File, FileText, Folder, Gamepad2, Globe2, Heart, Home, Image,
  Inbox, KeyRound, Lightbulb, Link, Mail, MapPin, MessageCircle, Monitor, Moon, Music, Network, Newspaper,
  NotebookPen, Palette, Plus, Rocket, Ruler, Settings, ShieldCheck, Sparkles, Star, Store, Sun, Table2,
  Target, Trash2, Users, Utensils, Wifi, X, type LucideIcon,
} from 'lucide-react';
import { AssetImage, normalizeBundledCoverPath } from '../assets';
import { isBlockedEmoji } from '../../shared/emoji-filter';

const ICONS: Record<string, LucideIcon> = {
  'file-text': FileText,
  feather: Feather,
  notebook: NotebookPen,
  book: BookOpen,
  'book-open': BookOpen,
  folder: Folder,
  idea: Lightbulb,
  task: CheckSquare2,
  calendar: CalendarDays,
  'calendar-days': CalendarDays,
  network: Network,
  'trash-2': Trash2,
  database: Database,
  table: Table2,
  'table-2': Table2,
  target: Target,
  star: Star,
  rocket: Rocket,
  coffee: Coffee,
  briefcase: Briefcase,
  palette: Palette,
  globe: Globe2,
  key: KeyRound,
  clock: Clock3,
  shield: ShieldCheck,
  inbox: Inbox,
  game: Gamepad2,
  store: Store,
  news: Newspaper,
  mail: Mail,
  message: MessageCircle,
  ruler: Ruler,
  brain: Brain,
  fitness: Dumbbell,
  food: Utensils,
  movie: Film,
  location: MapPin,
  monitor: Monitor,
  wifi: Wifi,
  sparkles: Sparkles,
  music: Music,
  code: Code,
  link: Link,
  image: Image,
  video: Film,
  file: File,
  users: Users,
  home: Home,
  settings: Settings,
  plus: Plus,
  check: Check,
  close: X,
  heart: Heart,
  sun: Sun,
  moon: Moon,
  arrow: ArrowRight,
};

export const PAGE_VECTOR_ICONS = [
  { icon: 'file-text', label: 'Document', keywords: 'page file text' },
  { icon: 'feather', label: 'Feather', keywords: 'write note light' },
  { icon: 'notebook', label: 'Notebook', keywords: 'journal write' },
  { icon: 'book', label: 'Book', keywords: 'reading library' },
  { icon: 'folder', label: 'Folder', keywords: 'files organize' },
  { icon: 'idea', label: 'Idea', keywords: 'light bulb inspiration' },
  { icon: 'task', label: 'Task', keywords: 'check done todo' },
  { icon: 'calendar', label: 'Calendar', keywords: 'date schedule' },
  { icon: 'database', label: 'Database', keywords: 'data table' },
  { icon: 'table', label: 'Table', keywords: 'grid rows' },
  { icon: 'target', label: 'Target', keywords: 'goal focus' },
  { icon: 'star', label: 'Star', keywords: 'favorite rating' },
  { icon: 'rocket', label: 'Rocket', keywords: 'launch space' },
  { icon: 'coffee', label: 'Coffee', keywords: 'drink cafe' },
  { icon: 'briefcase', label: 'Briefcase', keywords: 'work business' },
  { icon: 'palette', label: 'Palette', keywords: 'art design paint' },
  { icon: 'globe', label: 'Globe', keywords: 'web internet world' },
  { icon: 'key', label: 'Key', keywords: 'password secret' },
  { icon: 'clock', label: 'Clock', keywords: 'time history' },
  { icon: 'shield', label: 'Shield', keywords: 'security safe' },
  { icon: 'inbox', label: 'Inbox', keywords: 'download import' },
  { icon: 'game', label: 'Game', keywords: 'play controller' },
  { icon: 'store', label: 'Store', keywords: 'shop market' },
  { icon: 'news', label: 'News', keywords: 'article paper' },
  { icon: 'mail', label: 'Mail', keywords: 'email message' },
  { icon: 'message', label: 'Message', keywords: 'chat comment' },
  { icon: 'ruler', label: 'Ruler', keywords: 'measure design' },
  { icon: 'brain', label: 'Brain', keywords: 'mind think' },
  { icon: 'fitness', label: 'Fitness', keywords: 'exercise gym' },
  { icon: 'food', label: 'Food', keywords: 'meal restaurant' },
  { icon: 'movie', label: 'Movie', keywords: 'film video' },
  { icon: 'location', label: 'Location', keywords: 'place pin map' },
  { icon: 'monitor', label: 'Monitor', keywords: 'desktop computer' },
  { icon: 'wifi', label: 'Wi-Fi', keywords: 'network signal' },
  { icon: 'sparkles', label: 'Sparkles', keywords: 'magic new' },
  { icon: 'music', label: 'Music', keywords: 'audio song' },
  { icon: 'code', label: 'Code', keywords: 'developer programming' },
  { icon: 'link', label: 'Link', keywords: 'url connection' },
  { icon: 'image', label: 'Image', keywords: 'photo picture' },
  { icon: 'video', label: 'Video', keywords: 'movie play' },
  { icon: 'file', label: 'File', keywords: 'attachment document' },
  { icon: 'users', label: 'People', keywords: 'team friends' },
  { icon: 'home', label: 'Home', keywords: 'house workspace' },
  { icon: 'settings', label: 'Settings', keywords: 'configure preferences' },
  { icon: 'heart', label: 'Heart', keywords: 'love favorite' },
  { icon: 'sun', label: 'Sun', keywords: 'light day' },
  { icon: 'moon', label: 'Moon', keywords: 'dark night' },
  { icon: 'arrow', label: 'Arrow', keywords: 'right direction' },
] as const;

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
  if (!value.startsWith('/covers/')) return value;
  const normalized = normalizeBundledCoverPath(value);
  // Cover images are also used as CSS background-image, which resolves relative
  // URLs against the document base. `file://` Electron pages can resolve a bare
  // `covers/...` against the drive root, so always hand back an absolute URL.
  const relative = normalized.slice(1);
  try { return new URL(relative, document.baseURI).toString(); } catch { return relative; }
}

export function isCoverGradient(value: string): boolean {
  return /^(linear|radial|conic)-gradient\(/i.test(value.trim());
}

export function isCoverSolidColor(value: string): boolean {
  return /^#([0-9a-f]{3,8})$/i.test(value.trim()) || /^rgb(a?)\(/i.test(value.trim());
}

/**
 * Renders any cover value (solid color, CSS gradient, `/covers/...`, `asset:...`, or URL)
 * uniformly so cards and previews never feed gradients/colors into `<img>`.
 */
export function PageCoverSurface({
  cover,
  coverPosition,
  className,
}: {
  cover: string;
  coverPosition?: string | null;
  className?: string;
}): React.ReactElement {
  const trimmed = cover.trim();
  if (isCoverSolidColor(trimmed)) {
    return <div className={className} style={{ width: '100%', height: '100%', backgroundColor: trimmed }} aria-hidden="true" />;
  }
  if (isCoverGradient(trimmed)) {
    return <div className={className} style={{ width: '100%', height: '100%', backgroundImage: trimmed }} aria-hidden="true" />;
  }
  return <AssetImage reference={coverUrl(trimmed)} alt="" className={className} style={{ objectPosition: coverPosition ?? 'center' }} />;
}

export function PageIcon({ name, size = 18 }: { name: string; size?: number }): React.ReactElement {
  if (!name || isBlockedEmoji(name)) return <span className="page-icon-empty" style={{ width: size, height: size }} aria-hidden="true" />;
  if (name.startsWith('asset:') || name.startsWith('https://') || name.startsWith('http://') || name.startsWith('data:image/')) {
    return <AssetImage reference={name} alt="" style={{ width: size, height: size, objectFit: 'cover', borderRadius: Math.max(2, size * 0.12) }} />;
  }
  if (/\p{Extended_Pictographic}/u.test(name)) {
    return (
      <span className="page-icon-emoji" style={{ fontSize: size, lineHeight: 1 }} aria-hidden="true">
        {name}
      </span>
    );
  }
  const vector = name.startsWith('icon:') ? name.slice(5).split(':') : null;
  if (vector) {
    const Icon = ICONS[vector[0] ?? ''] ?? FileText;
    const color = vector[1] && vector[1] !== 'default' ? vector[1] : 'currentColor';
    return <span className="page-icon-vector" style={{ width: size, height: size, color }}><Icon size={size} strokeWidth={1.7} aria-hidden="true" /></span>;
  }
  const Icon = ICONS[name] ?? FileText;
  return <span className="page-icon-vector" style={{ width: size, height: size }}><Icon size={size} strokeWidth={1.7} aria-hidden="true" /></span>;
}
