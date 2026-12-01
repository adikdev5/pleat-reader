// ESLint rules for the layout every file follows (README.md, "Layout"): the order of a file's parts,
// blank lines, how constants are named, and the comment a file opens with. No published rule checks
// these, so they are this repository's own. The order of imports is eslint-plugin-simple-import-sort's.

const UPPER_CASE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
const README = '(README.md, "Layout")';
const RUNES = {
  state: ['$state', '$state.raw'],
  derived: ['$derived', '$derived.by'],
};
/** The parts of a TypeScript file, in the order they come. */
const MODULE_PARTS = ['imports', 'types', 'constants', 'state (`let`)', 'functions and classes', 'start-up code'];
/** The parts of a Svelte component's script, in the order they come. */
const COMPONENT_PARTS = [
  'imports',
  'types and props',
  'constants',
  'state',
  '`$derived` values',
  'functions',
  '`$effect` and `onMount`',
];
/** What gets a blank line before and after it, when it spans lines. */
const BLOCKS = ['FunctionDeclaration', 'ClassDeclaration', 'MethodDefinition', 'TSInterfaceDeclaration'];
const TYPES = ['TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSModuleDeclaration'];
const WRAPPERS = ['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion'];
/** What makes a value fixed, by the kind of expression it is. */
const FIXED = {
  Literal: () => true,
  TaggedTemplateExpression: () => true,
  TemplateLiteral: node => node.expressions.every(isFixedPart),
  // Another constant, or one the language has: `MAX_ROWS`, `Number.MAX_VALUE`.
  Identifier: node => UPPER_CASE.test(node.name) || ['Number', 'Math'].includes(node.name),
  MemberExpression: node => isFixed(node.object),
  UnaryExpression: node => isFixed(node.argument),
  BinaryExpression: node => isFixed(node.left) && isFixed(node.right),
  SpreadElement: node => isFixedPart(node.argument),
  Property: node => isFixedPart(node.value),
  ArrayExpression: node => node.elements.length > 0 && node.elements.every(isFixedPart),
  ObjectExpression: node => node.properties.length > 0 && node.properties.every(isFixedPart),
  NewExpression: node =>
    node.callee.type === 'Identifier' &&
    ['RegExp', 'Set', 'Map'].includes(node.callee.name) &&
    node.arguments.length > 0 &&
    node.arguments.every(isFixedPart),
};

const isFunction = node => ['ArrowFunctionExpression', 'FunctionExpression'].includes(unwrapped(node)?.type);
const isExported = statement => statement.type.startsWith('Export');
const isReExport = node =>
  node.type === 'ExportAllDeclaration' || (node.type === 'ExportNamedDeclaration' && Boolean(node.source));
export default {
  rules: {
    order: {
      meta: {
        type: 'layout',
        schema: [],
        messages: {
          order: `Layout: {{part}} go above {{above}} ${README}.`,
          exportedFirst: `Layout: the exported function comes first, and "{{name}}" under it ${README}.`,
        },
      },
      create(context) {
        return forEachBody((statements, component) => {
          if (component) return checkOrder(context, statements, COMPONENT_PARTS, componentPart);
          checkOrder(context, statements, MODULE_PARTS, modulePart);
          checkExportedFirst(context, statements);
        });
      },
    },
    'blank-lines': {
      meta: {
        type: 'layout',
        fixable: 'whitespace',
        schema: [],
        messages: {
          blank: `Layout: a function, class, method or interface that spans lines has a blank line before and after it ${README}.`,
        },
      },
      create(context) {
        return {
          ...forEachBody(statements => checkBlankLines(context, statements)),
          ClassBody: node => checkBlankLines(context, node.body),
        };
      },
    },
    'constant-case': {
      meta: {
        type: 'suggestion',
        schema: [],
        messages: {
          upper: `Layout: "{{name}}" is a fixed value, so its name is UPPER_CASE ${README}.`,
          camel: `Layout: "{{name}}" is made when the code runs, so its name is camelCase ${README}.`,
        },
      },
      create(context) {
        return forEachBody(statements => checkConstants(context, statements));
      },
    },
    'file-comment': {
      meta: {
        type: 'suggestion',
        schema: [],
        messages: { missing: `Layout: a file opens with a comment saying what it is for ${README}.` },
      },
      create(context) {
        return forEachBody(statements => {
          const [first] = statements;
          if (first && !context.sourceCode.getCommentsBefore(first).length)
            context.report({ node: first, loc: first.loc.start, messageId: 'missing' });
        });
      },
    },
  },
};

/** Calls `check` with the top-level statements of a TypeScript file, or of a component's script. */
function forEachBody(check) {
  return {
    Program(node) {
      if (!node.body.some(statement => statement.type === 'SvelteScriptElement')) check(node.body, false);
    },
    SvelteScriptElement(node) {
      check(node.body, true);
    },
  };
}

/** A top-level statement without its `export`. */
function declarationOf(statement) {
  return isExported(statement) && statement.declaration ? statement.declaration : statement;
}

/** An expression without its TypeScript wrappers (`as const`, `satisfies`, `!`). */
function unwrapped(node) {
  return node && WRAPPERS.includes(node.type) ? unwrapped(node.expression) : node;
}

/** The name a call is made by: `$state`, `$state.raw`, `onMount`. */
function calleeName(node) {
  const call = unwrapped(node);
  if (call?.type !== 'CallExpression') return undefined;
  const { callee } = call;
  if (callee.type === 'Identifier') return callee.name;
  if (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    callee.property.type === 'Identifier'
  )
    return `${callee.object.name}.${callee.property.name}`;
  return undefined;
}

