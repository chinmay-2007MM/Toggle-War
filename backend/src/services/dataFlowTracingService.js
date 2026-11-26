import crypto from 'node:crypto';
import { resolveImportTarget } from './dependencyResolverService.js';
import { extractRoutesFromParsedFile } from './routeAnalysisService.js';

const MAX_TRAVERSAL_DEPTH = 10;
const MAX_PATHS = 5;

const STOP_WORDS = new Set([
  'trace',
  'the',
  'flow',
  'from',
  'to',
  'of',
  'in',
  'for',
  'and',
  'or',
  'how',
  'does',
  'work',
  'operation',
  'path',
  'data',
  'show',
  'me',
  'frontend',
  'backend',
  'database',
]);

const AXIOS_METHODS = new Set(['get', 'post', 'put', 'delete', 'patch', 'head', 'options']);
const AXIOS_CLIENT_NAMES = new Set(['axios', 'api', 'apiclient', 'httpclient', 'client']);

const DB_MODEL_METHODS = new Set([
  'find',
  'findone',
  'findbyid',
  'findbyidandupdate',
  'findbyidanddelete',
  'findoneandupdate',
  'findoneanddelete',
  'create',
  'insertmany',
  'updateone',
  'updatemany',
  'deleteone',
  'deletemany',
  'save',
  'aggregate',
  'countdocuments',
  'findunique',
  'findmany',
  'findfirst',
  'query',
  'execute',
]);

function tokenizeQuery(query) {
  return String(query || '')
    .toLowerCase()
    .split(/[^a-z0-9_/.-]+/)
    .filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
}

function normalizeUrlPath(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (trimmed.startsWith('/')) {
    return trimmed.split('?')[0];
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.pathname;
  } catch {
    return null;
  }
}

function extractFetchMethod(secondArgText) {
  if (!secondArgText) return 'GET';
  const match = /method\s*:\s*['"`](GET|POST|PUT|DELETE|PATCH|HEAD|OPTIONS)['"`]/i.exec(
    secondArgText
  );
  return match ? match[1].toUpperCase() : 'GET';
}

function detectApiCall(call, relativePath) {
  const args = call.rawArgs || [];

  // fetch(url, options)
  if (!call.objectName && call.methodName === 'fetch' && args.length > 0) {
    const urlLiteral = args[0].literalValue;
    const method = extractFetchMethod(args[1]?.text);
    const urlPath = normalizeUrlPath(urlLiteral);

    return {
      client: 'fetch',
      method,
      rawUrl: urlLiteral,
      urlPath,
      resolved: Boolean(urlPath),
      caller: call.caller,
      relativePath,
      line: call.line,
    };
  }

  // axios.post(url, ...) / apiClient.get(url, ...)
  if (call.objectName && call.methodName) {
    const objLower = call.objectName.toLowerCase();
    const methodLower = call.methodName.toLowerCase();

    if (AXIOS_CLIENT_NAMES.has(objLower) && AXIOS_METHODS.has(methodLower) && args.length > 0) {
      const urlLiteral = args[0].literalValue;
      const urlPath = normalizeUrlPath(urlLiteral);

      return {
        client: call.objectName,
        method: methodLower.toUpperCase(),
        rawUrl: urlLiteral,
        urlPath,
        resolved: Boolean(urlPath),
        caller: call.caller,
        relativePath,
        line: call.line,
      };
    }
  }

  return null;
}

function detectDatabaseCall(call, relativePath) {
  if (!call.objectName || !call.methodName) return null;
  const methodLower = call.methodName.toLowerCase();
  if (!DB_MODEL_METHODS.has(methodLower)) return null;

  // Avoid matching Express res/app/router or array.find() on lowercase generic names unless db/model
  const objName = call.objectName;
  const isPascalModel = /^[A-Z][A-Za-z0-9_]*$/.test(objName);
  const isDbClient = /^(db|pool|knex|prisma|mongoose|sequelize)/i.test(objName);

  if (!isPascalModel && !isDbClient) {
    return null;
  }

  return {
    modelOrClient: objName,
    operation: call.methodName,
    callee: call.callee,
    caller: call.caller,
    relativePath,
    line: call.line,
  };
}

function inferLayerType(relativePath, fnName) {
  const lower = relativePath.toLowerCase();
  if (lower.includes('controller')) return 'controller';
  if (lower.includes('service')) return 'service';
  if (lower.includes('route')) return 'api_route';
  if (lower.includes('api') || lower.includes('client')) return 'api_call';
  if (/\.(jsx|tsx)$/.test(lower)) return 'component';
  if (/handle|submit|click/i.test(fnName)) return 'event_handler';
  return 'function_call';
}

