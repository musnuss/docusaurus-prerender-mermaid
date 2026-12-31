const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const { renderAllMermaidDiagrams } = require('../renderer');
const { DiagramCache } = require('../cache');

test('re-renders cached diagrams when mermaid code changes for a stable id', async (t) => {
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-')
  );

  t.after(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  const siteDir = tempRoot;
  const docsDir = path.join(siteDir, 'docs');
  const outputDir = path.join(siteDir, 'static', 'img', 'diagrams');
  const tempDir = path.join(siteDir, '.tmp');
  const cache = await DiagramCache.open(path.join(siteDir, '.cache'));
  const renderCalls = [];

  await fs.mkdir(docsDir, { recursive: true });
  await fs.mkdir(outputDir, { recursive: true });
  await fs.mkdir(tempDir, { recursive: true });

  const docPath = path.join(docsDir, 'cache-check.mdx');
  const writeDoc = (label) =>
    fs.writeFile(
      docPath,
      [
        '# Cache Check',
        '',
        '```mermaid',
        '---',
        'id: stable-id',
        '---',
        'graph TD',
        `  A[${label}] --> B[Done]`,
        '```',
        '',
      ].join('\n')
    );

  const baseOptions = {
    siteDir,
    contentPaths: ['docs'],
    outputDir,
    themeConfigPath: null,
    themeConfigHash: 'default',
    cache,
    defaultLocale: 'en',
    outputFormat: 'svg',
    concurrency: 1,
    mmdcArgs: ['-b', 'transparent'],
    tempDir,
    themeName: 'neutral',
    outputSuffix: '-light',
    renderDiagram: async (task) => {
      renderCalls.push(task.filename);
      await fs.writeFile(task.outputPath, task.mermaidCode);
    },
  };

  await writeDoc('Initial');
  await renderAllMermaidDiagrams(baseOptions);
  assert.equal(renderCalls.length, 1);
  const outputFiles = await fs.readdir(outputDir);
  assert.equal(outputFiles.length, 1);
  assert.match(outputFiles[0], /^stable-id-[a-f0-9]{10}-en-light\.svg$/);
  const outputFile = path.join(outputDir, outputFiles[0]);
  assert.match(await fs.readFile(outputFile, 'utf8'), /Initial/);

  await renderAllMermaidDiagrams(baseOptions);
  assert.equal(renderCalls.length, 1);

  await writeDoc('Updated');
  await renderAllMermaidDiagrams(baseOptions);
  assert.equal(renderCalls.length, 2);
  assert.match(await fs.readFile(outputFile, 'utf8'), /Updated/);
});

