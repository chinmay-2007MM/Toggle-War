/**
 * Deterministic, framework-agnostic Question Intent Classifier (Stage 1B.7).
 * Maps developer questions to normalized architectural categories and signal roles
 * without hardcoding repository filenames or making extra AI calls.
 */

export const QUERY_MODES = {
  GENERAL_KNOWLEDGE: 'general_knowledge',
  REPOSITORY_SPECIFIC: 'repository_specific',
  MIXED: 'mixed',
  FOLLOW_UP: 'follow_up',
};

export const EXPLANATION_LEVELS = {
  BEGINNER: 'beginner',
  INTERMEDIATE: 'intermediate',
  ADVANCED: 'advanced',
  CODE: 'code',
  ARCHITECTURE: 'architecture',
};

export const QUESTION_CATEGORIES = {
  REPOSITORY_OVERVIEW: 'repository_overview',
  BACKEND_ARCHITECTURE: 'backend_architecture',
  FRONTEND_ARCHITECTURE: 'frontend_architecture',
  APP_REGISTRATION: 'app_registration',
  API_ROUTING: 'api_routing',
  GRAPHQL: 'graphql',
  AUTHENTICATION: 'authentication',
  DATABASE_MODELS: 'database_models',
  FRONTEND_BACKEND_FLOW: 'frontend_backend_flow',
  SYMBOL_OR_BUG: 'symbol_or_bug',
};

const CATEGORY_RULES = [
  {
    category: QUESTION_CATEGORIES.APP_REGISTRATION,
    patterns: [
      /\binstalled[_\s]?apps\b/i,
      /\bwhere\s+are\s+(?:the\s+)?(?:\w+\s+)?app(?:lication)?s?\s+registered\b/i,
      /\bapp(?:lication)?\s+registration\b/i,
      /\bregistered\s+app(?:lication)?s?\b/i,
    ],
  },
  {
    category: QUESTION_CATEGORIES.GRAPHQL,
    patterns: [
      /\bgraphql\b/i,
      /\bschema\b/i,
      /\bstrawberry\b/i,
      /\bapollo\b/i,
      /\bmutation(?:s)?\b/i,
      /\bresolver(?:s)?\b/i,
    ],
  },
  {
    category: QUESTION_CATEGORIES.FRONTEND_BACKEND_FLOW,
    patterns: [
      /\bfrontend\s+(?:communicat|talk|connect|call|fetch|request)/i,
      /\bcommunicate\s+with\s+(?:the\s+)?backend\b/i,
      /\btrace\b.*\b(?:frontend|backend|resolver|api|endpoint|handler)\b/i,
      /\brequest\s+flow\b/i,
      /\bend[\s-]?to[\s-]?end\b/i,
    ],
  },
  {
    category: QUESTION_CATEGORIES.API_ROUTING,
    patterns: [
      /\bapi\s+routes?\b/i,
      /\burl\s*(?:conf|config|configuration|patterns?|routing)\b/i,
      /\broutes?\s+(?:configured|connected|defined|registered|mapped)\b/i,
      /\bendpoints?\b/i,
      /\bhandlers?\b/i,
    ],
  },
  {
    category: QUESTION_CATEGORIES.AUTHENTICATION,
    patterns: [
      /\bauth(?:entication|orization)?\b/i,
      /\blogin\b/i,
      /\bsession(?:s)?\b/i,
      /\bpermission(?:s)?\b/i,
      /\boauth\b/i,
      /\bcsrf\b/i,
      /\bjwt\b/i,
      /\bapi[\s_-]?key(?:s)?\b/i,
    ],
  },
  {
    category: QUESTION_CATEGORIES.DATABASE_MODELS,
    patterns: [
      /\bdatabase(?:s)?\b/i,
      /\bmodels?\b/i,
      /\borm\b/i,
      /\bmigration(?:s)?\b/i,
      /\bpostgres(?:ql)?\b/i,
      /\bprisma\b/i,
      /\bmongoose\b/i,
      /\bsqlalchemy\b/i,
    ],
  },
  {
    category: QUESTION_CATEGORIES.BACKEND_ARCHITECTURE,
    patterns: [
      /\bbackend\s+(?:architecture|structure|layout|overview|design)\b/i,
      /\bserver\s+(?:architecture|structure|side)\b/i,
    ],
  },
  {
    category: QUESTION_CATEGORIES.FRONTEND_ARCHITECTURE,
    patterns: [
      /\bfrontend\s+(?:architecture|structure|layout|overview|components?)\b/i,
      /\bui\s+architecture\b/i,
      /\bclient\s+architecture\b/i,
    ],
  },
  {
    category: QUESTION_CATEGORIES.REPOSITORY_OVERVIEW,
    patterns: [
      /\bwhat\s+is\s+(?:this\s+)?(?:project|repo|repository|codebase|app)\b/i,
      /\bwhat\s+is\s+[a-z0-9_-]+\s*,?\s*what\s+problem\b/i,
      /\bwhat\s+does\s+this\s+(?:project|repo|repository|codebase|app)\s+do\b/i,
      /\bexplain\s+(?:what\s+)?this\s+(?:project|repo|repository|codebase|app)\b/i,
      /\bwhat\s+problem\s+does\s+(?:it|this)\s+solve\b/i,
      /\bwhich\s+(?:technologies|frameworks|languages|tools)\b/i,
      /\btech\s+stack\b/i,
      /\boverview\b/i,
      /\bentry\s*points?\b/i,
      /\bhow\s+is\s+the\s+application\s+organized\b/i,
      /\bproject\s+about\b/i,
    ],
  },
  {
    category: QUESTION_CATEGORIES.SYMBOL_OR_BUG,
    patterns: [
      /\bbug\b/i,
      /\berror\b/i,
      /\bexception\b/i,
      /\bfail(?:s|ing|ed)?\b/i,
      /\bcrash(?:es|ing)?\b/i,
      /\bstack\s*trace\b/i,
    ],
  },
];

