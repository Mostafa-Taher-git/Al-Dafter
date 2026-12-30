import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createReactBlockSpec } from '@blocknote/react';
import type { BlockNoteEditor } from '@blocknote/core';
import { ChevronRight, ExternalLink, Globe2, Link, Pencil, Plus, Trash2 } from 'lucide-react';
import { PageCoverSurface, PageIcon } from '../PageIcon';
import { useCustomEmoji } from '../../custom-emoji-context';
import { useAssetUrl } from '../../assets';
import { api } from '../../api';
import type { PageDetail } from '../../../shared/types.js';
import { renderMath } from '../../../shared/math.js';
import { isBlockedEmoji } from '../../../shared/emoji-filter.js';
import { useEditorUI } from './editor-context';
import { mediaEmbedUrl, safeHttpUrl } from './embed-urls';
import { parseYouTubeId } from '../../../shared/link-preview.js';
import { endPageDrag, startPageDrag } from '../../page-drag';
import { shouldAutoFocusInput } from '../../viewport';

type AnyEditor = BlockNoteEditor<any, any, any>;

/** Subscribe a custom block to the editor document so derived UI (TOC, headings) stays live. */
function useEditorDocument(editor: AnyEditor): any[] {
  const [document, setDocument] = useState(() => editor.document);
  useEffect(() => editor.onChange(() => setDocument(editor.document as never)), [editor]);
  return document as any[];
}

interface HeadingEntry { id: string; level: number; text: string }

function collectHeadings(blocks: any[], output: HeadingEntry[] = []): HeadingEntry[] {
  for (const block of blocks) {
    if (block.type === 'heading' && Array.isArray(block.content)) {
      const text = block.content.filter((item: any) => item.type === 'text').map((item: any) => item.text).join('');
      if (text.trim()) output.push({ id: block.id, level: Number(block.props.level ?? 1), text });
    }
    if (Array.isArray(block.children) && block.children.length) collectHeadings(block.children, output);
  }
  return output;
}

function updateProps(editor: AnyEditor, blockId: string, props: Record<string, unknown>): void {
  editor.updateBlock(blockId, { props } as never);
}