test('renders separate assets when explicit ids are reused across files', async (t) => {
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-')
  );

  t.after(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  const siteDir = tempRoot;
  const docsDir = path.join(siteDir, 'docs');
  const nestedDocsDir = path.join(siteDir, 'docs', 'nested');
  const outputDir = path.join(siteDir, 'static', 'img', 'diagrams');
  const tempDir = path.join(siteDir, '.tmp');
  const renderCalls = [];

  await fs.mkdir(docsDir, { recursive: true });
  await fs.mkdir(nestedDocsDir, { recursive: true });
  await fs.mkdir(outputDir, { recursive: true });
  await fs.mkdir(tempDir, { recursive: true });

  await fs.writeFile(
    path.join(docsDir, 'first.mdx'),
    [
      '```mermaid',
      '---',
      'id: shared-id',
      '---',
      'graph TD',
      '  A[First] --> B[Diagram]',
      '```',
      '',
    ].join('\n')
  );

  await fs.writeFile(
    path.join(nestedDocsDir, 'second.mdx'),
    [
      '```mermaid',
      '---',
      'id: shared-id',
      '---',
      'graph TD',
      '  A[Second] --> B[Diagram]',
      '```',
      '',
    ].join('\n')
  );

  await renderAllMermaidDiagrams({
    siteDir,
    contentPaths: ['docs'],
    outputDir,
    themeConfigPath: null,
    themeConfigHash: 'default',
    defaultLocale: 'en',
    outputFormat: 'svg',
    concurrency: 1,
    mmdcArgs: ['-b', 'transparent'],
    tempDir,
    themeName: 'neutral',
    outputSuffix: '-light',
    renderDiagram: async (task) => {
      renderCalls.push(task.filename);
      await fs.writeFile(task.outputPath, task.mermaidCode);
    },
  });

  const outputFiles = (await fs.readdir(outputDir)).sort();
  assert.equal(outputFiles.length, 2);
  assert.notEqual(outputFiles[0], outputFiles[1]);
  assert.match(outputFiles[0], /^shared-id-[a-f0-9]{10}-en-light\.svg$/);
  assert.match(outputFiles[1], /^shared-id-[a-f0-9]{10}-en-light\.svg$/);
  assert.equal(renderCalls.length, 2);
});
test('renders draft docs in development and skips them in production', async (t) => {
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-')
  );
  const previousEnv = process.env.NODE_ENV;

  t.after(async () => {
    process.env.NODE_ENV = previousEnv;
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  const siteDir = tempRoot;
  const docsDir = path.join(siteDir, 'docs');
  const outputDir = path.join(siteDir, 'static', 'img', 'diagrams');
  const tempDir = path.join(siteDir, '.tmp');
  const renderCalls = [];

  await fs.mkdir(docsDir, { recursive: true });
  await fs.mkdir(outputDir, { recursive: true });
  await fs.mkdir(tempDir, { recursive: true });

  await fs.writeFile(
    path.join(docsDir, 'draft.mdx'),
    [
      '---',
      'draft: true',
      '---',
      '',
      '```mermaid',
      '---',
      'id: draft-diagram',
      '---',
      'graph TD',
      '  A[Draft] --> B[Diagram]',
      '```',
      '',
    ].join('\n')
  );

  const options = (name) => ({
    siteDir,
    contentPaths: ['docs'],
    outputDir,
    themeConfigPath: null,
    themeConfigHash: 'default',
    defaultLocale: 'en',
    outputFormat: 'svg',
    concurrency: 1,
    mmdcArgs: ['-b', 'transparent'],
    tempDir,
    themeName: 'neutral',
    outputSuffix: '-light',
    renderDiagram: async (task) => {
      renderCalls.push(task.filename);
      await fs.writeFile(task.outputPath, task.mermaidCode);
    },
  });

  process.env.NODE_ENV = 'production';
  await renderAllMermaidDiagrams(options('production'));
  assert.equal(renderCalls.length, 0);

  process.env.NODE_ENV = 'development';
  await renderAllMermaidDiagrams(options('development'));
  assert.equal(renderCalls.length, 1);
  assert.match(renderCalls[0], /^draft-diagram-/);
});

test('ignores mermaid examples nested in other code blocks, like remark', async (t) => {
  const { extractMermaidBlocks } = require('../renderer');
  const { getDiagramFilename } = require('../diagram-utils');
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-')
  );

  t.after(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  const siteDir = tempRoot;
  const docsDir = path.join(siteDir, 'docs');
  const outputDir = path.join(siteDir, 'static', 'img', 'diagrams');
  const tempDir = path.join(siteDir, '.tmp');
  const renderCalls = [];

  await fs.mkdir(docsDir, { recursive: true });
  await fs.mkdir(outputDir, { recursive: true });
  await fs.mkdir(tempDir, { recursive: true });

  const docPath = path.join(docsDir, 'plugin-docs.mdx');
  const content = [
    '# Usage',
    '',
    '````markdown title="Example"',
    '```mermaid',
    '---',
    'id: example-only',
    '---',
    'graph TD',
    '  A[Example] --> B[Only]',
    '```',
    '````',
    '',
    '1. A list item:',
    '',
    '    ```mermaid',
    '    ---',
    '    id: first-real',
    '    ---',
    '    graph TD',
    '      A[First] --> B[Real]',
    '    ```',
    '',
    '~~~mermaid',
    '---',
    'id: second-real',
    '---',
    'graph TD',
    '  A[Second] --> B[Real]',
    '~~~',
    '',
  ].join('\n');
  await fs.writeFile(docPath, content);

  const blocks = extractMermaidBlocks(content);
  assert.equal(blocks.length, 2);
  assert.match(blocks[0], /^---\nid: first-real\n---\ngraph TD\n {2}A\[First\]/);
  assert.match(blocks[1], /id: second-real/);

  await renderAllMermaidDiagrams({
    siteDir,
    contentPaths: ['docs'],
    outputDir,
    themeConfigPath: null,
    themeConfigHash: 'default',
    defaultLocale: 'en',
    outputFormat: 'svg',
    concurrency: 1,
    mmdcArgs: ['-b', 'transparent'],
    tempDir,
    themeName: 'neutral',
    outputSuffix: '-light',
    renderDiagram: async (task) => {
      renderCalls.push(task.filename);
      await fs.writeFile(task.outputPath, task.mermaidCode);
    },
  });

  // The remark plugin numbers only real diagrams: first-real is 0,
  // second-real is 1. The renderer must produce exactly those files.
  const expected = ['first-real', 'second-real'].map((id, diagramIndex) =>
    getDiagramFilename({
      id,
      mermaidCode: '',
      hasExplicitId: true,
      siteDir,
      filePath: docPath,
      diagramIndex,
      locale: 'en',
      outputSuffix: '-light',
      outputFormat: 'svg',
    })
  );
  assert.deepEqual([...renderCalls].sort(), [...expected].sort());
});

test('restores cached diagrams into an empty output directory without rendering', async (t) => {
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-')
  );

  t.after(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  const siteDir = tempRoot;
  const docsDir = path.join(siteDir, 'docs');
  const outputDir = path.join(siteDir, 'static', 'img', 'diagrams');
  const cacheDir = path.join(siteDir, 'node_modules', '.cache', 'diagrams');
  const tempDir = path.join(siteDir, '.tmp');
  const renderCalls = [];

  await fs.mkdir(docsDir, { recursive: true });
  await fs.mkdir(tempDir, { recursive: true });
  await fs.writeFile(
    path.join(docsDir, 'cached.mdx'),
    ['```mermaid', 'graph TD', '  A[Cached] --> B[Diagram]', '```', ''].join(
      '\n'
    )
  );

  const render = async (cache) =>
    renderAllMermaidDiagrams({
      siteDir,
      contentPaths: ['docs'],
      outputDir,
      themeConfigPath: null,
      themeConfigHash: 'default',
      cache,
      defaultLocale: 'en',
      outputFormat: 'svg',
      concurrency: 1,
      mmdcArgs: ['-b', 'transparent'],
      tempDir,
      themeName: 'neutral',
      outputSuffix: '-light',
      renderDiagram: async (task) => {
        renderCalls.push(task.filename);
        await fs.writeFile(task.outputPath, task.mermaidCode);
      },
    });

  const firstCache = await DiagramCache.open(cacheDir);
  const first = await render(firstCache);
  await firstCache.prune(new Set(first.cachedFilenames));
  await firstCache.save();
  assert.equal(renderCalls.length, 1);

  // A fresh checkout: static/ is gone, node_modules/.cache was kept.
  await fs.rm(path.join(siteDir, 'static'), { recursive: true, force: true });
  const second = await render(await DiagramCache.open(cacheDir));

  assert.equal(renderCalls.length, 1);
  assert.equal(second.skippedCount, 1);
  assert.match(
    await fs.readFile(path.join(outputDir, first.cachedFilenames[0]), 'utf8'),
    /A\[Cached\]/
  );
});

test('drops cached images that no diagram uses any more', async (t) => {
  const cacheDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-cache-')
  );

  t.after(async () => {
    await fs.rm(cacheDir, { recursive: true, force: true });
  });

  const source = path.join(cacheDir, 'source.svg');
  await fs.writeFile(source, '<svg/>');
  const cache = await DiagramCache.open(cacheDir);
  await cache.store('kept.svg', 'one', source);
  await cache.store('stale.svg', 'two', source);
  await fs.rm(source);

  await cache.prune(new Set(['kept.svg']));
  await cache.save();

  assert.deepEqual((await fs.readdir(cacheDir)).sort(), [
    'index.json',
    'kept.svg',
  ]);
  assert.deepEqual(Object.keys((await DiagramCache.open(cacheDir)).entries), [
    'kept.svg',
  ]);
});

