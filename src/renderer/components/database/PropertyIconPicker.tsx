import { useMemo, useState } from 'react';
import {
  Activity, AlarmClock, AlertCircle, Archive, ArrowDown, ArrowLeft, ArrowRight, ArrowUp, ArrowUpRight,
  Award, BadgeCheck, Banknote, BarChart3, Battery, Bell, Bookmark, BookOpen, Box, Briefcase, Bug, Building2,
  Calculator, Calendar, Camera, Car, Check, CheckCircle2, Circle, CircleDot, ClipboardList, Clock, Cloud,
  Code, Coffee, Coins, Compass, Cpu, CreditCard, Crown, Database, Diamond, DollarSign, Download, Edit3,
  Eye, File, FileText, Film, Filter, Flag, Flame, Folder, Gamepad2, Gauge, Gift, Globe, GraduationCap,
  Hash, Headphones, Heart, HelpCircle, Home, Image, Inbox, Info, Key, Landmark, Layers, LayoutGrid,
  Leaf, Lightbulb, Link, List, Lock, Mail, Map as MapIcon, MapPin, Megaphone, MessageCircle, Mic, Monitor, Moon,
  Music, Package, Palette, Paperclip, Percent, Phone, PieChart, PiggyBank, Pin, Plane, Play, Plus,
  Puzzle, Radio, Receipt, Repeat, Rocket, Scale, Scissors, Search, Send, Server, Settings, Share2,
  Shield, ShoppingBag, ShoppingCart, Shuffle, Sigma, Sliders, Smile, Sparkles, Star, Store, Sun,
  Table2, Tag, Target, Terminal, ThumbsUp, Ticket, Timer, Trash2, TrendingUp, Trophy, Truck, Tv,
  Umbrella, Upload, User, Users, Utensils, Video, Wallet, Watch, Wifi, Wrench, X, Zap,
  type LucideIcon,
} from 'lucide-react';
import { WorkspacePopover } from '../RadixUI';
import { shouldAutoFocusInput } from '../../viewport';

export interface PropertyIconEntry {
  id: string;
  label: string;
  keywords: string;
  category: 'general' | 'finance' | 'people' | 'objects' | 'symbols';
  Icon: LucideIcon;
}

