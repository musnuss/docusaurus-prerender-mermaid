// renderer.js
const { globby } = require('globby');
const fs = require('fs/promises');
const path = require('path');
const { exec } = require('child_process');
const util = require('util');
const crypto = require('crypto');
const { createHash, getDiagramFilename } = require('./diagram-utils');
const { DiagramCache } = require('./cache');
let pLimit;

const execAsync = util.promisify(exec);

const metadataBlockRegex = /---([\s\S]*?)---/;
const idRegex = /id:\s*(.*)/;
const prerenderRegex = /prerender:\s*false/;
const noCacheRegex = /cache:\s*false/;
const draftRegex = /draft:\s*true/;

/**
 * Mermaid code blocks of a Markdown/MDX file, in the order remark sees them.
 *
 * Follows the CommonMark fence rules that matter here, so the renderer and
 * the remark plugin count the same blocks: a fence is three or more
 * backticks or tildes; it closes with the same character and at least the
 * same length; everything inside a fence is content, so an example
 * ```mermaid block inside a ````markdown block is not a diagram. The
 * content loses up to as many leading spaces as the opening fence had,
 * like mdast `code` node values.
 *
 * @param {string} content File content.
 * @returns {string[]} The value of each mermaid code block.
 */
function extractMermaidBlocks(content) {
  const blocks = [];
  const lines = content.split(/\r?\n/);
  let open = null;

  for (const line of lines) {
    if (open) {
      const close = line.match(/^(\s*)(`{3,}|~{3,})\s*$/);
      if (
        close &&
        close[2][0] === open.char &&
        close[2].length >= open.length
      ) {
        if (open.isMermaid) blocks.push(open.lines.join('\n'));
        open = null;
        continue;
      }
      if (open.isMermaid) {
        const indent = line.match(/^ */)[0].length;
        open.lines.push(line.slice(Math.min(indent, open.indent)));
      }
      continue;
    }

    const start = line.match(/^( *)(`{3,}|~{3,})(.*)$/);
    if (!start) continue;
    const [, indent, fence, info] = start;
    // A backtick fence cannot have backticks in its info string.
    if (fence[0] === '`' && info.includes('`')) continue;
    open = {
      char: fence[0],
      length: fence.length,
      indent: indent.length,
      isMermaid: info.trim().split(/\s+/)[0] === 'mermaid',
      lines: [],
    };
  }

  return blocks;
}

/**
 * Docusaurus shows draft docs in development and leaves them out of
 * production builds. Render their diagrams in development too, so a draft
 * can be reviewed with its diagrams; skip them only for production.
 */
const shouldSkipDrafts = () => process.env.NODE_ENV === 'production';

function createRenderSignature(payload) {
  return crypto.createHash('sha256').update(payload).digest('hex');
}

// --- Logging helpers ---
function log(message) {
  console.log(`[Mermaid-Static] ${message}`);
}
function success(message) {
  console.log(`\x1b[32m[Mermaid-Static] ${message}\x1b[0m`);
}
function error(message, err) {
  // prettier-ignore
  console.error(`\x1b[31m[Mermaid-Static] ERROR: ${message}\x1b[0m`, err ? (err.message || err) : '');
}
// ---

async function renderAllMermaidDiagrams(options) {
  const {
    siteDir,
    contentPaths,
    outputDir,
    themeConfigPath,
    themeConfigHash,
    cache = new DiagramCache(null),
    defaultLocale,
    outputFormat,
    concurrency,
    mmdcArgs,
    tempDir,
    themeName,
    outputSuffix,
    renderDiagram,
  } = options;

  log(`Build process starting for theme: ${themeName} ('${outputSuffix}')`);

  if (!pLimit) {
    pLimit = (await import('p-limit')).default;
  }
  const limit = pLimit(concurrency);
  log(`Starting build with concurrency: ${concurrency}`);

  await fs.mkdir(outputDir, { recursive: true });

  const themeConfigFile = themeConfigPath ? `-c "${themeConfigPath}"` : '';
  if (themeConfigPath) {
    log(`Using base config from ${themeConfigPath}`);
  }

  const themeNameConfig = `-t ${themeName}`;

  const globPatterns = [
    // original sources
    ...contentPaths.flatMap((contentPath) => [
      path.join(contentPath, '**/*.md'),
      path.join(contentPath, '**/*.mdx'),
    ]),
    // localized plugin content
    path.join('i18n', '*', 'docusaurus-plugin-content-*', '**/*.md'),
    path.join('i18n', '*', 'docusaurus-plugin-content-*', '**/*.mdx'),
  ];

  log(`Globbing patterns: \n- ${globPatterns.join('\n- ')}`);

  const docFiles = await globby(globPatterns, { cwd: siteDir, absolute: true });
  log(`Found ${docFiles.length} content files to scan.`);

  const diagramTasks = [];

  for (const file of docFiles) {
    const content = await fs.readFile(file, 'utf8');

    if (shouldSkipDrafts() && content.match(draftRegex)) {
      log(`Skipping draft file: ${file}`);
      continue;
    }

    const relativePath = path.relative(siteDir, file);
    const localeMatch = relativePath.match(/i18n\/([^\/]+)\//);
    const locale = localeMatch ? localeMatch[1] : defaultLocale;

    const mermaidBlocks = extractMermaidBlocks(content);
    if (mermaidBlocks.length > 0) {
      log(`Found ${mermaidBlocks.length} mermaid blocks in: ${relativePath}`);
    }

    for (const [mermaidBlockIndex, block] of mermaidBlocks.entries()) {
      const metadataBlockMatch = block.match(metadataBlockRegex);
      const metadataContent = metadataBlockMatch ? metadataBlockMatch[1] : '';

      if (metadataContent.match(prerenderRegex)) {
        log(`... Skipping block with 'prerender: false'`);
        continue;
      }

      const idMatch = metadataContent.match(idRegex);
      const hasExplicitId = Boolean(idMatch && idMatch[1]);
      const mermaidCode = block.replace(metadataBlockRegex, '').trim();

      let id;
      if (idMatch && idMatch[1]) {
        id = idMatch[1].trim();
      } else {
        id = createHash(mermaidCode);
      }

      const filename = getDiagramFilename({
        id,
        mermaidCode,
        hasExplicitId,
        siteDir,
        filePath: file,
        diagramIndex: mermaidBlockIndex,
        locale,
        outputSuffix,
        outputFormat,
      });
      const outputPath = path.join(outputDir, filename);
      const renderSignature = createRenderSignature(
        JSON.stringify({
          filename,
          mermaidCode,
          outputFormat,
          outputSuffix,
          themeName,
          themeConfigHash: themeConfigHash || 'default',
          mmdcArgs,
        })
      );

      log(
        `... Queuing task for ID ${id} (locale: ${locale}, theme: ${themeName})`
      );

      diagramTasks.push({
        id,
        locale,
        filename,
        mermaidCode,
        outputPath,
        renderSignature,
        // `cache: false`: rendered on every build, never stored.
        cached: !noCacheRegex.test(metadataContent),
      });
    }
  }

  log(
    `Found ${diagramTasks.length} total diagram tasks for theme '${themeName}'.`
  );
  const uniqueTasks = Array.from(
    new Map(diagramTasks.map((task) => [task.filename, task])).values()
  );
  log(
    `Found ${uniqueTasks.length} unique diagrams to render for theme '${themeName}'.`
  );

  const renderPromises = [];
  let renderedCount = 0;
  let skippedCount = 0;

  for (const task of uniqueTasks) {
    renderPromises.push(
      limit(async () => {
        const tempInputFile = path.join(tempDir, `temp_${task.filename}.mmd`);
        let wroteTempInput = false;

        try {
          if (
            task.cached &&
            (await cache.restore(
              task.filename,
              task.renderSignature,
              task.outputPath
            ))
          ) {
            success(`Restored from cache: ${task.filename}`);
            skippedCount++;
            return;
          }

          log(`Rendering: ${task.filename}`);
          await fs.writeFile(tempInputFile, task.mermaidCode);
          wroteTempInput = true;

          if (renderDiagram) {
            await renderDiagram({
              ...task,
              tempInputFile,
              themeConfigPath,
              themeName,
              outputFormat,
              outputSuffix,
              mmdcArgs,
            });
          } else {
            await execAsync(
              `npx mmdc -i "${tempInputFile}" -o "${task.outputPath}" ${themeConfigFile} ${themeNameConfig} ${mmdcArgs.join(
                ' '
              )}`
            );
          }

          if (task.cached) {
            await cache.store(
              task.filename,
              task.renderSignature,
              task.outputPath
            );
          }
          success(`Finished rendering: ${task.filename}`);
          renderedCount++;
        } catch (err) {
          cache.forget(task.filename);

          error(`Failed to render ${task.filename}`, err);
          if (err.stdout) console.error(err.stdout);
          if (err.stderr) console.error(err.stderr);
        } finally {
          if (wroteTempInput) {
            try {
              await fs.unlink(tempInputFile);
            } catch (unlinkErr) {
              error(`Failed to delete temp file: ${tempInputFile}`, unlinkErr);
            }
          }
        }
      })
    );
  }

  await Promise.all(renderPromises);

  success(`--- Mermaid Theme Build Finished ('${themeName}') ---`);
  success(`Rendered: ${renderedCount} new`);
  success(`Skipped:  ${skippedCount} cached`);
  log('------------------------------------');

  return {
    renderedCount,
    skippedCount,
    totalCount: uniqueTasks.length,
    // The images the cache keeps; the rest are pruned from it.
    cachedFilenames: uniqueTasks
      .filter((task) => task.cached)
      .map((task) => task.filename),
  };
}

module.exports = { extractMermaidBlocks, renderAllMermaidDiagrams };