test('renders a diagram with cache: false on every build and never stores it', async (t) => {
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-')
  );

  t.after(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  const siteDir = tempRoot;
  const docsDir = path.join(siteDir, 'docs');
  const outputDir = path.join(siteDir, 'static', 'img', 'diagrams');
  const cacheDir = path.join(siteDir, 'node_modules', '.cache', 'diagrams');
  const tempDir = path.join(siteDir, '.tmp');
  const renderCalls = [];

  await fs.mkdir(docsDir, { recursive: true });
  await fs.mkdir(tempDir, { recursive: true });
  await fs.writeFile(
    path.join(docsDir, 'today.mdx'),
    [
      '```mermaid',
      '---',
      'cache: false',
      '---',
      'gantt',
      '  Task :a1, 2026-01-01, 30d',
      '```',
      '',
    ].join('\n')
  );

  for (let build = 0; build < 2; build++) {
    const cache = await DiagramCache.open(cacheDir);
    const result = await renderAllMermaidDiagrams({
      siteDir,
      contentPaths: ['docs'],
      outputDir,
      themeConfigPath: null,
      themeConfigHash: 'default',
      cache,
      defaultLocale: 'en',
      outputFormat: 'svg',
      concurrency: 1,
      mmdcArgs: ['-b', 'transparent'],
      tempDir,
      themeName: 'neutral',
      outputSuffix: '-light',
      renderDiagram: async (task) => {
        renderCalls.push(task.filename);
        await fs.writeFile(task.outputPath, task.mermaidCode);
      },
    });
    assert.deepEqual(result.cachedFilenames, []);
    await cache.prune(new Set(result.cachedFilenames));
    await cache.save();
  }

  assert.equal(renderCalls.length, 2);
  assert.deepEqual(
    Object.keys((await DiagramCache.open(cacheDir)).entries),
    []
  );
});

