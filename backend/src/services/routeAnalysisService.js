const EXPRESS_HTTP_METHODS = new Set([
  'get',
  'post',
  'put',
  'delete',
  'patch',
  'options',
  'head',
  'all',
]);

const EXPRESS_TARGET_HINT = /(app|router|route|server)$/i;

/**
 * Extracts statically identifiable Express-style API routes from parsed AST call expressions.
 * Marks dynamically constructed route paths as unresolved instead of inventing paths.
 */
export function extractRoutesFromParsedFile(parsedFile) {
  if (!parsedFile || !parsedFile.ok) {
    return [];
  }

  const routes = [];

  for (const call of parsedFile.calls) {
    if (!call.objectName || !call.methodName) {
      continue;
    }

    const method = call.methodName.toLowerCase();
    if (!EXPRESS_HTTP_METHODS.has(method)) {
      continue;
    }

    if (!EXPRESS_TARGET_HINT.test(call.objectName)) {
      continue;
    }

    const args = call.rawArgs || [];
    if (args.length === 0) {
      continue;
    }

    const firstArg = args[0];
    const lastArg = args[args.length - 1];

    const routePath = firstArg.literalValue;
    const isResolved = typeof routePath === 'string' && routePath.length > 0;

    let handlerName = null;
    if (args.length >= 2 && lastArg?.text) {
      const trimmed = lastArg.text.trim();
      if (/^[A-Za-z_$][A-Za-z0-9_$.]*$/.test(trimmed)) {
        handlerName = trimmed;
      } else {
        handlerName = '<inline>';
      }
    }

    routes.push({
      method: method.toUpperCase(),
      path: isResolved ? routePath : null,
      handlerName,
      objectName: call.objectName,
      relativePath: parsedFile.relativePath,
      line: call.line,
      resolutionStatus: isResolved ? 'resolved' : 'unresolved',
    });
  }

  return routes;
}
