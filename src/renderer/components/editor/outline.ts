/** Pure helpers for the floating page outline rail (kept out of the React file so they unit-test in node). */

export interface OutlineHeading { id: string; level: number; text: string }

export interface OutlineDocumentBlock {
  id?: string;
  type?: string;
  props?: Record<string, unknown>;
  content?: Array<{ type?: string; text?: string }>;
  children?: OutlineDocumentBlock[];
}

/** Flatten heading blocks (H1–H4) from a BlockNote document tree, in reading order. */
export function collectOutlineHeadings(blocks: OutlineDocumentBlock[], output: OutlineHeading[] = []): OutlineHeading[] {
  for (const block of blocks) {
    if (block.type === 'heading' && Array.isArray(block.content)) {
      const text = block.content.filter((item) => item.type === 'text').map((item) => item.text ?? '').join('').trim();
      const level = Math.min(4, Math.max(1, Number(block.props?.level ?? 1)));
      if (text && block.id) output.push({ id: block.id, level, text });
    }
    if (Array.isArray(block.children) && block.children.length) collectOutlineHeadings(block.children, output);
  }
  return output;
}

/** First heading at or above the viewport reading line is the active one. */
export function activeHeadingAt(headings: OutlineHeading[], positions: Map<string, number>, line = 160): string | null {
  let active: string | null = null;
  for (const heading of headings) {
    const top = positions.get(heading.id);
    if (top === undefined) continue;
    if (top <= line) active = heading.id;
    else break;
  }
  return active ?? headings[0]?.id ?? null;
}