/** Whether a type is made from a value (`keyof typeof PALETTES`): it may sit under that value. */
function usesTypeof(node, sourceCode) {
  return /\btypeof\b/.test(sourceCode.getText(node));
}

/** Reports each statement that comes after a part it belongs above. */
function checkOrder(context, statements, parts, partOf) {
  let reached = 0;
  for (const statement of statements) {
    const part = partOf(statement, context.sourceCode);
    if (part === undefined) continue;
    if (part < reached)
      context.report({ node: statement, messageId: 'order', data: { part: parts[part], above: parts[reached] } });
    else reached = part;
  }
}

/** Where a top-level statement of a TypeScript file belongs, as an index into MODULE_PARTS. */
function modulePart(statement, sourceCode) {
  if (statement.type === 'ImportDeclaration' || isReExport(statement)) return 0;
  const node = declarationOf(statement);
  if (TYPES.includes(node.type)) return usesTypeof(node, sourceCode) ? undefined : 1;
  if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') return 4;
  if (node.type !== 'VariableDeclaration') return 5;
  if (node.declarations.every(declaration => isFunction(declaration.init))) return 4;
  return node.kind === 'const' ? 2 : 3;
}

/** Where a top-level statement of a Svelte component's script belongs, as an index into COMPONENT_PARTS. */
function componentPart(statement, sourceCode) {
  if (statement.type === 'ImportDeclaration') return 0;
  const node = declarationOf(statement);
  if (TYPES.includes(node.type)) return usesTypeof(node, sourceCode) ? undefined : 1;
  if (node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration') return 5;
  if (node.type === 'VariableDeclaration') return componentVariablePart(node);
  return 6;
}

/** Where a variable of a component's script belongs: props, a constant, state, a derived value or a function. */
function componentVariablePart(node) {
  const inits = node.declarations.map(declaration => declaration.init);
  if (inits.every(isFunction)) return 5;
  const names = inits.map(calleeName);
  if (names.includes('$props')) return 1;
  if (names.some(name => RUNES.derived.includes(name))) return 4;
  const made = inits.some(init => unwrapped(init)?.type === 'NewExpression');
  if (node.kind !== 'const' || made || names.some(name => RUNES.state.includes(name))) return 3;
  return 2;
}

/** Reports a helper function written above the first exported function or class of a file. */
function checkExportedFirst(context, statements) {
  const isCode = node => node.type === 'FunctionDeclaration' || node.type === 'ClassDeclaration';
  const first = statements.findIndex(statement => isExported(statement) && isCode(declarationOf(statement)));
  for (const statement of statements.slice(0, Math.max(first, 0)))
    if (statement.type === 'FunctionDeclaration')
      context.report({ node: statement.id, messageId: 'exportedFirst', data: { name: statement.id.name } });
}

/** Reports two neighbours with no blank line between them, when either is a block that spans lines. */
function checkBlankLines(context, nodes) {
  const { sourceCode } = context;
  nodes.slice(1).forEach((node, index) => {
    const previous = nodes[index];
    if (!isBlock(previous) && !isBlock(node)) return;
    if (readsProps(node)) return;
    const comments = sourceCode.getCommentsBefore(node);
    const start = comments.find(comment => comment.loc.start.line > previous.loc.end.line) ?? node;
    if (start.loc.start.line - previous.loc.end.line >= 2) return;
    const lineStart = sourceCode.getIndexFromLoc({ line: start.loc.start.line, column: 0 });
    context.report({
      node,
      loc: start.loc.start,
      messageId: 'blank',
      fix: fixer => fixer.insertTextBeforeRange([lineStart, lineStart], '\n'),
    });
  });
}

function isBlock(statement) {
  const node = declarationOf(statement);
  const handler = node.type === 'PropertyDefinition' && isFunction(node.value);
  return (BLOCKS.includes(node.type) || handler) && node.loc.end.line > node.loc.start.line;
}

/** A component reads its props straight under the interface that describes them. */
function readsProps(statement) {
  const { declarations = [] } = declarationOf(statement);
  return declarations.some(declaration => calleeName(declaration.init) === '$props');
}

function checkConstants(context, statements) {
  for (const statement of statements) {
    const node = declarationOf(statement);
    if (node.type !== 'VariableDeclaration' || node.kind !== 'const') continue;
    for (const { id, init } of node.declarations) {
      if (id.type !== 'Identifier' || !init || isFunction(init)) continue;
      const fixed = isFixed(init);
      if (fixed !== UPPER_CASE.test(id.name))
        context.report({ node: id, messageId: fixed ? 'upper' : 'camel', data: { name: id.name } });
    }
  }
}

/**
 * Whether a value is fixed when it is written: a number, text, a regular expression, or a table of them.
 * A call on its own is not (`document.querySelector('#file')` gives what the page holds).
 */
function isFixed(node) {
  const value = unwrapped(node);
  return Boolean(value) && Boolean(FIXED[value.type]?.(value));
}

/** Inside a fixed value, a helper applied to fixed values is fixed too: `icon('play')`, `NAMES.join('|')`. */
function isFixedPart(node) {
  const value = unwrapped(node);
  return value?.type === 'CallExpression' ? value.arguments.every(isFixedPart) : isFixed(value);
}