export const PROPERTY_ICON_CATALOG: readonly PropertyIconEntry[] = [
  // General
  { id: 'hash', label: 'Hash', keywords: 'number amount count', category: 'general', Icon: Hash },
  { id: 'list', label: 'List', keywords: 'items select multi', category: 'general', Icon: List },
  { id: 'circle-dot', label: 'Status', keywords: 'state progress dot', category: 'general', Icon: CircleDot },
  { id: 'calendar', label: 'Calendar', keywords: 'date schedule time', category: 'general', Icon: Calendar },
  { id: 'file-text', label: 'Document', keywords: 'text note page', category: 'general', Icon: FileText },
  { id: 'tag', label: 'Tag', keywords: 'category label', category: 'general', Icon: Tag },
  { id: 'bookmark', label: 'Bookmark', keywords: 'save mark', category: 'general', Icon: Bookmark },
  { id: 'flag', label: 'Flag', keywords: 'priority milestone', category: 'general', Icon: Flag },
  { id: 'star', label: 'Star', keywords: 'favorite rating', category: 'general', Icon: Star },
  { id: 'heart', label: 'Heart', keywords: 'like love', category: 'general', Icon: Heart },
  { id: 'check-circle', label: 'Check', keywords: 'done complete verify', category: 'general', Icon: CheckCircle2 },
  { id: 'clock', label: 'Clock', keywords: 'time duration', category: 'general', Icon: Clock },
  { id: 'alarm', label: 'Alarm', keywords: 'reminder alert', category: 'general', Icon: AlarmClock },
  { id: 'timer', label: 'Timer', keywords: 'stopwatch', category: 'general', Icon: Timer },
  { id: 'pin', label: 'Pin', keywords: 'sticky freeze', category: 'general', Icon: Pin },
  { id: 'link', label: 'Link', keywords: 'url web', category: 'general', Icon: Link },
  { id: 'paperclip', label: 'Attachment', keywords: 'file media', category: 'general', Icon: Paperclip },
  { id: 'folder', label: 'Folder', keywords: 'group directory', category: 'general', Icon: Folder },
  { id: 'layers', label: 'Layers', keywords: 'stack level', category: 'general', Icon: Layers },
  { id: 'grid', label: 'Grid', keywords: 'layout matrix', category: 'general', Icon: LayoutGrid },
  { id: 'table', label: 'Table', keywords: 'sheet database', category: 'general', Icon: Table2 },
  { id: 'database', label: 'Database', keywords: 'storage data', category: 'general', Icon: Database },
  { id: 'clipboard', label: 'Checklist', keywords: 'tasks todo', category: 'general', Icon: ClipboardList },
  { id: 'archive', label: 'Archive', keywords: 'box store', category: 'general', Icon: Archive },
  // Finance & Data
  { id: 'dollar', label: 'Dollar', keywords: 'money price cost currency budget', category: 'finance', Icon: DollarSign },
  { id: 'coins', label: 'Coins', keywords: 'money cash wealth', category: 'finance', Icon: Coins },
  { id: 'banknote', label: 'Banknote', keywords: 'bill payment cash', category: 'finance', Icon: Banknote },
  { id: 'credit-card', label: 'Card', keywords: 'credit debit pay', category: 'finance', Icon: CreditCard },
  { id: 'wallet', label: 'Wallet', keywords: 'budget expense', category: 'finance', Icon: Wallet },
  { id: 'piggy-bank', label: 'Savings', keywords: 'save investment', category: 'finance', Icon: PiggyBank },
  { id: 'receipt', label: 'Receipt', keywords: 'invoice expense', category: 'finance', Icon: Receipt },
  { id: 'percent', label: 'Percent', keywords: 'rate tax discount', category: 'finance', Icon: Percent },
  { id: 'calculator', label: 'Calculator', keywords: 'math formula', category: 'finance', Icon: Calculator },
  { id: 'sigma', label: 'Formula', keywords: 'sum total math', category: 'finance', Icon: Sigma },
  { id: 'bar-chart', label: 'Bar chart', keywords: 'analytics metric stats', category: 'finance', Icon: BarChart3 },
  { id: 'pie-chart', label: 'Pie chart', keywords: 'share ratio', category: 'finance', Icon: PieChart },
  { id: 'trending-up', label: 'Growth', keywords: 'trend chart stock', category: 'finance', Icon: TrendingUp },
  { id: 'activity', label: 'Activity', keywords: 'pulse health', category: 'finance', Icon: Activity },
  { id: 'gauge', label: 'Gauge', keywords: 'speed score meter', category: 'finance', Icon: Gauge },
  { id: 'scale', label: 'Balance', keywords: 'weight compare', category: 'finance', Icon: Scale },
  { id: 'shopping-cart', label: 'Cart', keywords: 'buy order shop', category: 'finance', Icon: ShoppingCart },
  { id: 'shopping-bag', label: 'Shopping', keywords: 'retail purchase', category: 'finance', Icon: ShoppingBag },
  { id: 'store', label: 'Store', keywords: 'shop market', category: 'finance', Icon: Store },
  { id: 'landmark', label: 'Bank', keywords: 'finance institution', category: 'finance', Icon: Landmark },
  // People & Communication
  { id: 'user', label: 'Person', keywords: 'owner assignee author', category: 'people', Icon: User },
  { id: 'users', label: 'People', keywords: 'team group', category: 'people', Icon: Users },
  { id: 'smile', label: 'Smile', keywords: 'mood happy', category: 'people', Icon: Smile },
  { id: 'thumbs-up', label: 'Approve', keywords: 'like yes good', category: 'people', Icon: ThumbsUp },
  { id: 'message', label: 'Comment', keywords: 'chat note discussion', category: 'people', Icon: MessageCircle },
  { id: 'mail', label: 'Email', keywords: 'contact inbox', category: 'people', Icon: Mail },
  { id: 'phone', label: 'Phone', keywords: 'call contact', category: 'people', Icon: Phone },
  { id: 'send', label: 'Send', keywords: 'publish share', category: 'people', Icon: Send },
  { id: 'megaphone', label: 'Announce', keywords: 'marketing campaign', category: 'people', Icon: Megaphone },
  { id: 'bell', label: 'Notification', keywords: 'alert reminder', category: 'people', Icon: Bell },
  { id: 'badge-check', label: 'Verified', keywords: 'approved quality', category: 'people', Icon: BadgeCheck },
  { id: 'award', label: 'Award', keywords: 'prize medal', category: 'people', Icon: Award },
  { id: 'trophy', label: 'Trophy', keywords: 'winner goal', category: 'people', Icon: Trophy },
  { id: 'crown', label: 'Crown', keywords: 'top vip priority', category: 'people', Icon: Crown },
  { id: 'graduation', label: 'Education', keywords: 'study course school', category: 'people', Icon: GraduationCap },
  { id: 'briefcase', label: 'Work', keywords: 'job career project', category: 'people', Icon: Briefcase },
  // Objects & Places
  { id: 'home', label: 'Home', keywords: 'house personal', category: 'objects', Icon: Home },
  { id: 'building', label: 'Office', keywords: 'company building', category: 'objects', Icon: Building2 },
  { id: 'map-pin', label: 'Location', keywords: 'place address', category: 'objects', Icon: MapPin },
  { id: 'map', label: 'Map', keywords: 'travel region', category: 'objects', Icon: MapIcon },
  { id: 'globe', label: 'Globe', keywords: 'world web country', category: 'objects', Icon: Globe },
  { id: 'compass', label: 'Compass', keywords: 'direction explore', category: 'objects', Icon: Compass },
  { id: 'car', label: 'Car', keywords: 'transport vehicle', category: 'objects', Icon: Car },
  { id: 'plane', label: 'Travel', keywords: 'flight trip', category: 'objects', Icon: Plane },
  { id: 'truck', label: 'Delivery', keywords: 'shipping logistics', category: 'objects', Icon: Truck },
  { id: 'package', label: 'Package', keywords: 'product box', category: 'objects', Icon: Package },
  { id: 'box', label: 'Box', keywords: 'item inventory', category: 'objects', Icon: Box },
  { id: 'gift', label: 'Gift', keywords: 'bonus reward', category: 'objects', Icon: Gift },
  { id: 'ticket', label: 'Ticket', keywords: 'issue event pass', category: 'objects', Icon: Ticket },
  { id: 'coffee', label: 'Coffee', keywords: 'break cafe', category: 'objects', Icon: Coffee },
  { id: 'utensils', label: 'Food', keywords: 'meal dining restaurant', category: 'objects', Icon: Utensils },
  { id: 'leaf', label: 'Nature', keywords: 'eco green plant', category: 'objects', Icon: Leaf },
  { id: 'book', label: 'Book', keywords: 'reading library', category: 'objects', Icon: BookOpen },
  { id: 'lightbulb', label: 'Idea', keywords: 'tip insight', category: 'objects', Icon: Lightbulb },
  { id: 'flame', label: 'Hot', keywords: 'fire streak urgent', category: 'objects', Icon: Flame },
  { id: 'zap', label: 'Energy', keywords: 'fast power bolt', category: 'objects', Icon: Zap },
  { id: 'rocket', label: 'Launch', keywords: 'ship release startup', category: 'objects', Icon: Rocket },
  { id: 'target', label: 'Goal', keywords: 'objective okr', category: 'objects', Icon: Target },
  { id: 'palette', label: 'Design', keywords: 'color art style', category: 'objects', Icon: Palette },
  { id: 'camera', label: 'Photo', keywords: 'camera media', category: 'objects', Icon: Camera },
  { id: 'image', label: 'Image', keywords: 'picture media', category: 'objects', Icon: Image },
  { id: 'film', label: 'Movie', keywords: 'cinema video', category: 'objects', Icon: Film },
  { id: 'video', label: 'Video', keywords: 'clip recording', category: 'objects', Icon: Video },
  { id: 'music', label: 'Music', keywords: 'audio song', category: 'objects', Icon: Music },
  { id: 'headphones', label: 'Audio', keywords: 'podcast listen', category: 'objects', Icon: Headphones },
  { id: 'mic', label: 'Mic', keywords: 'voice record', category: 'objects', Icon: Mic },
  { id: 'gamepad', label: 'Gaming', keywords: 'fun play entertainment', category: 'objects', Icon: Gamepad2 },
  { id: 'tv', label: 'TV', keywords: 'show media', category: 'objects', Icon: Tv },
  { id: 'monitor', label: 'Computer', keywords: 'desktop screen', category: 'objects', Icon: Monitor },
  { id: 'cpu', label: 'Tech', keywords: 'chip hardware', category: 'objects', Icon: Cpu },
  { id: 'code', label: 'Code', keywords: 'dev programming', category: 'objects', Icon: Code },
  { id: 'terminal', label: 'Terminal', keywords: 'cli script', category: 'objects', Icon: Terminal },
  { id: 'bug', label: 'Bug', keywords: 'defect error issue', category: 'objects', Icon: Bug },
  { id: 'server', label: 'Server', keywords: 'infra host', category: 'objects', Icon: Server },
  { id: 'cloud', label: 'Cloud', keywords: 'weather sync', category: 'objects', Icon: Cloud },
  { id: 'wifi', label: 'Network', keywords: 'signal internet', category: 'objects', Icon: Wifi },
  { id: 'wrench', label: 'Tool', keywords: 'fix maintenance', category: 'objects', Icon: Wrench },
  { id: 'scissors', label: 'Cut', keywords: 'trim edit', category: 'objects', Icon: Scissors },
  { id: 'watch', label: 'Watch', keywords: 'time schedule', category: 'objects', Icon: Watch },
  { id: 'umbrella', label: 'Insurance', keywords: 'rain cover', category: 'objects', Icon: Umbrella },
  { id: 'puzzle', label: 'Plugin', keywords: 'integration module', category: 'objects', Icon: Puzzle },
  { id: 'battery', label: 'Battery', keywords: 'charge level', category: 'objects', Icon: Battery },
  { id: 'radio', label: 'Broadcast', keywords: 'channel', category: 'objects', Icon: Radio },
  { id: 'file', label: 'File', keywords: 'attachment', category: 'objects', Icon: File },
  { id: 'inbox', label: 'Inbox', keywords: 'incoming', category: 'objects', Icon: Inbox },
  // Symbols & Controls
  { id: 'lock', label: 'Lock', keywords: 'private security', category: 'symbols', Icon: Lock },
  { id: 'key', label: 'Key', keywords: 'secret access', category: 'symbols', Icon: Key },
  { id: 'shield', label: 'Shield', keywords: 'security safe', category: 'symbols', Icon: Shield },
  { id: 'eye', label: 'Visibility', keywords: 'view watch', category: 'symbols', Icon: Eye },
  { id: 'info', label: 'Info', keywords: 'details description', category: 'symbols', Icon: Info },
  { id: 'help', label: 'Question', keywords: 'help faq', category: 'symbols', Icon: HelpCircle },
  { id: 'alert', label: 'Alert', keywords: 'warning attention', category: 'symbols', Icon: AlertCircle },
  { id: 'settings', label: 'Settings', keywords: 'config gear', category: 'symbols', Icon: Settings },
  { id: 'sliders', label: 'Sliders', keywords: 'options tune', category: 'symbols', Icon: Sliders },
  { id: 'filter', label: 'Filter', keywords: 'funnel sieve', category: 'symbols', Icon: Filter },
  { id: 'edit', label: 'Edit', keywords: 'pencil write', category: 'symbols', Icon: Edit3 },
  { id: 'sparkles', label: 'Sparkles', keywords: 'highlight special', category: 'symbols', Icon: Sparkles },
  { id: 'diamond', label: 'Diamond', keywords: 'gem premium', category: 'symbols', Icon: Diamond },
  { id: 'sun', label: 'Sun', keywords: 'day light', category: 'symbols', Icon: Sun },
  { id: 'moon', label: 'Moon', keywords: 'night dark', category: 'symbols', Icon: Moon },
  { id: 'repeat', label: 'Repeat', keywords: 'recurring cycle', category: 'symbols', Icon: Repeat },
  { id: 'play', label: 'Play', keywords: 'start run', category: 'symbols', Icon: Play },
  { id: 'share', label: 'Share', keywords: 'connect export', category: 'symbols', Icon: Share2 },
  { id: 'upload', label: 'Upload', keywords: 'import push', category: 'symbols', Icon: Upload },
  { id: 'download', label: 'Download', keywords: 'export save', category: 'symbols', Icon: Download },
  { id: 'trash', label: 'Trash', keywords: 'delete remove', category: 'symbols', Icon: Trash2 },
  { id: 'arrow-right', label: 'Arrow right', keywords: 'next forward', category: 'symbols', Icon: ArrowRight },
  { id: 'arrow-left', label: 'Arrow left', keywords: 'back previous', category: 'symbols', Icon: ArrowLeft },
  { id: 'arrow-up', label: 'Arrow up', keywords: 'increase rise', category: 'symbols', Icon: ArrowUp },
  { id: 'arrow-down', label: 'Arrow down', keywords: 'decrease drop', category: 'symbols', Icon: ArrowDown },
  { id: 'arrow-up-right', label: 'Relation', keywords: 'external link', category: 'symbols', Icon: ArrowUpRight },
  { id: 'circle', label: 'Circle', keywords: 'shape dot', category: 'symbols', Icon: Circle },
  { id: 'plus', label: 'Plus', keywords: 'add new', category: 'symbols', Icon: Plus },
  { id: 'check', label: 'Checkmark', keywords: 'ok yes', category: 'symbols', Icon: Check },
];

