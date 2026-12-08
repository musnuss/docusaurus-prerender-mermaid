// mmdc.js
const fs = require('fs/promises');
const path = require('path');
const { createRequire } = require('module');
const { pathToFileURL } = require('url');

/**
 * The `mmdc` options this plugin understands, by flag, with the defaults
 * `mmdc` itself uses. Options that only matter for Markdown input or for the
 * number of jobs are accepted and ignored.
 */
const OPTIONS = {
  theme: { flags: ['-t', '--theme'] },
  width: { flags: ['-w', '--width'], parse: (v) => parseInt(v, 10) },
  height: { flags: ['-H', '--height'], parse: (v) => parseInt(v, 10) },
  outputFormat: { flags: ['-e', '--outputFormat'] },
  backgroundColor: { flags: ['-b', '--backgroundColor'] },
  configFile: { flags: ['-c', '--configFile'] },
  cssFile: { flags: ['-C', '--cssFile'] },
  svgId: { flags: ['-I', '--svgId'] },
  scale: { flags: ['-s', '--scale'], parse: (v) => parseFloat(v) },
  puppeteerConfigFile: { flags: ['-p', '--puppeteerConfigFile'] },
  pdfFit: { flags: ['-f', '--pdfFit'], boolean: true },
  quiet: { flags: ['-q', '--quiet'], boolean: true },
  iconPacks: { flags: ['--iconPacks'], variadic: true },
  iconPacksNamesAndUrls: { flags: ['--iconPacksNamesAndUrls'], variadic: true },
  artefacts: { flags: ['-a', '--artefacts'] },
  jobs: { flags: ['-j', '--jobs'] },
};

const optionByFlag = new Map(
  Object.entries(OPTIONS).flatMap(([name, option]) =>
    option.flags.map((flag) => [flag, { name, ...option }])
  )
);

/**
 * Splits a command line the way a POSIX shell does for words, single and
 * double quotes and backslashes; `mmdcArgs` used to be joined into one.
 */
function splitShellWords(line) {
  const words = [];
  let word = null;
  let quote = null;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (quote === "'") {
      if (char === "'") quote = null;
      else word += char;
    } else if (quote === '"') {
      if (char === '"') quote = null;
      else if (char === '\\' && '"\\$`'.includes(line[i + 1] ?? '')) word += line[++i];
      else word += char;
    } else if (/\s/.test(char)) {
      if (word !== null) words.push(word);
      word = null;
    } else {
      word ??= '';
      if (char === "'" || char === '"') quote = char;
      else if (char === '\\' && i + 1 < line.length) word += line[++i];
      else word += char;
    }
  }

  if (quote) {
    throw new Error(`Unclosed ${quote} in mmdc arguments: ${line}`);
  }
  if (word !== null) words.push(word);
  return words;
}

/**
 * Reads the `mmdc` arguments the plugin used to pass on the command line
 * (`-c <config> -t <theme> ...mmdcArgs`). Later values win, as in `mmdc`.
 *
 * @param {string[]} args
 * @returns {Record<string, unknown>} The option values by name.
 * @throws {Error} On an option this plugin does not know.
 */
