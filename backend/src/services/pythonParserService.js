import path from 'node:path';

const DJANGO_VIEW_BASES = new Set([
  'View',
  'APIView',
  'GenericAPIView',
  'ModelViewSet',
  'ViewSet',
  'ReadOnlyModelViewSet',
  'ListAPIView',
  'CreateAPIView',
  'RetrieveAPIView',
  'UpdateAPIView',
  'DestroyAPIView',
  'ListCreateAPIView',
  'RetrieveUpdateDestroyAPIView',
  'TemplateView',
  'GraphQLView',
]);

function countIndent(line) {
  let indent = 0;
  for (let i = 0; i < line.length; i += 1) {
    if (line[i] === ' ') indent += 1;
    else if (line[i] === '\t') indent += 4;
    else break;
  }
  return indent;
}

function findBlockEndLine(lines, startIdx, baseIndent) {
  let endIdx = startIdx;
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    if (countIndent(lines[i]) <= baseIndent) {
      break;
    }
    endIdx = i;
  }
  return endIdx + 1;
}

function splitImportItems(rawItems) {
  return String(rawItems || '')
    .replace(/[()]/g, '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [name, alias] = part.split(/\s+as\s+/i).map((s) => s.trim());
      return { name, alias: alias || null };
    });
}

/**
 * Purely static, zero-dependency Python parser extracting modules, imports,
 * classes, functions, Django apps, URL patterns, views, and Strawberry GraphQL types.
 * Never executes repository code.
 */