const ICON_BY_ID = new Map(PROPERTY_ICON_CATALOG.map((entry) => [entry.id, entry.Icon]));

const CATEGORIES: ReadonlyArray<{ id: PropertyIconEntry['category']; label: string; Icon: LucideIcon }> = [
  { id: 'general', label: 'General', Icon: LayoutGrid },
  { id: 'finance', label: 'Finance & Data', Icon: DollarSign },
  { id: 'people', label: 'People', Icon: Smile },
  { id: 'objects', label: 'Objects', Icon: Box },
  { id: 'symbols', label: 'Symbols', Icon: Circle },
];

/** Renders a column's custom property icon (`prop:<id>` or `icon:<id>`), returning null if unrecognized. */
export function PropertyIconGlyph({ icon, size = 15 }: { icon?: string; size?: number }): React.ReactElement | null {
  if (!icon) return null;
  const cleaned = icon.startsWith('prop:') ? icon.slice(5) : icon.startsWith('icon:') ? icon.slice(5).split(':')[0] ?? '' : icon;
  const Icon = ICON_BY_ID.get(cleaned);
  if (!Icon) return null;
  return <Icon size={size} strokeWidth={1.75} aria-hidden="true" />;
}

export interface PropertyIconPickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  anchor?: Element | { getBoundingClientRect: () => DOMRect } | null;
  value?: string;
  onSelect: (iconToken: string) => void;
  onRemove: () => void;
}

