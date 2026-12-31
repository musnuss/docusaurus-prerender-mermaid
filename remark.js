// remark.js
const { visit } = require('unist-util-visit');
const { createHash, getDiagramFilename, getLocale } = require('./diagram-utils');
const { globalStore } = require('./store');

const metadataBlockRegex = /---([\s\S]*?)---/;
const idRegex = /id:\s*(.*)/;
const altRegex = /alt:\s*(.*)/;
const captionRegex = /caption:\s*(.*)/;
const widthRegex = /width:\s*(.*)/;
const prerenderRegex = /prerender:\s*false/;
const descriptionIdRegex = /descriptionId:\s*(.*)/;
const pixelWidthRegex = /^(\d+)(?:px)?$/;

/**
 * The HTML `width` attribute takes a whole number of CSS pixels: `300px`
 * becomes `300`; anything else (`auto`, `50%`) is left out, and the image keeps
 * its intrinsic width (size it with CSS instead).
 */
function htmlWidth(value) {
  const match = value.trim().match(pixelWidthRegex);
  return match ? match[1] : null;
}

module.exports = () => {
  // ### 1. Get New Options from Store ###
  const {
    siteDir,
    publicDir,
    defaultLocale,
    outputFormat,
    outputSuffixes,
    renderDualThemes,
    defaultThemeSuffix,
    useRenderedDiagrams,
    renderVersionSalt,
  } = globalStore.get();

  function createVersionedSrc(filename, versionKey) {
    const baseSrc = `${publicDir.replace(/\/$/, '')}/${filename}`;

    if (!versionKey) {
      return baseSrc;
    }

    return `${baseSrc}?v=${versionKey}`;
  }

  /**
   * One rendered diagram image. The image carries the accessible name (`alt`)
   * and the link to the text description: the light and the dark image are
   * never shown together (the hidden one is `display: none`), so a screen
   * reader meets exactly one of them.
   */
  function createImageNode({ key, className, src, alt, width, descriptionId }) {
    return {
      type: 'mdxJsxFlowElement',
      name: 'img',
      attributes: [
        { type: 'mdxJsxAttribute', name: 'key', value: key },
        width && { type: 'mdxJsxAttribute', name: 'width', value: width },
        className && {
          type: 'mdxJsxAttribute',
          name: 'className',
          value: className,
        },
        { type: 'mdxJsxAttribute', name: 'src', value: src },
        { type: 'mdxJsxAttribute', name: 'alt', value: alt },
        descriptionId && {
          type: 'mdxJsxAttribute',
          name: 'aria-describedby',
          value: descriptionId,
        },
      ].filter(Boolean),
      children: [],
    };
  }

  return (tree, file) => {
    const tasks = [];
    let mermaidBlockIndex = 0;

    visit(tree, 'code', (node, index, parent) => {
      if (node.lang !== 'mermaid') {
        return;
      }

      const currentDiagramIndex = mermaidBlockIndex;
      mermaidBlockIndex += 1;

      // ### 2. Parse Metadata ###
      // A file with CRLF line endings keeps them in the node value. The renderer
      // names an image after the code with LF, so the hash here needs LF too.
      const value = node.value.replace(/\r\n/g, '\n');
      const metadataBlockMatch = value.match(metadataBlockRegex);
      const metadataContent = metadataBlockMatch ? metadataBlockMatch[1] : '';

      if (metadataContent.match(prerenderRegex)) {
        node.value = value.replace(metadataBlockRegex, '').trim();
        return;
      }

      const idMatch = metadataContent.match(idRegex);
  const hasExplicitId = Boolean(idMatch && idMatch[1]);
      const altMatch = metadataContent.match(altRegex);
      const captionMatch = metadataContent.match(captionRegex);
      const descriptionIdMatch = metadataContent.match(descriptionIdRegex);
      const widthMatch = metadataContent.match(widthRegex);
      const caption =
        captionMatch && captionMatch[1] ? captionMatch[1].trim() : null;
      const mermaidCode = value.replace(metadataBlockRegex, '').trim();

      let id;
      if (idMatch && idMatch[1]) {
        id = idMatch[1].trim();
      } else {
        id = createHash(mermaidCode);
      }

      const alt =
        altMatch && altMatch[1] ? altMatch[1].trim() : 'Mermaid diagram';
      let descriptionId = null;
      if (descriptionIdMatch && descriptionIdMatch[1]) {
        descriptionId = descriptionIdMatch[1].trim();
      }
      const width = widthMatch ? htmlWidth(widthMatch[1]) : null;

      const figcaptionNode = caption
        ? {
            type: 'mdxJsxFlowElement',
            name: 'figcaption',
            attributes: [
              { type: 'mdxJsxAttribute', name: 'id', value: `${id}-caption` },
            ],
            children: [
              {
                type: 'text',
                value: caption,
              },
            ],
          }
        : null;

      // ### 3. Create Figure/Image Nodes ###
      let childrenNodes = [];

      if (useRenderedDiagrams) {
        const filePath = file.path;
        const locale = getLocale(filePath, defaultLocale);
        const versionBase = JSON.stringify({
          mermaidCode,
          renderVersionSalt,
        });

        // ### CHECK WHICH MODE TO RENDER ###
        if (renderDualThemes) {
          // ### Render BOTH Light and Dark Images ###
          const filenameLight = getDiagramFilename({
            id,
            mermaidCode,
            hasExplicitId,
            siteDir,
            filePath,
            diagramIndex: currentDiagramIndex,
            locale,
            outputSuffix: outputSuffixes.light,
            outputFormat,
          });
          const lightVersionKey = createHash(`${versionBase}:${filenameLight}`);
          const srcLight = createVersionedSrc(
            filenameLight,
            lightVersionKey
          );
          const lightImgNode = createImageNode({
            key: `mermaid-light-${lightVersionKey}`,
            className: 'mermaid-light',
            src: srcLight,
            alt,
            width,
            descriptionId,
          });

          const filenameDark = getDiagramFilename({
            id,
            mermaidCode,
            hasExplicitId,
            siteDir,
            filePath,
            diagramIndex: currentDiagramIndex,
            locale,
            outputSuffix: outputSuffixes.dark,
            outputFormat,
          });
          const darkVersionKey = createHash(`${versionBase}:${filenameDark}`);
          const srcDark = createVersionedSrc(
            filenameDark,
            darkVersionKey
          );
          const darkImgNode = createImageNode({
            key: `mermaid-dark-${darkVersionKey}`,
            className: 'mermaid-dark',
            src: srcDark,
            alt,
            width,
            descriptionId,
          });
          childrenNodes = [lightImgNode, darkImgNode];
        } else {
          // ### Render ONLY the Default Image ###
          const filename = getDiagramFilename({
            id,
            mermaidCode,
            hasExplicitId,
            siteDir,
            filePath,
            diagramIndex: currentDiagramIndex,
            locale,
            outputSuffix: defaultThemeSuffix,
            outputFormat,
          });
          const versionKey = createHash(`${versionBase}:${filename}`);
          const src = createVersionedSrc(
            filename,
            versionKey
          );

          const defaultImgNode = createImageNode({
            key: `mermaid-${versionKey}`,
            src: src,
            alt,
            width,
            descriptionId,
          });
          childrenNodes = [defaultImgNode];
        }
      } else {
        childrenNodes = [
          {
            type: 'code',
            lang: 'mermaid',
            value: mermaidCode,
          },
        ];
      }

      // ### 4. Create the Final Figure Node ###
      const figureNode = {
        type: 'mdxJsxFlowElement',
        name: 'figure',
        attributes: [
          { type: 'mdxJsxAttribute', name: 'id', value: id },
          {
            type: 'mdxJsxAttribute',
            name: 'className',
            value: 'static-mermaid-figure',
          },
          // A <figure> with a <figcaption> takes its name from the caption
          // and allows no other role (ARIA in HTML), so it gets none. The
          // images carry `alt` and `aria-describedby`; only the unrendered
          // fallback (a code block, no image) names and describes the figure.
          !useRenderedDiagrams &&
            !caption && {
              type: 'mdxJsxAttribute',
              name: 'aria-label',
              value: alt,
            },
          !useRenderedDiagrams &&
            descriptionId !== null && {
              type: 'mdxJsxAttribute',
              name: 'aria-describedby',
              value: descriptionId,
            },
        ].filter(Boolean),
        children: [...childrenNodes, figcaptionNode].filter(Boolean),
      };

      tasks.push({ index, parent, newNode: figureNode });
    });

    for (const task of tasks.reverse()) {
      task.parent.children.splice(task.index, 1, task.newNode);
    }
  };
};
