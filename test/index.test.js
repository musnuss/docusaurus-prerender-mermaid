const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');

const mermaidStatic = require('../index');
const { globalStore } = require('../store');

test('builds the image URLs with forward slashes on every platform', async (t) => {
  const siteDir = await fs.mkdtemp(
    path.join(os.tmpdir(), 'docusaurus-prerender-mermaid-')
  );
  t.after(() => fs.rm(siteDir, { recursive: true, force: true }));

  const context = {
    siteDir,
    siteConfig: { baseUrl: '/project/', themeConfig: {} },
    i18n: { defaultLocale: 'en', locales: ['en'] },
  };

  for (const outputDir of ['img/diagrams', path.join('img', 'diagrams')]) {
    await mermaidStatic(context, { outputDir });
    assert.equal(globalStore.get().publicDir, '/project/img/diagrams');
  }
});
