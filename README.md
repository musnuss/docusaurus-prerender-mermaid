# Docusaurus Prerender Mermaid Plugin

[Npm](https://www.npmjs.com/package/@barrierenlos/docusaurus-prerender-mermaid)

[GitHub](https://github.com/musnuss/docusaurus-prerender-mermaid)

[Live-Demo](https://barrierenlos.com/en/accessibility-hub/resources/docusaurus/docusaurus-prerender-mermaid)

A Docusaurus plugin that pre-renders your Mermaid diagrams into static SVG or PNG images at build time.

This solves common issues with client-side Mermaid rendering, such as slow performance, content layout shift (CLS), and especially the accessibility and SEO problems caused by missing `alt` text, captions, text descriptions and poor semantic HTML structure.

## What is this and Why?

By default, Docusaurus and `@docusaurus/theme-mermaid` render diagrams on the client side. This means every visitor's browser has to run the Mermaid.js library to parse your diagram text and turn it into an image.

This approach has several problems:

- **Poor Performance:** It adds extra JavaScript to your site, increasing load times.
- **Layout Shift:** A flash of unstyled code appears before the diagram renders, causing your page content to "jump" (a bad Core Web Vital score).
- **No Static Export:** Diagrams don't appear in RSS feeds, social media previews, or other non-JS environments.
- **Accessibility Issues:** The client-side renderer doesn't add `alt` text or captions, making diagrams inaccessible to screen readers. It also doesn't use semantic HTML elements like `<figure>` and `<figcaption>` and it is impossible to link to external text descriptions by using `aria-describedby`.
- **SEO Problems:** Search engines can't index the content of your diagrams, potentially hurting your SEO.

This plugin fixes all of that by doing the rendering **once** at build time (`npm run build`). It generates static `<img>` tags, resulting in a lightning-fast, zero-layout-shift experience for your users. For accessibility, it wraps each diagram in a proper `<figure>`, and supports captions in `<figcaption>`, `alt` text, and `aria-describedby` for text descriptions.

## Features

- **Static Rendering:** Converts ` ```mermaid ` blocks into static `<img>` tags.
- **Dark/Light Mode Support:** Automatically renders light and dark versions of your diagrams based on your Docusaurus theme settings.
- **Accessible:** Generates an HTML `<figure>` wrapper with `<img>` and `<figcaption>` for screen readers, filling out `alt` text, caption and `aria-describedby` using your diagram's metadata.
- **Metadata Support:** Use a frontmatter-like block inside your diagram to add an `id`, `alt` text, `caption`, and link to a text description via `aria-describedby`.
- **Fully Configurable:** Integrates directly with your `docusaurus.config.ts`, including `themeConfig.mermaid`.
- **Caching:** Already-rendered diagrams are skipped only when the Mermaid source and render settings still match, so diagram edits and Mermaid config changes automatically invalidate stale cache entries. The cache lives in `node_modules/.cache`, which CI build caches keep between builds, so a build on a fresh checkout renders only the diagrams that changed.
- **Customizable Output:** Choose between SVG and PNG formats, set output directories, and pass custom arguments to the Mermaid CLI.
- **Concurrency Control:** Configure how many diagrams to render in parallel for optimal build performance.

## How it Works

The plugin operates in three stages:

1.  **Build Time (Main Plugin):**
    - Scans your content directories (`docs`, `blog`, etc.) for all ` ```mermaid ` blocks.
    - Reads your `docusaurus.config.ts` to find your light and dark theme names for Mermaid. If you have `mermaid.config.json` file, it uses the settings from there instead of `docusaurus.config.ts`.
    - If your color mode switch is disabled via `themeConfig.mermaid.disableColorMode`, it only renders the one default theme defined in `themeConfig.colorMode.defaultMode`.
    - It calls `@mermaid-js/mermaid-cli` (`mmdc`) to render two images for each diagram (e.g., `diagram-de-light.svg` and `diagram-de-dark.svg`) if the theme switch is enabled, or just one image if disabled.
    - All diagrams are rendered in one browser, started once per build through the Mermaid CLI's `run()`, with the options `mmdc` would use for the same arguments; `concurrency` diagrams render at a time, each in its own page. If `mmdcArgs` holds an argument the plugin does not know, it falls back to running `npx mmdc` once per diagram. The browser is not started at all when every image comes from the cache.
    - A diagram whose code and settings are the same in several locales (one that was not translated) is rendered once and copied to the other locales' files.
    - It saves these images to the `static/img/diagrams` directory (or your configured `outputDir`).
    - Caches rendered diagrams to speed up future builds, but automatically re-renders them when the Mermaid source, theme, CLI args, or Mermaid config changes. See [Build cache](#build-cache).
    - When Docusaurus starts the build process, it copies these images from `static/` to the final `build/` directory automatically.

2.  **Content Transformation (Remark Plugin):**
    - During the Markdown-to-HTML conversion, the remark plugin intercepts the ` ```mermaid ` block.
    - It replaces the code block with an HTML `<figure>` structure.
    - Inside the figure, it inserts two `<img>` tags pointing to the static files: one for the light and one for the dark theme. With the theme switch disabled (`themeConfig.colorMode.disableSwitch: true`), it renders and inserts only one `<img>` with one `alt`.
    - With the theme switch enabled, both images carry the same `alt` and `aria-describedby`: they are two renderings of the same diagram. The CSS hides the inactive one with `display: none`, which removes it from the accessibility tree ([WAI-ARIA 1.2](https://www.w3.org/TR/wai-aria-1.2/#aria-hidden), [AccName 1.2](https://www.w3.org/TR/accname-1.2/#computation-steps)), so a screen reader meets one image and one `alt`. Docusaurus' own [`ThemedImage`](https://docusaurus.io/docs/markdown-features/assets#themed-images) renders both theme images with the same `alt` in the same way.
    - `prerender: false` diagrams are skipped and left as-is for the client-side renderer.
    - It sets `alt` and `aria-describedby` on the `<img>` tags from the metadata provided in the diagram block.
    - If a caption is provided, it adds a `<figcaption>` element below the images; the `<figure>` takes its accessible name from it. The figure gets no `role`: a `<figure>` with a `<figcaption>` allows no other role ([ARIA in HTML](https://www.w3.org/TR/html-aria/#el-figure)).
    - In dev mode (`npm run start`), it renders and serves the same static image markup by default, and Docusaurus watches the configured Mermaid content paths so editing a diagram re-renders the cached asset in place.
    - The generated image URLs include a version token derived from the diagram source and render settings, so the browser swaps to the refreshed asset without needing a manual page reload.

3.  **Client Side (Browser):**
    - The plugin injects a tiny CSS file that uses Docusaurus's `[data-theme='dark']` attribute to show the correct `<img>` and hide the other one. This switch is instant and requires zero JavaScript.

## Installation

You need to install the plugin from the npm registry:

```bash
# With npm
npm install @barrierenlos/docusaurus-prerender-mermaid @mermaid-js/mermaid-cli
```

The plugin renders with the site's own `@mermaid-js/mermaid-cli` (a peer dependency, 11.15 or newer, which can render many diagrams in one browser) and the `puppeteer` it brings, so the site decides which Mermaid and which browser are used and only one copy is installed.

## Setup

You must add the plugin to **two** places in your `docusaurus.config.ts`:

1.  The main plugin in the root `plugins` array.
2.  The remark plugin in your docs/blog/pages preset options.

```typescript
// docusaurus.config.ts
import type { Config } from '@docusaurus/types';
// 1. Import the remark plugin
import remarkMermaidStatic from '@barrierenlos/docusaurus-prerender-mermaid/remark';

const config: Config = {
  // ...
  i18n: {
    defaultLocale: 'de',
    locales: ['de', 'en', 'ru'],
  },

  themeConfig: {
    // ...
    // The plugin reads this config automatically!
    mermaid: {
      theme: { light: 'neutral', dark: 'dark' },
      options: {
        fontFamily: 'Arial, sans-serif',
      },
    },
  },

  // 2. Add the main plugin
  plugins: [
    [
      '@barrierenlos/docusaurus-prerender-mermaid',
      {
        // Plugin options...
        contentPaths: ['docs', 'legal'], // Dirs to scan
        outputDir: 'static/img/diagrams', // Where to write SVGs
        outputFormat: 'svg', // 'svg' or 'png'
        // concurrency: 4, // How many to render at once. Defaults to CPU count
        mmdcArgs: ['-b', 'transparent'], // Extra mmdc args
        // other options...
      },
    ],
    // ... other plugins
  ],

  presets: [
    [
      'classic',
      {
        docs: {
          // 3. Add the remark plugin
          beforeDefaultRemarkPlugins: [remarkMermaidStatic],
          // ... other docs options
        },
        blog: {
          // 3. Add the remark plugin (if you use mermaid in blog)
          beforeDefaultRemarkPlugins: [remarkMermaidStatic],
          // ... other blog options
        },
        // ...
      } satisfies Preset.Options,
    ],
  ],
};

export default config;
```

## Configuration Options

All options are optional and are passed to the main plugin in `docusaurus.config.ts`.

| Option           | Description                                                                                                                  | Default                              |
| :--------------- | :--------------------------------------------------------------------------------------------------------------------------- | :----------------------------------- |
| `contentPaths`   | An array of content directories to scan for diagrams, relative to `siteDir`.                                                 | `['docs', 'blog']`                   |
| `outputDir`      | The directory to output rendered images to, relative to the **`static`** directory.                                          | `'img/diagrams'`                     |
| `outputFormat`   | The output format. Can be `'svg'` or `'png'`.                                                                                | `'svg'`                              |
| `configFile`     | Path to a physical `mermaid.config.json` file. If provided, this **overrides** `themeConfig.mermaid.config` for base styles. | `'mermaid.config.json'`              |
| `concurrency`    | The number of diagrams to render concurrently (pages open at once in the shared browser).                                    | `os.cpus().length`                   |
| `mmdcArgs`       | Additional `mmdc` arguments (`-b`, `-c`, `-C`, `-I`, `-p`, `-s`, `-w`, `-H`, `-e`, `-f`, `--iconPacks`…), read as `mmdc` reads them. | `['-b', 'transparent']`              |
| `outputSuffixes` | The suffixes to append for light and dark themes.                                                                            | `{ light: '-light', dark: '-dark' }` |
| `renderInDevelopment` | Render and use the static Mermaid images during `docusaurus start`. Set this to `false` to keep the live Mermaid code blocks in development. | `true` |
| `cacheDir`       | Where rendered images are cached between builds, relative to `siteDir`. `false` turns the cache off.                          | `'node_modules/.cache/docusaurus-prerender-mermaid'` |

## Build cache

Every rendered image is also copied to `cacheDir`, with an `index.json` that records the Mermaid source and the render settings it was made from. On the next build a diagram whose source and settings still match is copied from there into `static/` instead of being rendered again; only new and changed diagrams are rendered. A diagram with `cache: false` in its metadata is rendered on every build and never stored, for example a Gantt chart whose line at today's date should stay current. Images no diagram uses any more are removed from the cache.

`static/img/diagrams` is usually ignored by Git, so a CI build starts without it. The cache sits in `node_modules/.cache` because that is the folder CI build caches keep for Docusaurus sites:

- **Cloudflare Pages:** turn on *Settings → Build → Build cache*. For Docusaurus projects Pages keeps `node_modules/.cache`, `.docusaurus` and `build` (V2 or V3 build system). The first build after turning it on fills the cache; the build log of the next one shows `Restored from cache:` for every unchanged diagram. An entry is dropped seven days after it was last read.
- **Other CI:** cache `node_modules/.cache` (or the folder you set in `cacheDir`) between builds.

`docusaurus clear` empties `node_modules/.cache`, so the next build renders every diagram again.

## Configuration Examples

### Default (Minimal) Configuration

If you are happy with all the defaults, you just need to register the plugin. The remark plugin needs no options.

```typescript
// docusaurus.config.ts
import remarkMermaidStatic from 'docusaurus-prerender-mermaid/remark';

const config: Config = {
  // ...
  plugins: [
    'docusaurus-prerender-mermaid',
    // ...
    [
      '@docusaurus/plugin-content-docs',
      {
        id: 'your-custom-id',
        path: 'your-custom-path',
        // ...
        beforeDefaultRemarkPlugins: [remarkMermaidStatic],
      },
    ],
  ],

  presets: [
    [
      'classic',
      {
        docs: {
          beforeDefaultRemarkPlugins: [remarkMermaidStatic],
          // ...
        },
        // ...
      },
    ],
  ],
};
```

### Advanced (Complete) Configuration

This example changes the content directories, output path, and adds a custom scale factor to `mmdc`.

```typescript
// docusaurus.config.ts
import remarkMermaidStatic from 'docusaurus-prerender-mermaid/remark';

const config: Config = {
  // ...
  plugins: [
    [
      'docusaurus-prerender-mermaid',
      {
        contentPaths: ['docs', 'legal', 'src/pages'],
        outputDir: 'static/assets/mermaid',
        outputFormat: 'png',
        concurrency: 4,
        mmdcArgs: ['-b', 'transparent', '--scale', '1.5'],
      },
    ],
    // ...
  ],

  presets: [
    [
      'classic',
      {
        docs: {
          beforeDefaultRemarkPlugins: [remarkMermaidStatic],
          // ...
        },
      },
    ],
  ],
  // ...
};
```

## Mermaid Metadata

You can add a metadata block (similar to frontmatter) to the **top** of any ` ```mermaid ` block. This gives you fine-grained control over accessibility and styling.

### Available Metadata Fields

- **`id`**: (String) Sets the HTML `id` for the `<figure>` tag. If not provided, a 10-character hash of the diagram code is used. This ID defines the name of the output image files as well.
- **`alt`**: (String) **Highly recommended.** Sets the `alt` text for the `<img>` tags. This is crucial for accessibility. Make sure to describe the diagram meaningfully, but not longer than 160 characters.
- **`caption`**: (String) Adds a `<figcaption>` element below the diagram.
- **`width`**: (String) Sets the `width` attribute on the `<img>` tags in CSS pixels (e.g., `600` or `600px`, written as `600`). This helps when rendered images are too large on desktop. The HTML `width` attribute only takes a whole number ([HTML Standard](https://html.spec.whatwg.org/multipage/embedded-content-other.html#dimension-attributes)): other values (`auto`, `50%`) are left out; size such images with CSS.
- **`prerender`**: (`false`) If you set `prerender: false`, this plugin will **skip** this diagram entirely, leaving it for the client-side `@docusaurus/theme-mermaid` to render.
- **`cache`**: (`false`) If you set `cache: false`, the diagram is rendered on every build and never taken from or stored in the [build cache](#build-cache). Use it for diagrams whose image changes without their code changing, such as a Gantt chart with its line at today's date.
- **`descriptionId`**: (String) An advanced accessibility feature. Links the images to an external description via `aria-describedby`. This is essential for WCAG compliance for complex diagrams. The value should be the `id` of an existing HTML element on the page that contains the description text.

### Example

Here is how you would write a diagram in your `.md` or `.mdx` file:

**Input (`my-doc.mdx`):**

````markdown
Here is our company process:

```mermaid
---
id: company-flow
alt: A flowchart showing the company process. It starts with 'Sales', leads to 'Development', then 'Testing', and finally 'Deployment'.
caption: The official company development process.
width: 500px
descriptionId: company-flow-desc
---
graph TD
    A[Sales] --> B(Development);
    B --> C{Testing};
    C --> D[Deployment];
```
````

**Output (Simplified HTML at build time):**

```html
<figure id="company-flow" class="static-mermaid-figure">
  <img
    width="500"
    class="mermaid-light"
    src="/img/diagrams/company-flow-de-light.svg"
    alt="A flowchart showing the company process. It starts with 'Sales', leads to 'Development', then 'Testing', and finally 'Deployment'."
    aria-describedby="company-flow-desc"
  />
  <img
    width="500"
    class="mermaid-dark"
    src="/img/diagrams/company-flow-de-dark.svg"
    alt="A flowchart showing the company process. It starts with 'Sales', leads to 'Development', then 'Testing', and finally 'Deployment'."
    aria-describedby="company-flow-desc"
  />

  <figcaption id="company-flow-caption">
    The official company development process.
  </figcaption>
</figure>
```

## Styling Guide

The diagrams come without any default styling, so you can style them to fit your site's design.

- `.static-mermaid-figure`: The main `<figure>` wrapper.
- `.mermaid-light`: The `<img>` tag for the light theme.
- `.mermaid-dark`: The `<img>` tag for the dark theme.
- `figcaption`: The caption element.

### SCSS Styling Example

Here is an advanced example (using SCSS) to add a background, border-radius, and custom-numbered counters to your figures.

```scss
// In your custom.scss file

.markdown .static-mermaid-figure {
  // Add a counter for each figure
  counter-increment: figurecounter;

  margin: 2rem 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.5rem; // Space between image and caption

  // Style the image tags
  & > img {
    max-width: 100%;
    max-height: 100%;
    padding: 1.5rem;
    background-color: var(--ifm-card-background-color);
    border-radius: 0.75rem;
    border: 1px solid var(--ifm-color-emphasis-300);
  }

  // Style the caption
  & > figcaption {
    margin-top: 0.25rem;
    font-size: 0.9rem;
    color: var(--ifm-font-color-secondary);
    font-style: italic;
    text-align: center;

    // Example of a custom "Figure 1.1: " counter
    &::before {
      content: 'Figure ' counter(h2counter) '.' counter(figurecounter) ': ';
      font-weight: 600;
      color: var(--ifm-font-color-base);
      font-style: normal;
    }
  }
}
```

## License

This plugin is released under the [MIT License](./LICENSE). You are free to use, modify, and distribute it as you see fit.

## Contributing

Contributions are welcome! If you find a bug or have a feature request, please open an issue on the [GitHub repository](https://github.com/musnuss/docusaurus-prerender-mermaid).
