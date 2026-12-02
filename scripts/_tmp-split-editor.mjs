import { readFileSync, writeFileSync } from 'node:fs';
const path = 'src/renderer/components/Editor.tsx';
const lines = readFileSync(path, 'utf8').split('\n');
const imports = lines.slice(0, 25).join('\n'); // through WhiteboardView import (line 25 index 24)
const sharedBody = lines.slice(25, 685).join('\n') + '\n' + lines.slice(1842, 1910).join('\n');
const blockBody = lines.slice(685, 1842).join('\n');
const editorBody = lines.slice(1910).join('\n');

// Collect top-level declarations in the shared segment for re-import.
const names = [];
for (const line of sharedBody.split('\n')) {
  const m = /^(?:export )?(?:async )?(?:const|function|interface|type|class|enum)\s+([A-Za-z_$][\w$]*)/.exec(line);
  if (m && !names.includes(m[1])) names.push(m[1]);
}
const exportShared = sharedBody.replace(/^(const|function|interface|type)\s+/gm, 'export $1 ');
const importShared = `import { ${names.join(', ')} } from './editor-shared.js';\n`;

writeFileSync('src/renderer/components/editor-shared.tsx', imports + '\n' + exportShared + '\n');
writeFileSync('src/renderer/components/BlockEditor.tsx', imports + '\n' + importShared + blockBody.replace(/^function BlockEditor\(/, 'export function BlockEditor(') + '\n');
writeFileSync('src/renderer/components/Editor.tsx', imports + '\n' + importShared + "import { BlockEditor } from './BlockEditor.js';\n" + editorBody + '\n');
console.log('names', names.length, 'sizes', [sharedBody.length, blockBody.length, editorBody.length]);
