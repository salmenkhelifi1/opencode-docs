# opencode-docs

A powerful MCP (Model Context Protocol) server for scraping, storing, and searching documentation locally. Built for use with OpenCode and other MCP-compatible AI coding assistants.

## Features

- **Smart Scraping**: Extracts main content from documentation pages with intelligent noise filtering
- **Playwright Support**: Optional browser-based scraping for JavaScript-rendered sites (React, Vue, Next.js, etc.)
- **Recursive Crawling**: Automatically discovers and follows internal links to build complete documentation sets
- **Full-Text Search**: Fast search across all stored documentation using FlexSearch
- **OpenAPI/Swagger Import**: Import API documentation from OpenAPI specs or Swagger UI pages
- **Metadata Extraction**: Captures descriptions, keywords, authors, and last-modified dates
- **Update Detection**: Re-scrape existing docs and see what changed

## Installation

### Prerequisites

- Node.js 18+
- npm or pnpm

### Install Dependencies

```bash
npm install
```

### Build

```bash
npm run build
```

### Optional: Install Playwright for JS-rendered sites

```bash
npm install playwright
npx playwright install chromium
```

## Configuration

### OpenCode Configuration

Add to your `~/.config/opencode/opencode.json`:

```json
{
  "mcp": {
    "docs": {
      "type": "local",
      "command": ["node", "/path/to/opencode-docs/dist/index.js"],
      "enabled": true
    }
  }
}
```

### Claude Desktop Configuration

Add to your Claude Desktop config:

```json
{
  "mcpServers": {
    "docs": {
      "command": "node",
      "args": ["/path/to/opencode-docs/dist/index.js"]
    }
  }
}
```

## Available Tools

### `docs_list`
List all available documentation sources stored locally.

```
docs_list
```

### `docs_search`
Search across all local documentation.

```
docs_search query="authentication" sourceId="nextjs"
```

### `docs_read`
Read a specific documentation page or list all pages in a source.

```
docs_read sourceId="nextjs" pagePath="docs-app-getting-started.md"
```

### `docs_add_url`
Add documentation from a URL with optional recursive crawling.

```
# Single page
docs_add_url url="https://nextjs.org/docs"

# Recursive crawl (follows links)
docs_add_url url="https://nextjs.org/docs" recursive=true maxPages=50 maxDepth=3

# For JavaScript-rendered sites
docs_add_url url="https://react.dev/learn" usePlaywright=true
```

**Parameters:**
| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `url` | string | required | The URL to scrape |
| `sourceId` | string | auto | Custom source ID |
| `name` | string | auto | Display name for the source |
| `description` | string | auto | Description for the source |
| `usePlaywright` | boolean | false | Use Playwright for JS-rendered pages |
| `recursive` | boolean | false | Recursively crawl linked pages |
| `maxPages` | number | 20 | Max pages to crawl (recursive mode) |
| `maxDepth` | number | 2 | Max link depth (recursive mode) |
| `urlPattern` | string | - | Regex pattern to filter URLs |

### `docs_add_sitemap`
Crawl an entire documentation site from its sitemap.xml.

```
docs_add_sitemap sitemapUrl="https://docs.example.com/sitemap.xml" maxPages=100
```

### `docs_add_openapi`
Import an OpenAPI/Swagger specification from a direct JSON URL.

```
docs_add_openapi url="https://api.example.com/openapi.json" sourceId="my-api"
```

### `docs_add_swagger`
Import documentation from a Swagger UI page (auto-detects spec URL).

```
docs_add_swagger url="https://api.example.com/swagger"
```

### `docs_update`
Update/refresh existing documentation by re-scraping.

```
# Update entire source
docs_update sourceId="nextjs"

# Update single page
docs_update sourceId="nextjs" pagePath="docs.md"

# With Playwright
docs_update sourceId="react" usePlaywright=true
```

### `docs_preview`
Preview scraped content without saving.

```
docs_preview url="https://example.com/docs" showLinks=true
```

### `docs_auth`
Manage authentication credentials for API documentation.

```
# Add credentials
docs_auth action="add" host="api.example.com" type="bearer" token="your-token"

# List all credentials
docs_auth action="list"

# Remove credentials
docs_auth action="remove" host="api.example.com"
```

### `docs_remove`
Remove a documentation source and all its pages.

```
docs_remove sourceId="old-docs" confirm=true
```

## Storage Location

Documentation is stored in `~/.config/opencode/docs/`:

```
~/.config/opencode/docs/
├── manifest.json          # Index of all sources and pages
├── nextjs/                # Source directory
│   ├── docs.md
│   ├── docs-app-getting-started.md
│   └── ...
├── expressjs/
│   └── ...
└── nodejs/
    └── ...
```

## Supported Documentation Sites

The scraper includes optimized selectors for:

- **Docusaurus** (React docs, many OSS projects)
- **Nextra** (Next.js docs)
- **GitBook**
- **ReadTheDocs**
- **VuePress/VitePress**
- **MkDocs**
- **Generic HTML documentation**

For JavaScript-heavy sites, enable Playwright with `usePlaywright=true`.

## Development

### Run in Development Mode

```bash
npm run dev
```

### Watch Mode

```bash
npm run watch
```

### Clean Build

```bash
npm run clean && npm run build
```

## Docker

Build and run with Docker:

```bash
docker build -t opencode-docs .
docker run -v ~/.config/opencode/docs:/root/.config/opencode/docs opencode-docs
```

## Examples

### Add Popular Documentation

```bash
# Next.js
docs_add_url url="https://nextjs.org/docs" recursive=true maxPages=50

# Express.js
docs_add_url url="https://expressjs.com/en/starter/installing.html" recursive=true maxPages=30

# Node.js API
docs_add_url url="https://nodejs.org/docs/latest/api/" recursive=true maxPages=30

# n8n
docs_add_url url="https://docs.n8n.io/" recursive=true maxPages=30

# React (needs Playwright)
docs_add_url url="https://react.dev/learn" usePlaywright=true recursive=true
```

### Search Examples

```bash
# Search all docs
docs_search query="middleware"

# Search specific source
docs_search query="routing" sourceId="expressjs"

# Limit results
docs_search query="authentication" limit=5
```

## License

MIT

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

## Changelog

### v1.1.0
- Added Playwright support for JS-rendered pages
- Added recursive crawling with link discovery
- Added `docs_update` tool for refreshing documentation
- Added `docs_preview` tool for testing scrapes
- Enhanced content selectors for Docusaurus, Nextra, GitBook, etc.
- Smart content detection with text density scoring
- Improved noise filtering (removes nav, breadcrumbs, edit links)
- Metadata extraction (description, keywords, author, lastModified)
- Title deduplication

### v1.0.0
- Initial release
- Basic scraping with cheerio
- Sitemap crawling
- OpenAPI/Swagger import
- Full-text search
