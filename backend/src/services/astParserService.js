import { Project, ScriptKind, SyntaxKind } from 'ts-morph';

const SCRIPT_KIND_BY_EXT = {
  '.js': ScriptKind.JS,
  '.mjs': ScriptKind.JS,
  '.cjs': ScriptKind.JS,
  '.jsx': ScriptKind.JSX,
  '.ts': ScriptKind.TS,
  '.tsx': ScriptKind.TSX,
};

function getEnclosingSymbolName(node) {
  let current = node.getParent();
  while (current) {
    if (current.getKind() === SyntaxKind.FunctionDeclaration) {
      return current.getName() || '<anonymous>';
    }
    if (
      current.getKind() === SyntaxKind.ArrowFunction ||
      current.getKind() === SyntaxKind.FunctionExpression
    ) {
      const parent = current.getParent();
      if (parent && parent.getKind() === SyntaxKind.VariableDeclaration) {
        return parent.getName();
      }
      return '<anonymous>';
    }
    if (current.getKind() === SyntaxKind.MethodDeclaration) {
      const cls = current.getFirstAncestorByKind(SyntaxKind.ClassDeclaration);
      const clsName = cls?.getName() || '<class>';
      return `${clsName}.${current.getName()}`;
    }
    current = current.getParent();
  }
  return '<module>';
}

function hasJsxReturnOrBody(fnNode) {
  return (
    fnNode.getDescendantsOfKind(SyntaxKind.JsxElement).length > 0 ||
    fnNode.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement).length > 0 ||
    fnNode.getDescendantsOfKind(SyntaxKind.JsxFragment).length > 0
  );
}

