const path = require('path');
const crypto = require('crypto');

function createHash(str) {
  return crypto.createHash('md5').update(str).digest('hex').substring(0, 10);
}

/**
 * The path with `/` as the separator on every platform: `path` returns `\` on
 * Windows, where glob patterns, URLs and hashes need `/`. A path that already
 * has `/` (every path on Linux and macOS) stays as it is.
 */
function toPosixPath(filePath) {
  return filePath.split(path.sep).join('/');
}

/**
 * The locale of a translated file, from the folder under `i18n/`; the default
 * locale for the original sources. Reads paths with either separator.
 */
function getLocale(filePath, defaultLocale) {
  const match = filePath.match(/i18n[\\/]([^\\/]+)[\\/]/);
  return match ? match[1] : defaultLocale;
}

function getDiagramAssetBaseName(options) {
  const { id, mermaidCode, hasExplicitId, siteDir, filePath, diagramIndex } =
    options;
  const resolvedId = id || createHash(mermaidCode);

  if (!hasExplicitId) {
    return resolvedId;
  }

  const relativeFilePath = siteDir ? path.relative(siteDir, filePath) : filePath;
  const sourceLocation = toPosixPath(relativeFilePath || filePath);
  const sourceHash = createHash(`${sourceLocation}:${diagramIndex}`);

  return `${resolvedId}-${sourceHash}`;
}

function getDiagramFilename(options) {
  const { locale, outputSuffix, outputFormat } = options;
  const assetBaseName = getDiagramAssetBaseName(options);

  return `${assetBaseName}-${locale}${outputSuffix}.${outputFormat}`;
}

module.exports = {
  createHash,
  getDiagramAssetBaseName,
  getDiagramFilename,
  getLocale,
  toPosixPath,
};