const test = require('node:test');
const assert = require('node:assert/strict');

const { parseMmdcArgs } = require('../mmdc');

test('reads mmdc arguments like the mmdc command line, quotes included', () => {
  assert.deepEqual(
    parseMmdcArgs([
      '-c',
      '"/site dir/mermaid.json"',
      '-t',
      'neutral',
      '-b',
      'transparent',
      '-p',
      JSON.stringify('/site/puppeteer.json'),
      '--scale=1.5',
      '-w',
      '1200',
      '-f',
    ]),
    {
      configFile: '/site dir/mermaid.json',
      theme: 'neutral',
      backgroundColor: 'transparent',
      puppeteerConfigFile: '/site/puppeteer.json',
      scale: 1.5,
      width: 1200,
      pdfFit: true,
    }
  );
});

test('lets a later mmdc argument win, as mmdc does', () => {
  assert.equal(parseMmdcArgs(['-t', 'neutral', '-t', 'dark']).theme, 'dark');
});

test('refuses mmdc arguments it does not know', () => {
  assert.throws(() => parseMmdcArgs(['--unknown']), /Unknown mmdc argument/);
});