test('renders a diagram that is the same in several locales once and copies it', async (t) => {
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-')
  );

  t.after(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  const siteDir = tempRoot;
  const outputDir = path.join(siteDir, 'static', 'img', 'diagrams');
  const tempDir = path.join(siteDir, '.tmp');
  const renderCalls = [];
  const diagram = ['```mermaid', 'graph TD', '  A --> B', '```', ''].join('\n');

  for (const dir of [
    'docs',
    path.join('i18n', 'en', 'docusaurus-plugin-content-docs', 'current'),
    path.join('i18n', 'ru', 'docusaurus-plugin-content-docs', 'current'),
  ]) {
    await fs.mkdir(path.join(siteDir, dir), { recursive: true });
    await fs.writeFile(path.join(siteDir, dir, 'same.mdx'), diagram);
  }
  await fs.mkdir(tempDir, { recursive: true });

  const result = await renderAllMermaidDiagrams({
    siteDir,
    contentPaths: ['docs'],
    outputDir,
    themeConfigPath: null,
    themeConfigHash: 'default',
    defaultLocale: 'de',
    outputFormat: 'svg',
    concurrency: 2,
    mmdcArgs: ['-b', 'transparent'],
    tempDir,
    themeName: 'neutral',
    outputSuffix: '-light',
    renderDiagram: async (task) => {
      renderCalls.push(task.filename);
      await fs.writeFile(task.outputPath, `<svg>${renderCalls.length}</svg>`);
    },
  });

  assert.equal(renderCalls.length, 1);
  assert.equal(result.copiedCount, 2);
  const files = (await fs.readdir(outputDir)).sort();
  assert.deepEqual(
    files.map((file) => file.replace(/^[a-f0-9]{10}-/, '')),
    ['de-light.svg', 'en-light.svg', 'ru-light.svg']
  );
  for (const file of files) {
    assert.equal(
      await fs.readFile(path.join(outputDir, file), 'utf8'),
      '<svg>1</svg>'
    );
  }
});

test('finds Markdown and MDX files in nested content paths and translations', async (t) => {
  const tempRoot = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-')
  );

  t.after(async () => {
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  const siteDir = tempRoot;
  const outputDir = path.join(siteDir, 'static', 'img', 'diagrams');
  const tempDir = path.join(siteDir, '.tmp');
  const translations = ['i18n', 'fr', 'docusaurus-plugin-content-docs'];
  await fs.mkdir(tempDir, { recursive: true });

  for (const [id, ...segments] of [
    ['top', 'docs', 'top.md'],
    ['deep', 'docs', 'a', 'b', 'deep.mdx'],
    ['guide', 'guides', 'part', 'guide.md'],
    ['translated', ...translations, 'current', 'a', 'translated.md'],
    ['outside', 'guides', 'other', 'outside.md'],
    ['text', 'docs', 'text.txt'],
  ]) {
    const file = path.join(siteDir, ...segments);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(
      file,
      ['```mermaid', '---', `id: ${id}`, '---', 'graph TD', '```', ''].join('\n')
    );
  }

  await renderAllMermaidDiagrams({
    siteDir,
    // With the separator of the platform, as a config using `path.join` has it.
    contentPaths: ['docs', path.join('guides', 'part')],
    outputDir,
    themeConfigPath: null,
    themeConfigHash: 'default',
    defaultLocale: 'en',
    outputFormat: 'svg',
    concurrency: 1,
    mmdcArgs: [],
    tempDir,
    themeName: 'neutral',
    outputSuffix: '-light',
    renderDiagram: (task) => fs.writeFile(task.outputPath, '<svg/>'),
  });

  const files = await fs.readdir(outputDir);
  assert.deepEqual(
    files.map((file) => file.split('-')[0]).sort(),
    ['deep', 'guide', 'top', 'translated']
  );
});
