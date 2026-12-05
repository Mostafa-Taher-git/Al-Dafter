/** Notion appends a 32-hex UUID to exported page/folder names. */
const NOTION_UUID = /-[0-9a-f]{32}$/i;

export function stripNotionUuid(name: string): string {
  return name.replace(/\.(md|markdown|txt|html|htm)$/i, '').replace(NOTION_UUID, '').trim();
}
