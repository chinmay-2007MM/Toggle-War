import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { discoverRepositoryFiles } from '../src/services/fileDiscoveryService.js';
import { analyzeRepositorySession } from '../src/services/repositoryGraphService.js';
import { retrieveRepositoryContext } from '../src/services/repositoryContextService.js';
import { askRepositoryAssistant } from '../src/services/repositoryChatService.js';
import { generateGeminiText } from '../src/services/geminiService.js';
import { extractFileArchitectureSignals } from '../src/services/architectureAdapters.js';

async function createTempRepo(files) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'repomind-1b8-'));
  for (const [relPath, content] of Object.entries(files)) {
    const full = path.join(dir, relPath);
    await fs.mkdir(path.dirname(full), { recursive: true });
    await fs.writeFile(full, content, 'utf8');
  }
  return dir;
}

function calcPrecisionRecall(actualSet, expectedSet) {
  let tp = 0;
  for (const item of actualSet) {
    if (expectedSet.has(item)) tp += 1;
  }
  const precision = actualSet.size > 0 ? tp / actualSet.size : 1;
  const recall = expectedSet.size > 0 ? tp / expectedSet.size : 1;
  return { tp, actual: actualSet.size, expected: expectedSet.size, precision, recall };
}

// Separate ground-truth manifest for 6 structurally distinct repositories
const BENCHMARK_FIXTURES = [
  {
    name: 'react-express',
    files: {
      'README.md': '# TaskFlow\n\nSimple task tracker using React and Express.\n',
      'client/package.json': JSON.stringify({ name: 'task-ui', dependencies: { react: '^19.0.0', axios: '^1.7.0' } }),
      'client/src/http.ts': 'import axios from "axios";\nexport const http = axios.create({ baseURL: "/api" });\n',
      'client/src/Tasks.tsx': 'import { http } from "./http";\nexport function Tasks() { return <button onClick={() => http.get("/tasks")}>Load</button>; }\n',
      'server/package.json': JSON.stringify({ name: 'task-api', dependencies: { express: '^5.0.0' } }),
      'server/src/app.js': 'import express from "express";\nimport { listTasks } from "./taskHandler.js";\nconst app = express();\napp.get("/api/tasks", listTasks);\n',
      'server/src/taskHandler.js': 'export function listTasks(req, res) { res.json([]); }\n',
    },
    groundTruth: {
      supportedFiles: ['README.md', 'client/package.json', 'client/src/http.ts', 'client/src/Tasks.tsx', 'server/package.json', 'server/src/app.js', 'server/src/taskHandler.js'],
      primaryLanguage: 'typescript',
      frameworks: ['React', 'Express'],
      symbols: ['Tasks', 'listTasks'],
      routes: ['GET /api/tasks'],
      retrievalQuery: { question: 'How does the frontend communicate with the backend?', expectedTopFile: 'client/src/http.ts' },
    },
  },
  {
    name: 'nextjs-typescript',
    files: {
      'README.md': '# DocsPortal\n\nDocumentation site built with Next.js and TypeScript.\n',
      'package.json': JSON.stringify({ name: 'docs-portal', dependencies: { next: '15.0.0', react: '19.0.0' }, devDependencies: { typescript: '^5.5.0' } }),
      'tsconfig.json': JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@/*': ['src/*'] } } }),
      'src/lib/formatter.ts': 'export function formatSlug(input: string) { return input.toLowerCase(); }\n',
      'src/app/page.tsx': 'import { formatSlug } from "@/lib/formatter";\nexport function HomePage() { return <h1>{formatSlug("Home")}</h1>; }\n',
      'src/app/api/health/route.ts': 'export function GET() { return new Response("ok"); }\n',
    },
    groundTruth: {
      supportedFiles: ['README.md', 'package.json', 'tsconfig.json', 'src/lib/formatter.ts', 'src/app/page.tsx', 'src/app/api/health/route.ts'],
      primaryLanguage: 'typescript',
      frameworks: ['Next.js', 'React'],
      symbols: ['formatSlug', 'HomePage', 'GET'],
      imports: ['src/app/page.tsx->src/lib/formatter.ts'],
      retrievalQuery: { question: 'Explain what this project is about', expectedTopFile: 'README.md' },
    },
  },
  {
    name: 'python-fastapi',
    files: {
      'README.md': '# MetricsAPI\n\nFastAPI microservice for telemetry ingestion.\n',
      'pyproject.toml': '[project]\nname = "metrics-api"\ndependencies = ["fastapi>=0.115", "pydantic>=2.0"]\n',
      'api/main.py': 'from fastapi import FastAPI\nfrom services.store import save_metric\napp = FastAPI()\n@app.post("/v1/metrics")\ndef ingest_metric(payload):\n    return save_metric(payload)\n',
      'services/store.py': 'from pydantic import BaseModel\nclass MetricPoint(BaseModel):\n    name: str\ndef save_metric(point):\n    return point\n',
      'tests/test_metrics.py': 'def test_ingest():\n    # fastapi routes\n    pass\n',
    },
    groundTruth: {
      supportedFiles: ['README.md', 'pyproject.toml', 'api/main.py', 'services/store.py', 'tests/test_metrics.py'],
      primaryLanguage: 'python',
      frameworks: ['FastAPI'],
      symbols: ['ingest_metric', 'MetricPoint', 'save_metric'],
      imports: ['api/main.py->services/store.py'],
      retrievalQuery: { question: 'How are API routes configured and connected to handlers?', expectedTopFile: 'api/main.py' },
    },
  },
  {
    name: 'django-react',
    files: {
      'README.md': '# ClinicHub\n\nPatient scheduling with Django backend and React UI.\n',
      'core_api/pyproject.toml': '[project]\nname = "clinic-api"\ndependencies = ["django>=5.0", "strawberry-graphql"]\n',
      'core_api/manage.py': 'def main():\n    pass\n',
      'core_api/config.py': 'INSTALLED_APPS = ["appointments"]\nROOT_URLCONF = "core_api.routes"\nDATABASES = {"default": {"ENGINE": "django.db.backends.postgresql"}}\n',
      'core_api/appointments.py': 'from django.db import models\nclass Appointment(models.Model):\n    title = "checkup"\n',
      'core_api/schema.py': 'import strawberry\n@strawberry.type\nclass Query:\n    @strawberry.field\n    def next_visit(self):\n        return None\nschema = strawberry.Schema(query=Query)\n',
      'ui/package.json': JSON.stringify({ name: 'clinic-ui', dependencies: { react: '^19.0.0' } }),
      'ui/src/visits.ts': 'export const client = new ApolloClient({ uri: "https://clinic.local/graphql" });\nexport const GET_VISIT = gql`query GetVisit { nextVisit { id } }`;\n',
    },
    groundTruth: {
      supportedFiles: ['README.md', 'core_api/pyproject.toml', 'core_api/manage.py', 'core_api/config.py', 'core_api/appointments.py', 'core_api/schema.py', 'ui/package.json', 'ui/src/visits.ts'],
      primaryLanguage: 'python',
      frameworks: ['Django', 'React'],
      symbols: ['Appointment', 'next_visit'],
      crossLanguageLinks: 1,
      retrievalQuery: { question: 'Where are Django applications registered?', expectedTopFile: 'core_api/config.py' },
    },
  },
  {
    name: 'java-spring-boot-unsupported',
    files: {
      'README.md': '# LedgerService\n\nJava Spring Boot ledger microservice.\n',
      'src/main/java/com/example/LedgerApplication.java': 'package com.example;\npublic class LedgerApplication {}\n',
      'src/main/java/com/example/LedgerController.java': 'package com.example;\npublic class LedgerController {}\n',
    },
    groundTruth: {
      supportedFiles: ['README.md'],
      unsupportedExt: '.java',
      unsupportedCount: 2,
      analyzedCodeFiles: 0,
    },
  },
  {
    name: 'monorepo-workspace',
    files: {
      'README.md': '# CommerceSuite\n\nMulti-package workspace monorepo.\n',
      'package.json': JSON.stringify({ name: 'commerce-suite', private: true, workspaces: ['apps/*', 'packages/*'] }),
      'packages/shared/package.json': JSON.stringify({ name: '@suite/shared', main: 'index.ts' }),
      'packages/shared/index.ts': 'export function calcTax(amount: number) { return amount * 0.1; }\n',
      'apps/web/package.json': JSON.stringify({ name: '@suite/web', dependencies: { react: '^19.0.0' } }),
      'apps/web/src/Cart.tsx': 'export function Cart() { return <div>Cart</div>; }\n',
      'apps/api/package.json': JSON.stringify({ name: '@suite/api', dependencies: { express: '^5.0.0' } }),
      'apps/api/src/server.ts': 'import express from "express";\nconst app = express();\napp.post("/orders", (req, res) => res.send("ok"));\n',
    },
    groundTruth: {
      supportedFiles: ['README.md', 'package.json', 'packages/shared/package.json', 'packages/shared/index.ts', 'apps/web/package.json', 'apps/web/src/Cart.tsx', 'apps/api/package.json', 'apps/api/src/server.ts'],
      isMonorepo: true,
      frameworks: ['React', 'Express'],
      symbols: ['calcTax', 'Cart'],
      routes: ['POST /orders'],
      retrievalQuery: { question: 'Which technologies and frameworks does it use?', expectedTopFile: 'README.md' },
    },
  },
];

test('Stage 1B.8: 6-fixture independent benchmark measures discovery, symbols, relationships, retrieval, and graceful degradation', async () => {
  const report = [];

  for (const fixture of BENCHMARK_FIXTURES) {
    const dir = await createTempRepo(fixture.files);
    try {
      const discovery = await discoverRepositoryFiles(dir);
      assert.equal(
        discovery.totalFiles,
        discovery.supportedFiles + discovery.excludedFiles,
        `${fixture.name}: file accounting invariant failed`
      );

      const actualSupported = new Set(discovery.files.map((f) => f.relativePath));
      const expectedSupported = new Set(fixture.groundTruth.supportedFiles);
      const discMetrics = calcPrecisionRecall(actualSupported, expectedSupported);
      assert.equal(discMetrics.precision, 1, `${fixture.name}: discovery precision`);
      assert.equal(discMetrics.recall, 1, `${fixture.name}: discovery recall`);

      const session = { id: `bench-${fixture.name}`, name: fixture.name, source: 'github', tempDir: dir, discovery };
      const result = await analyzeRepositorySession(session);
      Object.assign(session, {
        graph: result.graph,
        analysis: result.summary,
        profile: result.profile,
        parsedFiles: result.parsedFiles,
        architectureSignals: result.architectureSignals,
        crossLanguageLinks: result.crossLanguageLinks,
      });

      const entry = {
        fixture: fixture.name,
        discoveryPR: `${discMetrics.precision.toFixed(2)}/${discMetrics.recall.toFixed(2)}`,
        primaryLanguage: result.profile?.primaryLanguage,
      };

      if (fixture.groundTruth.unsupportedExt) {
        assert.equal(result.summary.analyzedFiles, 0);
        const javaExt = discovery.unsupportedExtensions.find((e) => e.extension === fixture.groundTruth.unsupportedExt);
        assert.equal(javaExt?.count, fixture.groundTruth.unsupportedCount);

        // Honest abstention when asking about an unsupported language symbol
        const abstention = await askRepositoryAssistant(session, 'Where is LedgerController defined?', {
          geminiDeps: {
            generateContent: async () => ({
              text: JSON.stringify({
                answer: 'Java source files are not parsed by static analysis.',
                evidence: [],
                filesReferenced: [],
                confidence: 'low',
                limitations: ['Java (.java) is reported as unsupported.'],
                followUpSuggestions: [],
              }),
            }),
          },
        });
        assert.equal(abstention.confidence, 'low');
        entry.gracefulDegradation = true;
        report.push(entry);
        continue;
      }

      if (fixture.groundTruth.primaryLanguage) {
        assert.equal(result.profile?.primaryLanguage, fixture.groundTruth.primaryLanguage);
      }
      if (fixture.groundTruth.isMonorepo) {
        assert.equal(result.profile?.workspace?.isMonorepo, true);
      }
      if (fixture.groundTruth.frameworks) {
        const fwNames = new Set((result.profile?.frameworks || []).map((f) => f.name));
        for (const fw of fixture.groundTruth.frameworks) {
          assert.ok(fwNames.has(fw), `${fixture.name}: missing framework ${fw}`);
        }
      }
      if (fixture.groundTruth.symbols) {
        const actualSyms = new Set();
        for (const n of result.graph.nodes) {
          if (['function', 'class', 'component'].includes(n.type)) {
            actualSyms.add(n.label);
          }
          if (n.type === 'class' && Array.isArray(n.metadata?.methods)) {
            for (const m of n.metadata.methods) actualSyms.add(m);
          }
        }
        const symMetrics = calcPrecisionRecall(actualSyms, new Set(fixture.groundTruth.symbols));
        assert.equal(symMetrics.recall, 1, `${fixture.name}: symbol recall`);
        entry.symbolRecall = symMetrics.recall;
      }
      if (fixture.groundTruth.routes) {
        const actualRoutes = new Set(result.graph.nodes.filter((n) => n.type === 'api_route').map((n) => n.label));
        const routeMetrics = calcPrecisionRecall(actualRoutes, new Set(fixture.groundTruth.routes));
        assert.equal(routeMetrics.recall, 1, `${fixture.name}: route recall`);
        entry.routeRecall = routeMetrics.recall;
      }
      if (fixture.groundTruth.imports) {
        const actualImports = new Set(
          result.graph.edges
            .filter((e) => e.type === 'IMPORTS')
            .map((e) => `${e.source.replace(/^file:/, '')}->${e.target.replace(/^file:/, '')}`)
        );
        const impMetrics = calcPrecisionRecall(actualImports, new Set(fixture.groundTruth.imports));
        assert.equal(impMetrics.recall, 1, `${fixture.name}: import recall`);
      }
      if (fixture.groundTruth.crossLanguageLinks !== undefined) {
        assert.equal(result.summary.crossLanguageEdgesCount, fixture.groundTruth.crossLanguageLinks);
        entry.crossLangLinks = result.summary.crossLanguageEdgesCount;
      }
      if (fixture.groundTruth.retrievalQuery) {
        const ctx = await retrieveRepositoryContext(session, fixture.groundTruth.retrievalQuery.question);
        const topFile = ctx.sourceExcerpts[0]?.filePath;
        assert.equal(topFile, fixture.groundTruth.retrievalQuery.expectedTopFile, `${fixture.name}: top excerpt`);
        entry.topExcerptMatch = true;
      }

      report.push(entry);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  }

  assert.equal(report.length, 6);
});

test('Stage 1B.8: Gemini retries bounded transient failures and never retries auth or 404 errors', async () => {
  const delays = [];
  let transientAttempts = 0;
  const ok = await generateGeminiText(
    { systemInstruction: 'sys', userPrompt: 'hi' },
    {
      apiKey: 'fake-key-for-test',
      model: 'gemini-3.5-flash-lite',
      maxRetries: 2,
      baseBackoffMs: 10,
      sleepFn: async (ms) => delays.push(ms),
      generateContent: async () => {
        transientAttempts += 1;
        if (transientAttempts === 1) {
          const e = new Error('503 Service unavailable');
          e.status = 503;
          throw e;
        }
        return { text: '{"ok":true}' };
      },
    }
  );
  assert.equal(transientAttempts, 2);
  assert.equal(ok.attempts, 2);
  assert.equal(delays.length, 1);

  let authAttempts = 0;
  await assert.rejects(
    () =>
      generateGeminiText(
        { systemInstruction: 'sys', userPrompt: 'hi' },
        {
          apiKey: 'fake-key-for-test',
          model: 'gemini-3.5-flash-lite',
          maxRetries: 2,
          sleepFn: async () => {},
          generateContent: async () => {
            authAttempts += 1;
            const e = new Error('API key not valid');
            e.status = 401;
            throw e;
          },
        }
      ),
    (err) => err.code === 'GEMINI_AUTH_ERROR'
  );
  assert.equal(authAttempts, 1);

  let notFoundAttempts = 0;
  await assert.rejects(
    () =>
      generateGeminiText(
        { systemInstruction: 'sys', userPrompt: 'hi' },
        {
          apiKey: 'fake-key-for-test',
          model: 'nonexistent-model',
          maxRetries: 2,
          sleepFn: async () => {},
          generateContent: async () => {
            notFoundAttempts += 1;
            const e = new Error('Model not_found');
            e.status = 404;
            throw e;
          },
        }
      ),
    (err) => err.code === 'GEMINI_UNAVAILABLE'
  );
  assert.equal(notFoundAttempts, 1);
});

test('Stage 1B.8: GraphQL template scanner completes linearly on large hostile input without backtracking', () => {
  const chunk = 'export const x = gql`query Foo { ' + 'a '.repeat(200) + '\n';
  const largeSource = chunk.repeat(120);
  const start = Date.now();
  extractFileArchitectureSignals({ relativePath: 'huge.ts', extension: '.ts' }, largeSource, {});
  const elapsedMs = Date.now() - start;
  assert.ok(elapsedMs < 500, `Adapter took too long (${elapsedMs}ms)`);
});