export const calloutSpec = createReactBlockSpec(
  {
    type: 'callout',
    content: 'inline',
    propSchema: {
      icon: { default: '💡' },
      color: { default: 'yellow' },
      textColor: { default: 'default' },
      backgroundColor: { default: 'default' },
    },
  },
  {
    render: ({ block, editor, contentRef }) => {
      const { customEmojis } = useCustomEmoji();
      const icon = String(block.props.icon ?? '💡');
      const color = String(block.props.color ?? 'yellow');
      const [open, setOpen] = useState(false);
      const [draft, setDraft] = useState(icon);
      const emojis = ['💡', '📌', '⚠️', '✅', '🔥', '📝', '🎯', '❓', '💬', '🚀', '📚', '⏰'];
      const colors = ['default', 'gray', 'brown', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'red'];
      const applyIcon = (next: string): void => {
        const safe = isBlockedEmoji(next) ? '💡' : next;
        setDraft(safe);
        updateProps(editor, block.id, { icon: safe });
        setOpen(false);
      };
      return (
        <div className={`callout-block callout-${color}`} data-callout-color={color}>
          <button type="button" className="callout-icon" contentEditable={false} aria-label="Change callout icon and color" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
            <PageIcon name={icon} size={18} />
          </button>
          {open && (
            <div className="callout-picker" contentEditable={false} role="dialog" aria-label="Callout icon and color">
              <div className="callout-picker-emoji">
                {emojis.map((emoji) => <button type="button" key={emoji} onClick={() => applyIcon(emoji)}>{emoji}</button>)}
              </div>
              {customEmojis.length > 0 && (
                <div className="callout-picker-custom" aria-label="Custom callout emojis">
                  <span className="callout-picker-label">Custom</span>
                  <div className="callout-picker-emoji">
                    {customEmojis.map((entry) => (
                      <button type="button" key={entry.name} aria-label={entry.name} title={`:${entry.name}:`} onClick={() => applyIcon(entry.icon)}>
                        <PageIcon name={entry.icon} size={18} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <input
                value={draft}
                aria-label="Callout icon"
                placeholder="Emoji or icon"
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); applyIcon(draft.trim() || '💡'); } if (event.key === 'Escape') setOpen(false); }}
              />
              <div className="callout-picker-colors">
                {colors.map((swatch) => (
                  <button
                    type="button" key={swatch} title={swatch}
                    className={`callout-swatch callout-swatch-${swatch} ${color === swatch ? 'is-active' : ''}`}
                    aria-label={`${swatch} callout color`} aria-pressed={color === swatch}
                    onClick={() => { updateProps(editor, block.id, { color: swatch }); setOpen(false); }}
                  />
                ))}
              </div>
            </div>
          )}
          <div className="callout-content" ref={contentRef} />
        </div>
      );
    },
  },
)();

export const toggleSpec = createReactBlockSpec(
  {
    type: 'toggle',
    content: 'inline',
    propSchema: {
      collapsed: { default: false },
      headingLevel: { default: 0 },
      textColor: { default: 'default' },
      backgroundColor: { default: 'default' },
    },
  },
  {
    render: ({ block, editor, contentRef }) => {
      const level = Number(block.props.headingLevel);
      const collapsed = Boolean(block.props.collapsed);
      return (
        <div className={`toggle-block${collapsed ? ' is-collapsed' : ''}${level ? ` toggle-heading toggle-heading-${level}` : ''}`}>
          <button
            type="button"
            className="toggle-arrow"
            aria-label={collapsed ? 'Expand toggle' : 'Collapse toggle'}
            aria-expanded={!collapsed}
            contentEditable={false}
            onClick={() => updateProps(editor, block.id, { collapsed: !collapsed })}
          >
            <ChevronRight size={14} />
          </button>
          <div className="toggle-header" ref={contentRef} />
        </div>
      );
    },
  },
)();

export const equationSpec = createReactBlockSpec(
  {
    type: 'equation',
    content: 'none',
    propSchema: {
      expression: { default: '' },
    },
  },
  {
    render: ({ block, editor }) => {
      const expression = block.props.expression;
      const rendered = renderMath(expression, true);
      const [editing, setEditing] = useState(!expression);
      const inputRef = useRef<HTMLInputElement>(null);
      useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);
      useEffect(() => {
        const onEdit = (event: Event): void => {
          const detail = (event as CustomEvent<{ blockId?: string }>).detail;
          if (detail?.blockId === block.id) setEditing(true);
        };
        document.addEventListener('al-dafter:equation-edit', onEdit);
        return () => document.removeEventListener('al-dafter:equation-edit', onEdit);
      }, [block.id]);
      return (
        <div className="equation-block">
          {expression && !rendered.error && (
            <div className="equation-preview" dir="ltr" onClick={() => setEditing(true)} dangerouslySetInnerHTML={{ __html: rendered.html }} />
          )}
          {rendered.error && <div className="equation-error" role="status">KaTeX parse error: {rendered.error}</div>}
          {!expression && !editing && <button type="button" className="equation-placeholder" onClick={() => setEditing(true)}>Add an equation</button>}
          {editing && (
            <input
              ref={inputRef}
              className="equation-input"
              value={expression}
              placeholder="Equation (LaTeX)"
              aria-label="Equation expression"
              dir="ltr"
              onChange={(event) => updateProps(editor, block.id, { expression: event.target.value })}
              onBlur={() => setEditing(false)}
              onKeyDown={(event) => { if (event.key === 'Enter' || event.key === 'Escape') { event.preventDefault(); setEditing(false); } }}
            />
          )}
        </div>
      );
    },
  },
)();

