/** Notion appends a 32-hex UUID to exported page/folder names. */
const EXPORT_UUID_SUFFIX = /-[0-9a-f]{32}$/i;

export function stripExportUuid(name: string): string {
  return name.replace(/\.(md|markdown|txt|html|htm)$/i, '').replace(EXPORT_UUID_SUFFIX, '').trim();
}