export function parsePythonSourceContent(relativePath, content, extension = '.py') {
  if (typeof content !== 'string') {
    return { ok: false, relativePath, error: 'Invalid Python source content' };
  }

  try {
    const lines = content.split(/\r?\n/);
    const imports = [];
    const exportsList = [];
    const functions = [];
    const classes = [];
    const components = [];
    const djangoApps = [];
    const djangoUrls = [];
    const djangoViews = [];
    const graphqlTypes = [];
    const calls = [];

    let pendingDecorators = [];
    let currentClass = null;
    let inTripleQuote = false;
    let tripleQuoteChar = '';

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const lineNo = i + 1;
      const trimmed = line.trim();

      // Track triple-quoted docstrings/strings crudely so we don't parse doc examples as code
      if (inTripleQuote) {
        if (trimmed.includes(tripleQuoteChar)) {
          inTripleQuote = false;
          tripleQuoteChar = '';
        }
        continue;
      }

      if (!trimmed || trimmed.startsWith('#')) {
        continue;
      }

      const tqMatch = /^("""|''')/.exec(trimmed);
      if (tqMatch) {
        const q = tqMatch[1];
        const rest = trimmed.slice(3);
        if (!rest.includes(q)) {
          inTripleQuote = true;
          tripleQuoteChar = q;
        }
        continue;
      }

      const indent = countIndent(line);
      if (currentClass && indent <= currentClass.indent) {
        currentClass = null;
      }

      // Collect decorators
      if (trimmed.startsWith('@')) {
        pendingDecorators.push(trimmed.slice(1).split('(')[0].trim());
        continue;
      }

      // 1. Imports: "from pkg.mod import A, B" (supports multi-line parenthesized imports)
      const fromImportMatch = /^from\s+(\.*[\w.]*)\s+import\s+(.+)$/.exec(trimmed);
      if (fromImportMatch) {
        const moduleSpec = fromImportMatch[1];
        let rawItems = fromImportMatch[2].replace(/#.*$/, '').trim();
        if (rawItems.includes('(') && !rawItems.includes(')')) {
          let j = i + 1;
          while (j < lines.length && j < i + 40) {
            const nextTrim = lines[j].replace(/#.*$/, '').trim();
            rawItems += ` ${nextTrim}`;
            if (nextTrim.includes(')')) {
              i = j;
              break;
            }
            j += 1;
          }
        }
        const items = splitImportItems(rawItems);
        imports.push({
          source: moduleSpec,
          defaultImport: null,
          namedImports: items.map((it) => it.alias || it.name),
          namespaceImport: null,
          line: lineNo,
          kind: 'python_from_import',
        });
        pendingDecorators = [];
        continue;
      }

      // 2. Imports: "import a, b as c"
      const importMatch = /^import\s+(.+)$/.exec(trimmed);
      if (importMatch && !trimmed.startsWith('import(')) {
        const items = splitImportItems(importMatch[1].replace(/#.*$/, ''));
        for (const it of items) {
          imports.push({
            source: it.name,
            defaultImport: it.alias || it.name.split('.')[0],
            namedImports: [],
            namespaceImport: null,
            line: lineNo,
            kind: 'python_import',
          });
        }
        pendingDecorators = [];
        continue;
      }

      // 3. Class declarations
      const classMatch = /^class\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\(([^)]*)\))?\s*:/.exec(trimmed);
      if (classMatch) {
        const name = classMatch[1];
        const bases = (classMatch[2] || '')
          .split(',')
          .map((b) => b.trim().split('[')[0].split('.').pop())
          .filter(Boolean);
        const endLine = findBlockEndLine(lines, i, indent);
        const decorators = pendingDecorators;
        pendingDecorators = [];

        const clsObj = {
          name,
          isExported: !name.startsWith('_'),
          hasConstructor: false,
          bases,
          decorators,
          methods: [],
          startLine: lineNo,
          endLine,
        };
        classes.push(clsObj);
        if (!name.startsWith('_')) {
          exportsList.push({ kind: 'named', name, line: lineNo });
        }

        if (bases.includes('AppConfig')) {
          let appName = name;
          for (let k = i + 1; k < Math.min(endLine, lines.length); k += 1) {
            const nameAttr = /^\s*name\s*=\s*['"]([^'"]+)['"]/.exec(lines[k]);
            if (nameAttr) {
              appName = nameAttr[1];
              break;
            }
          }
          djangoApps.push({ className: name, appName, line: lineNo });
        }

        if (bases.some((b) => DJANGO_VIEW_BASES.has(b))) {
          djangoViews.push({ name, kind: 'class', bases, line: lineNo });
        }

        if (decorators.some((d) => d.includes('strawberry.'))) {
          graphqlTypes.push({ name, decorators, line: lineNo });
        }

        currentClass = { obj: clsObj, indent };
        continue;
      }

      // 4. Function / method declarations
      const defMatch = /^(async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)/.exec(trimmed);
      if (defMatch) {
        const isAsync = Boolean(defMatch[1]);
        const name = defMatch[2];
        const params = (defMatch[3] || '')
          .split(',')
          .map((p) => p.trim().split(':')[0].split('=')[0].trim())
          .filter(Boolean);
        const endLine = findBlockEndLine(lines, i, indent);
        const decorators = pendingDecorators;
        pendingDecorators = [];

        if (currentClass && indent > currentClass.indent) {
          if (name === '__init__') currentClass.obj.hasConstructor = true;
          currentClass.obj.methods.push({
            name,
            params,
            isAsync,
            decorators,
            startLine: lineNo,
            endLine,
          });
        } else {
          functions.push({
            name,
            kind: 'python_def',
            isAsync,
            isExported: !name.startsWith('_'),
            params,
            decorators,
            startLine: lineNo,
            endLine,
          });
          if (!name.startsWith('_')) {
            exportsList.push({ kind: 'named', name, line: lineNo });
          }
          if (
            decorators.some((d) => d.includes('api_view') || d.includes('require_')) ||
            (relativePath.toLowerCase().includes('views') && params[0] === 'request')
          ) {
            djangoViews.push({ name, kind: 'function', decorators, line: lineNo });
          }
        }
        continue;
      }

      // 5. Django URL patterns: path("route/", view_or_include) / re_path(...)
      const urlMatch = /^(?:(?:path|re_path)\s*\(\s*r?['"]([^'"]*)['"]\s*,\s*(.+))/.exec(trimmed);
      if (urlMatch) {
        const routePattern = urlMatch[1];
        // Extract the second argument while respecting balanced parentheses
        let depth = 0;
        let secondArg = '';
        for (const ch of urlMatch[2]) {
          if (ch === '(') depth += 1;
          else if (ch === ')') {
            if (depth === 0) break;
            depth -= 1;
          } else if (ch === ',' && depth === 0) {
            break;
          }
          secondArg += ch;
        }
        const targetRaw = secondArg.trim();
        const includeMatch = /^include\s*\(\s*(?:['"]([^'"]+)['"]|([A-Za-z_][A-Za-z0-9_.]*))\s*\)/.exec(
          targetRaw
        );
        const cleanPath = routePattern.startsWith('/') ? routePattern : `/${routePattern}`;
        djangoUrls.push({
          method: 'ANY',
          path: cleanPath,
          includeTarget: includeMatch ? includeMatch[1] || includeMatch[2] : null,
          handlerName: includeMatch ? null : targetRaw.replace(/\.as_view\(\)$/, ''),
          relativePath,
          line: lineNo,
          resolutionStatus: 'resolved',
        });
        pendingDecorators = [];
        continue;
      }

      // Clear decorators if a non-def/class statement is encountered
      pendingDecorators = [];
    }

    return {
      ok: true,
      language: 'python',
      relativePath,
      extension,
      imports,
      exports: exportsList,
      functions,
      classes,
      components,
      jsxUsages: [],
      eventHandlers: [],
      calls,
      routerVariables: [],
      djangoApps,
      djangoUrls,
      djangoViews,
      graphqlTypes,
    };
  } catch (err) {
    return {
      ok: false,
      relativePath,
      error: err?.message || 'Python parsing failed',
    };
  }
}

/**
 * Resolves a Python import specifier (absolute dotted or relative leading-dot)
 * against discovered repository files without escaping the repo root.
 */
export function resolvePythonImportTarget(sourceRelativePath, specifier, discoveredFileSet) {
  if (!specifier || typeof specifier !== 'string') {
    return { resolutionStatus: 'unresolved', targetPath: null, packageName: null };
  }

  const trimmed = specifier.trim();
  if (!trimmed) {
    return { resolutionStatus: 'unresolved', targetPath: null, packageName: null };
  }

  const tryPaths = (baseModulePath) => {
    const clean = path.posix.normalize(baseModulePath).replace(/^\/+/, '');
    if (!clean || clean === '..' || clean.startsWith('../')) return null;

    const candidates = [
      `${clean}.py`,
      `${clean}/__init__.py`,
    ];
    for (const c of candidates) {
      if (discoveredFileSet.has(c)) return c;
    }
    return null;
  };

  // Relative Python import (e.g. ".models", "..utils.helpers")
  if (trimmed.startsWith('.')) {
    const dotMatch = /^(\.+)(.*)$/.exec(trimmed);
    const level = dotMatch ? dotMatch[1].length : 1;
    const modRest = dotMatch ? dotMatch[2].replace(/\./g, '/') : '';
    let dir = path.posix.dirname(sourceRelativePath);
    for (let up = 1; up < level; up += 1) {
      dir = path.posix.dirname(dir);
    }
    const base = modRest ? path.posix.join(dir, modRest) : dir;
    const resolved = tryPaths(base);
    if (resolved) {
      return {
        resolutionStatus: 'resolved',
        targetPath: resolved,
        packageName: null,
        resolutionEvidence: 'python_relative_import',
      };
    }
    return { resolutionStatus: 'unresolved', targetPath: null, packageName: null };
  }

  // Absolute dotted import (try repo root and common backend/ prefix like OWASP/Nest)
  const asPath = trimmed.replace(/\./g, '/');
  for (const prefix of ['', 'backend/', 'src/', 'app/', 'server/']) {
    const resolved = tryPaths(`${prefix}${asPath}`);
    if (resolved) {
      return {
        resolutionStatus: 'resolved',
        targetPath: resolved,
        packageName: null,
        resolutionEvidence: 'python_module_import',
      };
    }
  }

  const packageName = trimmed.split('.')[0];
  return {
    resolutionStatus: 'external',
    targetPath: null,
    packageName,
    resolutionEvidence: 'external_package',
  };
}
