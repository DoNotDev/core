import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { rollup } from 'rollup';
import type { OutputChunk } from 'rollup';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getManualChunks } from '../chunking.js';

/** Bare specifier -> fixture file under node_modules/ */
const PACKAGES: Record<string, string> = {
  react: 'react/index.js',
  'lucide-react': 'lucide-react/index.js',
  '@donotdev/ai/chatbot/react': '@donotdev/ai/dist/chatbot/react/ChatBot.js',
  '@xyflow/react': '@xyflow/react/dist/index.js',
};

const SOURCES: Record<string, string> = {
  'react/index.js': 'export const forwardRef = (render) => render;\n',
  'lucide-react/index.js':
    "import { forwardRef } from 'react';\nexport const Icon = forwardRef(() => 'icon');\n",
  '@donotdev/ai/dist/chatbot/react/ChatBot.js':
    "import { forwardRef } from 'react';\nimport { Icon } from 'lucide-react';\nexport const ChatBot = forwardRef(() => Icon);\n",
  '@xyflow/react/dist/index.js':
    "import { forwardRef } from 'react';\nimport { Icon } from 'lucide-react';\nexport const Flow = forwardRef(() => Icon);\n",
};

/** Chunk names reachable from `start` through static imports. */
function reachable(byFile: Map<string, OutputChunk>, start: OutputChunk): Set<string> {
  const seen = new Set<string>();
  const stack = [...start.imports];
  while (stack.length) {
    const file = stack.pop() as string;
    if (seen.has(file)) continue;
    seen.add(file);
    stack.push(...(byFile.get(file)?.imports ?? []));
  }
  return seen;
}

describe('Vite chunking (manualChunks)', () => {
  let root: string;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'dndev-vite-chunking-'));
    for (const [file, code] of Object.entries(SOURCES)) {
      const path = join(root, 'node_modules', file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, code);
    }
    writeFileSync(
      join(root, 'main.js'),
      "import { forwardRef } from 'react';\nimport { ChatBot } from '@donotdev/ai/chatbot/react';\nimport { Flow } from '@xyflow/react';\nconsole.log(forwardRef, ChatBot, Flow);\n"
    );
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  // REGRESSION: the '/react/' pattern matched @donotdev/ai/dist/chatbot/react/*, so
  // react-core imported lucide while lucide imported React: lucide evaluated
  // first and threw "Cannot read properties of undefined (reading 'forwardRef')".
  it('keeps react-core a leaf: packages with a react/ subfolder stay out of it', async () => {
    const bundle = await rollup({
      input: join(root, 'main.js'),
      plugins: [
        {
          name: 'fixture-resolve',
          resolveId(source) {
            const file = PACKAGES[source];
            return file ? join(root, 'node_modules', file) : null;
          },
        },
      ],
    });
    const { output } = await bundle.generate({ format: 'es', manualChunks: getManualChunks });
    await bundle.close();

    const chunks = output.filter((item): item is OutputChunk => item.type === 'chunk');
    const byFile = new Map(chunks.map((chunk) => [chunk.fileName, chunk]));
    const reactCore = chunks.find((chunk) => chunk.name === 'react-core');

    expect(reactCore).toBeDefined();
    const reactCoreModules = Object.keys((reactCore as OutputChunk).modules).map((id) =>
      id.replace(/\\/g, '/')
    );
    expect(reactCoreModules).toEqual([`${root.replace(/\\/g, '/')}/node_modules/react/index.js`]);
    expect(reachable(byFile, reactCore as OutputChunk)).not.toContain(
      (reactCore as OutputChunk).fileName
    );
  });
});
