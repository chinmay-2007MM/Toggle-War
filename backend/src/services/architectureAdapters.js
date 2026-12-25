/**
 * General-purpose Architecture Adapter Registry (Stage 1B.7).
 *
 * Each adapter inspects a single parsed file + its source text and emits normalized,
 * framework-independent architecture signals with exact source locations and provenance.
 * Adding support for a new framework requires only registering a new adapter here —
 * the graph builder, retriever, and Q&A engine stay completely framework-agnostic.
 */

const PYTHON_EXTENSIONS = new Set(['.py', '.pyi']);
const JS_TS_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs']);

function lineNumberAt(content, index) {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i += 1) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function normalizeGraphQLName(name) {
  return String(name || '')
    .trim()
    .replace(/_/g, '')
    .toLowerCase();
}

function extractListStrings(block) {
  const items = [];
  const re = /['"]([^'"]+)['"]/g;
  let m;
  while ((m = re.exec(block)) !== null) {
    items.push(m[1].trim());
  }
  return items;
}

function extractBracketBlock(content, startIdx, openChar = '[', closeChar = ']') {
  let depth = 0;
  for (let i = startIdx; i < content.length && i < startIdx + 20000; i += 1) {
    const ch = content[i];
    if (ch === openChar) depth += 1;
    else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) return content.slice(startIdx, i + 1);
    }
  }
  return content.slice(startIdx, Math.min(content.length, startIdx + 2000));
}

function makeSignal({
  adapter,
  role,
  relativePath,
  line,
  label,
  evidence,
  confidence = 'direct',
  metadata = {},
}) {
  return {
    adapter,
    role,
    relativePath,
    line: line || 1,
    label,
    evidence,
    confidence,
    metadata,
  };
}

/**
 * Django Adapter: extracts framework-standard Django constructs without assuming
 * any repository layout, directory name, or application naming convention.
 */