/**
 * Maps normalized question categories to framework-independent architecture signal roles.
 */
export const CATEGORY_TO_SIGNAL_ROLES = {
  [QUESTION_CATEGORIES.APP_REGISTRATION]: ['app_registration'],
  [QUESTION_CATEGORIES.API_ROUTING]: ['api_routing'],
  [QUESTION_CATEGORIES.GRAPHQL]: ['graphql_schema', 'graphql_resolver', 'graphql_operation', 'client_transport'],
  [QUESTION_CATEGORIES.AUTHENTICATION]: ['authentication', 'client_transport'],
  [QUESTION_CATEGORIES.DATABASE_MODELS]: ['database_config', 'database_model'],
  [QUESTION_CATEGORIES.FRONTEND_BACKEND_FLOW]: ['client_transport', 'graphql_operation', 'graphql_schema', 'api_routing', 'graphql_resolver'],
  [QUESTION_CATEGORIES.BACKEND_ARCHITECTURE]: ['app_registration', 'api_routing', 'graphql_schema', 'database_config', 'database_model'],
  [QUESTION_CATEGORIES.FRONTEND_ARCHITECTURE]: ['client_transport', 'graphql_operation'],
  [QUESTION_CATEGORIES.REPOSITORY_OVERVIEW]: ['app_registration', 'api_routing', 'graphql_schema', 'client_transport'],
  [QUESTION_CATEGORIES.SYMBOL_OR_BUG]: [],
};

const FOLLOW_UP_PATTERNS = [
  /^\s*(?:can you\s+)?explain\s+(?:that|this|it)\s+(?:more\s+)?(?:simply|in\s+simpler?\s+terms?|easier|again|clearly)/i,
  /^\s*(?:simpler|more simply|eli5|in plain english|too complex)/i,
  /^\s*why\s+is\s+(?:that|this|it)\s+(?:necessary|needed|important|used)/i,
  /^\s*what\s+happens\s+(?:after\s+(?:this|that|[a-z]+\s+succeeds?)|next)/i,
  /^\s*(?:can you\s+)?show\s+(?:me\s+)?(?:an?\s+example|the\s+(?:relevant\s+)?(?:code|implementation|file|files))/i,
  /^\s*what\s+does\s+the\s+(?:[a-z]+\s+)?(?:module|file|class|function|service|component|previous\s+one)\s+do/i,
  /^\s*how\s+does\s+(?:this|that|it)\s+connect\s+to\s+(?:the\s+)?previous/i,
  /^\s*how\s+did\s+you\s+(?:(?:determine|know|find|conclude)\s+(?:that|this|it)|figure\s+(?:that|this|it)\s+out)\b/i,
  /^\s*(?:tell me more|go deeper|elaborate|expand on (?:that|this)|continue)/i,
  /^\s*and\s+(?:what about|how about|why|then)/i,
];