export const bookmarkSpec = createReactBlockSpec(
  {
    type: 'bookmark',
    content: 'none',
    propSchema: {
      url: { default: '' },
      title: { default: '' },
      description: { default: '' },
      image: { default: '' },
    },
  },
  {
    render: ({ block, editor }) => {
      const { url, title, description, image } = block.props;
      const resolvedImage = useAssetUrl(image || null);
      const isYouTube = Boolean(parseYouTubeId(url));
      const [draft, setDraft] = useState(url);
      const [imageFailed, setImageFailed] = useState(false);
      useEffect(() => setDraft(url), [url]);
      useEffect(() => setImageFailed(false), [image]);
      const create = useCallback((): void => {
        const next = draft.trim();
        if (!safeHttpUrl(next)) return;
        updateProps(editor, block.id, { url: next, title: title || next });
        void api.linkPreview(next).then((preview) => {
          updateProps(editor, block.id, {
            url: next,
            title: preview.title || title || next,
            description: preview.description || description,
            image: preview.image || image,
          });
        }).catch(() => undefined);
      }, [draft, editor, block.id, title, description, image]);
      if (!url) {
        return (
          <div className="bookmark-block-empty">
            <div><Globe2 size={22} /><strong>Add a web bookmark</strong></div>
            <div className="bookmark-url-form">
              <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Paste in https://…" aria-label="Bookmark URL" dir="ltr" onKeyDown={(event) => { if (event.key === 'Enter') create(); }} />
              <button type="button" className="primary-button" onClick={create}>Create bookmark</button>
            </div>
            <span>Create a visual bookmark from a link.</span>
          </div>
        );
      }
      return (
        <div className="bookmark-card" data-url={url}>
          {resolvedImage && !imageFailed
            ? <div className="bookmark-preview-wrap">
                <img className="bookmark-preview" src={resolvedImage} alt="" onError={() => setImageFailed(true)} />
                {isYouTube && <span className="bookmark-provider-badge is-youtube" aria-label="YouTube">▶</span>}
              </div>
            : <div className={`bookmark-preview bookmark-preview-fallback${isYouTube ? ' is-youtube' : ''}`}>
                {isYouTube ? <span className="bookmark-provider-badge is-youtube is-large" aria-label="YouTube">▶</span> : <Globe2 size={34} />}
              </div>}
          <div className="bookmark-content">
            <input value={title} placeholder="Bookmark title" aria-label="Bookmark title" dir="auto" onChange={(event) => updateProps(editor, block.id, { title: event.target.value })} />
            <input value={description} placeholder="Bookmark description" aria-label="Bookmark description" dir="auto" onChange={(event) => updateProps(editor, block.id, { description: event.target.value })} />
            <div className="bookmark-source">
              <Globe2 size={13} /><span dir="ltr">{url}</span>
              <button type="button" aria-label="Open bookmark" onClick={() => void api.openExternal(url)}><ExternalLink size={14} /></button>
            </div>
            <div className="bookmark-display-switch" contentEditable={false} role="group" aria-label="Switch bookmark view">
              {(['url', 'mention', 'embed'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className="link-display-chip"
                  onClick={() => document.dispatchEvent(new CustomEvent('al-dafter:convert-link-display', {
                    detail: { blockId: block.id, url, mode },
                  }))}
                >
                  {mode === 'url' ? 'URL' : mode === 'mention' ? 'Mention' : 'Embed'}
                </button>
              ))}
            </div>
            <details className="bookmark-edit">
              <summary>Edit link</summary>
              <input value={draft} aria-label="Bookmark URL" dir="ltr" onChange={(event) => setDraft(event.target.value)} />
              <input value={image} placeholder="Preview image URL" aria-label="Bookmark preview image URL" dir="ltr" onChange={(event) => updateProps(editor, block.id, { image: event.target.value })} />
              <button type="button" className="secondary-button" onClick={create}>Apply link</button>
            </details>
          </div>
          <button type="button" className="icon-button small bookmark-remove" aria-label="Remove bookmark" onClick={() => updateProps(editor, block.id, { url: '', title: '', description: '', image: '' })}><Trash2 size={14} /></button>
        </div>
      );
    },
  },
)();