function extractFromSourceFile(relativePath, extension, sourceFile) {
  const parseDiagnostics = sourceFile.compilerNode.parseDiagnostics || [];
  if (parseDiagnostics.length > 0) {
    const first = parseDiagnostics[0];
    const msg =
      typeof first.messageText === 'string'
        ? first.messageText
        : first.messageText?.messageText || 'Syntax error';
    return {
      ok: false,
      relativePath,
      error: `Syntax error: ${msg}`,
    };
  }

  const imports = [];
  const exportsList = [];
  const functions = [];
  const classes = [];
  const components = [];
  const jsxUsages = [];
  const eventHandlers = [];
  const calls = [];
  const seenComponentNames = new Set();

  // 1. ES Module Imports
  for (const imp of sourceFile.getImportDeclarations()) {
    imports.push({
      source: imp.getModuleSpecifierValue(),
      defaultImport: imp.getDefaultImport()?.getText() || null,
      namedImports: imp.getNamedImports().map((n) => n.getName()),
      namespaceImport: imp.getNamespaceImport()?.getText() || null,
      line: imp.getStartLineNumber(),
      kind: 'esm',
    });
  }

  // 2. Exports
  for (const expAssign of sourceFile.getExportAssignments()) {
    exportsList.push({
      kind: 'default',
      name: expAssign.getExpression().getText().slice(0, 80),
      line: expAssign.getStartLineNumber(),
    });
  }

  for (const expDecl of sourceFile.getExportDeclarations()) {
    const moduleSpecifier = expDecl.getModuleSpecifierValue() || null;
    const named = expDecl.getNamedExports().map((n) => n.getName());
    exportsList.push({
      kind: moduleSpecifier ? 'reexport' : 'named',
      moduleSpecifier,
      namedExports: named,
      isNamespaceReexport: expDecl.isNamespaceExport(),
      line: expDecl.getStartLineNumber(),
    });
  }

  // 3. Function Declarations (top-level and nested, e.g. React event handlers)
  for (const fn of sourceFile.getDescendantsOfKind(SyntaxKind.FunctionDeclaration)) {
    const name = fn.getName() || '<anonymous>';
    const startLine = fn.getStartLineNumber();
    const endLine = fn.getEndLineNumber();
    const isExported = fn.isExported();

    functions.push({
      name,
      kind: 'declaration',
      isAsync: fn.isAsync(),
      isExported,
      params: fn.getParameters().map((p) => p.getName()),
      startLine,
      endLine,
    });

    if (isExported && name !== '<anonymous>') {
      exportsList.push({ kind: 'named', name, line: startLine });
    }

    if (/^[A-Z]/.test(name) && hasJsxReturnOrBody(fn) && !seenComponentNames.has(name)) {
      seenComponentNames.add(name);
      components.push({
        name,
        isExported,
        startLine,
        endLine,
      });
    }
  }

  // 4. Arrow Functions & Function Expressions assigned to variables (top-level and nested)
  for (const decl of sourceFile.getDescendantsOfKind(SyntaxKind.VariableDeclaration)) {
    const varStmt = decl.getFirstAncestorByKind(SyntaxKind.VariableStatement);
    const stmtExported =
      varStmt && varStmt.getParent() === sourceFile ? varStmt.isExported() : false;
    const init = decl.getInitializer();
    if (!init) continue;
    const initKind = init.getKind();
    if (
      initKind === SyntaxKind.ArrowFunction ||
      initKind === SyntaxKind.FunctionExpression
    ) {
      const name = decl.getName();
      const startLine = decl.getStartLineNumber();
      const endLine = decl.getEndLineNumber();

      functions.push({
        name,
        kind: initKind === SyntaxKind.ArrowFunction ? 'arrow' : 'expression',
        isAsync: init.isAsync(),
        isExported: stmtExported,
        params: init.getParameters().map((p) => p.getName()),
        startLine,
        endLine,
      });

      if (stmtExported) {
        exportsList.push({ kind: 'named', name, line: startLine });
      }

      if (/^[A-Z]/.test(name) && hasJsxReturnOrBody(init) && !seenComponentNames.has(name)) {
        seenComponentNames.add(name);
        components.push({
          name,
          isExported: stmtExported,
          startLine,
          endLine,
        });
      }
    } else if (stmtExported) {
      exportsList.push({
        kind: 'named',
        name: decl.getName(),
        line: decl.getStartLineNumber(),
      });
    }
  }

  // 5. Classes
  for (const cls of sourceFile.getClasses()) {
    const name = cls.getName() || '<anonymous>';
    const startLine = cls.getStartLineNumber();
    const endLine = cls.getEndLineNumber();
    const isExported = cls.isExported();

    classes.push({
      name,
      isExported,
      hasConstructor: cls.getConstructors().length > 0,
      methods: cls.getMethods().map((m) => ({
        name: m.getName(),
        params: m.getParameters().map((p) => p.getName()),
        isAsync: m.isAsync(),
        startLine: m.getStartLineNumber(),
        endLine: m.getEndLineNumber(),
      })),
      startLine,
      endLine,
    });

    if (isExported && name !== '<anonymous>') {
      exportsList.push({ kind: 'named', name, line: startLine });
    }
  }

  // 6. JSX Component Usages & Event Handlers
  const jsxElements = [
    ...sourceFile.getDescendantsOfKind(SyntaxKind.JsxOpeningElement),
    ...sourceFile.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement),
  ];
  for (const el of jsxElements) {
    const tagName = el.getTagNameNode().getText();
    if (/^[A-Z]/.test(tagName)) {
      jsxUsages.push({
        componentName: tagName,
        caller: getEnclosingSymbolName(el),
        line: el.getStartLineNumber(),
      });
    }

    for (const attr of el.getAttributes()) {
      if (attr.getKind() !== SyntaxKind.JsxAttribute) continue;
      const attrName = attr.getNameNode().getText();
      if (!/^on[A-Z]/.test(attrName)) continue;
      const init = attr.getInitializer();
      if (!init || init.getKind() !== SyntaxKind.JsxExpression) continue;
      const expr = init.getExpression();
      if (expr && expr.getKind() === SyntaxKind.Identifier) {
        eventHandlers.push({
          event: attrName,
          handlerName: expr.getText(),
          component: getEnclosingSymbolName(el),
          element: tagName,
          line: attr.getStartLineNumber(),
        });
      }
    }
  }

  // 7. Call Expressions (require, dynamic import, static function/method calls)
  for (const callExpr of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
    const expr = callExpr.getExpression();
    const exprText = expr.getText();
    const args = callExpr.getArguments();
    const line = callExpr.getStartLineNumber();

    if (
      (exprText === 'require' || expr.getKind() === SyntaxKind.ImportKeyword) &&
      args.length > 0 &&
      (args[0].getKind() === SyntaxKind.StringLiteral ||
        args[0].getKind() === SyntaxKind.NoSubstitutionTemplateLiteral)
    ) {
      imports.push({
        source: args[0].getLiteralValue(),
        defaultImport: null,
        namedImports: [],
        namespaceImport: null,
        line,
        kind: exprText === 'require' ? 'require' : 'dynamic_import',
      });
      continue;
    }

    if (expr.getKind() === SyntaxKind.Identifier) {
      calls.push({
        caller: getEnclosingSymbolName(callExpr),
        callee: exprText,
        objectName: null,
        methodName: exprText,
        line,
        argsPreview: args.slice(0, 2).map((a) => a.getText().slice(0, 60)),
        rawArgs: args.map((a) => ({
          kind: a.getKind(),
          text: a.getText(),
          literalValue:
            a.getKind() === SyntaxKind.StringLiteral ||
            a.getKind() === SyntaxKind.NoSubstitutionTemplateLiteral
              ? a.getLiteralValue()
              : null,
        })),
      });
    } else if (expr.getKind() === SyntaxKind.PropertyAccessExpression) {
      const objectName = expr.getExpression().getText();
      const methodName = expr.getName();
      calls.push({
        caller: getEnclosingSymbolName(callExpr),
        callee: `${objectName}.${methodName}`,
        objectName,
        methodName,
        line,
        argsPreview: args.slice(0, 2).map((a) => a.getText().slice(0, 60)),
        rawArgs: args.map((a) => ({
          kind: a.getKind(),
          text: a.getText(),
          literalValue:
            a.getKind() === SyntaxKind.StringLiteral ||
            a.getKind() === SyntaxKind.NoSubstitutionTemplateLiteral
              ? a.getLiteralValue()
              : null,
        })),
      });
    }
  }

  // 8. Identify Express router/app variable declarations with explicit call evidence
  const routerVariables = [];
  for (const decl of sourceFile.getDescendantsOfKind(SyntaxKind.VariableDeclaration)) {
    const init = decl.getInitializer();
    if (!init || init.getKind() !== SyntaxKind.CallExpression) continue;
    const callee = init.getExpression().getText();
    if (callee === 'express.Router' || callee === 'Router' || callee === 'express') {
      routerVariables.push({
        name: decl.getName(),
        kind: callee === 'express' ? 'app' : 'router',
        line: decl.getStartLineNumber(),
      });
    }
  }

  return {
    ok: true,
    relativePath,
    extension,
    imports,
    exports: exportsList,
    functions,
    classes,
    components,
    jsxUsages,
    eventHandlers,
    calls,
    routerVariables,
  };
}

