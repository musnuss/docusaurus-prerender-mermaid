const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const remarkMermaidStatic = require('../remark');
const { renderAllMermaidDiagrams } = require('../renderer');
const { globalStore } = require('../store');

/** The `src` of each image the plugin puts in place of one mermaid block. */
function imageSources(value, filePath, options = {}) {
  globalStore.set({
    siteDir: '/tmp/site',
    publicDir: '/img/diagrams',
    defaultLocale: 'en',
    outputFormat: 'svg',
    outputSuffixes: { light: '-light', dark: '-dark' },
    renderDualThemes: true,
    defaultThemeSuffix: null,
    useRenderedDiagrams: true,
    renderVersionSalt: 'test-salt',
    ...options,
  });
  const tree = {
    type: 'root',
    children: [{ type: 'code', lang: 'mermaid', value }],
  };
  remarkMermaidStatic()(tree, { path: filePath });
  return tree.children[0].children
    .filter((child) => child.name === 'img')
    .map((img) => img.attributes.find(({ name }) => name === 'src').value);
}

test('renders static image nodes in development when enabled', () => {
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'development';

  try {
    globalStore.set({
      siteDir: '/tmp/site',
      publicDir: '/img/diagrams',
      defaultLocale: 'en',
      outputFormat: 'svg',
      outputSuffixes: {
        light: '-light',
        dark: '-dark',
      },
      renderDualThemes: true,
      defaultThemeSuffix: null,
      useRenderedDiagrams: true,
      renderVersionSalt: 'test-salt',
    });

    const tree = {
      type: 'root',
      children: [
        {
          type: 'code',
          lang: 'mermaid',
          value:
            '---\nid: dev-preview\nalt: Development preview\n---\ngraph TD\n  A[Start] --> B[Finish]',
        },
      ],
    };

    const file = { path: '/tmp/site/docs/preview.mdx' };
    const transform = remarkMermaidStatic();

    transform(tree, file);

    const figureNode = tree.children[0];
    assert.equal(figureNode.name, 'figure');

    const imageNodes = figureNode.children.filter(
      (child) => child.name === 'img'
    );
    assert.equal(imageNodes.length, 2);
    assert.match(
      imageNodes[0].attributes.find((attribute) => attribute.name === 'src')
        .value,
      /^\/img\/diagrams\/dev-preview-[a-f0-9]{10}-en-light\.svg\?v=[a-f0-9]{10}$/
    );
    assert.match(
      imageNodes[0].attributes.find((attribute) => attribute.name === 'key')
        .value,
      /^mermaid-light-[a-f0-9]{10}$/
    );
    assert.match(
      imageNodes[1].attributes.find((attribute) => attribute.name === 'src')
        .value,
      /^\/img\/diagrams\/dev-preview-[a-f0-9]{10}-en-dark\.svg\?v=[a-f0-9]{10}$/
    );
    assert.match(
      imageNodes[1].attributes.find((attribute) => attribute.name === 'key')
        .value,
      /^mermaid-dark-[a-f0-9]{10}$/
    );
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
  }
});

test('reads the locale of a translated file from POSIX and Windows paths', () => {
  const translated = 'i18n/fr/docusaurus-plugin-content-docs/current/page.md';

  for (const [filePath, locale] of [
    [`/tmp/site/${translated}`, 'fr'],
    [`C:\\site\\${translated.replaceAll('/', '\\')}`, 'fr'],
    ['/tmp/site/docs/page.md', 'en'],
    ['C:\\site\\docs\\page.md', 'en'],
  ]) {
    const [light, dark] = imageSources('graph TD', filePath);
    assert.match(light, new RegExp(`-${locale}-light\\.svg\\?`), filePath);
    assert.match(dark, new RegExp(`-${locale}-dark\\.svg\\?`), filePath);
  }
});

test('points to the image the renderer writes for a file with CRLF line endings', async (t) => {
  const siteDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-')
  );
  t.after(() => fs.rm(siteDir, { recursive: true, force: true }));

  const code = 'graph TD\r\n  A --> B\r\n  B --> C';
  const docPath = path.join(siteDir, 'docs', 'page.md');
  const outputDir = path.join(siteDir, 'static');
  await fs.mkdir(path.dirname(docPath));
  await fs.writeFile(docPath, `\`\`\`mermaid\r\n${code}\r\n\`\`\`\r\n`);

  await renderAllMermaidDiagrams({
    siteDir,
    contentPaths: ['docs'],
    outputDir,
    defaultLocale: 'en',
    outputFormat: 'svg',
    concurrency: 1,
    mmdcArgs: [],
    tempDir: siteDir,
    themeName: 'neutral',
    outputSuffix: '-light',
    renderDiagram: (task) => fs.writeFile(task.outputPath, '<svg/>'),
  });

  const [light] = imageSources(code, docPath, { siteDir });
  assert.deepEqual(await fs.readdir(outputDir), [
    path.posix.basename(light.split('?')[0]),
  ]);
});
