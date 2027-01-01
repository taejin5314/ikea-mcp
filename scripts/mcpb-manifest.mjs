// Writes the manifest.json that makes a folder with ikea-mcp installed a bundle for Claude Desktop (.mcpb).
// Usage: npm install --prefix <folder> <the package>, then node scripts/mcpb-manifest.mjs <folder>, then pack the folder
//        with @anthropic-ai/mcpb. The format: https://github.com/modelcontextprotocol/mcpb/blob/main/MANIFEST.md
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const folder = process.argv[2];
if (!folder) {
  console.error("Usage: node scripts/mcpb-manifest.mjs <folder that the package is installed in>");
  process.exit(1);
}
const installed = "node_modules/ikea-mcp";
const pkg = JSON.parse(readFileSync(join(folder, installed, "package.json"), "utf8"));
const { listTools } = await import(pathToFileURL(resolve(folder, installed, "dist/server.js")).href);

const manifest = {
  manifest_version: "0.3",
  name: pkg.name,
  display_name: "IKEA products and stock",
  version: pkg.version,
  description: "Unofficial. Search IKEA products and check the live stock of IKEA stores.",
  author: { name: "taejin5314", url: "https://github.com/taejin5314" },
  repository: { type: "git", url: pkg.repository.url },
  homepage: pkg.homepage,
  support: pkg.bugs.url,
  license: pkg.license,
  keywords: pkg.keywords,
  server: {
    type: "node",
    entry_point: `${installed}/dist/index.js`,
    mcp_config: { command: "node", args: [`\${__dirname}/${installed}/dist/index.js`] },
  },
  tools: listTools().map(({ name, title }) => ({ name, description: title })),
  compatibility: { platforms: ["darwin", "win32"], runtimes: { node: pkg.engines.node } },
};
writeFileSync(join(folder, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
console.log(`${join(folder, "manifest.json")}: ${manifest.name} ${manifest.version}, ${manifest.tools.length} tools`);