export const embedSpec = createReactBlockSpec(
  {
    type: 'embed',
    content: 'none',
    propSchema: {
      url: { default: '' },
      width: { default: 0 },
      caption: { default: '' },
      align: { default: 'left' },
    },
  },
  {
    render: ({ block, editor }) => {
      const url = String(block.props.url ?? '');
      const width = Number(block.props.width ?? 0);
      const caption = String(block.props.caption ?? '');
      const align = String(block.props.align ?? 'left');
      const [draft, setDraft] = useState(url);
      const [editingUrl, setEditingUrl] = useState(!url);
      const [captionEditing, setCaptionEditing] = useState(false);
      const [fullscreen, setFullscreen] = useState(false);
      const captionRef = useRef<HTMLInputElement>(null);
      useEffect(() => {
        const handler = (event: Event): void => {
          const detail = (event as CustomEvent<{ blockId?: string }>).detail;
          if (detail?.blockId !== block.id) return;
          if (event.type === 'al-dafter:embed-replace') setEditingUrl(true);
          if (event.type === 'al-dafter:embed-caption') { setCaptionEditing(true); window.requestAnimationFrame(() => captionRef.current?.focus()); }
          if (event.type === 'al-dafter:embed-fullscreen') setFullscreen(true);
        };
        const types = ['al-dafter:embed-replace', 'al-dafter:embed-caption', 'al-dafter:embed-fullscreen'];
        for (const type of types) document.addEventListener(type, handler);
        return () => { for (const type of types) document.removeEventListener(type, handler); };
      }, [block.id]);
      useEffect(() => {
        if (!fullscreen) return;
        const onKey = (event: KeyboardEvent): void => {
          if (event.key === 'Escape') {
            event.preventDefault();
            setFullscreen(false);
          }
        };
        window.addEventListener('keydown', onKey, true);
        return () => window.removeEventListener('keydown', onKey, true);
      }, [fullscreen]);
      const [liveWidth, setLiveWidth] = useState<number | null>(null);
      const liveWidthRef = useRef<number | null>(null);
      useEffect(() => { setDraft(url); }, [url]);
      const valid = /^https?:\/\//i.test(draft);
      const providerUrl = valid ? mediaEmbedUrl(draft) : null;
      const isDirectVideo = valid && /\.(mp4|webm|ogg|mov)(\?|$)/i.test(draft);
      // Any web page can be embedded, not just provider URLs: a generic link
      // iframes directly once committed (Enter/blur, or a short pause while
      // typing) so half-typed URLs never load. Direct files keep <video>.
      const [genericSrc, setGenericSrc] = useState<string>(() => {
        const initial = String(block.props.url ?? '');
        return /^https?:\/\//i.test(initial) && !mediaEmbedUrl(initial) && !/\.(mp4|webm|ogg|mov)(\?|$)/i.test(initial) ? initial : '';
      });
      useEffect(() => {
        if (!valid || providerUrl || isDirectVideo) return;
        const target = draft.trim();
        if (target === genericSrc) return;
        if (!editingUrl) { setGenericSrc(target); return; }
        const timer = setTimeout(() => setGenericSrc(target), 700);
        return () => clearTimeout(timer);
      }, [draft, editingUrl, valid, providerUrl, isDirectVideo, genericSrc]);
      const embedUrl = providerUrl ?? (genericSrc || null);
      const shownWidth = liveWidth ?? width;
      const startResize = (event: React.PointerEvent<HTMLSpanElement>, direction: -1 | 1): void => {
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const startWidth = shownWidth || event.currentTarget.parentElement?.getBoundingClientRect().width || 640;
        const move = (moveEvent: PointerEvent): void => {
          const next = Math.max(240, Math.min(1600, Math.round(startWidth + (moveEvent.clientX - startX) * direction)));
          liveWidthRef.current = next;
          setLiveWidth(next);
        };
        const finish = (): void => {
          window.removeEventListener('pointermove', move, true);
          window.removeEventListener('pointerup', finish, true);
          if (liveWidthRef.current) updateProps(editor, block.id, { width: liveWidthRef.current });
          liveWidthRef.current = null;
          setLiveWidth(null);
        };
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', finish, true);
      };
      return (
        <div className={`embed-block align-${align}${shownWidth ? ' has-width' : ''}`} data-url={valid ? draft : undefined} style={shownWidth ? { width: `${shownWidth}px`, maxWidth: '100%' } : undefined}>
          {(!valid || editingUrl) && (
            <div className="embed-block-input">
              <Globe2 size={17} />
              <input autoFocus={Boolean(url) && shouldAutoFocusInput()} value={draft} placeholder="Paste a web link…" aria-label="Web embed URL" dir="ltr" onChange={(event) => { setDraft(event.target.value); updateProps(editor, block.id, { url: event.target.value }); }} onKeyDown={(event) => { if (event.key === 'Enter' && valid) { event.preventDefault(); setEditingUrl(false); } }} onBlur={() => { if (valid) setEditingUrl(false); }} />
            </div>
          )}
          {valid && (embedUrl ? (
            <div className="embed-block-preview embed-loom">
              <iframe className="embed-iframe" src={embedUrl} title="Web embed" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; clipboard-write; encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
            </div>
          ) : isDirectVideo ? (
            <video className="embed-direct-video" controls src={draft} />
          ) : (
            <div className="embed-block-preview">
              <Globe2 size={24} />
              <div><strong>{draft}</strong><span>Web embed preview</span></div>
              <button type="button" className="secondary-button" onClick={() => void api.openExternal(draft)}><ExternalLink size={14} />Open</button>
            </div>
          ))}
          {(caption || captionEditing) && (
            <input
              ref={captionRef}
              className="embed-caption"
              value={caption}
              placeholder="Add a caption…"
              aria-label="Embed caption"
              onChange={(event) => updateProps(editor, block.id, { caption: event.target.value })}
              onBlur={() => setCaptionEditing(false)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); setCaptionEditing(false); } }}
            />
          )}
          {fullscreen && (
            <div className="embed-fullscreen-overlay" role="dialog" aria-modal="true" aria-label="Embed full screen" onClick={(event) => { if (event.target === event.currentTarget) setFullscreen(false); }}>
              <button type="button" className="embed-fullscreen-close" aria-label="Close full screen" title="Exit full screen (Esc)" onClick={() => setFullscreen(false)}>✕ <span>Exit</span></button>
              {embedUrl ? <iframe className="embed-fullscreen-frame" src={embedUrl} title="Embed full screen" sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox" referrerPolicy="strict-origin-when-cross-origin" allow="accelerometer; clipboard-write; encrypted-media; picture-in-picture; fullscreen" allowFullScreen /> : null}
            </div>
          )}
          {valid && (
            <>
              <span className="embed-resize-handle is-left" onPointerDown={(event) => startResize(event, 1)} aria-hidden="true" />
              <span className="embed-resize-handle is-right" onPointerDown={(event) => startResize(event, -1)} aria-hidden="true" />
              <div className="embed-hover-actions" contentEditable={false}>
                <button type="button" className="embed-display-chip" aria-label="Display as bookmark" title="Switch to Bookmark" onClick={() => document.dispatchEvent(new CustomEvent('al-dafter:convert-link-display', { detail: { blockId: block.id, url: draft, mode: 'bookmark' } }))}>Bookmark</button>
                <button type="button" className="embed-display-chip" aria-label="Display as mention" title="Switch to Mention" onClick={() => document.dispatchEvent(new CustomEvent('al-dafter:convert-link-display', { detail: { blockId: block.id, url: draft, mode: 'mention' } }))}>Mention</button>
                <button type="button" className="embed-display-chip" aria-label="Display as URL" title="Switch to URL" onClick={() => document.dispatchEvent(new CustomEvent('al-dafter:convert-link-display', { detail: { blockId: block.id, url: draft, mode: 'url' } }))}>URL</button>
                <button type="button" aria-label="Open original" title="Open original" onClick={() => void api.openExternal(draft)}><ExternalLink size={13} /></button>
                <button type="button" aria-label="Edit embed URL" title="Edit URL" onClick={() => setEditingUrl(true)}><Pencil size={13} /></button>
                <button type="button" aria-label="Copy embed link" title="Copy link" onClick={() => void navigator.clipboard.writeText(draft).catch(() => undefined)}><Link size={13} /></button>
                <button type="button" aria-label="Delete embed" title="Delete" onClick={() => { setEditingUrl(true); updateProps(editor, block.id, { url: '', width: 0 }); }}><Trash2 size={13} /></button>
              </div>
            </>
          )}
        </div>
      );
    },
  },
)();