/**
 * Notion-style monochrome vector Icon Picker for database & EX Table column headers
 * (`Icon` | `Remove`, `Filter...` search + randomizer, categorized grid, bottom category strip).
 */
export function PropertyIconPicker({
  open,
  onOpenChange,
  anchor,
  value,
  onSelect,
  onRemove,
}: PropertyIconPickerProps): React.ReactElement {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<PropertyIconEntry['category']>('general');

  const trimmed = query.trim().toLowerCase();
  const visibleIcons = useMemo(() => {
    if (trimmed) {
      return PROPERTY_ICON_CATALOG.filter((entry) =>
        entry.label.toLowerCase().includes(trimmed)
        || entry.id.includes(trimmed)
        || entry.keywords.includes(trimmed),
      );
    }
    return PROPERTY_ICON_CATALOG.filter((entry) => entry.category === category);
  }, [trimmed, category]);

  const currentId = value?.startsWith('prop:') ? value.slice(5) : value?.startsWith('icon:') ? value.slice(5).split(':')[0] : value;

  return (
    <WorkspacePopover
      open={open}
      onOpenChange={onOpenChange}
      anchor={anchor ?? undefined}
      className="prop-icon-picker"
      role="dialog"
      ariaLabel="Choose property icon"
      side="bottom"
      align="start"
      sideOffset={6}
      mobileSheet
    >
      <div className="prop-icon-picker-header">
        <span className="prop-icon-picker-tab">Icon</span>
        <button
          type="button"
          className="prop-icon-picker-remove"
          onClick={() => {
            onRemove();
            onOpenChange(false);
          }}
        >
          Remove
        </button>
      </div>
      <div className="prop-icon-picker-search">
        <Search size={14} aria-hidden="true" />
        <input
          autoFocus={shouldAutoFocusInput()}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Filter..."
          aria-label="Filter property icons"
        />
        {query && (
          <button type="button" className="prop-icon-picker-clear" aria-label="Clear icon filter" onClick={() => setQuery('')}>
            <X size={13} />
          </button>
        )}
        <button
          type="button"
          className="prop-icon-picker-shuffle"
          aria-label="Random icon"
          title="Random icon"
          onClick={() => {
            const pool = visibleIcons.length > 0 ? visibleIcons : PROPERTY_ICON_CATALOG;
            const picked = pool[Math.floor(Math.random() * pool.length)];
            if (picked) {
              onSelect(`prop:${picked.id}`);
              onOpenChange(false);
            }
          }}
        >
          <Shuffle size={14} />
        </button>
      </div>
      <div className="prop-icon-picker-section-title">
        {trimmed ? 'Search results' : (CATEGORIES.find((item) => item.id === category)?.label ?? 'Icons')}
      </div>
      <div className="prop-icon-picker-grid" role="grid" aria-label="Property icons">
        {visibleIcons.map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            role="gridcell"
            className={`prop-icon-picker-cell${currentId === id ? ' is-selected' : ''}`}
            aria-label={label}
            title={label}
            onClick={() => {
              onSelect(`prop:${id}`);
              onOpenChange(false);
            }}
          >
            <Icon size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        ))}
        {visibleIcons.length === 0 && <div className="prop-icon-picker-empty">No matching icons</div>}
      </div>
      {!trimmed && (
        <div className="prop-icon-picker-footer" role="tablist" aria-label="Icon categories">
          {CATEGORIES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={category === id}
              aria-label={label}
              title={label}
              className={`prop-icon-picker-cat${category === id ? ' is-active' : ''}`}
              onClick={() => setCategory(id)}
            >
              <Icon size={15} />
            </button>
          ))}
        </div>
      )}
    </WorkspacePopover>
  );
}