function buildImportLookup(parsedFile, discoveredFileSet) {
  const localBindings = new Map(); // localSymbolName -> { targetPath, importedName, line, source }

  for (const imp of parsedFile.imports) {
    const resolved = resolveImportTarget(parsedFile.relativePath, imp.source, discoveredFileSet);
    if (resolved.resolutionStatus !== 'resolved') continue;

    if (imp.defaultImport) {
      localBindings.set(imp.defaultImport, {
        targetPath: resolved.targetPath,
        importedName: 'default',
        line: imp.line,
        source: imp.source,
      });
    }
    if (imp.namespaceImport) {
      localBindings.set(imp.namespaceImport, {
        targetPath: resolved.targetPath,
        importedName: '*',
        line: imp.line,
        source: imp.source,
      });
    }
    for (const named of imp.namedImports) {
      localBindings.set(named, {
        targetPath: resolved.targetPath,
        importedName: named,
        line: imp.line,
        source: imp.source,
      });
    }
  }

  return localBindings;
}

function extractMountedPrefixes(parsedFiles, discoveredFileSet) {
  const prefixByRouteFile = new Map(); // targetPath -> prefix (e.g. '/api/auth')

  for (const pf of parsedFiles) {
    const imports = buildImportLookup(pf, discoveredFileSet);
    for (const call of pf.calls) {
      if (call.methodName === 'use' && call.rawArgs?.length >= 2) {
        const prefix = call.rawArgs[0].literalValue;
        const routerVar = call.rawArgs[1].text?.trim();
        if (typeof prefix === 'string' && prefix.startsWith('/') && routerVar && imports.has(routerVar)) {
          const binding = imports.get(routerVar);
          prefixByRouteFile.set(binding.targetPath, prefix.replace(/\/$/, ''));
        }
      }
    }
  }

  return prefixByRouteFile;
}

/**
 * Generates evidence-backed multi-hop data-flow traces from parsed ASTs.
 * Purely static analysis; never executes code or invents connections.
 */
