import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DefaultReactSuggestionItem } from '@blocknote/react';

/** Slash item enriched with the Notion hover-preview card metadata. */
export interface NotionSlashItem extends DefaultReactSuggestionItem {
  preview?: React.ReactNode;
  caption?: string;
  shortcut?: string;
}

interface SlashMenuProps {
  items: NotionSlashItem[];
  loadingState: 'loading-initial' | 'loading' | 'loaded';
  selectedIndex: number | undefined;
  onItemClick?: (item: NotionSlashItem) => void;
}

function Lines({ count = 3, widths }: { count?: number; widths?: number[] }): React.ReactElement {
  return (
    <div className="slash-preview-lines">
      {Array.from({ length: count }, (_, index) => (
        <span key={index} style={{ width: `${widths?.[index] ?? 100 - index * 9}%` }} />
      ))}
    </div>
  );
}

/** Crisp miniature wireframes of the block each slash item creates. */
function SlashPreview({ title }: { title: string }): React.ReactElement {
  const heading = /^Heading (\d)$/.exec(title) ?? /^Toggle heading (\d)$/.exec(title);
  if (heading) {
    const level = Number(heading[1]);
    return <div className={`slash-preview-heading level-${level}`}><strong>Heading {level}</strong><span /></div>;
  }
  switch (title) {
    case 'Text':
      return <Lines count={3} widths={[92, 86, 64]} />;
    case 'Bulleted list':
      return <div className="slash-preview-list">{[82, 68, 74].map((width, index) => <span key={index}><i /> <b style={{ width: `${width}%` }} /></span>)}</div>;
    case 'Numbered list':
      return <div className="slash-preview-list numbered">{[82, 68, 74].map((width, index) => <span key={index}><i>{index + 1}.</i> <b style={{ width: `${width}%` }} /></span>)}</div>;
    case 'To-do list':
      return <div className="slash-preview-list todo">{[78, 66].map((width, index) => <span key={index}><i>{index === 0 ? '☑' : '☐'}</i> <b style={{ width: `${width}%` }} /></span>)}</div>;
    case 'Toggle list':
      return <div className="slash-preview-toggle"><span>▸</span><b /><div><em /><em style={{ width: '62%' }} /></div></div>;
    case 'Page':
    case 'Link to page':
      return <div className="slash-preview-page"><span>📄</span><b>{title === 'Page' ? 'New page' : 'Linked page'}</b></div>;
    case 'Callout':
      return <div className="slash-preview-callout"><span>💡</span><Lines count={2} widths={[84, 58]} /></div>;
    case 'Quote':
      return <div className="slash-preview-quote"><i /><Lines count={2} widths={[80, 55]} /></div>;
    case 'Divider':
      return <div className="slash-preview-divider" />;
    case 'Table':
    case 'Table view':
    case 'Text Table':
      return (
        <div className="slash-preview-table">
          {Array.from({ length: 3 }, (_, row) => (
            <div key={row}>{Array.from({ length: 4 }, (_, column) => <span key={column} className={row === 0 ? 'is-head' : ''} />)}</div>
          ))}
        </div>
      );
    case 'Board view':
      return <div className="slash-preview-board">{['Todo', 'Doing', 'Done'].map((label) => <div key={label}><strong>{label}</strong><span /><span /><span /></div>)}</div>;
    case 'Gallery view':
      return <div className="slash-preview-gallery">{Array.from({ length: 4 }, (_, index) => <div key={index}><i /><b /></div>)}</div>;
    case 'List view':
      return <div className="slash-preview-db-list">{Array.from({ length: 3 }, (_, index) => <span key={index}><i /> Row {index + 1}</span>)}</div>;
    case 'Feed view':
      return <div className="slash-preview-feed">{Array.from({ length: 2 }, (_, index) => <div key={index}><b>Update {index + 1}</b><Lines count={2} widths={[90, 64]} /></div>)}</div>;
    case 'Calendar view':
      return <div className="slash-preview-calendar">{Array.from({ length: 14 }, (_, index) => <span key={index} className={index === 4 || index === 9 ? 'has-dot' : ''} />)}</div>;
    case 'Timeline view':
      return <div className="slash-preview-timeline">{Array.from({ length: 4 }, (_, index) => <span key={index} style={{ width: `${42 + index * 13}%`, marginLeft: `${index * 9}%` }} />)}</div>;
    case 'Image':
      return <div className="slash-preview-media"><span className="slash-preview-media-icon">▨</span><Lines count={1} widths={[54]} /></div>;
    case 'Video':
      return <div className="slash-preview-video"><span>▶</span><i /></div>;
    case 'Audio':
      return <div className="slash-preview-audio"><span>▶</span><i /><b /></div>;
    case 'Code':
    case 'Code - Mermaid':
      return <div className="slash-preview-code"><code>{title === 'Code - Mermaid' ? 'graph TD; A-->B' : 'const note = 1;'}</code><Lines count={2} widths={[62, 44]} /></div>;
    case 'File':
      return <div className="slash-preview-file"><span>📎</span><b>document.pdf</b></div>;
    case 'Web bookmark':
    case 'Embed':
    case 'HTML':
      return <div className="slash-preview-bookmark"><div /><span><b>{title === 'HTML' ? 'Local HTML' : 'example.com'}</b><em /></span></div>;
    case 'Table of contents':
      return <div className="slash-preview-toc"><b>Page title</b><span>Heading 1</span><span className="is-sub">Heading 2</span><span>Heading 3</span></div>;
    case 'Block equation':
    case 'Inline equation':
      return <div className="slash-preview-equation">x² + y² = z²</div>;
    case 'Whiteboard':
      return <div className="slash-preview-whiteboard"><span /><i /><b>✎</b></div>;
    case 'Breadcrumb':
      return <div className="slash-preview-breadcrumb"><span>Parent</span> / <span>Page</span></div>;
    case 'Synced block':
      return <div className="slash-preview-synced"><div>A</div><div>B</div><div>C</div></div>;
    case '2 columns': case '3 columns': case '4 columns': case '5 columns': {
      const count = Number(title[0]);
      return <div className="slash-preview-columns" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>{Array.from({ length: count }, (_, index) => <div key={index}><Lines count={2} widths={[88, 60]} /></div>)}</div>;
    }
    case 'Tabs':
      return <div className="slash-preview-tabs"><div><span className="is-active">Tab 1</span><span>Tab 2</span><span>+</span></div><Lines count={2} widths={[78, 52]} /></div>;
    case 'Date or reminder':
      return <div className="slash-preview-date"><span>📅</span><b>May 29, 2026</b><em>Reminder</em></div>;
    case 'Emoji':
      return <div className="slash-preview-emoji">😀 🎉 🌟 💡 🚀 ❤️</div>;
    case 'Mention a page':
      return <div className="slash-preview-page"><span>@</span><b>Mentioned page</b></div>;
    case 'Database - Inline':
    case 'Database - Full page':
      return <div className="slash-preview-database"><strong>▦ Database</strong><Lines count={3} widths={[92, 78, 86]} /></div>;
    default:
      return <Lines count={3} widths={[88, 72, 50]} />;
  }
}

