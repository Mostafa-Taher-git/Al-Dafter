import { useState } from 'react';
import { createReactInlineContentSpec } from '@blocknote/react';
import { CalendarDays } from 'lucide-react';
import { PageIcon } from '../PageIcon';
import { WorkspacePopover } from '../RadixUI';
import { api } from '../../api';
import { renderMath } from '../../../shared/math.js';
import { useEditorUI } from './editor-context';

function PageChip({ pageId, title, icon }: { pageId: string; title: string; icon: string }): React.ReactElement {
  const ui = useEditorUI();
  return (
    <span
      className="ws-page-mention-token bn-inline-page-token"
      data-page-id={pageId}
      contentEditable={false}
      role="link"
      tabIndex={0}
      onPointerDown={(event) => event.preventDefault()}
      onClick={(event) => { event.preventDefault(); event.stopPropagation(); if (pageId) ui.onOpenPage(pageId); }}
      onKeyDown={(event) => { if (event.key === 'Enter' && pageId) ui.onOpenPage(pageId); }}
    >
      {icon ? <span className="bn-inline-page-icon" aria-hidden="true"><PageIcon name={icon} size={14} /></span> : null}
      <span dir="auto">{title || 'Untitled'}</span>
    </span>
  );
}

export const mentionSpec = createReactInlineContentSpec(
  {
    type: 'mention',
    content: 'none',
    propSchema: {
      pageId: { default: '' },
      title: { default: '' },
      icon: { default: '' },
    },
  },
  {
    render: ({ inlineContent }) => (
      <PageChip pageId={inlineContent.props.pageId} title={inlineContent.props.title} icon={inlineContent.props.icon} />
    ),
  },
);

export const pageLinkSpec = createReactInlineContentSpec(
  {
    type: 'pageLink',
    content: 'none',
    propSchema: {
      pageId: { default: '' },
      title: { default: '' },
      icon: { default: '' },
    },
  },
  {
    render: ({ inlineContent }) => (
      <PageChip pageId={inlineContent.props.pageId} title={inlineContent.props.title} icon={inlineContent.props.icon} />
    ),
  },
);

/** Inline date chip with an optional label and reminder note. */
export const dateReminderSpec = createReactInlineContentSpec(
  {
    type: 'dateReminder',
    content: 'none',
    propSchema: {
      date: { default: '' },
      label: { default: '' },
      reminder: { default: '' },
    },
  },
  {
    render: ({ inlineContent, updateInlineContent }) => {
      const { date, label, reminder } = inlineContent.props;
      const [open, setOpen] = useState(false);
      const [draft, setDraft] = useState({ date, label, reminder });
      const openMenu = (next: boolean): void => {
        if (next) setDraft({ date, label, reminder });
        setOpen(next);
      };
      const saved = date || label;
      return (
        <WorkspacePopover
          open={open}
          onOpenChange={openMenu}
          className="inline-date-popover"
          role="dialog"
          ariaLabel="Date or reminder"
          trigger={(
            <span className={`inline-date-chip ${saved ? '' : 'is-empty'}`} contentEditable={false} role="button" tabIndex={0} onClick={(event) => { event.stopPropagation(); openMenu(true); }}>
              <CalendarDays size={12} aria-hidden="true" />
              <span>{label || date || 'Date'}</span>
              {reminder && <em title={reminder}>⏰</em>}
            </span>
          )}
        >
          <strong>Date or reminder</strong>
          <label>Date<input type="date" value={draft.date} onChange={(event) => setDraft({ ...draft, date: event.target.value })} /></label>
          <label>Label<input value={draft.label} placeholder="e.g. Launch day" onChange={(event) => setDraft({ ...draft, label: event.target.value })} /></label>
          <label>Reminder<input value={draft.reminder} placeholder="e.g. 9:00" onChange={(event) => setDraft({ ...draft, reminder: event.target.value })} /></label>
          <div className="inline-date-actions">
            <button type="button" onClick={() => { updateInlineContent({ type: 'dateReminder', props: { date: '', label: '', reminder: '' } } as never); setOpen(false); }}>Clear</button>
            <button type="button" className="primary-button" onClick={() => { updateInlineContent({ type: 'dateReminder', props: draft } as never); setOpen(false); }}>Save</button>
          </div>
        </WorkspacePopover>
      );
    },
  },
);