export const tocSpec = createReactBlockSpec(
  { type: 'toc', content: 'none', propSchema: {} },
  {
    render: ({ editor }) => {
      const bnDocument = useEditorDocument(editor);
      const headings = useMemo(() => collectHeadings(bnDocument), [bnDocument]);
      const ui = useEditorUI();
      const open = (id: string): void => {
        const element = document.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
        element?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        element?.querySelector<HTMLElement>('[contenteditable="true"]')?.focus();
      };
      return (
        <div className="toc-block">
          <button type="button" className="toc-page-title" onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
            {ui.pages.find((page) => page.id === ui.pageId)?.title || 'Untitled'}
          </button>
          {headings.map((heading) => (
            <button type="button" key={heading.id} className={`toc-heading toc-h${heading.level}`} onClick={() => open(heading.id)} dir="auto">{heading.text || 'Untitled'}</button>
          ))}
        </div>
      );
    },
  },
)();

export const syncedBlockSpec = createReactBlockSpec(
  {
    type: 'syncedBlock',
    content: 'inline',
    propSchema: {
      syncSourceId: { default: '' },
      syncOriginal: { default: true },
      textColor: { default: 'default' },
      backgroundColor: { default: 'default' },
    },
  },
  {
    render: ({ block, contentRef }) => {
      const isCopy = Boolean(block.props.syncSourceId) && block.props.syncSourceId !== block.id;
      return (
        <div className="synced-block" data-sync-source={block.props.syncSourceId || block.id}>
          <div className="synced-block-badge" contentEditable={false}>
            <span>{isCopy || !block.props.syncOriginal ? 'Synced copy' : 'Synced block'}</span>
          </div>
          <div className="synced-block-content" ref={contentRef} />
        </div>
      );
    },
  },
)();