export function traceRepositoryDataFlow(session, query) {
  const parsedFiles = session.parsedFiles || [];
  const discoveredFileSet = new Set((session.discovery?.files || []).map((f) => f.relativePath));

  if (parsedFiles.length === 0) {
    return {
      traceId: crypto.randomUUID(),
      query,
      createdAt: new Date().toISOString(),
      disclaimer:
        'Static analysis trace based on AST and dependency resolution. Not guaranteed runtime execution.',
      paths: [],
      limitations: ['No analyzed JavaScript/TypeScript files are available in this session.'],
    };
  }

  const fileMap = new Map(parsedFiles.map((pf) => [pf.relativePath, pf]));
  const importLookupByFile = new Map();
  const mountedPrefixes = extractMountedPrefixes(parsedFiles, discoveredFileSet);

  const allRoutes = [];
  const allApiCalls = [];
  const allDbCalls = [];
  const limitations = [];

  for (const pf of parsedFiles) {
    importLookupByFile.set(pf.relativePath, buildImportLookup(pf, discoveredFileSet));

    const routes = extractRoutesFromParsedFile(pf).map((r) => {
      const prefix = mountedPrefixes.get(pf.relativePath) || '';
      const fullPath = r.path ? `${prefix}${r.path.startsWith('/') ? r.path : `/${r.path}`}` : null;
      return {
        ...r,
        prefix,
        fullPath,
      };
    });
    allRoutes.push(...routes);

    for (const call of pf.calls) {
      const apiCall = detectApiCall(call, pf.relativePath);
      if (apiCall) {
        allApiCalls.push(apiCall);
        if (!apiCall.resolved) {
          limitations.push(
            `Dynamic API URL at ${pf.relativePath}:${apiCall.line} (${apiCall.client}) cannot be statically resolved.`
          );
        }
      }

      const dbCall = detectDatabaseCall(call, pf.relativePath);
      if (dbCall) {
        allDbCalls.push(dbCall);
      }
    }
  }

  // Build symbol lookup per file
  const fnLookupByFile = new Map();
  for (const pf of parsedFiles) {
    const map = new Map();
    for (const fn of pf.functions) {
      map.set(fn.name, fn);
    }
    fnLookupByFile.set(pf.relativePath, map);
  }

  // Helper to resolve a call target across files
  function resolveCallTarget(callerFile, call) {
    const callerPf = fileMap.get(callerFile);
    if (!callerPf) return null;

    const imports = importLookupByFile.get(callerFile);

    // Case 1: Direct call fn(...)
    if (!call.objectName) {
      const localFn = fnLookupByFile.get(callerFile)?.get(call.methodName);
      if (localFn) {
        return {
          filePath: callerFile,
          symbolName: localFn.name,
          startLine: localFn.startLine,
          endLine: localFn.endLine,
          relationType: 'DIRECT',
          confidence: 'high',
          evidence: `Direct local call ${call.methodName}() at ${callerFile}:${call.line}`,
        };
      }

      const binding = imports?.get(call.methodName);
      if (binding) {
        const targetFn = fnLookupByFile.get(binding.targetPath)?.get(binding.importedName);
        if (targetFn) {
          return {
            filePath: binding.targetPath,
            symbolName: targetFn.name,
            startLine: targetFn.startLine,
            endLine: targetFn.endLine,
            relationType: 'DIRECT',
            confidence: 'high',
            evidence: `Imported call ${call.methodName}() resolved via "${binding.source}" at ${callerFile}:${call.line}`,
          };
        }
        return {
          filePath: binding.targetPath,
          symbolName: call.methodName,
          startLine: 1,
          endLine: 1,
          relationType: 'INFERRED',
          confidence: 'medium',
          evidence: `Imported symbol ${call.methodName} from ${binding.targetPath} (definition line not matched)`,
        };
      }
      return null;
    }

    // Case 2: Member call obj.method(...)
    const binding = imports?.get(call.objectName);
    if (binding) {
      const targetFn = fnLookupByFile.get(binding.targetPath)?.get(call.methodName);
      if (targetFn) {
        return {
          filePath: binding.targetPath,
          symbolName: targetFn.name,
          startLine: targetFn.startLine,
          endLine: targetFn.endLine,
          relationType: 'DIRECT',
          confidence: 'high',
          evidence: `Member call ${call.callee}() resolved to ${binding.targetPath}:${targetFn.startLine}`,
        };
      }
      return {
        filePath: binding.targetPath,
        symbolName: call.methodName,
        startLine: 1,
        endLine: 1,
        relationType: 'INFERRED',
        confidence: 'medium',
        evidence: `Member call ${call.callee}() targets imported module ${binding.targetPath}`,
      };
    }

    return null;
  }

  // Score candidate entrypoints matching the user's query
  const tokens = tokenizeQuery(query);
  const candidates = [];

  for (const pf of parsedFiles) {
    for (const comp of pf.components) {
      const hay = `${pf.relativePath} ${comp.name}`.toLowerCase();
      const score = tokens.reduce((acc, t) => (hay.includes(t) ? acc + 3 : acc), 0);
      if (score > 0 || tokens.length === 0) {
        candidates.push({
          score: score + 2, // Slight preference for UI/API entrypoints
          filePath: pf.relativePath,
          symbolName: comp.name,
          startLine: comp.startLine,
          endLine: comp.endLine,
          operationType: 'component',
          evidence: `React component ${comp.name} in ${pf.relativePath}:${comp.startLine}`,
        });
      }
    }

    for (const fn of pf.functions) {
      const hay = `${pf.relativePath} ${fn.name}`.toLowerCase();
      const score = tokens.reduce((acc, t) => (hay.includes(t) ? acc + 2 : acc), 0);
      if (score > 0) {
        candidates.push({
          score,
          filePath: pf.relativePath,
          symbolName: fn.name,
          startLine: fn.startLine,
          endLine: fn.endLine,
          operationType: inferLayerType(pf.relativePath, fn.name),
          evidence: `Function ${fn.name} in ${pf.relativePath}:${fn.startLine}`,
        });
      }
    }
  }

  for (const route of allRoutes) {
    const hay = `${route.relativePath} ${route.method} ${route.fullPath || ''} ${route.handlerName || ''}`.toLowerCase();
    const score = tokens.reduce((acc, t) => (hay.includes(t) ? acc + 3 : acc), 0);
    if (score > 0) {
      candidates.push({
        score,
        filePath: route.relativePath,
        symbolName: `${route.method} ${route.fullPath || '<dynamic>'}`,
        startLine: route.line,
        endLine: route.line,
        operationType: 'api_route',
        routeRef: route,
        evidence: `Express route ${route.method} ${route.fullPath || '<dynamic>'} at ${route.relativePath}:${route.line}`,
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const topCandidates = candidates.slice(0, 6);

  const completedPaths = [];

  function expandPath(currentSteps, visitedKeys, depth) {
    if (completedPaths.length >= MAX_PATHS) return;

    const current = currentSteps[currentSteps.length - 1];
    if (depth >= MAX_TRAVERSAL_DEPTH) {
      completedPaths.push(currentSteps);
      return;
    }

    let expanded = false;
    const pf = fileMap.get(current.filePath);

    // 1. If current step is a component, follow its JSX event handlers
    if (current.operationType === 'component' && pf) {
      for (const eh of pf.eventHandlers || []) {
        if (eh.component === current.symbolName) {
          const targetFn = fnLookupByFile.get(pf.relativePath)?.get(eh.handlerName);
          if (targetFn) {
            const key = `${pf.relativePath}:${targetFn.name}:${targetFn.startLine}`;
            if (!visitedKeys.has(key)) {
              expanded = true;
              const nextVisited = new Set(visitedKeys);
              nextVisited.add(key);
              expandPath(
                [
                  ...currentSteps,
                  {
                    filePath: pf.relativePath,
                    symbolName: targetFn.name,
                    startLine: targetFn.startLine,
                    endLine: targetFn.endLine,
                    operationType: 'event_handler',
                    relationType: 'DIRECT',
                    confidence: 'high',
                    evidence: `JSX ${eh.event}={${eh.handlerName}} on <${eh.element}> at ${pf.relativePath}:${eh.line}`,
                  },
                ],
                nextVisited,
                depth + 1
              );
            }
          }
        }
      }
    }

    // 2. If current step is an Express route, follow its handler
    if (current.operationType === 'api_route' && current.routeRef && pf) {
      const handlerName = current.routeRef.handlerName;
      if (handlerName && handlerName !== '<inline>') {
        const fakeCall = handlerName.includes('.')
          ? {
              objectName: handlerName.split('.')[0],
              methodName: handlerName.split('.')[1],
              callee: handlerName,
              line: current.startLine,
            }
          : {
              objectName: null,
              methodName: handlerName,
              callee: handlerName,
              line: current.startLine,
            };

        const resolvedHandler = resolveCallTarget(pf.relativePath, fakeCall);
        if (resolvedHandler) {
          const key = `${resolvedHandler.filePath}:${resolvedHandler.symbolName}:${resolvedHandler.startLine}`;
          if (!visitedKeys.has(key)) {
            expanded = true;
            const nextVisited = new Set(visitedKeys);
            nextVisited.add(key);
            expandPath(
              [
                ...currentSteps,
                {
                  ...resolvedHandler,
                  operationType: inferLayerType(
                    resolvedHandler.filePath,
                    resolvedHandler.symbolName
                  ),
                },
              ],
              nextVisited,
              depth + 1
            );
          }
        }
      }
    }

    // 3. Follow function calls, API client calls, and DB operations inside current symbol
    if (pf && current.operationType !== 'api_route' && current.operationType !== 'database_operation') {
      const callsInScope = pf.calls.filter(
        (c) => c.caller === current.symbolName || (current.operationType === 'component' && c.caller === current.symbolName)
      );

      for (const call of callsInScope) {
        // 3a. API client call (fetch / axios)
        const apiCall = detectApiCall(call, pf.relativePath);
        if (apiCall) {
          const apiKey = `api:${pf.relativePath}:${apiCall.line}`;
          if (!visitedKeys.has(apiKey)) {
            expanded = true;
            const nextVisited = new Set(visitedKeys);
            nextVisited.add(apiKey);

            const apiStep = {
              filePath: pf.relativePath,
              symbolName: `${apiCall.method} ${apiCall.urlPath || '<dynamic>'}`,
              startLine: apiCall.line,
              endLine: apiCall.line,
              operationType: 'api_call',
              relationType: apiCall.resolved ? 'DIRECT' : 'UNRESOLVED',
              confidence: apiCall.resolved ? 'high' : 'low',
              evidence: apiCall.resolved
                ? `${apiCall.client} ${apiCall.method} "${apiCall.urlPath}" at ${pf.relativePath}:${apiCall.line}`
                : `${apiCall.client} call with dynamic URL at ${pf.relativePath}:${apiCall.line}`,
            };

            if (apiCall.resolved) {
              const matchingRoute = allRoutes.find(
                (r) =>
                  r.method === apiCall.method &&
                  (r.fullPath === apiCall.urlPath || r.path === apiCall.urlPath)
              );

              if (matchingRoute) {
                const isExact = matchingRoute.fullPath === apiCall.urlPath;
                const routeKey = `route:${matchingRoute.relativePath}:${matchingRoute.line}`;
                if (!nextVisited.has(routeKey)) {
                  nextVisited.add(routeKey);
                  expandPath(
                    [
                      ...currentSteps,
                      apiStep,
                      {
                        filePath: matchingRoute.relativePath,
                        symbolName: `${matchingRoute.method} ${matchingRoute.fullPath || matchingRoute.path}`,
                        startLine: matchingRoute.line,
                        endLine: matchingRoute.line,
                        operationType: 'api_route',
                        routeRef: matchingRoute,
                        relationType: isExact ? 'DIRECT' : 'INFERRED',
                        confidence: isExact ? 'high' : 'medium',
                        evidence: isExact
                          ? `Matched Express route ${matchingRoute.method} ${matchingRoute.fullPath} at ${matchingRoute.relativePath}:${matchingRoute.line}`
                          : `Inferred Express route match ${matchingRoute.method} ${matchingRoute.path} at ${matchingRoute.relativePath}:${matchingRoute.line}`,
                      },
                    ],
                    nextVisited,
                    depth + 2
                  );
                  continue;
                }
              }
            }

            // Unmatched or dynamic API call terminates this branch honestly
            completedPaths.push([...currentSteps, apiStep]);
            continue;
          }
        }

        // 3b. Database operation
        const dbCall = detectDatabaseCall(call, pf.relativePath);
        if (dbCall) {
          const dbKey = `db:${pf.relativePath}:${dbCall.callee}:${dbCall.line}`;
          if (!visitedKeys.has(dbKey)) {
            expanded = true;
            const imports = importLookupByFile.get(pf.relativePath);
            const modelImported = imports?.has(dbCall.modelOrClient);
            completedPaths.push([
              ...currentSteps,
              {
                filePath: pf.relativePath,
                symbolName: dbCall.callee,
                startLine: dbCall.line,
                endLine: dbCall.line,
                operationType: 'database_operation',
                relationType: modelImported ? 'DIRECT' : 'INFERRED',
                confidence: modelImported ? 'high' : 'medium',
                evidence: modelImported
                  ? `Database operation ${dbCall.callee}() on imported model at ${pf.relativePath}:${dbCall.line}`
                  : `Recognized database pattern ${dbCall.callee}() at ${pf.relativePath}:${dbCall.line}`,
              },
            ]);
            continue;
          }
        }

        // 3c. Cross-file or local function call
        const resolvedCall = resolveCallTarget(pf.relativePath, call);
        if (resolvedCall) {
          const key = `${resolvedCall.filePath}:${resolvedCall.symbolName}:${resolvedCall.startLine}`;
          if (!visitedKeys.has(key)) {
            expanded = true;
            const nextVisited = new Set(visitedKeys);
            nextVisited.add(key);
            expandPath(
              [
                ...currentSteps,
                {
                  ...resolvedCall,
                  operationType: inferLayerType(
                    resolvedCall.filePath,
                    resolvedCall.symbolName
                  ),
                },
              ],
              nextVisited,
              depth + 1
            );
          }
        }
      }
    }

    if (!expanded && currentSteps.length > 1) {
      completedPaths.push(currentSteps);
    }
  }

  for (const cand of topCandidates) {
    if (completedPaths.length >= MAX_PATHS) break;
    const startKey = `${cand.filePath}:${cand.symbolName}:${cand.startLine}`;
    expandPath(
      [
        {
          filePath: cand.filePath,
          symbolName: cand.symbolName,
          startLine: cand.startLine,
          endLine: cand.endLine,
          operationType: cand.operationType,
          routeRef: cand.routeRef,
          relationType: 'DIRECT',
          confidence: 'high',
          evidence: cand.evidence,
        },
      ],
      new Set([startKey]),
      1
    );
  }

  // Deduplicate and assign stable step IDs (prefer longest end-to-end paths first)
  completedPaths.sort((a, b) => b.length - a.length);
  const traceId = crypto.randomUUID();
  const formattedPaths = completedPaths.slice(0, MAX_PATHS).map((steps, pathIdx) => ({
    pathId: `path-${pathIdx + 1}`,
    stepCount: steps.length,
    steps: steps.map((s, stepIdx) => ({
      id: `step:${traceId}:${pathIdx}:${stepIdx}:${s.filePath}:${s.symbolName}:${s.startLine}`,
      filePath: s.filePath,
      symbolName: s.symbolName,
      startLine: s.startLine,
      endLine: s.endLine,
      operationType: s.operationType,
      relationType: s.relationType,
      confidence: s.confidence,
      evidence: s.evidence,
    })),
  }));

  return {
    traceId,
    query,
    createdAt: new Date().toISOString(),
    disclaimer:
      'Static analysis trace based on AST and dependency resolution. Not guaranteed runtime execution.',
    paths: formattedPaths,
    limitations: Array.from(new Set(limitations)),
  };
}
