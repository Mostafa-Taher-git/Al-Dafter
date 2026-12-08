import { createReactInlineContentSpec } from '@blocknote/react';
import { PageIcon } from '../PageIcon';
import { useEditorUI } from './editor-context';

function PageChip({ pageId, title, icon }: { pageId: string; title: string; icon: string }): React.ReactElement {
  const ui = useEditorUI();
  return (
    <span
      className="notion-page-mention-token bn-inline-page-token"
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
