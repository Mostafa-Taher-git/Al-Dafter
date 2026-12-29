import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, LayoutGrid, Link as LinkIcon, Plus, PlusCircle, Search, Shuffle, Upload, X } from 'lucide-react';
import { loadFrimousseData, type FrimousseEmoji } from '@blocknote/core/emoji-data';
import { PAGE_ICON_OPTIONS, PAGE_VECTOR_ICONS, PageIcon } from './PageIcon';
import { emojiKey, isUnicodeEmoji, searchPickerEmojis, type SearchableEmojiItem } from './emoji-search';
import { uploadAsset } from '../assets';
import { deriveEmojiName, useCustomEmoji } from '../custom-emoji-context';
import { WorkspacePopover } from './RadixUI';
import { shouldAutoFocusInput } from '../viewport';
import { filterAllowedEmojis, isBlockedEmoji } from '../../shared/emoji-filter';

const EMOJI_CATEGORIES = [
  { id: 'recent', label: 'Recent', icon: '🕘', emojis: [] as string[] },
  { id: 'people', label: 'People & Body', icon: '😀', emojis: ['😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', '😍', '🥰', '😘', '😋', '😜', '🤪', '🤨', '🧐', '🤓', '😎', '🥳', '😏', '😒', '😞', '😔', '😟', '😕', '🙁', '😣', '😖', '😫', '😩', '🥺', '😢', '😭', '😤', '😠', '😡', '🤬', '😰', '😨', '😱', '😳', '🤗', '🤔', '🤭', '🤫', '🤥', '😶', '😐', '😑', '😬', '🙄', '😯', '😦', '😧', '😮', '😲', '🥱', '😴', '🤤', '😪', '😵', '🤐', '🥴', '🤢', '🤮', '🤧', '😷', '🤒', '🤕', '👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤌', '🤏', '✌️', '🤞', '🫶', '🤟', '🤘', '👈', '👉', '👆', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🙏', '💪', '🦾', '🫂'] },
  { id: 'nature', label: 'Animals & Nature', icon: '🌿', emojis: ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐻‍❄️', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧', '🐦', '🐤', '🦆', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴', '🦄', '🐝', '🪲', '🐛', '🦋', '🐌', '🐞', '🐢', '🐍', '🦎', '🐙', '🦑', '🦐', '🦀', '🐡', '🐠', '🐟', '🐬', '🐳', '🐋', '🦈', '🐊', '🐅', '🦓', '🦍', '🦧', '🐘', '🦛', '🦏', '🐪', '🦒', '🦘', '🐃', '🐂', '🐄', '🐎', '🐖', '🐏', '🐑', '🦙', '🐐', '🦌', '🐕', '🐩', '🦮', '🐈', '🐓', '🦃', '🦚', '🦜', '🦢', '🦩', '🕊️', '🐇', '🦝', '🦨', '🦡', '🦫', '🦦', '🦥', '🐁', '🐀', '🐿️', '🦔', '🌵', '🎄', '🌲', '🌳', '🌴', '🌱', '🌿', '☘️', '🍀', '🍁', '🍂', '🍃', '🌷', '🌹', '🌺', '🌸', '🌼', '🌻', '🌞', '🌝', '🌚', '🌙', '⭐', '🌟', '✨', '⚡', '🔥', '💧', '🌊'] },
  { id: 'food', label: 'Food & Drink', icon: '🍎', emojis: ['🍏', '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍈', '🍒', '🍑', '🥭', '🍍', '🥥', '🥝', '🍅', '🍆', '🥑', '🥦', '🥬', '🥒', '🌶️', '🌽', '🥕', '🧄', '🧅', '🥔', '🍠', '🥐', '🥯', '🍞', '🥖', '🥨', '🧀', '🥚', '🍳', '🧈', '🥞', '🧇', '🥓', '🍔', '🍟', '🍕', '🌭', '🥪', '🌮', '🌯', '🥙', '🧆', '🥗', '🥘', '🍝', '🍜', '🍲', '🍛', '🍣', '🍱', '🥟', '🍤', '🍙', '🍚', '🍘', '🍥', '🥠', '🍢', '🍡', '🍧', '🍨', '🍦', '🥧', '🧁', '🍰', '🎂', '🍮', '🍭', '🍬', '🍫', '🍿', '🍩', '🍪', '☕', '🍵', '🧋', '🥤', '🧃', '🍶', '🍺', '🍻', '🥂', '🍷', '🥃', '🍸', '🍹'] },
  { id: 'activities', label: 'Activities', icon: '⚽', emojis: ['⚽', '🏀', '🏈', '⚾', '🥎', '🎾', '🏐', '🏓', '🏸', '🥊', '🥋', '🎽', '🛹', '🛼', '🛷', '⛸️', '🥌', '🎿', '⛷️', '🏂', '🏋️', '🤼', '🤸', '⛹️', '🤺', '🤾', '🏌️', '🏇', '🧘', '🏄', '🏊', '🤽', '🚣', '🧗', '🚵', '🚴', '🏆', '🥇', '🥈', '🥉', '🏅', '🎖️', '🏵️', '🎗️', '🎫', '🎟️', '🎪', '🤹', '🎭', '🩰', '🎨', '🎬', '🎤', '🎧', '🎼', '🎹', '🥁', '🎷', '🎺', '🎸', '🪕', '🎻', '🎲', '♟️', '🎯', '🎳', '🎮', '🎰', '🧩'] },
  { id: 'travel', label: 'Travel & Places', icon: '🚗', emojis: ['🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🛻', '🚚', '🚛', '🚜', '🛵', '🚲', '🛴', '🚨', '🚔', '🚍', '🚘', '🚖', '🚡', '🚠', '🚟', '🚃', '🚋', '🚞', '🚝', '🚄', '🚅', '🚈', '🚂', '🚆', '🚇', '🚊', '🚉', '✈️', '🛫', '🛬', '🛩️', '💺', '🚀', '🛰️', '🚁', '🛶', '⛵', '🚤', '🛥️', '🛳️', '⛴️', '🚢', '⚓', '🪝', '⛽', '🚧', '🚦', '🚥', '🗺️', '🗺', '🧭', '🏔️', '⛰️', '🌋', '🗻', '🏕️', '🏖️', '🏜️', '🏝️', '🏞️', '🏟️', '🏛️', '🏗️', '🏘️', '🏚️', '🏠', '🏡', '🏢', '🏣', '🏤', '🏥', '🏦', '🏨', '🏪', '🏫', '🏬', '🏭', '🏯', '🏰', '🗼', '🗽', '⛪', '🕌', '🛕', '⛩️', '🕋', '⛲', '⛺', '🌁', '🌃', '🏙️', '🌄', '🌅', '🌆', '🌇', '🌉', '🎠', '🎡', '🎢', '💈', '🎪'] },
  { id: 'objects', label: 'Objects', icon: '💡', emojis: ['⌚', '📱', '📲', '💻', '⌨️', '🖥️', '🖨️', '🖱️', '🖲️', '💽', '💾', '💿', '📀', '🧮', '🎥', '📷', '📸', '📹', '📼', '🔍', '🔎', '🕯️', '💡', '🔦', '🏮', '🪔', '📔', '📕', '📖', '📗', '📘', '📙', '📚', '📓', '📒', '📃', '📜', '📄', '📰', '🗞️', '📑', '🔖', '🏷️', '💰', '🪙', '💴', '💵', '💶', '💷', '💸', '💳', '🧾', '✉️', '📧', '📨', '📩', '📤', '📥', '📦', '📫', '📪', '📬', '📭', '📮', '🗳️', '✏️', '✒️', '🖋️', '🖊️', '🖌️', '🖍️', '📝', '💼', '📁', '📂', '🗂️', '📅', '📆', '🗒️', '🗓️', '📇', '📈', '📉', '📊', '📋', '📌', '📍', '📎', '🖇️', '📏', '📐', '✂️', '🗃️', '🗄️', '🗑️', '🔒', '🔓', '🔏', '🔐', '🔑', '🗝️', '🔨', '🪓', '⛏️', '⚒️', '🛠️', '🗡️', '⚔️', '🛡️', '🏹', '🎯', '🪝', '🔧', '🔩', '⚙️', '🗜️', '⚖️', '🦯', '🔗', '⛓️', '🧰', '🧲', '⚗️', '🧪', '🧫', '🧬', '🔬', '🔭', '📡', '💉', '🩸', '💊', '🩹', '🩺', '🌡️', '🧹', '🧺', '🧻', '🚽', '🚿', '🛁', '🛀', '🧼', '🪥', '🪒', '🧴', '🧷', '🧯', '🛒'] },
  { id: 'symbols', label: 'Symbols', icon: '❤️', emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '☮️', '✝️', '☪️', '🕉️', '☸️', '☯️', '☦️', '⛎', '♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓', '🆔', '⚛️', '🉑', '☢️', '☣️', '📴', '📳', '🈶', '🈚', '🈸', '🈺', '🈷️', '✴️', '🆚', '💮', '🉐', '㊙️', '㊗️', '🈴', '🈵', '🈹', '🈲', '🅰️', '🅱️', '🆎', '🆑', '🅾️', '🆘', '❌', '⭕', '🛑', '⛔', '📛', '🚫', '💯', '💢', '♨️', '🚷', '🚯', '🚳', '🚱', '🔞', '📵', '❗', '❓', '‼️', '⁉️', '🔅', '🔆', '〽️', '⚠️', '🚸', '🔱', '⚜️', '🔰', '♻️', '✅', '🈯', '💹', '❇️', '✳️', '❎', '🌐', '💠', 'Ⓜ️', '🌀', '💤', '🏧', '🚾', '♿', '🅿️', '🛗', '🈳', '🈂️', '🛂', '🛃', '🛄', '🛅', '🚹', '🚺', '🚻', '🚼', '🚦', '🚧', '➰', '➿', '〰️', '✔️', '☑️', '🔘', '🔳', '🕐', '🕑', '🕒', '🕓', '🕔', '🕕', '🕖', '🕗', '🕘', '🕙', '🕚', '🕛'] },
  { id: 'flags', label: 'Flags', icon: '🏁', emojis: ['🏁', '🚩', '🎌', '🏴', '🏳️', '🏴‍☠️', '🇦🇱', '🇩🇿', '🇦🇷', '🇦🇲', '🇦🇺', '🇦🇹', '🇦🇿', '🇧🇭', '🇧🇩', '🇧🇾', '🇧🇪', '🇧🇿', '🇧🇯', '🇧🇹', '🇧🇴', '🇧🇦', '🇧🇼', '🇧🇷', '🇧🇳', '🇧🇬', '🇧🇫', '🇧🇮', '🇰🇭', '🇨🇲', '🇨🇦', '🇨🇻', '🇧🇶', '🇰🇾', '🇨🇫', '🇹🇩', '🇨🇱', '🇨🇳', '🇨🇴', '🇰🇲', '🇨🇬', '🇨🇩', '🇨🇷', '🇨🇮', '🇭🇷', '🇨🇺', '🇨🇼', '🇨🇾', '🇨🇿', '🇩🇰', '🇩🇯', '🇩🇲', '🇩🇴', '🇪🇨', '🇪🇬', '🇸🇻', '🇬🇶', '🇪🇷', '🇪🇪', '🇸🇿', '🇪🇹', '🇫🇰', '🇫🇴', '🇫🇯', '🇫🇮', '🇫🇷', '🇬🇫', '🇵🇫', '🇹🇫', '🇬🇦', '🇬🇲', '🇬🇪', '🇩🇪', '🇬🇭', '🇬🇮', '🇬🇷', '🇬🇱', '🇬🇵', '🇬🇺', '🇬🇹', '🇬🇬', '🇬🇳', '🇬🇼', '🇬🇾', '🇭🇹', '🇭🇳', '🇭🇰', '🇭🇺', '🇮🇸', '🇮🇳', '🇮🇩', '🇮🇷', '🇮🇶', '🇮🇪', '🇮🇲', '🇮🇹', '🇯🇲', '🇯🇵', '🇯🇪', '🇯🇴', '🇰🇿', '🇰🇪', '🇰🇮', '🇽🇰', '🇰🇼', '🇰🇬', '🇱🇦', '🇱🇻', '🇱🇧', '🇱🇸', '🇱🇷', '🇱🇾', '🇱🇮', '🇱🇹', '🇱🇺', '🇲🇴', '🇲🇬', '🇲🇼', '🇲🇾', '🇲🇻', '🇲🇱', '🇲🇹', '🇲🇭', '🇲🇶', '🇲🇷', '🇲🇺', '🇾🇹', '🇲🇽', '🇫🇲', '🇲🇩', '🇲🇨', '🇲🇳', '🇲🇪', '🇲🇦', '🇲🇿', '🇲🇲', '🇳🇦', '🇳🇷', '🇳🇵', '🇳🇱', '🇳🇨', '🇳🇿', '🇳🇮', '🇳🇪', '🇳🇬', '🇰🇵', '🇲🇰', '🇲🇵', '🇳🇴', '🇴🇲', '🇵🇰', '🇵🇼', '🇵🇸', '🇵🇦', '🇵🇬', '🇵🇾', '🇵🇪', '🇵🇭', '🇵🇱', '🇵🇹', '🇵🇷', '🇶🇦', '🇷🇪', '🇷🇴', '🇷🇺', '🇷🇼', '🇰🇳', '🇱🇨', '🇻🇨', '🇼🇸', '🇸🇲', '🇸🇹', '🇸🇦', '🇸🇳', '🇷🇸', '🇸🇨', '🇸🇱', '🇸🇬', '🇸🇰', '🇸🇮', '🇸🇧', '🇸🇴', '🇿🇦', '🇰🇷', '🇸🇸', '🇪🇸', '🇱🇰', '🇸🇩', '🇸🇷', '🇸🇪', '🇨🇭', '🇸🇾', '🇹🇼', '🇹🇯', '🇹🇿', '🇹🇭', '🇹🇱', '🇹🇬', '🇹🇴', '🇹🇹', '🇹🇳', '🇹🇷', '🇹🇲', '🇹🇻', '🇺🇬', '🇺🇦', '🇦🇪', '🇬🇧', '🇺🇸', '🇺🇾', '🇺🇿', '🇻🇺', '🇻🇦', '🇻🇪', '🇻🇳', '🇾🇪', '🇿🇲', '🇿🇼'] },
].map((cat) => ({ ...cat, emojis: filterAllowedEmojis(cat.emojis) }));

const SKIN_TONES = [
  { id: '', label: 'Default', modifier: '' },
  { id: 'light', label: 'Light', modifier: '🏻' },
  { id: 'medium-light', label: 'Medium-light', modifier: '🏼' },
  { id: 'medium', label: 'Medium', modifier: '🏽' },
  { id: 'medium-dark', label: 'Medium-dark', modifier: '🏾' },
  { id: 'dark', label: 'Dark', modifier: '🏿' },
];

const ICON_COLORS = [
  { id: 'default', label: 'Default', value: 'currentColor' },
  { id: 'gray', label: 'Gray', value: '#787774' },
  { id: 'brown', label: 'Brown', value: '#9f6b53' },
  { id: 'orange', label: 'Orange', value: '#d9730d' },
  { id: 'yellow', label: 'Yellow', value: '#cb912f' },
  { id: 'green', label: 'Green', value: '#448361' },
  { id: 'blue', label: 'Blue', value: '#337ea9' },
  { id: 'purple', label: 'Purple', value: '#9065b0' },
  { id: 'pink', label: 'Pink', value: '#c14c8a' },
  { id: 'red', label: 'Red', value: '#d44c47' },
];

const TONE_EMOJIS = new Set(['👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤌', '🤏', '✌️', '🤞', '🫶', '🤟', '🤘', '👈', '👉', '👆', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🙏', '💪', '🦾']);

const ALL_CATEGORY_EMOJIS: readonly string[] = Array.from(
  new Set(EMOJI_CATEGORIES.flatMap((cat) => cat.emojis)),
).filter((icon) => !isBlockedEmoji(icon));

const ARABIC_CHAR_RE = /[\u0600-\u06FF]/;

function readRecent(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem('al-dafter-recent-icons') ?? '[]');
    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && isUnicodeEmoji(item) && !isBlockedEmoji(item)).slice(0, 24)
      : [];
  } catch {
    return [];
  }
}

function remember(icon: string): void {
  if (!isUnicodeEmoji(icon) || isBlockedEmoji(icon)) return;
  try {
    localStorage.setItem('al-dafter-recent-icons', JSON.stringify([icon, ...readRecent().filter((item) => item !== icon)].slice(0, 24)));
  } catch {
    // Icon recents are optional; the selected icon is still persisted in the page.
  }
}

export function IconPicker({
  value,
  anchor,
  onSelect,
  onRemove,
  onClose,
  onError,
  ariaLabel = 'Choose page icon',
  initialTab = 'emoji',
  showRemove = true,
}: {
  value: string;
  anchor?: Element | { getBoundingClientRect: () => DOMRect } | null;
  onSelect: (icon: string) => void;
  onRemove: () => void;
  onClose: () => void;
  onError: (message: string) => void;
  ariaLabel?: string;
  initialTab?: 'emoji' | 'icons' | 'custom';
  showRemove?: boolean;
}): React.ReactElement {
  const { customEmojis, addCustomEmoji } = useCustomEmoji();
  const [tab, setTab] = useState<'emoji' | 'icons' | 'custom'>(initialTab);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('recent');
  const [skinTone, setSkinTone] = useState('');
  const [skinOpen, setSkinOpen] = useState(false);
  const [skinAnchor, setSkinAnchor] = useState<HTMLElement | null>(null);
  const [color, setColor] = useState('default');
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [pendingName, setPendingName] = useState('');
  const [saveToCustom, setSaveToCustom] = useState(true);
  const [link, setLink] = useState('');
  const [addingCustom, setAddingCustom] = useState(false);
  const [customDraftName, setCustomDraftName] = useState('');
  const [customDraftIcon, setCustomDraftIcon] = useState<string | null>(null);
  const [customSaving, setCustomSaving] = useState(false);
  const [enEmojiCatalog, setEnEmojiCatalog] = useState<readonly FrimousseEmoji[]>([]);
  const [arEmojiCatalog, setArEmojiCatalog] = useState<readonly FrimousseEmoji[]>([]);
  const [arLoading, setArLoading] = useState(false);
  const arLoadingRef = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const customFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (tab !== 'emoji') return;
    let active = true;
    void loadFrimousseData('en')
      .then((data) => { if (active) setEnEmojiCatalog(data.emojis); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [tab]);

  useEffect(() => {
    if (tab !== 'emoji' || arEmojiCatalog.length > 0 || arLoadingRef.current) return;
    const isArabicUi = typeof document !== 'undefined' && document.documentElement.lang.toLowerCase().startsWith('ar');
    if (!isArabicUi && !ARABIC_CHAR_RE.test(query)) return;
    arLoadingRef.current = true;
    setArLoading(true);
    let active = true;
    void loadFrimousseData('ar')
      .then((data) => { if (active) setArEmojiCatalog(data.emojis); })
      .catch(() => undefined)
      .finally(() => {
        arLoadingRef.current = false;
        if (active) setArLoading(false);
      });
    return () => { active = false; };
  }, [tab, query, arEmojiCatalog.length]);

  const catalogByKey = useMemo(() => {
    const map = new Map<string, FrimousseEmoji>();
    for (const entry of enEmojiCatalog) {
      if (isBlockedEmoji(entry.emoji)) continue;
      const key = emojiKey(entry.emoji);
      if (!map.has(key)) map.set(key, entry);
    }
    return map;
  }, [enEmojiCatalog]);

  const choose = (icon: string): void => {
    if (isBlockedEmoji(icon)) return;
    remember(icon);
    setRecent(readRecent());
    onSelect(icon);
    onClose();
  };

  const isSearching = query.trim().length > 0;

  const filteredEmojis = useMemo<SearchableEmojiItem[]>(() => {
    if (isSearching) {
      return searchPickerEmojis(query, enEmojiCatalog, arEmojiCatalog, {
        fallbackEmojis: ALL_CATEGORY_EMOJIS,
        labelHints: PAGE_ICON_OPTIONS,
        catalogByKey,
      });
    }
    const source = category === 'recent'
      ? recent.filter((item) => isUnicodeEmoji(item) && !isBlockedEmoji(item))
      : EMOJI_CATEGORIES.find((item) => item.id === category)?.emojis ?? [];
    const unique = Array.from(new Set([
      ...PAGE_ICON_OPTIONS.map((item) => item.icon).filter((item) => isUnicodeEmoji(item) && !isBlockedEmoji(item)),
      ...source,
    ])).filter((icon) => !isBlockedEmoji(icon));
    return unique.map((icon) => {
      const entry = catalogByKey.get(emojiKey(icon));
      const fallback = PAGE_ICON_OPTIONS.find((item) => item.icon === icon)?.label ?? '';
      return {
        icon,
        label: entry?.label || fallback || icon,
        skinToneVariations: entry?.skins as Partial<Record<string, string>> | undefined,
      };
    });
  }, [arEmojiCatalog, catalogByKey, category, enEmojiCatalog, isSearching, query, recent]);

  const filteredCustomEmojis = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    if (!normalized) return customEmojis;
    return customEmojis.filter((entry) => entry.name.toLowerCase().includes(normalized));
  }, [customEmojis, query]);

  const filteredIcons = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return PAGE_VECTOR_ICONS.filter((icon) => !normalized || icon.label.toLowerCase().includes(normalized) || icon.keywords.includes(normalized));
  }, [query]);

  const upload = async (file: File): Promise<void> => {
    setUploading(true);
    try {
      const reference = await uploadAsset(file, { maxDimension: 256, mime: 'image/webp', quality: 0.9 });
      setPending(reference);
      setPendingName(deriveEmojiName(file.name));
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setUploading(false);
    }
  };

  const uploadCustomDraft = async (file: File): Promise<void> => {
    setCustomSaving(true);
    try {
      const reference = await uploadAsset(file, { maxDimension: 128, mime: 'image/webp', quality: 0.9 });
      setCustomDraftIcon(reference);
      if (!customDraftName.trim()) setCustomDraftName(deriveEmojiName(file.name));
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setCustomSaving(false);
    }
  };

  const saveCustomDraft = async (): Promise<void> => {
    if (!customDraftIcon || customSaving) return;
    setCustomSaving(true);
    try {
      const created = await addCustomEmoji({ name: customDraftName || 'custom-emoji', icon: customDraftIcon });
      if (created) {
        setAddingCustom(false);
        setCustomDraftIcon(null);
        setCustomDraftName('');
        choose(created.icon);
      }
    } finally {
      setCustomSaving(false);
    }
  };

  const commitUploadTab = async (): Promise<void> => {
    if (!pending || uploading) return;
    if (saveToCustom && pending.startsWith('asset:')) {
      await addCustomEmoji({
        name: pendingName || 'custom-emoji',
        icon: pending,
        autoDeduplicate: true,
      });
    }
    choose(pending);
  };

  const applyLink = (): void => {
    const next = link.trim();
    if (!/^https?:\/\//i.test(next)) {
      onError('Enter a valid http or https image URL.');
      return;
    }
    setPending(next);
  };

  const pasteHandlersRef = useRef({ addingCustom, uploadCustomDraft, upload });
  pasteHandlersRef.current = { addingCustom, uploadCustomDraft, upload };

  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      const file = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith('image/'));
      if (!file) return;
      event.preventDefault();
      if (pasteHandlersRef.current.addingCustom) {
        void pasteHandlersRef.current.uploadCustomDraft(file);
      } else {
        setTab('custom');
        void pasteHandlersRef.current.upload(file);
      }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  const openAddCustom = (): void => {
    setTab('emoji');
    setAddingCustom(true);
    setCustomDraftIcon(null);
    setCustomDraftName('');
  };

  return (
    <WorkspacePopover
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      anchor={anchor ?? undefined}
      className="icon-picker"
      role="dialog"
      ariaLabel={ariaLabel}
      side="bottom"
      align="start"
      mobileSheet
      onOpenAutoFocus={(event) => {
        if (!shouldAutoFocusInput()) event.preventDefault();
      }}
    >
      <div className="icon-picker-tabs">
        <div className="icon-picker-tab-list" role="tablist" aria-label="Icon source">
          {(['emoji', 'icons', 'custom'] as const).map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={tab === item}
              className={tab === item ? 'is-active' : ''}
              onClick={() => { setTab(item); setQuery(''); setAddingCustom(false); }}
            >
              {item === 'emoji' ? 'Emojis' : item === 'icons' ? 'Icons' : 'Upload'}
            </button>
          ))}
        </div>
        {showRemove && <button type="button" className="icon-picker-remove" onClick={onRemove}>Remove</button>}
      </div>
      {tab !== 'custom' && !addingCustom && (
        <label className="icon-picker-search">
          <Search size={15} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter…" aria-label="Filter icons" autoFocus={shouldAutoFocusInput()} />
          {query && <button type="button" aria-label="Clear icon filter" onClick={() => setQuery('')}><X size={13} /></button>}
          <button
            type="button"
            aria-label="Random icon"
            title="Random"
            onClick={() => {
              if (tab === 'emoji') {
                const pool = filteredEmojis.length > 0 ? filteredEmojis.map((item) => item.icon) : ALL_CATEGORY_EMOJIS;
                choose(pool[Math.floor(Math.random() * pool.length)] ?? '✨');
              } else {
                choose(`icon:${filteredIcons[Math.floor(Math.random() * filteredIcons.length)]?.icon ?? 'star'}:${color}`);
              }
            }}
          >
            <Shuffle size={14} />
          </button>
          {tab === 'emoji' && (
            <button
              type="button"
              aria-label="Select skin tone"
              title="Select skin tone"
              aria-expanded={skinOpen}
              onClick={(event) => { setSkinAnchor(event.currentTarget); setSkinOpen((open) => !open); }}
            >
              ✋
            </button>
          )}
        </label>
      )}
      {tab === 'emoji' && addingCustom && (
        <div className="icon-picker-upload icon-picker-add-custom">
          <div className="icon-picker-section-title">Add custom emoji</div>
          <button type="button" className="icon-upload-dropzone is-compact" onClick={() => customFileInputRef.current?.click()} disabled={customSaving}>
            {customDraftIcon ? <PageIcon name={customDraftIcon} size={48} /> : <Upload size={22} />}
            <strong>{customSaving ? 'Uploading…' : customDraftIcon ? 'Choose another image' : 'Upload emoji image'}</strong>
            <span>PNG, JPG, GIF, or WebP · Ctrl+V to paste · synced across devices</span>
          </button>
          <label className="icon-custom-name-field">
            <span>Emoji name</span>
            <input
              value={customDraftName}
              onChange={(event) => setCustomDraftName(event.target.value)}
              placeholder="e.g. playstation"
              aria-label="Custom emoji name"
              maxLength={40}
              onKeyDown={(event) => { if (event.key === 'Enter' && customDraftIcon) { event.preventDefault(); void saveCustomDraft(); } }}
            />
          </label>
          <div className="icon-picker-upload-actions">
            <button type="button" className="secondary-button" onClick={() => setAddingCustom(false)}>Cancel</button>
            <button type="button" className="primary-button" disabled={!customDraftIcon || customSaving} onClick={() => void saveCustomDraft()}>
              <Check size={14} />Save
            </button>
          </div>
        </div>
      )}
      {tab === 'emoji' && !addingCustom && (
        <>
          {skinOpen && (
            <WorkspacePopover
              open
              onOpenChange={(open) => { if (!open) setSkinOpen(false); }}
              anchor={skinAnchor ?? undefined}
              className="icon-picker-skin-popover"
              role="group"
              ariaLabel="Select skin tone"
              side="bottom"
              align="end"
            >
              {SKIN_TONES.map((tone) => (
                <button
                  key={tone.id}
                  type="button"
                  aria-label={tone.label}
                  title={tone.label}
                  className={skinTone === tone.id ? 'is-active' : ''}
                  onClick={() => { setSkinTone(tone.id); setSkinOpen(false); }}
                >
                  ✋{tone.modifier}
                </button>
              ))}
            </WorkspacePopover>
          )}
          <div className="icon-picker-scroll">
            {(isSearching || category !== 'custom') && (
              <>
                <div className="icon-picker-section-title">
                  {isSearching ? 'Search results' : (EMOJI_CATEGORIES.find((item) => item.id === category)?.label ?? 'Emojis')}
                </div>
                {filteredEmojis.length > 0 ? (
                  <div className="icon-picker-grid" role="grid" aria-label="Emojis">
                    {filteredEmojis.map((item) => {
                      const modifier = SKIN_TONES.find((tone) => tone.id === skinTone)?.modifier ?? '';
                      const variation = skinTone ? item.skinToneVariations?.[skinTone] : undefined;
                      const candidate = variation && !isBlockedEmoji(variation)
                        ? variation
                        : (modifier && TONE_EMOJIS.has(item.icon) ? `${item.icon}${modifier}` : item.icon);
                      const displayed = isBlockedEmoji(candidate) ? item.icon : candidate;
                      const accessibleName = item.label && item.label !== displayed ? `${displayed} ${item.label}` : displayed;
                      return (
                        <button
                          key={emojiKey(item.icon)}
                          type="button"
                          role="gridcell"
                          aria-label={accessibleName}
                          title={item.label || displayed}
                          onClick={() => choose(displayed)}
                        >
                          {displayed}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="icon-picker-empty">{arLoading && ARABIC_CHAR_RE.test(query) ? 'Searching emojis…' : 'No matching emojis'}</div>
                )}
              </>
            )}
            <div className="icon-picker-custom-section" aria-label="Custom emojis">
              <div className="icon-picker-section-title">Custom</div>
              <div className="icon-picker-grid icon-picker-custom-grid" role="grid" aria-label="Custom emojis">
                <button
                  type="button"
                  role="gridcell"
                  className="icon-picker-custom-add"
                  aria-label="Add custom emoji"
                  title="Add custom emoji"
                  onClick={openAddCustom}
                >
                  <Plus size={16} />
                </button>
                {filteredCustomEmojis.map((entry) => (
                  <button
                    key={entry.name}
                    type="button"
                    role="gridcell"
                    className="icon-picker-custom-item"
                    aria-label={entry.name}
                    title={`:${entry.name}:`}
                    onClick={() => choose(entry.icon)}
                  >
                    <PageIcon name={entry.icon} size={22} />
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="icon-picker-bottom-bar">
            <div className="icon-picker-categories" role="tablist" aria-label="Emoji categories">
              {EMOJI_CATEGORIES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={category === item.id}
                  className={category === item.id ? 'is-active' : ''}
                  aria-label={item.label}
                  title={item.label}
                  onClick={() => { setCategory(item.id); if (query) setQuery(''); }}
                >
                  {item.icon}
                </button>
              ))}
              <button
                type="button"
                role="tab"
                aria-selected={category === 'custom'}
                className={`icon-picker-cat-vector ${category === 'custom' ? 'is-active' : ''}`}
                aria-label="Custom"
                title="Custom emojis"
                onClick={() => { setCategory('custom'); if (query) setQuery(''); }}
              >
                <LayoutGrid size={15} />
              </button>
            </div>
            <button
              type="button"
              className="icon-picker-cat-vector icon-picker-cat-add"
              aria-label="Add custom emoji shortcut"
              title="Add custom emoji"
              onClick={openAddCustom}
            >
              <PlusCircle size={15} />
            </button>
          </div>
        </>
      )}
      {tab === 'icons' && (
        <>
          <div className="icon-picker-subrow">
            <span>Icons</span>
            <div className="icon-picker-colors" role="group" aria-label="Icon color">
              {ICON_COLORS.map((item) => <button key={item.id} type="button" aria-label={item.label} title={item.label} aria-pressed={color === item.id} className={color === item.id ? 'is-active' : ''} style={{ color: item.value }} onClick={() => setColor(item.id)}><span /></button>)}
            </div>
          </div>
          <div className="icon-picker-grid icon-picker-grid-vectors" role="grid" aria-label="Icons">
            {filteredIcons.map((icon) => <button key={icon.icon} type="button" role="gridcell" aria-label={icon.label} title={icon.label} onClick={() => choose(`icon:${icon.icon}:${color}`)}><PageIcon name={`icon:${icon.icon}:${color}`} size={22} /></button>)}
          </div>
        </>
      )}
      {tab === 'custom' && (
        <div className="icon-picker-upload">
          <button type="button" className="icon-upload-dropzone" onClick={() => inputRef.current?.click()} disabled={uploading}>
            {pending ? <PageIcon name={pending} size={64} /> : <Upload size={26} />}
            <strong>{uploading ? 'Uploading…' : pending ? 'Choose a different image' : 'Upload an image'}</strong>
            <span>PNG, JPG, GIF, or WebP · Ctrl+V to paste · stored locally</span>
          </button>
          {pending && pending.startsWith('asset:') && (
            <div className="icon-upload-save-custom">
              <label className="icon-upload-save-toggle">
                <input type="checkbox" checked={saveToCustom} onChange={(event) => setSaveToCustom(event.target.checked)} />
                <span>Also save to workspace custom emojis</span>
              </label>
              {saveToCustom && (
                <input
                  value={pendingName}
                  onChange={(event) => setPendingName(event.target.value)}
                  placeholder="Emoji name"
                  aria-label="Uploaded emoji name"
                  maxLength={40}
                />
              )}
            </div>
          )}
          <div className="icon-upload-link"><LinkIcon size={14} /><input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Or paste an image link…" aria-label="Custom icon URL" dir="ltr" /><button type="button" className="secondary-button" onClick={applyLink}>Use link</button></div>
          <div className="icon-picker-upload-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="button" className="primary-button" disabled={!pending || uploading} onClick={() => void commitUploadTab()}><Check size={14} />Save</button></div>
        </div>
      )}
      <input ref={inputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp" tabIndex={-1} aria-label="Upload custom icon" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file); }} />
      <input ref={customFileInputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp" tabIndex={-1} aria-label="Upload custom emoji image" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void uploadCustomDraft(file); }} />
      {value && <span className="visually-hidden">Current icon: {value}</span>}
    </WorkspacePopover>
  );
}