export const inlinePageSpec = createReactBlockSpec(
  {
    type: 'inlinePage',
    content: 'none',
    propSchema: {
      pageId: { default: '' },
    },
  },
  {
    render: ({ block }) => {
      const ui = useEditorUI();
      const pageId = block.props.pageId;
      const listPage = ui.pages.find((item) => item.id === pageId);
      const [loadedPage, setLoadedPage] = useState<PageDetail['page'] | null>(null);
      const page = listPage ?? (loadedPage?.id === pageId ? loadedPage : undefined);
      const ancestors = (() => {
        const chain: typeof ui.pages = [];
        const seen = new Set<string>();
        let current = page;
        while (current?.parentId && !seen.has(current.id) && chain.length < 10) {
          seen.add(current.id);
          current = ui.pages.find((item) => item.id === current!.parentId);
          if (current) chain.unshift(current);
        }
        return chain;
      })();
      const [hovered, setHovered] = useState(false);
      const [preview, setPreview] = useState<PageDetail | null>(null);
      const lockedBySection = Boolean(pageId && ui.isPageLocked?.(pageId));
      // If a brand-new page block mounts before `ui.pages` refreshes (e.g. Turn into -> Page),
      // resolve its title immediately from storage so it never flashes "Untitled".
      useEffect(() => {
        if (listPage || !pageId || lockedBySection) return;
        let cancelled = false;
        void api.pages.get(pageId).then((detail) => {
          if (!cancelled) {
            setLoadedPage(detail.page);
            setPreview((current) => current ?? detail);
          }
        }).catch(() => undefined);
        return () => { cancelled = true; };
      }, [listPage, lockedBySection, pageId]);
      useEffect(() => {
        if (!hovered || preview || !pageId || lockedBySection) return;
        let cancelled = false;
        void api.pages.get(pageId).then((detail) => { if (!cancelled) setPreview(detail); }).catch(() => undefined);
        return () => { cancelled = true; };
      }, [hovered, lockedBySection, pageId, preview]);
      const snippet = lockedBySection
        ? 'Locked section — enter password to open.'
        : (preview?.blocks.map((item) => item.content.replace(/<[^>]*>/g, ' ').trim()).find(Boolean)?.slice(0, 160) ?? '');
      return (
        <div
          className="inline-page-wrap"
          contentEditable={false}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
        >
          <a
            className={`inline-page-block${lockedBySection ? ' is-locked' : ''}`}
            href={`#page=${encodeURIComponent(pageId)}`}
            data-page-id={pageId}
            draggable={!lockedBySection}
            onDragStart={(event) => {
              event.stopPropagation();
              if (!pageId || lockedBySection) { event.preventDefault(); return; }
              startPageDrag(event, { pageId, source: 'editor', sourcePageId: ui.pageId, sourceBlockId: block.id });
            }}
            onDragEnd={(event) => {
              event.stopPropagation();
              endPageDrag();
            }}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              if (pageId) ui.onOpenPage(pageId);
            }}
          >
            <span className="inline-page-icon"><PageIcon name={lockedBySection ? 'lock' : (page?.icon || '📄')} size={18} /></span>
            <span className="inline-page-title" dir="auto">{page?.title || 'Untitled'}</span>
          </a>
          {hovered && (
            <div className="inline-page-hover-card" contentEditable={false} aria-hidden="true">
              {!lockedBySection && preview?.page.cover && <div className="inline-page-hover-cover"><PageCoverSurface cover={preview.page.cover} coverPosition={preview.page.coverPosition} /></div>}
              <div className="inline-page-hover-head">
                <PageIcon name={lockedBySection ? 'lock' : (page?.icon || '📄')} size={18} />
                <span className="inline-page-hover-path" dir="auto">{lockedBySection ? 'Locked section' : (ancestors.length > 0 ? ancestors.map((item) => item.title || 'Untitled').join(' / ') : 'Workspace')}</span>
              </div>
              <strong className="inline-page-hover-title" dir="auto">{page?.title || 'Untitled'}</strong>
              <span className="inline-page-hover-snippet" dir="auto">{snippet || 'No content yet.'}</span>
            </div>
          )}
        </div>
      );
    },
  },
)();