/** Inline KaTeX equation with an edit popover. */export const inlineEquationSpec = createReactInlineContentSpec(
  {
    type: 'inlineEquation',
    content: 'none',
    propSchema: {
      expression: { default: 'x^2' },
    },
  },
  {
    render: ({ inlineContent, updateInlineContent }) => {
      const expression = inlineContent.props.expression;
      const [open, setOpen] = useState(false);
      const [draft, setDraft] = useState(expression);
      const rendered = renderMath(expression, false);
      return (
        <WorkspacePopover
          open={open}
          onOpenChange={(next) => { if (next) setDraft(expression); setOpen(next); }}
          className="inline-equation-popover"
          role="dialog"
          ariaLabel="Inline equation"
          trigger={(
            <span
              className="inline-equation" data-equation={expression} contentEditable={false}
              role="button" tabIndex={0} title={expression}
              onClick={(event) => { event.stopPropagation(); setOpen(true); }}
              dangerouslySetInnerHTML={{ __html: rendered.error ? expression : rendered.html }}
            />
          )}
        >
          <strong>Inline equation</strong>
          <input value={draft} dir="ltr" placeholder="e.g. E = mc^2" aria-label="Equation expression" onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { updateInlineContent({ type: 'inlineEquation', props: { expression: draft } } as never); setOpen(false); } }} />
          <div className="inline-equation-preview" dir="ltr">{renderMath(draft, false).error ? 'Invalid expression' : <span dangerouslySetInnerHTML={{ __html: renderMath(draft, false).html }} />}</div>
          <div className="inline-date-actions">
            <button type="button" onClick={() => setOpen(false)}>Cancel</button>
            <button type="button" className="primary-button" onClick={() => { updateInlineContent({ type: 'inlineEquation', props: { expression: draft } } as never); setOpen(false); }}>Apply</button>
          </div>
        </WorkspacePopover>
      );
    },
  },
);

/** Inline vector icon or custom uploaded emoji rendered crisply inside text. */
export const inlineIconSpec = createReactInlineContentSpec(
  {
    type: 'inlineIcon',
    content: 'none',
    propSchema: {
      icon: { default: '' },
    },
  },
  {
    render: ({ inlineContent }) => (
      <span
        className="ws-inline-icon-token"
        data-icon={inlineContent.props.icon}
        contentEditable={false}
      >
        <PageIcon name={inlineContent.props.icon} size={16} />
      </span>
    ),
  },
);

/** Rich inline chip for a pasted web URL with a Notion-style hover preview. */
export const webMentionSpec = createReactInlineContentSpec(
  {
    type: 'webMention',
    content: 'none',
    propSchema: {
      url: { default: '' },
      title: { default: '' },
      site: { default: '' },
      author: { default: '' },
      icon: { default: '' },
      image: { default: '' },
      provider: { default: 'web' },
    },
  },
  {
    render: ({ inlineContent }) => {
      const props = inlineContent.props;
      const [hovered, setHovered] = useState(false);
      const [imageFailed, setImageFailed] = useState(false);
      const label = props.author || props.site || 'Web';
      const isYouTube = props.provider === 'youtube';
      const open = (): void => { if (props.url) void api.openExternal(props.url).catch(() => undefined); };
      return (
        <span
          className="web-mention-token"
          contentEditable={false}
          role="link"
          tabIndex={0}
          data-url={props.url}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onClick={open}
          onKeyDown={(event) => { if (event.key === 'Enter') open(); }}
        >
          <span className={`web-mention-favicon${isYouTube ? ' is-youtube' : ''}`} aria-hidden="true">{isYouTube ? '▶' : (props.site || 'W').charAt(0).toUpperCase()}</span>
          <span className="web-mention-site">{label}</span>
          <span className="web-mention-title">{props.title || props.url}</span>
          {hovered && (
            <span className="web-mention-hover-card" role="tooltip">
              {props.image && !imageFailed
                ? <img className="web-mention-hover-image" src={props.image} alt="" onError={() => setImageFailed(true)} />
                : <span className="web-mention-hover-image is-fallback" aria-hidden="true">{isYouTube ? <span className="web-mention-yt-badge">▶</span> : '🌐'}</span>}
              <strong>{props.title || props.url}</strong>
              <span className="web-mention-hover-site">{props.site}{props.author ? ` · ${props.author}` : ''}</span>
              <span className="web-mention-hover-url">{props.url}</span>
            </span>
          )}
        </span>
      );
    },
  },
);