const WANTS_CODE_EVIDENCE_PATTERNS = [
  /\bshow\s+(?:me\s+)?(?:the\s+)?(?:relevant\s+)?(?:code|implementation|file|files|snippet|source)\b/i,
  /\bwhere\s+(?:is|are)\b/i,
  /\bwhich\s+(?:file|files|line|lines)\b/i,
  /\b(?:file\s+path|line\s+number|cite|citation|source\s+code|implementation\s+details?)\b/i,
];

const GENERAL_CONCEPT_PATTERNS = [
  /^\s*what\s+(?:is|are)\s+(?:a\s+|an\s+|the\s+)?[a-z0-9\s/_-]{2,60}(?:\s+in\s+[a-z0-9.#+\s_-]{2,30})?\s*\?/i,
  /^\s*explain\s+(?:a\s+|an\s+|the\s+)?(?:rest\s+api|graphql|middleware|dependency\s+injection|docker|jwt|oauth|cors|csrf|sql|nosql|orm|mvc|ci\/cd|caching|redis|async\/await|closures?|promises?|webhooks?|microservices?)/i,
  /^\s*what\s+is\s+the\s+difference\s+between\b/i,
];

const REPO_ANCHOR_PATTERNS = [
  /\b(?:here|this\s+(?:project|repo|repository|codebase|app|service|backend|frontend|function|file|class|module|component|route))\b/i,
  /\bin\s+this\s+(?:project|repo|repository|codebase|app)\b/i,
  /\bwhere\s+(?:is|are)\b/i,
  /\bshow\s+where\b/i,
  /\b[a-zA-Z0-9_-]+\.(?:js|jsx|ts|tsx|mjs|cjs|py|pyi|json|toml|ya?ml|md)\b/,
  /\b(?:GET|POST|PUT|PATCH|DELETE)\s+\//,
];

const BEGINNER_PATTERNS = [
  /\b(?:simple|simply|simpler|beginner|eli5|plain\s+english|new\s+to|like\s+i'?m\s+5|easy\s+to\s+understand|analog(?:y|ies))\b/i,
];

const ADVANCED_PATTERNS = [
  /\b(?:trade-?offs?|scalabilit|design\s+decisions?|bottlenecks?|architectural\s+debt|deep\s+dive|advanced|internals|performance\s+implications?)\b/i,
];

const CODE_EXPLANATION_PATTERNS = [
  /\b(?:what\s+does\s+(?:this|the)\s+(?:function|method|class|handler)|inputs?\s+and\s+outputs?|execution\s+flow|line\s+by\s+line|explain\s+this\s+code)\b/i,
  /\b(?:def|function|class)\s+[A-Za-z_]/,
];

/**
 * Infers explanation level from question wording and previous conversation state.
 */
export function inferExplanationLevel(question, categories = [], conversationMemory = null) {
  const text = String(question || '').trim();
  if (BEGINNER_PATTERNS.some((re) => re.test(text))) return EXPLANATION_LEVELS.BEGINNER;
  if (ADVANCED_PATTERNS.some((re) => re.test(text))) return EXPLANATION_LEVELS.ADVANCED;
  if (CODE_EXPLANATION_PATTERNS.some((re) => re.test(text))) return EXPLANATION_LEVELS.CODE;
  if (
    categories.includes(QUESTION_CATEGORIES.REPOSITORY_OVERVIEW) ||
    categories.includes(QUESTION_CATEGORIES.BACKEND_ARCHITECTURE) ||
    categories.includes(QUESTION_CATEGORIES.FRONTEND_ARCHITECTURE) ||
    categories.includes(QUESTION_CATEGORIES.FRONTEND_BACKEND_FLOW)
  ) {
    return EXPLANATION_LEVELS.ARCHITECTURE;
  }
  if (conversationMemory?.explanationLevel && FOLLOW_UP_PATTERNS.some((re) => re.test(text))) {
    return conversationMemory.explanationLevel;
  }
  return EXPLANATION_LEVELS.INTERMEDIATE;
}

/**
 * Classifies a natural-language question deterministically.
 * Optional conversationMemory enables follow-up detection without extra AI calls.
 */
export function classifyQuestion(question, conversationMemory = null) {
  const text = String(question || '').trim();
  const categories = [];

  for (const rule of CATEGORY_RULES) {
    if (rule.patterns.some((re) => re.test(text))) {
      categories.push(rule.category);
    }
  }

  if (categories.length === 0) {
    categories.push(QUESTION_CATEGORIES.SYMBOL_OR_BUG);
  }

  const hasHistory = Boolean(
    conversationMemory &&
      (conversationMemory.lastTopic ||
        (Array.isArray(conversationMemory.recentTurns) && conversationMemory.recentTurns.length > 0))
  );

  const matchesFollowUpPattern = FOLLOW_UP_PATTERNS.some((re) => re.test(text));
  const introducesNewDomainCategory =
    categories[0] !== QUESTION_CATEGORIES.SYMBOL_OR_BUG &&
    categories[0] !== conversationMemory?.lastCategory;
  const previousWasGeneral =
    conversationMemory?.lastQueryMode === QUERY_MODES.GENERAL_KNOWLEDGE;
  const isNamedModuleQuestion =
    /^\s*what\s+does\s+the\s+[a-z]+\s+(?:module|file|class|function|service|component)\s+do/i.test(text);
  const isFollowUp =
    hasHistory &&
    matchesFollowUpPattern &&
    !(isNamedModuleQuestion && (previousWasGeneral || introducesNewDomainCategory));
  const wantsCodeEvidence = WANTS_CODE_EVIDENCE_PATTERNS.some((re) => re.test(text));
  const hasRepoAnchor =
    REPO_ANCHOR_PATTERNS.some((re) => re.test(text)) ||
    categories.some((c) =>
      [
        QUESTION_CATEGORIES.REPOSITORY_OVERVIEW,
        QUESTION_CATEGORIES.APP_REGISTRATION,
        QUESTION_CATEGORIES.BACKEND_ARCHITECTURE,
        QUESTION_CATEGORIES.FRONTEND_ARCHITECTURE,
        QUESTION_CATEGORIES.FRONTEND_BACKEND_FLOW,
      ].includes(c)
    );
  const matchesGeneralConcept =
    GENERAL_CONCEPT_PATTERNS.some((re) => re.test(text)) &&
    !categories.includes(QUESTION_CATEGORIES.REPOSITORY_OVERVIEW);

  // Extract explicit technology named in a general concept question (e.g. "middleware in Express")
  const techInConceptMatch = /\bin\s+(express|django|fastapi|flask|react|next\.?js|node\.?js|spring|rails|laravel|graphql|python|javascript|typescript)\b/i.exec(text);
  const requestedTechnology = techInConceptMatch ? techInConceptMatch[1] : null;

  let queryMode = QUERY_MODES.REPOSITORY_SPECIFIC;
  if (isFollowUp) {
    queryMode = QUERY_MODES.FOLLOW_UP;
  } else if (matchesGeneralConcept && hasRepoAnchor) {
    queryMode = QUERY_MODES.MIXED;
  } else if (matchesGeneralConcept && !hasRepoAnchor) {
    queryMode = QUERY_MODES.GENERAL_KNOWLEDGE;
  } else if (/\band\s+(?:how|where)\s+is\s+(?:it|that)\s+(?:used|implemented)/i.test(text)) {
    queryMode = QUERY_MODES.MIXED;
  }

  // Inherit active topic category on follow-ups so unrelated keywords never hijack the topic
  const effectiveCategories =
    isFollowUp && conversationMemory?.lastCategory && categories.length === 1 && categories[0] === QUESTION_CATEGORIES.SYMBOL_OR_BUG
      ? [conversationMemory.lastCategory]
      : categories;

  const preferredRoles = new Set();
  for (const cat of effectiveCategories) {
    for (const role of CATEGORY_TO_SIGNAL_ROLES[cat] || []) {
      preferredRoles.add(role);
    }
  }

  const explanationLevel = inferExplanationLevel(text, effectiveCategories, conversationMemory);

  return {
    categories: effectiveCategories,
    primaryCategory: effectiveCategories[0],
    preferredRoles: Array.from(preferredRoles),
    queryMode,
    explanationLevel,
    requestedTechnology,
    wantsCodeEvidence,
    isFollowUp,
    referencesPrevious: isFollowUp,
    needsRepositoryRetrieval: queryMode !== QUERY_MODES.GENERAL_KNOWLEDGE,
    isGeneralOverview: effectiveCategories.includes(QUESTION_CATEGORIES.REPOSITORY_OVERVIEW),
    isArchitectural:
      queryMode !== QUERY_MODES.GENERAL_KNOWLEDGE &&
      effectiveCategories.some((c) => c !== QUESTION_CATEGORIES.SYMBOL_OR_BUG),
    isTestQuery: /\b(test|tests|spec|fuzz|pytest|jest|playwright)\b/i.test(text),
  };
}