export const breadcrumbSpec = createReactBlockSpec(
  { type: 'breadcrumb', content: 'none', propSchema: {} },
  {
    render: () => {
      const ui = useEditorUI();
      const byId = new Map(ui.pages.map((page) => [page.id, page]));
      const chain = [];
      const seen = new Set<string>();
      let current = byId.get(ui.pageId);
      while (current && !seen.has(current.id) && chain.length < 8) {
        chain.unshift(current);
        seen.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
      return (
        <nav className="breadcrumb-block" aria-label="Breadcrumb">
          {chain.map((page, index) => (
            <span key={page.id} className="breadcrumb-item">
              {index > 0 && <ChevronRight size={13} className="breadcrumb-separator" aria-hidden="true" />}
              {index === chain.length - 1
                ? <span className="breadcrumb-current"><PageIcon name={page.icon} size={16} /><span dir="auto">{page.title || 'Untitled'}</span></span>
                : <a href={`#page=${page.id}`} onClick={(event) => { event.preventDefault(); ui.onOpenPage(page.id); }}><PageIcon name={page.icon} size={16} /><span dir="auto">{page.title || 'Untitled'}</span></a>}
            </span>
          ))}
        </nav>
      );
    },
  },
)();

export const columnListSpec = createReactBlockSpec(
  {
    type: 'columnList',
    content: 'none',
    layoutOnly: true,
    propSchema: {
      columns: { default: '2' },
    },
  },
  {
    renderFrame: ({ block, slotRef }) => {
      const count = Math.max(1, Math.min(5, Number.parseInt(block.props.columns, 10) || 2));
      return (
        <div className="column-list-block" data-columns={count}>
          <div
            className="column-list-frame"
            ref={slotRef}
            style={{ display: 'grid', gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`, gap: '14px', alignItems: 'start' }}
          />
        </div>
      );
    },
  },
)();

/** Toolbar for a column list, rendered by the workspace editor through the block's own props. */
export function ColumnListControls({ editor, blockId, columns }: { editor: AnyEditor; blockId: string; columns: string }): React.ReactElement {
  const count = Number.parseInt(columns, 10) || 2;
  return (
    <div className="column-list-controls" contentEditable={false}>
      {[2, 3, 4, 5].map((value) => (
        <button key={value} type="button" aria-label={`${value} columns`} aria-pressed={count === value} onClick={() => updateProps(editor, blockId, { columns: String(value) })}>
          {value}
        </button>
      ))}
      <span aria-hidden="true"><Plus size={12} />{count} columns</span>
    </div>
  );
}