export const djangoAdapter = {
  id: 'django',
  supports(fileInfo) {
    return PYTHON_EXTENSIONS.has(fileInfo.extension);
  },
  extract(fileInfo, content, parsed) {
    const signals = [];
    const relPath = fileInfo.relativePath;

    // 1. INSTALLED_APPS registration
    const installedAppsMatch = /^\s*INSTALLED_APPS\s*(?::[^=]+)?=\s*([\[(])/m.exec(content);
    if (installedAppsMatch) {
      const idx = installedAppsMatch.index + installedAppsMatch[0].length - 1;
      const openChar = installedAppsMatch[1];
      const closeChar = openChar === '[' ? ']' : ')';
      const block = extractBracketBlock(content, idx, openChar, closeChar);
      const apps = extractListStrings(block);
      const line = lineNumberAt(content, installedAppsMatch.index);
      signals.push(
        makeSignal({
          adapter: 'django',
          role: 'app_registration',
          relativePath: relPath,
          line,
          label: `INSTALLED_APPS (${apps.length} entries)`,
          evidence: `INSTALLED_APPS declaration with ${apps.length} registered app(s)`,
          confidence: 'direct',
          metadata: { apps: apps.slice(0, 60) },
        })
      );
    }

    // 2. ROOT_URLCONF
    const rootUrlMatch = /^\s*ROOT_URLCONF\s*=\s*['"]([^'"]+)['"]/m.exec(content);
    if (rootUrlMatch) {
      signals.push(
        makeSignal({
          adapter: 'django',
          role: 'api_routing',
          relativePath: relPath,
          line: lineNumberAt(content, rootUrlMatch.index),
          label: `ROOT_URLCONF: ${rootUrlMatch[1]}`,
          evidence: `ROOT_URLCONF = "${rootUrlMatch[1]}"`,
          confidence: 'direct',
          metadata: { module: rootUrlMatch[1] },
        })
      );
    }

    // 3. urlpatterns declaration
    const urlPatternsMatch = /^\s*urlpatterns\s*(?::[^=]+)?=\s*\[/m.exec(content);
    if (urlPatternsMatch) {
      const count = Array.isArray(parsed?.djangoUrls) ? parsed.djangoUrls.length : 0;
      signals.push(
        makeSignal({
          adapter: 'django',
          role: 'api_routing',
          relativePath: relPath,
          line: lineNumberAt(content, urlPatternsMatch.index),
          label: `urlpatterns (${count} pattern(s))`,
          evidence: `Django URL configuration exporting urlpatterns`,
          confidence: 'direct',
          metadata: { patternCount: count },
        })
      );
    }

    // 4. DATABASES configuration
    const dbMatch = /^\s*DATABASES\s*(?::[^=]+)?=\s*\{/m.exec(content);
    if (dbMatch) {
      const block = extractBracketBlock(content, dbMatch.index + dbMatch[0].length - 1, '{', '}');
      const engineMatch = /['"]ENGINE['"]\s*:\s*['"]([^'"]+)['"]/.exec(block);
      signals.push(
        makeSignal({
          adapter: 'django',
          role: 'database_config',
          relativePath: relPath,
          line: lineNumberAt(content, dbMatch.index),
          label: `DATABASES${engineMatch ? ` (${engineMatch[1].split('.').pop()})` : ''}`,
          evidence: engineMatch ? `DATABASES ENGINE = ${engineMatch[1]}` : 'Django DATABASES config',
          confidence: 'direct',
          metadata: { engine: engineMatch ? engineMatch[1] : null },
        })
      );
    }

    // 5. Authentication configuration & permissions
    const authUserMatch = /^\s*AUTH_USER_MODEL\s*=\s*['"]([^'"]+)['"]/m.exec(content);
    if (authUserMatch) {
      signals.push(
        makeSignal({
          adapter: 'django',
          role: 'authentication',
          relativePath: relPath,
          line: lineNumberAt(content, authUserMatch.index),
          label: `AUTH_USER_MODEL: ${authUserMatch[1]}`,
          evidence: `AUTH_USER_MODEL = "${authUserMatch[1]}"`,
          confidence: 'direct',
          metadata: { model: authUserMatch[1] },
        })
      );
    }

    const authBackendsMatch = /^\s*AUTHENTICATION_BACKENDS\s*=\s*\[/m.exec(content);
    if (authBackendsMatch) {
      const block = extractBracketBlock(
        content,
        authBackendsMatch.index + authBackendsMatch[0].length - 1,
        '[',
        ']'
      );
      const backends = extractListStrings(block);
      signals.push(
        makeSignal({
          adapter: 'django',
          role: 'authentication',
          relativePath: relPath,
          line: lineNumberAt(content, authBackendsMatch.index),
          label: `AUTHENTICATION_BACKENDS (${backends.length})`,
          evidence: `AUTHENTICATION_BACKENDS configuration`,
          confidence: 'direct',
          metadata: { backends: backends.slice(0, 12) },
        })
      );
    }

    // 6. Django ORM Models (classes inheriting from Model / AbstractUser / AbstractBaseUser)
    if (Array.isArray(parsed?.classes)) {
      const modelClasses = parsed.classes.filter((cls) =>
        (cls.bases || []).some((b) =>
          ['Model', 'AbstractUser', 'AbstractBaseUser', 'TimestampedModel'].includes(b)
        )
      );
      for (const cls of modelClasses.slice(0, 12)) {
        signals.push(
          makeSignal({
            adapter: 'django',
            role: 'database_model',
            relativePath: relPath,
            line: cls.startLine,
            label: `Model ${cls.name}`,
            evidence: `class ${cls.name}(${(cls.bases || []).join(', ')})`,
            confidence: 'direct',
            metadata: { className: cls.name, bases: cls.bases || [] },
          })
        );
      }
    }

    // 7. Django AppConfig registrations
    if (Array.isArray(parsed?.djangoApps)) {
      for (const app of parsed.djangoApps) {
        signals.push(
          makeSignal({
            adapter: 'django',
            role: 'app_registration',
            relativePath: relPath,
            line: app.line,
            label: `AppConfig: ${app.appName}`,
            evidence: `class ${app.className}(AppConfig) name="${app.appName}"`,
            confidence: 'direct',
            metadata: { className: app.className, appName: app.appName },
          })
        );
      }
    }

    // 8. Django Ninja routes & DRF Router registrations (statically detectable literals)
    const ninjaRe = /^\s*@(?:api|router)\.(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/gm;
    let ninjaMatch;
    while ((ninjaMatch = ninjaRe.exec(content)) !== null) {
      signals.push(
        makeSignal({
          adapter: 'django',
          role: 'api_routing',
          relativePath: relPath,
          line: lineNumberAt(content, ninjaMatch.index),
          label: `Ninja ${ninjaMatch[1].toUpperCase()} ${ninjaMatch[2]}`,
          evidence: `@router.${ninjaMatch[1]}("${ninjaMatch[2]}")`,
          confidence: 'direct',
          metadata: {
            method: ninjaMatch[1].toUpperCase(),
            path: ninjaMatch[2],
            framework: 'django-ninja',
          },
        })
      );
    }

    const drfRouterRe = /\brouter\.register\s*\(\s*r?['"]([^'"]+)['"]\s*,\s*([A-Za-z_][A-Za-z0-9_.]*)/g;
    let drfMatch;
    while ((drfMatch = drfRouterRe.exec(content)) !== null) {
      signals.push(
        makeSignal({
          adapter: 'django',
          role: 'api_routing',
          relativePath: relPath,
          line: lineNumberAt(content, drfMatch.index),
          label: `DRF route /${drfMatch[1]} -> ${drfMatch[2]}`,
          evidence: `router.register("${drfMatch[1]}", ${drfMatch[2]})`,
          confidence: 'direct',
          metadata: {
            path: `/${drfMatch[1]}`,
            handlerName: drfMatch[2],
            framework: 'drf',
          },
        })
      );
    }

    // 9. Django NinjaAPI / NinjaRouter mount instantiation
    const ninjaApiRe = /\b(?:NinjaAPI|NinjaExtraAPI)\s*\(/g;
    const ninjaApiMatch = ninjaApiRe.exec(content);
    if (ninjaApiMatch) {
      signals.push(
        makeSignal({
          adapter: 'django',
          role: 'api_routing',
          relativePath: relPath,
          line: lineNumberAt(content, ninjaApiMatch.index),
          label: 'Django Ninja API instance',
          evidence: 'NinjaAPI() instantiation',
          confidence: 'direct',
          metadata: { framework: 'django-ninja' },
        })
      );
    }

    return signals;
  },
};

/**
 * GraphQL Adapter (polyglot):
 * - Backend Python (Strawberry): schema assembly, GraphQL view mounts, query/mutation fields
 * - Frontend JS/TS (Apollo / gql): client setup, gql/graphql operation definitions & root fields
 */
export const graphqlAdapter = {
  id: 'graphql',
  supports(fileInfo) {
    return PYTHON_EXTENSIONS.has(fileInfo.extension) || JS_TS_EXTENSIONS.has(fileInfo.extension);
  },
  extract(fileInfo, content) {
    const signals = [];
    const relPath = fileInfo.relativePath;

    if (PYTHON_EXTENSIONS.has(fileInfo.extension)) {
      // Schema assembly: strawberry.Schema(query=..., mutation=...)
      const schemaRe = /\b(?:strawberry\.)?Schema\s*\(([^)]*)\)/g;
      let sm;
      while ((sm = schemaRe.exec(content)) !== null) {
        const args = sm[1] || '';
        const queryMatch = /\bquery\s*=\s*([A-Za-z_][A-Za-z0-9_.]*)/.exec(args);
        const mutationMatch = /\bmutation\s*=\s*([A-Za-z_][A-Za-z0-9_.]*)/.exec(args);
        if (!queryMatch && !mutationMatch) continue;
        signals.push(
          makeSignal({
            adapter: 'graphql',
            role: 'graphql_schema',
            relativePath: relPath,
            line: lineNumberAt(content, sm.index),
            label: `GraphQL Schema (query=${queryMatch?.[1] || 'none'}, mutation=${mutationMatch?.[1] || 'none'})`,
            evidence: `Schema(${args.replace(/\s+/g, ' ').trim().slice(0, 120)})`,
            confidence: 'direct',
            metadata: {
              queryType: queryMatch ? queryMatch[1] : null,
              mutationType: mutationMatch ? mutationMatch[1] : null,
              framework: 'strawberry',
            },
          })
        );
      }

      // GraphQL endpoint mounting: GraphQLView.as_view(...)
      const viewRe = /\b(?:Async)?GraphQLView\.as_view\s*\(([^)]*)\)/g;
      let vm;
      while ((vm = viewRe.exec(content)) !== null) {
        signals.push(
          makeSignal({
            adapter: 'graphql',
            role: 'graphql_schema',
            relativePath: relPath,
            line: lineNumberAt(content, vm.index),
            label: 'GraphQL View Endpoint',
            evidence: vm[0].slice(0, 120),
            confidence: 'direct',
            metadata: { kind: 'endpoint_view', framework: 'strawberry' },
          })
        );
      }

      // Strawberry fields / mutations with resolver names
      const lines = content.split(/\r?\n/);
      let pendingKind = null;
      let hasIsAuth = false;
      for (let i = 0; i < lines.length; i += 1) {
        const trimmed = lines[i].trim();
        if (trimmed.startsWith('@strawberry.mutation')) {
          pendingKind = 'mutation';
          hasIsAuth = /IsAuthenticated|permission_classes/.test(trimmed);
          continue;
        }
        if (trimmed.startsWith('@strawberry.field')) {
          pendingKind = 'query';
          hasIsAuth = /IsAuthenticated|permission_classes/.test(trimmed);
          continue;
        }
        if (pendingKind) {
          const defMatch = /^(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(trimmed);
          if (defMatch) {
            const resolverName = defMatch[1];
            signals.push(
              makeSignal({
                adapter: 'graphql',
                role: 'graphql_resolver',
                relativePath: relPath,
                line: i + 1,
                label: `GraphQL ${pendingKind}: ${resolverName}`,
                evidence: `@strawberry.${pendingKind === 'mutation' ? 'mutation' : 'field'} def ${resolverName}()`,
                confidence: 'direct',
                metadata: {
                  operationType: pendingKind,
                  fieldName: resolverName,
                  normalizedName: normalizeGraphQLName(resolverName),
                  requiresAuth: hasIsAuth,
                  framework: 'strawberry',
                },
              })
            );
            pendingKind = null;
            hasIsAuth = false;
          } else if (trimmed && !trimmed.startsWith('@') && !trimmed.startsWith('#')) {
            // Simple attribute-style field e.g. foo: Bar = strawberry.field(resolver=...)
            pendingKind = null;
            hasIsAuth = false;
          }
        }
      }
      return signals;
    }

    // JS/TS side: Apollo / GraphQL client setup
    const clientRe = /\bnew\s+(ApolloClient|GraphQLClient)\s*\(/g;
    let cm;
    while ((cm = clientRe.exec(content)) !== null) {
      const endpointWindow = content.slice(cm.index, cm.index + 500);
      const uriMatch = /\buri\s*:\s*['"`]([^'"`]+)['"`]/.exec(endpointWindow);
      signals.push(
        makeSignal({
          adapter: 'graphql',
          role: 'client_transport',
          relativePath: relPath,
          line: lineNumberAt(content, cm.index),
          label: `${cm[1]} configuration`,
          evidence: uriMatch ? `${cm[1]} uri="${uriMatch[1]}"` : `new ${cm[1]}(...)`,
          confidence: 'direct',
          metadata: {
            clientType: cm[1],
            endpointUri: uriMatch ? uriMatch[1] : null,
            endpointDynamic: !uriMatch,
          },
        })
      );
    }

    // Tagged GraphQL documents: gql`query GetFoo(...) { rootField ... }`
    // Use indexOf-based scanning instead of nested [\s\S]* regexes to guarantee linear time.
    const docTagRe = /\b(?:gql|graphql)\s*`/g;
    let tagMatch;
    while ((tagMatch = docTagRe.exec(content)) !== null) {
      const start = tagMatch.index + tagMatch[0].length;
      const end = content.indexOf('`', start);
      if (end === -1 || end - start > 4000 || end - start < 10) continue;
      const doc = content.slice(start, end);
      const headerMatch = /\b(query|mutation|subscription)\s+([A-Za-z_][A-Za-z0-9_]*)?/.exec(doc);
      if (!headerMatch) continue;
      const braceIdx = doc.indexOf('{', headerMatch.index);
      if (braceIdx === -1) continue;
      const body = doc.slice(braceIdx + 1);
      const opType = headerMatch[1].toLowerCase();
      const opName = headerMatch[2] || '<anonymous>';
      const rootFieldMatch = /^\s*(?:[A-Za-z_][A-Za-z0-9_]*\s*:\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*[({]/.exec(body);
      const rootField = rootFieldMatch ? rootFieldMatch[1] : null;
      signals.push(
        makeSignal({
          adapter: 'graphql',
          role: 'graphql_operation',
          relativePath: relPath,
          line: lineNumberAt(content, tagMatch.index),
          label: `${opType} ${opName}${rootField ? ` -> ${rootField}` : ''}`,
          evidence: `GraphQL ${opType} ${opName}${rootField ? ` selecting "${rootField}"` : ''}`,
          confidence: 'direct',
          metadata: {
            operationType: opType,
            operationName: opName,
            rootField,
            normalizedRootField: rootField ? normalizeGraphQLName(rootField) : null,
          },
        })
      );
      docTagRe.lastIndex = end + 1;
    }

    return signals;
  },
};

/**
 * Generic HTTP / Auth client adapter for JS/TS frontends and backends.
 */
export const clientAndAuthAdapter = {
  id: 'client_auth',
  supports(fileInfo) {
    return JS_TS_EXTENSIONS.has(fileInfo.extension);
  },
  extract(fileInfo, content) {
    const signals = [];
    const relPath = fileInfo.relativePath;

    const nextAuthMatch = /\bNextAuth\s*\(/.exec(content);
    if (nextAuthMatch) {
      signals.push(
        makeSignal({
          adapter: 'client_auth',
          role: 'authentication',
          relativePath: relPath,
          line: lineNumberAt(content, nextAuthMatch.index),
          label: 'NextAuth configuration',
          evidence: 'NextAuth(...) handler/config',
          confidence: 'direct',
          metadata: { framework: 'next-auth' },
        })
      );
    }

    const csrfMatch = /\b(?:getCsrfToken|fetchCsrfToken|X-CSRFToken)\b/.exec(content);
    if (csrfMatch && /(?:fetch|headers|cookie)/i.test(content)) {
      signals.push(
        makeSignal({
          adapter: 'client_auth',
          role: 'client_transport',
          relativePath: relPath,
          line: lineNumberAt(content, csrfMatch.index),
          label: 'CSRF token transport helper',
          evidence: `References ${csrfMatch[0]} with HTTP transport logic`,
          confidence: 'direct',
          metadata: { kind: 'csrf_helper' },
        })
      );
    }

    const axiosCreateMatch = /\baxios\.create\s*\(/.exec(content);
    if (axiosCreateMatch) {
      signals.push(
        makeSignal({
          adapter: 'client_auth',
          role: 'client_transport',
          relativePath: relPath,
          line: lineNumberAt(content, axiosCreateMatch.index),
          label: 'Axios HTTP client instance',
          evidence: 'axios.create(...) client configuration',
          confidence: 'direct',
          metadata: { clientType: 'axios' },
        })
      );
    }

    return signals;
  },
};

/**
 * FastAPI Adapter: extracts FastAPI/APIRouter instances, literal route decorators,
 * and Pydantic BaseModel schemas without assuming repository directory layouts.
 */
export const fastApiAdapter = {
  id: 'fastapi',
  supports(fileInfo) {
    return PYTHON_EXTENSIONS.has(fileInfo.extension);
  },
  extract(fileInfo, content, parsed) {
    const signals = [];
    const relPath = fileInfo.relativePath;

    const appMatch = /\b(?:FastAPI|APIRouter)\s*\(/.exec(content);
    if (appMatch) {
      signals.push(
        makeSignal({
          adapter: 'fastapi',
          role: 'api_routing',
          relativePath: relPath,
          line: lineNumberAt(content, appMatch.index),
          label: appMatch[0].startsWith('FastAPI') ? 'FastAPI app instance' : 'FastAPI APIRouter instance',
          evidence: `${appMatch[0]}...)`,
          confidence: 'direct',
          metadata: { framework: 'fastapi' },
        })
      );
    }

    const routeRe = /^\s*@[A-Za-z_][A-Za-z0-9_]*\.(get|post|put|patch|delete)\s*\(\s*['"]([^'"]+)['"]/gm;
    let rm;
    while ((rm = routeRe.exec(content)) !== null) {
      if (!/FastAPI|APIRouter|fastapi/i.test(content)) continue;
      signals.push(
        makeSignal({
          adapter: 'fastapi',
          role: 'api_routing',
          relativePath: relPath,
          line: lineNumberAt(content, rm.index),
          label: `FastAPI ${rm[1].toUpperCase()} ${rm[2]}`,
          evidence: `@app.${rm[1]}("${rm[2]}")`,
          confidence: 'direct',
          metadata: {
            method: rm[1].toUpperCase(),
            path: rm[2],
            framework: 'fastapi',
          },
        })
      );
    }

    if (Array.isArray(parsed?.classes)) {
      for (const cls of parsed.classes) {
        if ((cls.bases || []).includes('BaseModel')) {
          signals.push(
            makeSignal({
              adapter: 'fastapi',
              role: 'database_model',
              relativePath: relPath,
              line: cls.startLine,
              label: `Pydantic model ${cls.name}`,
              evidence: `class ${cls.name}(BaseModel)`,
              confidence: 'direct',
              metadata: { className: cls.name, framework: 'pydantic' },
            })
          );
        }
      }
    }

    return signals;
  },
};

export const DEFAULT_ARCHITECTURE_ADAPTERS = [
  djangoAdapter,
  fastApiAdapter,
  graphqlAdapter,
  clientAndAuthAdapter,
];

/**
 * Extracts normalized architecture signals from a single file using all matching adapters.
 */
export function extractFileArchitectureSignals(
  fileInfo,
  content,
  parsed,
  adapters = DEFAULT_ARCHITECTURE_ADAPTERS
) {
  const out = [];
  for (const adapter of adapters) {
    if (!adapter.supports(fileInfo)) continue;
    try {
      const result = adapter.extract(fileInfo, content, parsed);
      if (Array.isArray(result)) {
        out.push(...result);
      }
    } catch {
      // Never let a single adapter error fail analysis of a file
    }
  }
  return out;
}

/**
 * Links frontend GraphQL operations to backend GraphQL resolvers ONLY when concrete
 * static evidence matches (same operation type + normalized root field name).
 * Reports missing links explicitly instead of inventing edges.
 */
export function buildCrossLanguageLinks(signals = []) {
  const frontendOps = signals.filter((s) => s.role === 'graphql_operation' && s.metadata?.normalizedRootField);
  const backendResolvers = signals.filter((s) => s.role === 'graphql_resolver' && s.metadata?.normalizedName);
  const clientTransports = signals.filter((s) => s.role === 'client_transport' && s.adapter === 'graphql');
  const schemas = signals.filter((s) => s.role === 'graphql_schema');

  const resolverByKey = new Map();
  for (const r of backendResolvers) {
    const key = `${r.metadata.operationType}:${r.metadata.normalizedName}`;
    if (!resolverByKey.has(key)) resolverByKey.set(key, []);
    resolverByKey.get(key).push(r);
  }

  const links = [];
  const unresolvedOperations = [];

  for (const op of frontendOps) {
    const key = `${op.metadata.operationType}:${op.metadata.normalizedRootField}`;
    const matches = resolverByKey.get(key) || [];
    if (matches.length === 1) {
      const target = matches[0];
      const missingLinks = [];
      if (clientTransports.length === 0) {
        missingLinks.push('No static GraphQL client constructor discovered.');
      } else if (clientTransports.every((c) => c.metadata?.endpointDynamic)) {
        missingLinks.push('GraphQL endpoint URL is configured dynamically (e.g., environment variable).');
      }
      if (schemas.length === 0) {
        missingLinks.push('GraphQL schema assembly file not statically matched.');
      }

      links.push({
        type: 'CROSS_LANGUAGE_CALLS',
        provenance: 'graphql_root_field_match',
        resolutionStatus: 'inferred',
        operationType: op.metadata.operationType,
        operationName: op.metadata.operationName,
        rootField: op.metadata.rootField,
        sourcePath: op.relativePath,
        sourceLine: op.line,
        targetPath: target.relativePath,
        targetLine: target.line,
        targetField: target.metadata.fieldName,
        requiresAuth: Boolean(target.metadata.requiresAuth),
        missingLinks,
      });
    } else if (matches.length > 1) {
      unresolvedOperations.push({
        operationName: op.metadata.operationName,
        rootField: op.metadata.rootField,
        sourcePath: op.relativePath,
        sourceLine: op.line,
        reason: `Ambiguous: matched ${matches.length} backend resolvers.`,
      });
    } else {
      unresolvedOperations.push({
        operationName: op.metadata.operationName,
        rootField: op.metadata.rootField,
        sourcePath: op.relativePath,
        sourceLine: op.line,
        reason: 'No matching backend GraphQL resolver found statically.',
      });
    }
  }

  return {
    links,
    unresolvedOperations: unresolvedOperations.slice(0, 50),
    capabilities: {
      frontendGraphQLOps: frontendOps.length,
      backendGraphQLResolvers: backendResolvers.length,
      graphQLSchemas: schemas.length,
      graphQLClients: clientTransports.length,
      linkedCount: links.length,
    },
  };
}
