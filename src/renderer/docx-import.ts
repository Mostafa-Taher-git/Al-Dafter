import { uploadAsset } from './assets';
import { readZipEntries, type ZipEntry } from './zip-import';
import type { NewBlockInput } from '../shared/types.js';

/**
 * Offline .docx import: reads the OOXML ZIP (document, relationships,
 * numbering, media) and produces native AL-Dafter blocks. No Word install and
 * no network are required.
 */

const IMAGE_MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  svg: 'image/svg+xml', bmp: 'image/bmp', tiff: 'image/tiff', emf: 'image/emf', wmf: 'image/wmf',
};

export interface DocxImportResult {
  title: string;
  blocks: NewBlockInput[];
  images: number;
  warnings: string[];
}

function parseXml(text: string): Document {
  const document = new DOMParser().parseFromString(text, 'application/xml');
  if (document.getElementsByTagName('parsererror').length > 0) throw new Error('The DOCX XML could not be parsed.');
  return document;
}

function child(element: Element | null | undefined, localName: string): Element | null {
  if (!element) return null;
  for (const item of Array.from(element.children)) if (item.localName === localName) return item;
  return null;
}

function attr(element: Element | null | undefined, name: string): string {
  return element?.getAttribute(`w:${name}`) ?? element?.getAttribute(name) ?? '';
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function decode(entry: ZipEntry): string {
  return new TextDecoder('utf-8').decode(entry.data);
}

export async function importDocx(file: File): Promise<DocxImportResult> {
  const entries = await readZipEntries(file);
  const byName = new Map(entries.map((entry) => [entry.name.replace(/\\/g, '/'), entry]));
  const documentEntry = byName.get('word/document.xml');
  if (!documentEntry) throw new Error(`${file.name}: this is not a Word document (word/document.xml is missing).`);
  const warnings: string[] = [];

  const title = (() => {
    const core = byName.get('docProps/core.xml');
    const fromCore = core ? /<dc:title[^>]*>([^<]*)<\/dc:title>/i.exec(decode(core))?.[1]?.trim() : '';
    return (fromCore || file.name.replace(/\.docx$/i, '')).slice(0, 500) || 'Imported document';
  })();

  const rels = new Map<string, string>();
  const relEntry = byName.get('word/_rels/document.xml.rels');
  if (relEntry) {
    const relDoc = parseXml(decode(relEntry));
    for (const relationship of Array.from(relDoc.getElementsByTagName('Relationship'))) {
      const id = relationship.getAttribute('Id');
      const target = relationship.getAttribute('Target');
      if (id && target) rels.set(id, target.replace(/^\.?\//, ''));
    }
  }

  const numbering = new Map<string, 'bullet' | 'decimal'>();
  const numberingEntry = byName.get('word/numbering.xml');
  if (numberingEntry) {
    const numberingDoc = parseXml(decode(numberingEntry));
    const abstractFormats = new Map<string, 'bullet' | 'decimal'>();
    for (const abstract of Array.from(numberingDoc.getElementsByTagName('w:abstractNum'))) {
      const id = abstract.getAttribute('w:abstractNumId') ?? '';
      const format = abstract.getElementsByTagName('w:numFmt')[0]?.getAttribute('w:val') ?? '';
      abstractFormats.set(id, format === 'bullet' ? 'bullet' : 'decimal');
    }
    for (const num of Array.from(numberingDoc.getElementsByTagName('w:num'))) {
      const numId = num.getAttribute('w:numId') ?? '';
      const abstractId = num.getElementsByTagName('w:abstractNumId')[0]?.getAttribute('w:val') ?? '';
      numbering.set(numId, abstractFormats.get(abstractId) ?? 'bullet');
    }
  }

  const uploadImage = async (relationshipId: string): Promise<string | null> => {
    const target = rels.get(relationshipId);
    if (!target) return null;
    const path = target.startsWith('word/') ? target : `word/${target}`;
    const entry = byName.get(path);
    if (!entry) return null;
    const extension = path.split('.').pop()?.toLowerCase() ?? 'png';
    const mime = IMAGE_MIME[extension] ?? 'application/octet-stream';
    try {
      const source = new File([entry.data.slice().buffer as ArrayBuffer], path.split('/').pop() ?? 'image.png', { type: mime });
      return await uploadAsset(source, { maxDimension: 1920, mime: 'image/webp', quality: 0.86 });
    } catch (error) {
      warnings.push(`Image ${path}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  };

  const document = parseXml(decode(documentEntry));
  const blocks: NewBlockInput[] = [];
  let images = 0;

  const runHtml = async (run: Element): Promise<{ html: string; images: string[] }> => {
    const properties = child(run, 'rPr');
    let bold = false;
    let italic = false;
    let underline = false;
    let strike = false;
    let color = '';
    if (properties) {
      bold = Boolean(child(properties, 'b'));
      italic = Boolean(child(properties, 'i'));
      underline = Boolean(child(properties, 'u'));
      strike = Boolean(child(properties, 'strike'));
      const value = child(properties, 'color')?.getAttribute('w:val');
      if (value && /^[0-9a-f]{6}$/i.test(value)) color = `#${value}`;
    }
    let html = '';
    const foundImages: string[] = [];
    for (const node of Array.from(run.children)) {
      if (node.localName === 't') html += escapeHtml(node.textContent ?? '');
      else if (node.localName === 'tab') html += '\t';
      else if (node.localName === 'br' || node.localName === 'cr') html += '<br>';
      else if (node.localName === 'drawing' || node.localName === 'pict') {
        for (const blip of Array.from(node.getElementsByTagName('a:blip'))) {
          const relationshipId = blip.getAttribute('r:embed') ?? blip.getAttribute('embed') ?? '';
          const reference = relationshipId ? await uploadImage(relationshipId) : null;
          if (reference) { foundImages.push(reference); images += 1; }
        }
      }
    }
    if (!html) return { html: '', images: foundImages };
    // Semantic tags survive sanitization; CSS font-weight does not.
    if (color) html = `<span style="color:${color}">${html}</span>`;
    if (strike) html = `<s>${html}</s>`;
    if (underline) html = `<u>${html}</u>`;
    if (italic) html = `<em>${html}</em>`;
    if (bold) html = `<strong>${html}</strong>`;
    return { html, images: foundImages };
  };

  const paragraphBlock = async (paragraph: Element): Promise<void> => {
    const properties = child(paragraph, 'pPr');
    const styleName = attr(child(properties, 'pStyle'), 'val');
    const headingMatch = /^heading\s*([1-4])$/i.exec(styleName) ?? /^h([1-4])$/i.exec(styleName);
    const numPr = child(properties, 'numPr');
    const numId = attr(child(numPr, 'numId'), 'val');
    const level = Math.max(0, Math.min(5, Number(attr(child(numPr, 'ilvl'), 'val') || 0)));
    const listType = numId ? numbering.get(numId) ?? 'bullet' : null;

    let html = '';
    const imageRefs: string[] = [];
    for (const run of Array.from(paragraph.getElementsByTagName('w:r'))) {
      const result = await runHtml(run);
      html += result.html;
      imageRefs.push(...result.images);
    }
    // Hyperlinks keep their text (the relationship URL is optional).
    if (!html && !imageRefs.length) return;
    if (headingMatch) {
      blocks.push({ kind: `heading${headingMatch[1]}` as NewBlockInput['kind'], content: html });
    } else if (listType) {
      blocks.push({
        kind: listType === 'bullet' ? 'bulleted' : 'numbered',
        content: html,
        data: level > 0 ? { indent: level } : {},
      });
    } else {
      blocks.push({ kind: 'paragraph', content: html });
    }
    for (const reference of imageRefs) blocks.push({ kind: 'image', data: { url: reference, caption: '' } });
  };

  const tableBlock = (table: Element): void => {
    const rows: string[][] = [];
    for (const row of Array.from(table.children).filter((item) => item.localName === 'tr')) {
      const cells: string[] = [];
      for (const cell of Array.from(row.children).filter((item) => item.localName === 'tc')) {
        const text = Array.from(cell.getElementsByTagName('w:p')).map((paragraph) => paragraph.textContent ?? '').join('\n').trim();
        cells.push(text);
      }
      if (cells.length) rows.push(cells);
    }
    if (rows.length) blocks.push({ kind: 'table', data: { rows } });
  };

  const walk = async (container: Element): Promise<void> => {
    for (const item of Array.from(container.children)) {
      if (item.localName === 'p') await paragraphBlock(item);
      else if (item.localName === 'tbl') tableBlock(item);
      else if (item.localName === 'sdt' || item.localName === 'sdtContent' || item.localName === 'body') await walk(item);
    }
  };

  const body = document.getElementsByTagName('w:body')[0] ?? document.documentElement;
  await walk(body);

  return { title, blocks, images, warnings };
}