function parseMmdcArgs(args) {
  const words = splitShellWords(args.join(' '));
  const values = {};

  for (let i = 0; i < words.length; i++) {
    const [flag, inlineValue] = words[i].startsWith('--')
      ? words[i].split(/=(.*)/s, 2)
      : [words[i]];
    const option = optionByFlag.get(flag);
    if (!option) {
      throw new Error(`Unknown mmdc argument: ${words[i]}`);
    }

    if (option.boolean) {
      values[option.name] = true;
    } else if (option.variadic) {
      const list = inlineValue !== undefined ? [inlineValue] : [];
      while (i + 1 < words.length && !words[i + 1].startsWith('-')) {
        list.push(words[++i]);
      }
      values[option.name] = list;
    } else {
      const value =
        inlineValue !== undefined
          ? inlineValue
          : i + 1 < words.length && !words[i + 1].startsWith('-')
            ? words[++i]
            : undefined;
      if (value === undefined) {
        throw new Error(`mmdc argument ${flag} needs a value`);
      }
      values[option.name] = option.parse ? option.parse(value) : value;
    }
  }

  return values;
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

/**
 * The options `mmdc` would hand to its `run()` for these arguments, read the
 * same way `mmdc`'s own command line does.
 */
async function createRunOptions(values) {
  const mermaidConfig = { theme: values.theme ?? 'default' };
  if (values.configFile) {
    Object.assign(mermaidConfig, await readJson(values.configFile));
  }

  return {
    outputFormat: values.outputFormat,
    puppeteerConfig: {
      headless: 'shell',
      ...(values.puppeteerConfigFile
        ? await readJson(values.puppeteerConfigFile)
        : {}),
    },
    parseMMDOptions: {
      mermaidConfig,
      backgroundColor: values.backgroundColor ?? 'white',
      myCSS: values.cssFile
        ? await fs.readFile(values.cssFile, 'utf8')
        : undefined,
      pdfFit: values.pdfFit,
      viewport: {
        width: values.width ?? 800,
        height: values.height ?? 600,
        deviceScaleFactor: values.scale ?? 1,
      },
      svgId: values.svgId,
      iconPacks: values.iconPacks ?? [],
      iconPacksNamesAndUrls: values.iconPacksNamesAndUrls ?? [],
    },
  };
}

/**
 * The Mermaid CLI the site uses (the one `npx mmdc` used to find from the site
 * folder), or else the plugin's own.
 */
async function loadMermaidCli(siteDir) {
  for (const base of [path.join(siteDir, 'package.json'), __filename]) {
    try {
      const entry = createRequire(base).resolve('@mermaid-js/mermaid-cli');
      const cli = await import(pathToFileURL(entry).href);
      if (typeof cli.run !== 'function') continue;
      const cliRequire = createRequire(entry);
      const puppeteerModule = cliRequire('puppeteer');
      return {
        run: cli.run,
        puppeteer: puppeteerModule.default ?? puppeteerModule,
      };
    } catch (err) {
      if (err.code !== 'MODULE_NOT_FOUND' && err.code !== 'ERR_MODULE_NOT_FOUND') {
        throw err;
      }
    }
  }
  throw new Error('@mermaid-js/mermaid-cli is not installed');
}

/**
 * Renders every diagram in one browser instead of starting `npx mmdc`, and so
 * a new browser, for each one. Each diagram still gets its own page and the
 * same options `mmdc` would give it, so the images are the same.
 *
 * The browser starts with the first diagram that needs rendering, so a build
 * that takes every image from the cache starts none.
 */
class BrowserRenderer {
  constructor(siteDir) {
    this.siteDir = siteDir;
    this.cli = null;
    this.browser = null;
    this.launching = null;
  }

  async getBrowser(puppeteerConfig) {
    if (this.browser?.connected) {
      return this.browser;
    }
    this.launching ??= this.cli.puppeteer
      .launch(puppeteerConfig)
      .then((browser) => {
        this.browser = browser;
        return browser;
      })
      .finally(() => {
        this.launching = null;
      });
    return this.launching;
  }

  /** The `renderDiagram` hook of the renderer. */
  async render({ tempInputFile, outputPath, themeName, themeConfigPath, mmdcArgs }) {
    this.cli ??= await loadMermaidCli(this.siteDir);
    const values = parseMmdcArgs([
      ...(themeConfigPath ? ['-c', JSON.stringify(themeConfigPath)] : []),
      '-t',
      themeName,
      ...mmdcArgs,
    ]);
    const { puppeteerConfig, outputFormat, parseMMDOptions } =
      await createRunOptions(values);
    const browser = await this.getBrowser(puppeteerConfig);

    await this.cli.run(tempInputFile, outputPath, {
      browser,
      quiet: true,
      outputFormat,
      parseMMDOptions,
    });
  }

  async close() {
    const browser = this.browser ?? (await this.launching?.catch(() => null));
    this.browser = null;
    await browser?.close();
  }
}

module.exports = { BrowserRenderer, parseMmdcArgs, splitShellWords };