/**
 * Notion's slash menu: grouped canonical names, shortcuts, a sticky
 * "Close menu esc" footer and a floating visual preview for the highlighted
 * block. Offline only - no AI, Beta or connected cloud apps.
 */
export function NotionSlashMenu({ items, selectedIndex, onItemClick }: SlashMenuProps): React.ReactElement {
  const [hovered, setHovered] = useState<number | null>(null);
  const [flip, setFlip] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const activeIndex = hovered ?? selectedIndex ?? 0;
  const active = items[activeIndex];

  useEffect(() => {
    // Only drop a hover that no longer exists; resetting on every new items
    // array would clear the hover one render after it was set.
    setHovered((current) => (current !== null && current >= items.length ? null : current));
  }, [items.length]);
  useLayoutEffect(() => {
    const rect = menuRef.current?.getBoundingClientRect();
    if (rect) setFlip(rect.right + 300 > window.innerWidth);
  }, [items.length]);

  return (
    <div className="notion-slash-root" ref={menuRef} data-flip={flip || undefined}>
      <div className="notion-slash-menu" role="listbox" aria-label="Block types">
        {items.map((item, index) => {
          const showGroup = index === 0 || items[index - 1]?.group !== item.group;
          return (
            <Fragment key={`${item.group ?? ''}:${item.title}:${index}`}>
              {showGroup && item.group && <div className="notion-slash-group">{item.group}</div>}
              <button
                type="button"
                role="option"
                aria-selected={index === selectedIndex}
                className={`notion-slash-item ${index === activeIndex ? 'is-active' : ''}`}
                onMouseEnter={() => setHovered(index)}
                onClick={() => onItemClick?.(item)}
              >
                <span className="notion-slash-icon" aria-hidden="true">{item.icon}</span>
                <span className="notion-slash-title">{item.title}</span>
                {item.shortcut && <kbd>{item.shortcut}</kbd>}
              </button>
            </Fragment>
          );
        })}
        {items.length === 0 && <div className="notion-slash-empty">No matching blocks</div>}
        <div className="notion-slash-footer"><span>Close menu</span><kbd>esc</kbd></div>
      </div>
      {active && (
        <div className="notion-slash-preview" aria-hidden="true">
          <div className="notion-slash-preview-card"><SlashPreview title={active.title} /></div>
          <strong>{active.title}</strong>
          <p>{active.caption ?? active.subtext ?? 'Insert this block at the cursor.'}</p>
        </div>
      )}
    </div>
  );
}