/**
 * Creates a single shared in-memory ts-morph Project for a repository analysis.
 * Prevents per-file Project initialization overhead and deduplicates file parsing.
 */
export function createSharedAstProject() {
  const project = new Project({
    useInMemoryFileSystem: true,
    skipAddingFilesFromTsConfig: true,
    compilerOptions: {
      allowJs: true,
      jsx: 1, // JsxEmit.Preserve
      target: 99, // ScriptTarget.ESNext
    },
  });

  const parsedCache = new Map();
  let duplicateSkips = 0;

  return {
    parseSource(relativePath, content, extension) {
      const normalizedPath = String(relativePath || '').replace(/\\/g, '/');
      if (parsedCache.has(normalizedPath)) {
        duplicateSkips += 1;
        return parsedCache.get(normalizedPath);
      }

      const scriptKind = SCRIPT_KIND_BY_EXT[extension];
      if (!scriptKind) {
        const errResult = {
          ok: false,
          relativePath: normalizedPath,
          error: `Unsupported extension: ${extension}`,
        };
        parsedCache.set(normalizedPath, errResult);
        return errResult;
      }

      try {
        const sourceFile = project.createSourceFile(`/${normalizedPath}`, content, {
          overwrite: true,
          scriptKind,
        });
        const result = extractFromSourceFile(normalizedPath, extension, sourceFile);
        parsedCache.set(normalizedPath, result);
        return result;
      } catch (err) {
        const failResult = {
          ok: false,
          relativePath: normalizedPath,
          error: err?.message || 'AST parsing failed',
        };
        parsedCache.set(normalizedPath, failResult);
        return failResult;
      }
    },
    getStats() {
      return {
        projectInits: 1,
        parsedCount: parsedCache.size,
        duplicateSkips,
      };
    },
  };
}

/**
 * Parses a single JS/TS source string in memory using ts-morph without executing it.
 * Never throws on syntax errors; returns { ok: false, error } for malformed files.
 */
export function parseSourceContent(relativePath, content, extension) {
  const scriptKind = SCRIPT_KIND_BY_EXT[extension];
  if (!scriptKind) {
    return { ok: false, relativePath, error: `Unsupported extension: ${extension}` };
  }

  try {
    const project = new Project({
      useInMemoryFileSystem: true,
      skipAddingFilesFromTsConfig: true,
      compilerOptions: {
        allowJs: true,
        jsx: 1, // JsxEmit.Preserve
        target: 99, // ScriptTarget.ESNext
      },
    });

    const sourceFile = project.createSourceFile(relativePath, content, {
      overwrite: true,
      scriptKind,
    });

    return extractFromSourceFile(relativePath, extension, sourceFile);
  } catch (err) {
    return {
      ok: false,
      relativePath,
      error: err?.message || 'AST parsing failed',
    };
  }
}
