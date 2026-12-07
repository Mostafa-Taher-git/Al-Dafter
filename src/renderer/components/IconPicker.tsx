import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Link as LinkIcon, Search, Shuffle, Upload, X } from 'lucide-react';
import { PAGE_ICON_OPTIONS, PAGE_VECTOR_ICONS, PageIcon } from './PageIcon';
import { uploadAsset } from '../assets';
import { NotionPopover } from './RadixUI';

const EMOJI_CATEGORIES = [
  { id: 'recent', label: 'Recent', icon: '🕘', emojis: [] as string[] },
  { id: 'people', label: 'People & Body', icon: '😀', emojis: ['😀', '😃', '😄', '😁', '😆', '😅', '😂', '🤣', '😊', '😇', '🙂', '🙃', '😉', '😍', '🥰', '😘', '😋', '😜', '🤪', '🤨', '🧐', '🤓', '😎', '🥳', '😏', '😒', '😞', '😔', '😟', '😕', '🙁', '😣', '😖', '😫', '😩', '🥺', '😢', '😭', '😤', '😠', '😡', '🤬', '😰', '😨', '😱', '😳', '🤗', '🤔', '🤭', '🤫', '🤥', '😶', '😐', '😑', '😬', '🙄', '😯', '😦', '😧', '😮', '😲', '🥱', '😴', '🤤', '😪', '😵', '🤐', '🥴', '🤢', '🤮', '🤧', '😷', '🤒', '🤕', '👋', '🤚', '🖐️', '✋', '🖖', '👌', '🤌', '🤏', '✌️', '🤞', '🫶', '🤟', '🤘', '👈', '👉', '👆', '👇', '☝️', '👍', '👎', '✊', '👊', '🤛', '🤜', '👏', '🙌', '👐', '🤲', '🙏', '💪', '🦾', '🫂'] },
  { id: 'nature', label: 'Animals & Nature', icon: '🌿', emojis: ['🐶', '🐱', '🐭', '🐹', '🐰', '🦊', '🐻', '🐼', '🐻‍❄️', '🐨', '🐯', '🦁', '🐮', '🐷', '🐸', '🐵', '🐔', '🐧', '🐦', '🐤', '🦆', '🦅', '🦉', '🦇', '🐺', '🐗', '🐴', '🦄', '🐝', '🪲', '🐛', '🦋', '🐌', '🐞', '🐢', '🐍', '🦎', '🐙', '🦑', '🦐', '🦀', '🐡', '🐠', '🐟', '🐬', '🐳', '🐋', '🦈', '🐊', '🐅', '🦓', '🦍', '🦧', '🐘', '🦛', '🦏', '🐪', '🦒', '🦘', '🐃', '🐂', '🐄', '🐎', '🐖', '🐏', '🐑', '🦙', '🐐', '🦌', '🐕', '🐩', '🦮', '🐈', '🐓', '🦃', '🦚', '🦜', '🦢', '🦩', '🕊️', '🐇', '🦝', '🦨', '🦡', '🦫', '🦦', '🦥', '🐁', '🐀', '🐿️', '🦔', '🌵', '🎄', '🌲', '🌳', '🌴', '🌱', '🌿', '☘️', '🍀', '🍁', '🍂', '🍃', '🌷', '🌹', '🌺', '🌸', '🌼', '🌻', '🌞', '🌝', '🌚', '🌙', '⭐', '🌟', '✨', '⚡', '🔥', '💧', '🌊'] },
  { id: 'food', label: 'Food & Drink', icon: '🍎', emojis: ['🍏', '🍎', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍈', '🍒', '🍑', '🥭', '🍍', '🥥', '🥝', '🍅', '🍆', '🥑', '🥦', '🥬', '🥒', '🌶️', '🌽', '🥕', '🧄', '🧅', '🥔', '🍠', '🥐', '🥯', '🍞', '🥖', '🥨', '🧀', '🥚', '🍳', '🧈', '🥞', '🧇', '🥓', '🍔', '🍟', '🍕', '🌭', '🥪', '🌮', '🌯', '🥙', '🧆', '🥗', '🥘', '🍝', '🍜', '🍲', '🍛', '🍣', '🍱', '🥟', '🍤', '🍙', '🍚', '🍘', '🍥', '🥠', '🍢', '🍡', '🍧', '🍨', '🍦', '🥧', '🧁', '🍰', '🎂', '🍮', '🍭', '🍬', '🍫', '🍿', '🍩', '🍪', '☕', '🍵', '🧋', '🥤', '🧃', '🍶', '🍺', '🍻', '🥂', '🍷', '🥃', '🍸', '🍹'] },
  { id: 'activities', label: 'Activities', icon: '⚽', emojis: ['⚽', '🏀', '🏈', '⚾', '🥎', '🎾', '🏐', '🏓', '🏸', '🥊', '🥋', '🎽', '🛹', '🛼', '🛷', '⛸️', '🥌', '🎿', '⛷️', '🏂', '🏋️', '🤼', '🤸', '⛹️', '🤺', '🤾', '🏌️', '🏇', '🧘', '🏄', '🏊', '🤽', '🚣', '🧗', '🚵', '🚴', '🏆', '🥇', '🥈', '🥉', '🏅', '🎖️', '🏵️', '🎗️', '🎫', '🎟️', '🎪', '🤹', '🎭', '🩰', '🎨', '🎬', '🎤', '🎧', '🎼', '🎹', '🥁', '🎷', '🎺', '🎸', '🪕', '🎻', '🎲', '♟️', '🎯', '🎳', '🎮', '🎰', '🧩'] },
  { id: 'travel', label: 'Travel & Places', icon: '🚗', emojis: ['🚗', '🚕', '🚙', '🚌', '🚎', '🏎️', '🚓', '🚑', '🚒', '🚐', '🛻', '🚚', '🚛', '🚜', '🛵', '🚲', '🛴', '🚨', '🚔', '🚍', '🚘', '🚖', '🚡', '🚠', '🚟', '🚃', '🚋', '🚞', '🚝', '🚄', '🚅', '🚈', '🚂', '🚆', '🚇', '🚊', '🚉', '✈️', '🛫', '🛬', '🛩️', '💺', '🚀', '🛰️', '🚁', '🛶', '⛵', '🚤', '🛥️', '🛳️', '⛴️', '🚢', '⚓', '🪝', '⛽', '🚧', '🚦', '🚥', '🗺️', '🗺', '🧭', '🏔️', '⛰️', '🌋', '🗻', '🏕️', '🏖️', '🏜️', '🏝️', '🏞️', '🏟️', '🏛️', '🏗️', '🏘️', '🏚️', '🏠', '🏡', '🏢', '🏣', '🏤', '🏥', '🏦', '🏨', '🏪', '🏫', '🏬', '🏭', '🏯', '🏰', '🗼', '🗽', '⛪', '🕌', '🛕', '🕍', '⛩️', '🕋', '⛲', '⛺', '🌁', '🌃', '🏙️', '🌄', '🌅', '🌆', '🌇', '🌉', '🎠', '🎡', '🎢', '💈', '🎪'] },
  { id: 'objects', label: 'Objects', icon: '💡', emojis: ['⌚', '📱', '📲', '💻', '⌨️', '🖥️', '🖨️', '🖱️', '🖲️', '💽', '💾', '💿', '📀', '🧮', '🎥', '📷', '📸', '📹', '📼', '🔍', '🔎', '🕯️', '💡', '🔦', '🏮', '🪔', '📔', '📕', '📖', '📗', '📘', '📙', '📚', '📓', '📒', '📃', '📜', '📄', '📰', '🗞️', '📑', '🔖', '🏷️', '💰', '🪙', '💴', '💵', '💶', '💷', '💸', '💳', '🧾', '✉️', '📧', '📨', '📩', '📤', '📥', '📦', '📫', '📪', '📬', '📭', '📮', '🗳️', '✏️', '✒️', '🖋️', '🖊️', '🖌️', '🖍️', '📝', '💼', '📁', '📂', '🗂️', '📅', '📆', '🗒️', '🗓️', '📇', '📈', '📉', '📊', '📋', '📌', '📍', '📎', '🖇️', '📏', '📐', '✂️', '🗃️', '🗄️', '🗑️', '🔒', '🔓', '🔏', '🔐', '🔑', '🗝️', '🔨', '🪓', '⛏️', '⚒️', '🛠️', '🗡️', '⚔️', '🛡️', '🏹', '🎯', '🪝', '🔧', '🔩', '⚙️', '🗜️', '⚖️', '🦯', '🔗', '⛓️', '🧰', '🧲', '⚗️', '🧪', '🧫', '🧬', '🔬', '🔭', '📡', '💉', '🩸', '💊', '🩹', '🩺', '🌡️', '🧹', '🧺', '🧻', '🚽', '🚿', '🛁', '🛀', '🧼', '🪥', '🪒', '🧴', '🧷', '🧯', '🛒'] },
  { id: 'symbols', label: 'Symbols', icon: '❤️', emojis: ['❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '🤎', '💔', '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '☮️', '✝️', '☪️', '🕉️', '☸️', '✡️', '🔯', '🕎', '☯️', '☦️', '⛎', '♈', '♉', '♊', '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓', '🆔', '⚛️', '🉑', '☢️', '☣️', '📴', '📳', '🈶', '🈚', '🈸', '🈺', '🈷️', '✴️', '🆚', '💮', '🉐', '㊙️', '㊗️', '🈴', '🈵', '🈹', '🈲', '🅰️', '🅱️', '🆎', '🆑', '🅾️', '🆘', '❌', '⭕', '🛑', '⛔', '📛', '🚫', '💯', '💢', '♨️', '🚷', '🚯', '🚳', '🚱', '🔞', '📵', '❗', '❓', '‼️', '⁉️', '🔅', '🔆', '〽️', '⚠️', '🚸', '🔱', '⚜️', '🔰', '♻️', '✅', '🈯', '💹', '❇️', '✳️', '❎', '🌐', '💠', 'Ⓜ️', '🌀', '💤', '🏧', '🚾', '♿', '🅿️', '🛗', '🈳', '🈂️', '🛂', '🛃', '🛄', '🛅', '🚹', '🚺', '🚻', '🚼', '🚦', '🚧', '➰', '➿', '〰️', '✔️', '☑️', '🔘', '🔳', '🕐', '🕑', '🕒', '🕓', '🕔', '🕕', '🕖', '🕗', '🕘', '🕙', '🕚', '🕛'] },
  { id: 'flags', label: 'Flags', icon: '🏁', emojis: ['🏁', '🚩', '🎌', '🏴', '🏳️', '🏳️‍🌈', '🏳️‍⚧️', '🏴‍☠️', '🇦🇱', '🇩🇿', '🇦🇷', '🇦🇲', '🇦🇺', '🇦🇹', '🇦🇿', '🇧🇭', '🇧🇩', '🇧🇾', '🇧🇪', '🇧🇿', '🇧🇯', '🇧🇹', '🇧🇴', '🇧🇦', '🇧🇼', '🇧🇷', '🇧🇳', '🇧🇬', '🇧🇫', '🇧🇮', '🇰🇭', '🇨🇲', '🇨🇦', '🇨🇻', '🇧🇶', '🇰🇾', '🇨🇫', '🇹🇩', '🇨🇱', '🇨🇳', '🇨🇴', '🇰🇲', '🇨🇬', '🇨🇩', '🇨🇷', '🇨🇮', '🇭🇷', '🇨🇺', '🇨🇼', '🇨🇾', '🇨🇿', '🇩🇰', '🇩🇯', '🇩🇲', '🇩🇴', '🇪🇨', '🇪🇬', '🇸🇻', '🇬🇶', '🇪🇷', '🇪🇪', '🇸🇿', '🇪🇹', '🇫🇰', '🇫🇴', '🇫🇯', '🇫🇮', '🇫🇷', '🇬🇫', '🇵🇫', '🇹🇫', '🇬🇦', '🇬🇲', '🇬🇪', '🇩🇪', '🇬🇭', '🇬🇮', '🇬🇷', '🇬🇱', '🇬🇵', '🇬🇺', '🇬🇹', '🇬🇬', '🇬🇳', '🇬🇼', '🇬🇾', '🇭🇹', '🇭🇳', '🇭🇰', '🇭🇺', '🇮🇸', '🇮🇳', '🇮🇩', '🇮🇷', '🇮🇶', '🇮🇪', '🇮🇲', '🇮🇱', '🇮🇹', '🇯🇲', '🇯🇵', '🇯🇪', '🇯🇴', '🇰🇿', '🇰🇪', '🇰🇮', '🇽🇰', '🇰🇼', '🇰🇬', '🇱🇦', '🇱🇻', '🇱🇧', '🇱🇸', '🇱🇷', '🇱🇾', '🇱🇮', '🇱🇹', '🇱🇺', '🇲🇴', '🇲🇬', '🇲🇼', '🇲🇾', '🇲🇻', '🇲🇱', '🇲🇹', '🇲🇭', '🇲🇶', '🇲🇷', '🇲🇺', '🇾🇹', '🇲🇽', '🇫🇲', '🇲🇩', '🇲🇨', '🇲🇳', '🇲🇪', '🇲🇦', '🇲🇿', '🇲🇲', '🇳🇦', '🇳🇷', '🇳🇵', '🇳🇱', '🇳🇨', '🇳🇿', '🇳🇮', '🇳🇪', '🇳🇬', '🇰🇵', '🇲🇰', '🇲🇵', '🇳🇴', '🇴🇲', '🇵🇰', '🇵🇼', '🇵🇸', '🇵🇦', '🇵🇬', '🇵🇾', '🇵🇪', '🇵🇭', '🇵🇱', '🇵🇹', '🇵🇷', '🇶🇦', '🇷🇪', '🇷🇴', '🇷🇺', '🇷🇼', '🇰🇳', '🇱🇨', '🇻🇨', '🇼🇸', '🇸🇲', '🇸🇹', '🇸🇦', '🇸🇳', '🇷🇸', '🇸🇨', '🇸🇱', '🇸🇬', '🇸🇰', '🇸🇮', '🇸🇧', '🇸🇴', '🇿🇦', '🇰🇷', '🇸🇸', '🇪🇸', '🇱🇰', '🇸🇩', '🇸🇷', '🇸🇪', '🇨🇭', '🇸🇾', '🇹🇼', '🇹🇯', '🇹🇿', '🇹🇭', '🇹🇱', '🇹🇬', '🇹🇴', '🇹🇹', '🇹🇳', '🇹🇷', '🇹🇲', '🇹🇻', '🇺🇬', '🇺🇦', '🇦🇪', '🇬🇧', '🇺🇸', '🇺🇾', '🇺🇿', '🇻🇺', '🇻🇦', '🇻🇪', '🇻🇳', '🇾🇪', '🇿🇲', '🇿🇼'] },
];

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

/** Only real Unicode emoji belong in the Emojis tab; custom/vector asset refs do not. */
function isUnicodeEmoji(value: string): boolean {
  if (!value || value.length > 32) return false;
  if (/^(asset:|icon:|https?:|data:)/i.test(value)) return false;
  if (/[\\/]/.test(value)) return false;
  return /^\p{Extended_Pictographic}/u.test(value) || /\p{Extended_Pictographic}/u.test(value);
}

function readRecent(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem('al-dafter-recent-icons') ?? '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string' && isUnicodeEmoji(item)).slice(0, 24) : [];
  } catch {
    return [];
  }
}

