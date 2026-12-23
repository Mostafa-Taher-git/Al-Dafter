export interface CodeLanguageOption {
  id: string;
  name: string;
  aliases?: string[];
}

export const CODE_BLOCK_LANGUAGE_LIST: readonly CodeLanguageOption[] = [
  { id: 'text', name: 'Plain text', aliases: ['txt', 'plain', 'plaintext', 'none', 'raw'] },
  { id: 'javascript', name: 'JavaScript', aliases: ['js', 'jsx', 'mjs', 'cjs'] },
  { id: 'typescript', name: 'TypeScript', aliases: ['ts', 'tsx', 'mts', 'cts'] },
  { id: 'python', name: 'Python', aliases: ['py', 'python3'] },
  { id: 'html', name: 'HTML', aliases: ['htm', 'xhtml', 'svg'] },
  { id: 'xml', name: 'XML', aliases: ['plist', 'xaml', 'xsl'] },
  { id: 'css', name: 'CSS', aliases: ['scss', 'sass', 'less'] },
  { id: 'json', name: 'JSON', aliases: ['jsonc', 'json5', 'jsonl'] },
  { id: 'bash', name: 'Bash', aliases: ['sh', 'shell', 'zsh', 'console', 'shell-session', 'shellsession'] },
  { id: 'powershell', name: 'PowerShell', aliases: ['ps1', 'ps', 'pwsh'] },
  { id: 'batch', name: 'Batch', aliases: ['bat', 'cmd', 'dos'] },
  { id: 'sql', name: 'SQL', aliases: ['mysql', 'pgsql', 'postgresql', 'sqlite', 'tsql', 'plsql'] },
  { id: 'markdown', name: 'Markdown', aliases: ['md', 'mdx'] },
  { id: 'yaml', name: 'YAML', aliases: ['yml'] },
  { id: 'toml', name: 'TOML' },
  { id: 'ini', name: 'INI', aliases: ['conf', 'cfg', 'config', 'properties', 'env', 'dotenv'] },
  { id: 'rust', name: 'Rust', aliases: ['rs'] },
  { id: 'go', name: 'Go', aliases: ['golang'] },
  { id: 'java', name: 'Java' },
  { id: 'c', name: 'C', aliases: ['h'] },
  { id: 'cpp', name: 'C++', aliases: ['c++', 'cc', 'cxx', 'hpp', 'hh'] },
  { id: 'csharp', name: 'C#', aliases: ['cs', 'c#', 'dotnet'] },
  { id: 'php', name: 'PHP' },
  { id: 'ruby', name: 'Ruby', aliases: ['rb'] },
  { id: 'swift', name: 'Swift' },
  { id: 'kotlin', name: 'Kotlin', aliases: ['kt', 'kts'] },
  { id: 'dart', name: 'Dart' },
  { id: 'r', name: 'R', aliases: ['rlang'] },
  { id: 'lua', name: 'Lua' },
  { id: 'perl', name: 'Perl', aliases: ['pl'] },
  { id: 'scala', name: 'Scala' },
  { id: 'elixir', name: 'Elixir', aliases: ['ex', 'exs'] },
  { id: 'haskell', name: 'Haskell', aliases: ['hs'] },
  { id: 'zig', name: 'Zig' },
  { id: 'graphql', name: 'GraphQL', aliases: ['gql'] },
  { id: 'latex', name: 'LaTeX', aliases: ['tex', 'math'] },
  { id: 'mermaid', name: 'Mermaid' },
  { id: 'dataview', name: 'Dataview', aliases: ['dataviewjs'] },
  { id: 'csv', name: 'CSV', aliases: ['tsv'] },
  { id: 'http', name: 'HTTP', aliases: ['rest'] },
  { id: 'nginx', name: 'Nginx' },
  { id: 'makefile', name: 'Makefile', aliases: ['make', 'mk', 'cmake'] },
  { id: 'terraform', name: 'Terraform', aliases: ['tf', 'hcl'] },
  { id: 'dockerfile', name: 'Dockerfile', aliases: ['docker'] },
  { id: 'diff', name: 'Diff', aliases: ['patch'] },
  { id: 'log', name: 'Log' },
];

export const SUPPORTED_CODE_LANGUAGES: Record<string, { name: string; aliases?: string[] }> = Object.fromEntries(
  CODE_BLOCK_LANGUAGE_LIST.map((entry) => [entry.id, { name: entry.name, ...(entry.aliases ? { aliases: entry.aliases } : {}) }]),
);

const SUPPORTED_LANGUAGE_IDS = new Set<string>(Object.keys(SUPPORTED_CODE_LANGUAGES));

export function normalizeCodeLanguage(raw: unknown): string {
  const value = String(raw ?? '').trim().toLowerCase().split(/\s+/)[0] ?? '';
  if (!value) return 'text';
  for (const entry of CODE_BLOCK_LANGUAGE_LIST) {
    if (entry.id === value || entry.name.toLowerCase() === value || entry.aliases?.includes(value)) return entry.id;
  }
  return value;
}

/**
 * Always returns a language key guaranteed to exist in SUPPORTED_CODE_LANGUAGES.
 * Prevents BlockNote's built-in codeBlock spec from throwing on unknown fence tags.
 */
export function safeCodeLanguage(raw: unknown): string {
  const normalized = normalizeCodeLanguage(raw);
  return SUPPORTED_LANGUAGE_IDS.has(normalized) ? normalized : 'text';
}

export function codeLanguageLabel(raw: unknown): string {
  const normalized = normalizeCodeLanguage(raw);
  const found = CODE_BLOCK_LANGUAGE_LIST.find((entry) => entry.id === normalized);
  if (found) return found.name;
  return normalized ? normalized.charAt(0).toUpperCase() + normalized.slice(1) : 'Plain text';
}
