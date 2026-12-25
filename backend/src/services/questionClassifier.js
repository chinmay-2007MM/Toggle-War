/**
 * Deterministic, framework-agnostic Question Intent Classifier (Stage 1B.7).
 * Maps developer questions to normalized architectural categories and signal roles
 * without hardcoding repository filenames or making extra AI calls.
 */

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

/**
 * Classifies a natural-language question deterministically.
 */
export function classifyQuestion(question) {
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

  const preferredRoles = new Set();
  for (const cat of categories) {
    for (const role of CATEGORY_TO_SIGNAL_ROLES[cat] || []) {
      preferredRoles.add(role);
    }
  }

  return {
    categories,
    primaryCategory: categories[0],
    preferredRoles: Array.from(preferredRoles),
    isGeneralOverview: categories.includes(QUESTION_CATEGORIES.REPOSITORY_OVERVIEW),
    isArchitectural: categories.some(
      (c) => c !== QUESTION_CATEGORIES.SYMBOL_OR_BUG
    ),
    isTestQuery: /\b(test|tests|spec|fuzz|pytest|jest|playwright)\b/i.test(text),
  };
}