function remember(icon: string): void {
  if (!isUnicodeEmoji(icon)) return;
  try {
    localStorage.setItem('al-dafter-recent-icons', JSON.stringify([icon, ...readRecent().filter((item) => item !== icon)].slice(0, 24)));
  } catch {
    // Icon recents are optional; the selected icon is still persisted in the page.
  }
}

export function IconPicker({ value, anchor, onSelect, onRemove, onClose, onError }: {
  value: string;
  anchor?: Element | null;
  onSelect: (icon: string) => void;
  onRemove: () => void;
  onClose: () => void;
  onError: (message: string) => void;
}): React.ReactElement {
  const [tab, setTab] = useState<'emoji' | 'icons' | 'custom'>('emoji');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('recent');
  const [skinTone, setSkinTone] = useState('');
  const [skinOpen, setSkinOpen] = useState(false);
  const [skinAnchor, setSkinAnchor] = useState<HTMLElement | null>(null);
  const [color, setColor] = useState('default');
  const [recent, setRecent] = useState<string[]>(readRecent);
  const [uploading, setUploading] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const choose = (icon: string): void => {
    remember(icon);
    setRecent(readRecent());
    onSelect(icon);
    onClose();
  };

  const filteredEmojis = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const source = category === 'recent' ? recent.filter(isUnicodeEmoji) : EMOJI_CATEGORIES.find((item) => item.id === category)?.emojis ?? [];
    const unique = Array.from(new Set([...PAGE_ICON_OPTIONS.map((item) => item.icon).filter(isUnicodeEmoji), ...source]));
    return unique.filter((icon) => !normalized || icon.includes(normalized) || PAGE_ICON_OPTIONS.find((item) => item.icon === icon)?.label.toLowerCase().includes(normalized));
  }, [category, query, recent]);

  const filteredIcons = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return PAGE_VECTOR_ICONS.filter((icon) => !normalized || icon.label.toLowerCase().includes(normalized) || icon.keywords.includes(normalized));
  }, [query]);

  const upload = async (file: File): Promise<void> => {
    setUploading(true);
    try {
      const reference = await uploadAsset(file, { maxDimension: 256, mime: 'image/webp', quality: 0.9 });
      setPending(reference);
    } catch (error) {
      onError(error instanceof Error ? error.message : String(error));
    } finally {
      setUploading(false);
    }
  };

  const applyLink = (): void => {
    const next = link.trim();
    if (!/^https?:\/\//i.test(next)) {
      onError('Enter a valid http or https image URL.');
      return;
    }
    setPending(next);
  };

  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      const file = Array.from(event.clipboardData?.files ?? []).find((item) => item.type.startsWith('image/'));
      if (!file) return;
      event.preventDefault();
      setTab('custom');
      void upload(file);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  });

  return (
    <NotionPopover
      open
      onOpenChange={(open) => { if (!open) onClose(); }}
      anchor={anchor ?? undefined}
      className="icon-picker"
      role="dialog"
      ariaLabel="Choose page icon"
      side="bottom"
      align="start"
    >
      <div className="icon-picker-tabs" role="tablist" aria-label="Icon source">
        {(['emoji', 'icons', 'custom'] as const).map((item) => (
          <button key={item} type="button" role="tab" aria-selected={tab === item} className={tab === item ? 'is-active' : ''} onClick={() => { setTab(item); setQuery(''); }}>
            {item === 'emoji' ? 'Emojis' : item === 'icons' ? 'Icons' : 'Upload'}
          </button>
        ))}
        <button type="button" className="icon-picker-remove" onClick={onRemove}>Remove</button>
      </div>
      {tab !== 'custom' && (
        <label className="icon-picker-search">
          <Search size={15} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Filter…" aria-label="Filter icons" autoFocus />
          {query && <button type="button" aria-label="Clear icon filter" onClick={() => setQuery('')}><X size={13} /></button>}
          <button type="button" aria-label="Random icon" title="Random" onClick={() => choose(tab === 'emoji' ? filteredEmojis[Math.floor(Math.random() * filteredEmojis.length)] ?? '✨' : `icon:${filteredIcons[Math.floor(Math.random() * filteredIcons.length)]?.icon ?? 'star'}:${color}`)}><Shuffle size={14} /></button>
          {tab === 'emoji' && (
            <button type="button" aria-label="Select skin tone" title="Select skin tone" aria-expanded={skinOpen}
              onClick={(event) => { setSkinAnchor(event.currentTarget); setSkinOpen((open) => !open); }}>✋</button>
          )}
        </label>
      )}
      {tab === 'emoji' && (
        <>
          {skinOpen && (
            <NotionPopover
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
                <button key={tone.id} type="button" aria-label={tone.label} title={tone.label}
                  className={skinTone === tone.id ? 'is-active' : ''}
                  onClick={() => { setSkinTone(tone.id); setSkinOpen(false); }}>✋{tone.modifier}</button>
              ))}
            </NotionPopover>
          )}
          <div className="icon-picker-section-title">{EMOJI_CATEGORIES.find((item) => item.id === category)?.label ?? 'Emojis'}</div>
          <div className="icon-picker-grid" role="grid" aria-label="Emojis">
            {filteredEmojis.map((icon) => {
              const modifier = SKIN_TONES.find((tone) => tone.id === skinTone)?.modifier ?? '';
              const displayed = modifier && TONE_EMOJIS.has(icon) ? `${icon}${modifier}` : icon;
              return <button key={icon} type="button" role="gridcell" aria-label={icon} title={icon} onClick={() => choose(displayed)}>{displayed}</button>;
            })}
          </div>
          <div className="icon-picker-bottom-bar">
            <div className="icon-picker-categories" role="tablist" aria-label="Emoji categories">
              {EMOJI_CATEGORIES.map((item) => <button key={item.id} type="button" className={category === item.id ? 'is-active' : ''} aria-label={item.label} title={item.label} onClick={() => setCategory(item.id)}>{item.icon}</button>)}
            </div>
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
          <div className="icon-upload-link"><LinkIcon size={14} /><input value={link} onChange={(event) => setLink(event.target.value)} placeholder="Or paste an image link…" aria-label="Custom icon URL" dir="ltr" /><button type="button" className="secondary-button" onClick={applyLink}>Use link</button></div>
          <div className="icon-picker-upload-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="button" className="primary-button" disabled={!pending || uploading} onClick={() => pending && choose(pending)}><Check size={14} />Save</button></div>
        </div>
      )}
      <input ref={inputRef} className="visually-hidden" type="file" accept="image/png,image/jpeg,image/gif,image/webp" tabIndex={-1} aria-label="Upload custom icon" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void upload(file); }} />
      {value && <span className="visually-hidden">Current icon: {value}</span>}
    </NotionPopover>
  );
}
