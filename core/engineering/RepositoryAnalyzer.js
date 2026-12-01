/**
 * 🦅 GARUDA OS — REPOSITORY & ARCHITECTURE ANALYZER
 * Deep Static Analysis, Dependency Mapping & Architectural Linting
 * Spec: GARUDA Autonomous Intelligence Transformation Section 3
 */

const fs = require("fs");
const path = require("path");

class RepositoryAnalyzer {
  constructor(options = {}) {
    this.rootPath = options.rootPath || path.resolve(__dirname, "../../");
  }

  scanDirectory(dirPath = this.rootPath, maxDepth = 4, currentDepth = 0) {
    if (currentDepth > maxDepth) return [];
    const results = [];
    const ignoreList = ["node_modules", ".git", ".vercel", "dist", "build", "coverage", ".next"];

    try {
      const items = fs.readdirSync(dirPath, { withFileTypes: true });
      for (const item of items) {
        if (ignoreList.includes(item.name)) continue;

        const fullPath = path.join(dirPath, item.name);
        const relPath = path.relative(this.rootPath, fullPath).replace(/\\/g, "/");

        if (item.isDirectory()) {
          results.push({ type: "directory", path: relPath });
          results.push(...this.scanDirectory(fullPath, maxDepth, currentDepth + 1));
        } else if (item.isFile() && (item.name.endsWith(".js") || item.name.endsWith(".jsx") || item.name.endsWith(".json") || item.name.endsWith(".md"))) {
          const stats = fs.statSync(fullPath);
          results.push({
            type: "file",
            path: relPath,
            size: stats.size,
            mtime: stats.mtime
          });
        }
      }
    } catch (err) {
      console.warn(`[RepositoryAnalyzer] Cannot read dir: ${dirPath}`, err.message);
    }

    return results;
  }

  analyzePackageManifest() {
    const pkgPath = path.join(this.rootPath, "package.json");
    if (!fs.existsSync(pkgPath)) return { exists: false };
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
      return {
        exists: true,
        name: pkg.name,
        version: pkg.version,
        dependenciesCount: Object.keys(pkg.dependencies || {}).length,
        devDependenciesCount: Object.keys(pkg.devDependencies || {}).length,
        scripts: Object.keys(pkg.scripts || {})
      };
    } catch (err) {
      return { exists: true, error: err.message };
    }
  }
}

class ArchitectureAnalyzer {
  constructor(options = {}) {
    this.rootPath = options.rootPath || path.resolve(__dirname, "../../");
  }

  inspectFileImports(filePath) {
    const fullPath = path.isAbsolute(filePath) ? filePath : path.join(this.rootPath, filePath);
    if (!fs.existsSync(fullPath)) return [];

    try {
      const content = fs.readFileSync(fullPath, "utf8");
      const requireMatches = content.match(/require\(["']([^"']+)["']\)/g) || [];
      const importMatches = content.match(/from\s+["']([^"']+)["']/g) || [];

      const imports = [];
      for (const m of requireMatches) {
        const target = m.replace(/require\(["']/, "").replace(/["']\)/, "");
        imports.push({ type: "require", target });
      }
      for (const m of importMatches) {
        const target = m.replace(/from\s+["']/, "").replace(/["']/, "");
        imports.push({ type: "import", target });
      }

      return imports;
    } catch (_) {
      return [];
    }
  }

  detectCircularDependency(entryFile, maxDepth = 10, visited = new Set(), stack = []) {
    if (visited.has(entryFile)) {
      if (stack.includes(entryFile)) {
        return { circular: true, cycle: [...stack, entryFile] };
      }
      return { circular: false };
    }

    visited.add(entryFile);
    stack.push(entryFile);

    const imports = this.inspectFileImports(entryFile);
    for (const imp of imports) {
      if (imp.target.startsWith(".")) {
        const resolved = path.resolve(path.dirname(entryFile), imp.target);
        const resolvedWithExt = resolved.endsWith(".js") ? resolved : `${resolved}.js`;
        if (fs.existsSync(resolvedWithExt)) {
          const res = this.detectCircularDependency(resolvedWithExt, maxDepth - 1, visited, [...stack]);
          if (res.circular) return res;
        }
      }
    }

    return { circular: false };
  }
}

module.exports = {
  RepositoryAnalyzer,
  ArchitectureAnalyzer
};
