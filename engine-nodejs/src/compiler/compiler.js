// AST -> bytecode compiler (scope-chain VM, P1-P4).
//
// Pipeline: acorn parse -> precheck (reject unsupported syntax loudly) ->
// hoisting pass -> stack-machine bytecode + constant pool.
//
// Unsupported syntax ALWAYS throws a compile-time error; never silently emit
// wrong bytecode.
'use strict';

const acorn = require('acorn');
const OP = require('./opcodes.js');

// Hidden binding used for raw arguments (cannot be expressed as a JS identifier).
const HIDDEN_ARGS = '\u0000args';
// Hidden bindings captured by class method closures.
const HIDDEN_SUPER = '\u0000super';
const HIDDEN_PROTO = '\u0000proto';

class CompileError extends Error {
    constructor(message) {
        super(message);
        this.name = 'CompileError';
    }
}

const BINARY_OPS = {
    '+': OP.ADD,
    '-': OP.SUB,
    '*': OP.MUL,
    '/': OP.DIV,
    '%': OP.MOD,
    '**': OP.POW,
    '&': OP.BAND,
    '|': OP.BOR,
    '^': OP.BXOR,
    '<<': OP.SHL,
    '>>': OP.SHR,
    '>>>': OP.USHR,
    '<': OP.LT,
    '>': OP.GT,
    '<=': OP.LE,
    '>=': OP.GE,
    '==': OP.EQ,
    '!=': OP.NEQ,
    '===': OP.SEQ,
    '!==': OP.SNEQ,
    'instanceof': OP.INSTANCEOF,
    'in': OP.IN
};

const UNARY_OPS = {
    '!': OP.NOT,
    '-': OP.NEG,
    '+': OP.POS,
    '~': OP.BITNOT,
    'typeof': OP.TYPEOF,
    'void': OP.VOID
};

function forEachChild(node, fn) {
    for (const key in node) {
        if (key === 'type' || key === 'start' || key === 'end' ||
            key === 'loc' || key === 'range' || key === 'raw') {
            continue;
        }
        const v = node[key];
        if (Array.isArray(v)) {
            for (let i = 0; i < v.length; i++) {
                const el = v[i];
                if (el && typeof el === 'object' && typeof el.type === 'string') fn(el);
            }
        } else if (v && typeof v === 'object' && typeof v.type === 'string') {
            fn(v);
        }
    }
}

// Syntax that must be rejected at compile time (never silently miscompile).
function precheck(ast) {
    (function visit(node) {
        switch (node.type) {
            case 'FunctionDeclaration':
            case 'FunctionExpression':
            case 'ArrowFunctionExpression':
                if (node.generator) {
                    throw new CompileError('generator functions are not supported');
                }
                break;
            case 'YieldExpression':
                throw new CompileError('yield is not supported');
            case 'TaggedTemplateExpression':
                throw new CompileError('tagged template literals are not supported');
            case 'WithStatement':
                throw new CompileError('with statement is not supported');
            case 'CallExpression':
                if (node.callee.type === 'Identifier' && node.callee.name === 'eval') {
                    throw new CompileError('runtime eval() is not supported');
                }
                if (node.callee.type === 'Identifier' && node.callee.name === 'Function') {
                    throw new CompileError('Function constructor is not supported');
                }
                break;
            case 'NewExpression':
                if (node.callee.type === 'Identifier' && node.callee.name === 'Function') {
                    throw new CompileError('new Function() is not supported');
                }
                break;
        }
        forEachChild(node, visit);
    })(ast);
}


// ------------------------------------------------------------------ P8 protection helpers

function djb2Hash(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) {
        h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    }
    return h;
}

function isStringLiteral(node) {
    return !!node && node.type === 'Literal' && typeof node.value === 'string';
}

const RESERVED_NAMES = new Set([
    'undefined', 'null', 'true', 'false', 'NaN', 'Infinity',
    'arguments', 'eval', 'this', 'super', 'new', 'target',
    'console', 'window', 'global', 'globalThis', 'self', 'document',
    'require', 'module', 'exports', '__dirname', '__filename',
    'process', 'Buffer', 'setTimeout', 'setInterval', 'clearTimeout',
    'clearInterval', 'setImmediate', 'clearImmediate', 'queueMicrotask',
    'fetch', 'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder',
    'AbortController', 'structuredClone', 'performance',
    'Date', 'Math', 'JSON', 'String', 'Number', 'Boolean', 'Array',
    'Object', 'Function', 'Error', 'TypeError', 'RangeError', 'SyntaxError',
    'ReferenceError', 'EvalError', 'URIError', 'AggregateError',
    'RegExp', 'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'Symbol',
    'Proxy', 'Reflect', 'BigInt', 'parseInt', 'parseFloat', 'isNaN',
    'isFinite', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI',
    'decodeURI', 'atob', 'btoa', 'Intl',
    'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'Uint8Array',
    'Int8Array', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array',
    'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array'
]);

function collectPatternNames(pattern, out) {
    if (!pattern) return;
    switch (pattern.type) {
        case 'Identifier':
            out.add(pattern.name);
            return;
        case 'RestElement':
            collectPatternNames(pattern.argument, out);
            return;
        case 'AssignmentPattern':
            collectPatternNames(pattern.left, out);
            return;
        case 'ArrayPattern':
            for (const el of pattern.elements) if (el) collectPatternNames(el, out);
            return;
        case 'ObjectPattern':
            for (const prop of pattern.properties) {
                if (prop.type === 'RestElement') collectPatternNames(prop.argument, out);
                else collectPatternNames(prop.value, out);
            }
            return;
        default:
            return;
    }
}

// Rename user-declared identifiers (P8). One global map per declared name is
// consistent with the VM's runtime name-resolution model (scope Maps keyed by
// name); property keys and free/global names are never touched.
function renameIdentifiers(ast) {
    const declared = new Set();
    const free = new Set();
    const usedNames = new Set();
    (function collectUsed(node) {
        if (node.type === 'Identifier') usedNames.add(node.name);
        forEachChild(node, collectUsed);
    })(ast);

    // Collect declarations belonging to the current (function/program) scope.
    function collectDecls(node, scope) {
        if (!node) return;
        if (node.type === 'FunctionDeclaration') {
            if (node.id) scope.add(node.id.name);
            return;
        }
        if (node.type === 'FunctionExpression' || node.type === 'ArrowFunctionExpression') return;
        if (node.type === 'ClassDeclaration') {
            if (node.id) scope.add(node.id.name);
            return;
        }
        if (node.type === 'ClassExpression') return;
        if (node.type === 'VariableDeclaration') {
            for (const d of node.declarations) {
                collectPatternNames(d.id, scope);
                if (d.init) collectDecls(d.init, scope);
            }
            return;
        }
        forEachChild(node, function (c) { collectDecls(c, scope); });
    }

    function resolve(name, scopes) {
        for (let i = scopes.length - 1; i >= 0; i--) {
            if (scopes[i].has(name)) return;
        }
        free.add(name);
    }

    let walk;
    function walkPatternExprs(p, scopes) {
        if (!p) return;
        switch (p.type) {
            case 'Identifier':
                return;
            case 'AssignmentPattern':
                walkPatternExprs(p.left, scopes);
                walk(p.right, scopes);
                return;
            case 'RestElement':
                walkPatternExprs(p.argument, scopes);
                return;
            case 'ArrayPattern':
                for (const el of p.elements) walkPatternExprs(el, scopes);
                return;
            case 'ObjectPattern':
                for (const prop of p.properties) {
                    if (prop.type === 'RestElement') {
                        walkPatternExprs(prop.argument, scopes);
                    } else {
                        if (prop.computed) walk(prop.key, scopes);
                        walkPatternExprs(prop.value, scopes);
                    }
                }
                return;
            default:
                walk(p, scopes);
        }
    }

    walk = function (node, scopes) {
        if (!node) return;
        switch (node.type) {
            case 'Program': {
                const scope = new Set();
                for (const st of node.body) collectDecls(st, scope);
                for (const n of scope) declared.add(n);
                scopes.push(scope);
                for (const st of node.body) walk(st, scopes);
                scopes.pop();
                return;
            }
            case 'FunctionDeclaration':
            case 'FunctionExpression':
            case 'ArrowFunctionExpression': {
                const scope = new Set();
                if (node.id) scope.add(node.id.name);
                for (const p of node.params) collectPatternNames(p, scope);
                if (node.body.type === 'BlockStatement') {
                    for (const st of node.body.body) collectDecls(st, scope);
                }
                for (const n of scope) declared.add(n);
                scopes.push(scope);
                for (const p of node.params) walkPatternExprs(p, scopes);
                if (node.body.type === 'BlockStatement') {
                    for (const st of node.body.body) walk(st, scopes);
                } else {
                    walk(node.body, scopes);
                }
                scopes.pop();
                return;
            }
            case 'ClassDeclaration':
            case 'ClassExpression': {
                walk(node.superClass, scopes);
                const scope = new Set();
                if (node.id) scope.add(node.id.name);
                for (const n of scope) declared.add(n);
                scopes.push(scope);
                for (const el of node.body.body) walk(el, scopes);
                scopes.pop();
                return;
            }
            case 'CatchClause': {
                const scope = new Set();
                if (node.param) {
                    collectPatternNames(node.param, scope);
                    walkPatternExprs(node.param, scopes);
                }
                scopes.push(scope);
                if (node.body) {
                    for (const st of node.body.body) collectDecls(st, scope);
                }
                for (const n of scope) declared.add(n);
                walk(node.body, scopes);
                scopes.pop();
                return;
            }
            case 'VariableDeclarator':
                walkPatternExprs(node.id, scopes);
                walk(node.init, scopes);
                return;
            case 'Identifier':
                resolve(node.name, scopes);
                return;
            case 'MemberExpression':
                walk(node.object, scopes);
                if (node.computed) walk(node.property, scopes);
                return;
            case 'Property':
                if (node.computed) walk(node.key, scopes);
                walk(node.value, scopes);
                return;
            case 'MethodDefinition':
                if (node.computed) walk(node.key, scopes);
                walk(node.value, scopes);
                return;
            case 'MetaProperty':
                return;
            case 'LabeledStatement':
                walk(node.body, scopes);
                return;
            case 'BreakStatement':
            case 'ContinueStatement':
                return;
        }
        forEachChild(node, function (c) { walk(c, scopes); });
    };
    walk(ast, []);

    const renameMap = new Map();
    let counter = 0;
    for (const name of declared) {
        if (!name || name.charCodeAt(0) === 0) continue;
        if (RESERVED_NAMES.has(name) || free.has(name)) continue;
        let fresh;
        do {
            fresh = '_0x' + Math.floor(Math.random() * 0xffffff).toString(16) + '_' + (counter++);
        } while (usedNames.has(fresh) || RESERVED_NAMES.has(fresh));
        usedNames.add(fresh);
        renameMap.set(name, fresh);
    }
    if (renameMap.size === 0) return;

    function apply(node) {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
            for (const el of node) apply(el);
            return;
        }
        if (typeof node.type !== 'string') return;
        if (node.type === 'Identifier') {
            const mapped = renameMap.get(node.name);
            if (mapped) node.name = mapped;
            return;
        }
        switch (node.type) {
            case 'MemberExpression':
                apply(node.object);
                if (node.computed) apply(node.property);
                return;
            case 'Property':
                if (node.computed) apply(node.key);
                apply(node.value);
                return;
            case 'MethodDefinition':
                if (node.computed) apply(node.key);
                apply(node.value);
                return;
            case 'MetaProperty':
                return;
        }
        for (const key in node) {
            if (key === 'type' || key === 'start' || key === 'end' ||
                key === 'loc' || key === 'range') continue;
            const v = node[key];
            if (Array.isArray(v)) {
                for (const el of v) apply(el);
            } else if (v && typeof v === 'object' && typeof v.type === 'string') {
                apply(v);
            }
        }
    }
    apply(ast);
}

// Inject opaque-predicate dead code (P8). The condition is constructed to be
// always false, with random constants per build so it differs every time.
function injectDeadCode(ast, level, fnBudgetLimit) {
    const lvl = level || 1;
    // Program level: 1-2 blocks (standard) or 2-4 blocks (max).
    const budget = lvl >= 2 ? 2 + Math.floor(Math.random() * 3) : 1 + Math.floor(Math.random() * 2);
    function makeDeadBlock() {
        const a = 100 + Math.floor(Math.random() * 9000);
        const b = 100 + Math.floor(Math.random() * 9000);
        const c = 1 + Math.floor(Math.random() * 500);
        const m = 13 + Math.floor(Math.random() * 90);
        const actual = (a * b + c) % m;
        let wrong = (actual + 1 + Math.floor(Math.random() * (m - 1))) % m;
        if (wrong === actual) wrong = (actual + 1) % m;
        const tag = 'dead_' + Math.floor(Math.random() * 0xffffff).toString(16);
        const src = 'if (((' + a + ' * ' + b + ' + ' + c + ') % ' + m + ') === ' + wrong +
            ') { console.log(' + JSON.stringify(tag) + '); }';
        let parsed;
        try {
            parsed = acorn.parse(src, { ecmaVersion: 2022, sourceType: 'script' }).body[0];
        } catch (e) {
            return null;
        }
        return parsed;
    }
    // Program-level dead code.
    for (let i = 0; i < budget; i++) {
        const block = makeDeadBlock();
        if (block) ast.body.splice(Math.floor(Math.random() * (ast.body.length + 1)), 0, block);
    }
    // A subset of function bodies gets one dead block too (capped to limit bloat).
    let fnBudget = fnBudgetLimit === undefined ? (lvl >= 2 ? 20 : 8) : fnBudgetLimit;
    function visit(node) {
        if (!node || fnBudget <= 0) return;
        if ((node.type === 'FunctionDeclaration' || node.type === 'FunctionExpression' ||
            node.type === 'ArrowFunctionExpression') &&
            node.body && node.body.type === 'BlockStatement' && Math.random() < 0.5) {
            const block = makeDeadBlock();
            if (block) {
                node.body.body.splice(Math.floor(Math.random() * (node.body.body.length + 1)), 0, block);
                fnBudget--;
            }
        }
        forEachChild(node, visit);
    }
    for (const st of ast.body) visit(st);
}

class Compiler {
    constructor(options) {
        const opts = options || {};
        const prot = opts.protection || {};
        this.hashCompare = !!prot.hashCompare;
        this.code = [];
        this.pool = [];
        this.poolIndex = new Map();
        this.queue = [];
        this.loops = [];
        this.tryDepth = 0;
        this.scopeDepth = 0;
        this.tempCounter = 0;
        this.currentSuperStatic = false;
    }

    freshTempName() {
        return '\u0000t' + (this.tempCounter++);
    }

    emit(op, a, b, c) {
        const pos = this.code.length;
        this.code.push(op);
        if (a !== undefined) this.code.push(a);
        if (b !== undefined) this.code.push(b);
        if (c !== undefined) this.code.push(c);
        return pos;
    }

    patch(jumpPos, target) {
        this.code[jumpPos + 1] = target;
    }

    here() {
        return this.code.length;
    }

    addPoolRaw(value) {
        const idx = this.pool.length;
        this.pool.push(value);
        return idx;
    }

    constIndex(value) {
        let key;
        if (typeof value === 'string') key = 's:' + value;
        else if (typeof value === 'number') {
            if (Number.isNaN(value)) key = 'num:NaN';
            else if (Object.is(value, -0)) key = 'num:-0';
            else key = 'num:' + String(value);
        } else if (typeof value === 'boolean') key = 'bool:' + value;
        else if (value === null) key = 'null';
        else if (value === undefined) key = 'undef';
        else throw new CompileError('unsupported literal value of type ' + typeof value);

        if (this.poolIndex.has(key)) return this.poolIndex.get(key);
        const idx = this.pool.length;
        this.pool.push(value);
        this.poolIndex.set(key, idx);
        return idx;
    }

    nameIndex(name) {
        return this.constIndex(String(name));
    }

    // Reserve a function descriptor in the pool and queue its body to be
    // compiled after the current function (bytecode layout: main, then bodies).
    // Simple identifier params are bound by the runtime; complex params
    // (patterns / defaults / rest) are represented by null and initialised by
    // compiler-generated prologue code from the hidden raw-args binding.
    queueFunction(node, staticSuper) {
        const params = [];
        for (let i = 0; i < node.params.length; i++) {
            const p = node.params[i];
            params.push(p.type === 'Identifier' ? p.name : null);
        }
        const desc = {
            a: 0,
            p: params,
            n: node.id ? node.id.name : ''
        };
        if (node.type === 'FunctionExpression' && node.id) desc.e = 1;
        if (node.type === 'ArrowFunctionExpression') desc.arr = 1;
        if (node.async) desc.async = 1;
        const idx = this.addPoolRaw(desc);
        const isStatic = staticSuper === undefined ? this.currentSuperStatic : !!staticSuper;
        this.queue.push({ descIdx: idx, node: node, superStatic: isStatic });
        return idx;
    }

    collectHoisted(statements) {
        const vars = new Set();
        const funcs = [];

        function collectPattern(pattern) {
            switch (pattern.type) {
                case 'Identifier':
                    vars.add(pattern.name);
                    return;
                case 'RestElement':
                    collectPattern(pattern.argument);
                    return;
                case 'AssignmentPattern':
                    collectPattern(pattern.left);
                    return;
                case 'ArrayPattern':
                    for (const el of pattern.elements) if (el) collectPattern(el);
                    return;
                case 'ObjectPattern':
                    for (const prop of pattern.properties) {
                        if (prop.type === 'RestElement') collectPattern(prop.argument);
                        else collectPattern(prop.value);
                    }
                    return;
                default:
                    throw new CompileError('unsupported declaration pattern: ' + pattern.type);
            }
        }

        function visit(node) {
            if (!node) return;
            switch (node.type) {
                case 'FunctionDeclaration':
                    funcs.push(node);
                    return;
                case 'FunctionExpression':
                case 'ArrowFunctionExpression':
                case 'ClassDeclaration':
                case 'ClassExpression':
                    return;
                case 'VariableDeclaration':
                    for (const d of node.declarations) collectPattern(d.id);
                    for (const d of node.declarations) if (d.init) visit(d.init);
                    return;
                default:
                    forEachChild(node, visit);
            }
        }

        for (const st of statements) visit(st);
        return { vars: Array.from(vars), funcs: funcs };
    }

    emitPrologue(statements) {
        const hoisted = this.collectHoisted(statements);
        for (const name of hoisted.vars) {
            this.emit(OP.DECL, this.nameIndex(name));
        }
        // Function declarations are initialized before any statement runs; if
        // there are duplicates, the last one wins (source order).
        for (const fn of hoisted.funcs) {
            const descIdx = this.queueFunction(fn);
            this.emit(OP.MK_FUNC, descIdx);
            this.emit(OP.STORE, this.nameIndex(fn.id.name));
        }
    }

    // Default value: stack [v] -> [v === undefined ? default : v]
    emitDefault(defaultExpr) {
        this.emit(OP.DUP);
        this.emit(OP.PUSH, this.constIndex(undefined));
        this.emit(OP.SEQ);
        const jKeep = this.emit(OP.JMP_FALSE, 0);
        this.emit(OP.POP);
        this.compileExpression(defaultExpr);
        this.patch(jKeep, this.here());
    }

    // Initialise complex parameters (patterns / defaults / rest) from raw args.
    emitParamInit(node) {
        const params = node.params;
        for (let i = 0; i < params.length; i++) {
            const p = params[i];
            if (p.type === 'Identifier') continue;
            if (p.type === 'RestElement') {
                this.emit(OP.ARGS_SLICE, i);
                this.compilePattern(p.argument, 'bind');
                continue;
            }
            this.emit(OP.LOAD, this.nameIndex(HIDDEN_ARGS));
            this.emit(OP.PUSH, this.constIndex(i));
            this.emit(OP.GET_ELEM);
            if (p.type === 'AssignmentPattern') {
                this.emitDefault(p.right);
                this.compilePattern(p.left, 'bind');
            } else {
                this.compilePattern(p, 'bind');
            }
        }
    }

    // Destructuring / binding pattern. Expects the value on top of the stack
    // and consumes it.
    //   mode 'store' — assignment to existing/hoisted binding (var declarations)
    //   mode 'bind'  — create binding in the current scope (params, catch, let/const)
    compilePattern(pattern, mode) {
        switch (pattern.type) {
            case 'Identifier': {
                if (mode === 'bind') this.emit(OP.BIND, this.nameIndex(pattern.name));
                else this.emit(OP.STORE, this.nameIndex(pattern.name));
                break;
            }
            case 'MemberExpression': {
                if (mode !== 'assign') {
                    throw new CompileError('unsupported pattern target: ' + pattern.type);
                }
                // value on stack -> temp binding -> evaluate object/key -> set property
                const tmp = this.freshTempName();
                this.emit(OP.BIND, this.nameIndex(tmp));
                this.compileExpression(pattern.object);
                if (pattern.computed) {
                    this.compileExpression(pattern.property);
                    this.emit(OP.LOAD, this.nameIndex(tmp));
                    this.emit(OP.SET_ELEM);
                } else {
                    if (pattern.property.type !== 'Identifier') {
                        throw new CompileError('unsupported property: ' + pattern.property.type);
                    }
                    this.emit(OP.LOAD, this.nameIndex(tmp));
                    this.emit(OP.SET_PROP, this.nameIndex(pattern.property.name));
                }
                this.emit(OP.POP);
                break;
            }
            case 'AssignmentPattern': {
                this.emitDefault(pattern.right);
                this.compilePattern(pattern.left, mode);
                break;
            }
            case 'ObjectPattern': {
                const hasRest = pattern.properties.some(function (p) { return p.type === 'RestElement'; });
                if (hasRest) {
                    for (const prop of pattern.properties) {
                        if (prop.type === 'Property' && prop.computed) {
                            throw new CompileError('object rest with computed keys is not supported');
                        }
                    }
                }
                const excluded = [];
                for (const prop of pattern.properties) {
                    if (prop.type === 'RestElement') {
                        this.emit(OP.DUP);
                        this.emit(OP.PUSH, this.addPoolRaw(excluded.slice()));
                        this.emit(OP.OBJ_REST);
                        this.compilePattern(prop.argument, mode);
                        continue;
                    }
                    if (prop.type !== 'Property') {
                        throw new CompileError('unsupported object pattern element: ' + prop.type);
                    }
                    if (prop.computed) {
                        this.emit(OP.DUP);
                        this.compileExpression(prop.key);
                        this.emit(OP.GET_ELEM);
                    } else {
                        const key = this.staticPropertyKey(prop.key);
                        excluded.push(key);
                        this.emit(OP.DUP);
                        this.emit(OP.GET_PROP, this.nameIndex(key));
                    }
                    this.compilePattern(prop.value, mode);
                }
                this.emit(OP.POP);
                break;
            }
            case 'ArrayPattern': {
                this.emit(OP.TO_ARRAY);
                const els = pattern.elements;
                for (let i = 0; i < els.length; i++) {
                    const el = els[i];
                    if (el === null) continue;
                    if (el.type === 'RestElement') {
                        this.emit(OP.ARR_REST, i);
                        this.compilePattern(el.argument, mode);
                        break;
                    }
                    this.emit(OP.DUP);
                    this.emit(OP.PUSH, this.constIndex(i));
                    this.emit(OP.GET_ELEM);
                    this.compilePattern(el, mode);
                }
                this.emit(OP.POP);
                break;
            }
            default:
                throw new CompileError('unsupported pattern: ' + pattern.type);
        }
    }

    staticPropertyKey(key) {
        if (key.type === 'Identifier') return key.name;
        if (key.type === 'Literal') return String(key.value);
        throw new CompileError('unsupported object key: ' + key.type);
    }

    compileProgram(ast) {
        this.emitPrologue(ast.body);
        for (const st of ast.body) this.compileStatement(st);
        // End of entry: return undefined. Also prevents fall-through into the
        // function bodies appended after the entry code.
        this.emit(OP.PUSH, this.constIndex(undefined));
        this.emit(OP.RETURN);

        for (let qi = 0; qi < this.queue.length; qi++) {
            const item = this.queue[qi];
            this.pool[item.descIdx].a = this.code.length;
            const savedLoops = this.loops;
            const savedTryDepth = this.tryDepth;
            const savedScopeDepth = this.scopeDepth;
            const savedSuperStatic = this.currentSuperStatic;
            this.loops = [];
            this.tryDepth = 0;
            this.scopeDepth = 0;
            this.currentSuperStatic = !!item.superStatic;
            this.compileFunctionBody(item.node);
            this.loops = savedLoops;
            this.tryDepth = savedTryDepth;
            this.scopeDepth = savedScopeDepth;
            this.currentSuperStatic = savedSuperStatic;
        }

        return { code: this.code, pool: this.pool, entry: 0 };
    }

    compileFunctionBody(node) {
        if (node.type === 'ArrowFunctionExpression' && node.body.type !== 'BlockStatement') {
            // Concise arrow: (x) => expr  is  (x) => { return expr; }
            this.emitParamInit(node);
            this.compileExpression(node.body);
            this.emit(OP.RETURN);
            return;
        }
        if (!node.body || node.body.type !== 'BlockStatement') {
            throw new CompileError('unsupported function body: ' + (node.body && node.body.type));
        }
        const statements = node.body.body;
        this.emitPrologue(statements);
        this.emitParamInit(node);
        for (const st of statements) this.compileStatement(st);
        this.emit(OP.PUSH, this.constIndex(undefined));
        this.emit(OP.RETURN);
    }

    // ------------------------------------------------------------------ statements

    compileStatement(node) {
        switch (node.type) {
            case 'ExpressionStatement':
                this.compileExpression(node.expression);
                this.emit(OP.POP);
                break;

            case 'VariableDeclaration':
                for (const d of node.declarations) {
                    if (d.init) {
                        this.compileExpression(d.init);
                        this.compilePattern(d.id, 'store');
                    } else if (d.id.type !== 'Identifier') {
                        throw new CompileError('destructuring declaration requires an initializer');
                    }
                }
                break;

            case 'FunctionDeclaration':
                // Already initialized in the hoisting prologue.
                break;

            case 'ClassDeclaration':
                if (!node.id) throw new CompileError('class declaration requires a name');
                this.compileClass(node);
                this.emit(OP.STORE, this.nameIndex(node.id.name));
                break;

            case 'BlockStatement':
                for (const st of node.body) this.compileStatement(st);
                break;

            case 'EmptyStatement':
                break;

            case 'ReturnStatement':
                if (node.argument) this.compileExpression(node.argument);
                else this.emit(OP.PUSH, this.constIndex(undefined));
                this.emit(OP.RETURN);
                break;

            case 'IfStatement': {
                this.compileExpression(node.test);
                const jFalse = this.emit(OP.JMP_FALSE, 0);
                this.compileStatement(node.consequent);
                if (node.alternate) {
                    const jEnd = this.emit(OP.JMP, 0);
                    this.patch(jFalse, this.here());
                    this.compileStatement(node.alternate);
                    this.patch(jEnd, this.here());
                } else {
                    this.patch(jFalse, this.here());
                }
                break;
            }

            case 'WhileStatement': {
                const testPos = this.here();
                this.compileExpression(node.test);
                const jEnd = this.emit(OP.JMP_FALSE, 0);
                const ctx = {
                    kind: 'loop',
                    breaks: [],
                    continues: [],
                    tryDepth: this.tryDepth,
                    scopeDepth: this.scopeDepth
                };
                this.loops.push(ctx);
                this.compileStatement(node.body);
                this.loops.pop();
                for (const p of ctx.continues) this.patch(p, testPos);
                this.emit(OP.JMP, testPos);
                const end = this.here();
                this.patch(jEnd, end);
                for (const p of ctx.breaks) this.patch(p, end);
                break;
            }

            case 'DoWhileStatement': {
                const start = this.here();
                const ctx = {
                    kind: 'loop',
                    breaks: [],
                    continues: [],
                    tryDepth: this.tryDepth,
                    scopeDepth: this.scopeDepth
                };
                this.loops.push(ctx);
                this.compileStatement(node.body);
                this.loops.pop();
                const condPos = this.here();
                for (const p of ctx.continues) this.patch(p, condPos);
                this.compileExpression(node.test);
                this.emit(OP.JMP_TRUE, start);
                const end = this.here();
                for (const p of ctx.breaks) this.patch(p, end);
                break;
            }

            case 'ForStatement': {
                if (node.init) {
                    if (node.init.type === 'VariableDeclaration') {
                        this.compileStatement(node.init);
                    } else {
                        this.compileExpression(node.init);
                        this.emit(OP.POP);
                    }
                }
                const testPos = this.here();
                let jEnd = -1;
                if (node.test) {
                    this.compileExpression(node.test);
                    jEnd = this.emit(OP.JMP_FALSE, 0);
                }
                const ctx = {
                    kind: 'loop',
                    breaks: [],
                    continues: [],
                    tryDepth: this.tryDepth,
                    scopeDepth: this.scopeDepth
                };
                this.loops.push(ctx);
                this.compileStatement(node.body);
                this.loops.pop();
                const updatePos = this.here();
                for (const p of ctx.continues) this.patch(p, updatePos);
                if (node.update) {
                    this.compileExpression(node.update);
                    this.emit(OP.POP);
                }
                this.emit(OP.JMP, testPos);
                const end = this.here();
                if (jEnd >= 0) this.patch(jEnd, end);
                for (const p of ctx.breaks) this.patch(p, end);
                break;
            }

            case 'ForInStatement':
                this.compileForInOf(node, true);
                break;

            case 'ForOfStatement':
                this.compileForInOf(node, false);
                break;

            case 'BreakStatement': {
                if (node.label) throw new CompileError('labeled break is not supported yet');
                const ctx = this.loops[this.loops.length - 1];
                if (!ctx) throw new CompileError('break outside of loop or switch');
                ctx.breaks.push(this.emit(OP.UNWIND_JUMP, 0, ctx.tryDepth, ctx.scopeDepth + 1));
                break;
            }

            case 'ContinueStatement': {
                if (node.label) throw new CompileError('labeled continue is not supported yet');
                let ctx = null;
                for (let i = this.loops.length - 1; i >= 0; i--) {
                    if (this.loops[i].kind === 'loop') {
                        ctx = this.loops[i];
                        break;
                    }
                }
                if (!ctx) throw new CompileError('continue outside of loop');
                ctx.continues.push(this.emit(OP.UNWIND_JUMP, 0, ctx.tryDepth, ctx.scopeDepth + 1));
                break;
            }

            case 'ThrowStatement':
                this.compileExpression(node.argument);
                this.emit(OP.THROW);
                break;

            case 'TryStatement': {
                // Layout: [try body] TRY_OK [catch body] TRY_OK [finally body] FINALLY_END end:
                const tryPos = this.emit(OP.TRY_PUSH, 0, 0, 0);
                this.tryDepth++;
                this.compileStatement(node.block);
                this.tryDepth--;
                this.emit(OP.TRY_OK);

                let catchPos = -1;
                if (node.handler) {
                    catchPos = this.here();
                    this.emit(OP.SCOPE_ENTER);
                    this.scopeDepth++;
                    const param = node.handler.param;
                    if (param) {
                        this.compilePattern(param, 'bind');
                    } else {
                        this.emit(OP.POP);
                    }
                    this.tryDepth++;
                    for (const st of node.handler.body.body) this.compileStatement(st);
                    this.tryDepth--;
                    this.scopeDepth--;
                    this.emit(OP.SCOPE_EXIT);
                    this.emit(OP.TRY_OK);
                }

                let finallyPos = -1;
                if (node.finalizer) {
                    finallyPos = this.here();
                    this.tryDepth++;
                    for (const st of node.finalizer.body) this.compileStatement(st);
                    this.tryDepth--;
                    this.emit(OP.FINALLY_END);
                }

                const endPos = this.here();
                this.code[tryPos + 1] = catchPos;
                this.code[tryPos + 2] = finallyPos;
                this.code[tryPos + 3] = endPos;
                break;
            }

            case 'SwitchStatement': {
                this.compileExpression(node.discriminant);
                const clauses = node.cases;
                const bodyLabels = new Array(clauses.length);
                const testJumps = [];
                let defaultIndex = -1;

                for (let i = 0; i < clauses.length; i++) {
                    const c = clauses[i];
                    if (!c.test) {
                        defaultIndex = i;
                        continue;
                    }
                    this.emit(OP.DUP);
                    this.compileExpression(c.test);
                    this.emit(OP.SEQ);
                    const jFalse = this.emit(OP.JMP_FALSE, 0);
                    this.emit(OP.POP); // drop the discriminant once matched
                    const jBody = this.emit(OP.JMP, 0);
                    this.patch(jFalse, this.here());
                    testJumps.push({ jBody: jBody, clauseIndex: i });
                }
                this.emit(OP.POP); // no case matched; drop discriminant
                const jNoMatch = this.emit(OP.JMP, 0);

                const ctx = {
                    kind: 'switch',
                    breaks: [],
                    continues: [],
                    tryDepth: this.tryDepth,
                    scopeDepth: this.scopeDepth
                };
                this.loops.push(ctx);
                for (let i = 0; i < clauses.length; i++) {
                    bodyLabels[i] = this.here();
                    for (const st of clauses[i].consequent) this.compileStatement(st);
                }
                this.loops.pop();

                const end = this.here();
                for (const tj of testJumps) this.patch(tj.jBody, bodyLabels[tj.clauseIndex]);
                this.patch(jNoMatch, defaultIndex >= 0 ? bodyLabels[defaultIndex] : end);
                for (const p of ctx.breaks) this.patch(p, end);
                break;
            }

            case 'DebuggerStatement':
                break;

            default:
                throw new CompileError('unsupported statement: ' + node.type);
        }
    }

    // for-of / for-in. Both share the iterator loop skeleton:
    //   [iterable] ITER_OPEN loopTop: ITER_NEXT end [bind] body JMP loopTop end: POP
    compileForInOf(node, isForIn) {
        if (!isForIn && node.await) {
            throw new CompileError('for await is not supported yet');
        }
        this.compileExpression(node.right);
        if (isForIn) this.emit(OP.FOR_IN_KEYS);
        this.emit(OP.ITER_OPEN);
        const loopTop = this.here();
        const jDone = this.emit(OP.ITER_NEXT, 0);

        const left = node.left;
        let scoped = false;
        if (left.type === 'VariableDeclaration') {
            if (left.declarations.length !== 1) {
                throw new CompileError('for-of/in declaration must have exactly one declarator');
            }
            const decl = left.declarations[0];
            if (decl.init) {
                throw new CompileError('for-of/in declaration cannot have an initializer');
            }
            if (left.kind === 'var') {
                this.compilePattern(decl.id, 'store');
            } else {
                this.emit(OP.SCOPE_ENTER);
                this.scopeDepth++;
                scoped = true;
                this.compilePattern(decl.id, 'bind');
            }
        } else if (left.type === 'Identifier') {
            this.compilePattern(left, 'store');
        } else {
            throw new CompileError('unsupported for-of/in left target: ' + left.type);
        }

        const ctx = {
            kind: 'loop',
            breaks: [],
            continues: [],
            tryDepth: this.tryDepth,
            scopeDepth: scoped ? this.scopeDepth - 1 : this.scopeDepth
        };
        this.loops.push(ctx);
        this.compileStatement(node.body);
        this.loops.pop();
        if (scoped) {
            this.emit(OP.SCOPE_EXIT);
            this.scopeDepth--;
        }
        this.emit(OP.JMP, loopTop);

        const endLabel = this.here();
        this.code[jDone + 1] = endLabel;
        for (const p of ctx.breaks) this.patch(p, endLabel);
        for (const p of ctx.continues) this.patch(p, loopTop);
        // ITER_NEXT leaves the iterator on the stack on both paths.
        this.emit(OP.POP);
    }

    // ----------------------------------------------------------------- expressions

    compileExpression(node) {
        switch (node.type) {
            case 'Literal': {
                if (node.regex) {
                    const idx = this.addPoolRaw({ __re: node.regex.pattern, __fl: node.regex.flags });
                    this.emit(OP.PUSH, idx);
                    break;
                }
                if (node.bigint !== undefined) {
                    const bv = typeof node.value === 'bigint' ? node.value : BigInt(node.bigint);
                    this.emit(OP.PUSH, this.addPoolRaw(bv));
                    break;
                }
                this.emit(OP.PUSH, this.constIndex(node.value));
                break;
            }

            case 'Identifier':
                this.emit(OP.LOAD, this.nameIndex(node.name));
                break;

            case 'ThisExpression':
                this.emit(OP.THIS);
                break;

            case 'TemplateLiteral': {
                const quasis = node.quasis;
                this.emit(OP.PUSH, this.constIndex(quasis[0].value.cooked));
                for (let i = 0; i < node.expressions.length; i++) {
                    this.compileExpression(node.expressions[i]);
                    this.emit(OP.ADD);
                    this.emit(OP.PUSH, this.constIndex(quasis[i + 1].value.cooked));
                    this.emit(OP.ADD);
                }
                break;
            }

            case 'BinaryExpression': {
                const op = BINARY_OPS[node.operator];
                if (op === undefined) {
                    throw new CompileError('unsupported binary operator: ' + node.operator);
                }
                // P8: strict string equality against a literal becomes a DJB2
                // hash comparison, so the plaintext literal never needs to be
                // loaded into the value stack from the pool.
                if (this.hashCompare && (node.operator === '===' || node.operator === '!==')) {
                    let lit = null;
                    let other = null;
                    if (isStringLiteral(node.right)) { lit = node.right; other = node.left; }
                    else if (isStringLiteral(node.left)) { lit = node.left; other = node.right; }
                    if (lit) {
                        this.compileExpression(other);
                        this.emit(OP.PUSH, this.constIndex(djb2Hash(lit.value)));
                        this.emit(OP.HASH_EQ);
                        if (node.operator === '!==') this.emit(OP.NOT);
                        break;
                    }
                }
                this.compileExpression(node.left);
                this.compileExpression(node.right);
                this.emit(op);
                break;
            }

            case 'LogicalExpression': {
                let jumpOp;
                if (node.operator === '&&') jumpOp = OP.JMP_FALSE;
                else if (node.operator === '||') jumpOp = OP.JMP_TRUE;
                else if (node.operator === '??') jumpOp = OP.JMP_NNULL;
                else throw new CompileError('unsupported logical operator: ' + node.operator);

                this.compileExpression(node.left);
                this.emit(OP.DUP);
                const jEnd = this.emit(jumpOp, 0);
                this.emit(OP.POP);
                this.compileExpression(node.right);
                this.patch(jEnd, this.here());
                break;
            }

            case 'UnaryExpression': {
                const op = UNARY_OPS[node.operator];
                if (op === undefined) {
                    throw new CompileError('unsupported unary operator: ' + node.operator);
                }
                this.compileExpression(node.argument);
                this.emit(op);
                break;
            }

            case 'AwaitExpression': {
                this.compileExpression(node.argument);
                this.emit(OP.AWAIT);
                break;
            }

            case 'UpdateExpression': {
                const arg = node.argument;
                const one = this.constIndex(1);
                const binOp = node.operator === '++' ? OP.ADD : OP.SUB;
                if (arg.type === 'Identifier') {
                    const name = this.nameIndex(arg.name);
                    if (node.prefix) {
                        // ++x  ->  x = +x + 1 (leaves new value)
                        this.emit(OP.LOAD, name);
                        this.emit(OP.POS);
                        this.emit(OP.PUSH, one);
                        this.emit(binOp);
                        this.emit(OP.DUP);
                        this.emit(OP.STORE, name);
                    } else {
                        // x++  ->  leaves old value, then stores new value
                        this.emit(OP.LOAD, name);
                        this.emit(OP.DUP);
                        this.emit(OP.POS);
                        this.emit(OP.PUSH, one);
                        this.emit(binOp);
                        this.emit(OP.STORE, name);
                    }
                    break;
                }
                if (arg.type === 'MemberExpression') {
                    // Evaluate receiver and computed key once; use hidden temps.
                    const tmpObj = this.freshTempName();
                    const tmpOld = this.freshTempName();
                    const tmpNew = this.freshTempName();
                    const tmpKey = arg.computed ? this.freshTempName() : null;
                    this.compileExpression(arg.object);
                    this.emit(OP.BIND, this.nameIndex(tmpObj));
                    if (arg.computed) {
                        this.compileExpression(arg.property);
                        this.emit(OP.BIND, this.nameIndex(tmpKey));
                        this.emit(OP.LOAD, this.nameIndex(tmpObj));
                        this.emit(OP.LOAD, this.nameIndex(tmpKey));
                        this.emit(OP.GET_ELEM);
                    } else {
                        if (arg.property.type !== 'Identifier') {
                            throw new CompileError('unsupported property: ' + arg.property.type);
                        }
                        this.emit(OP.LOAD, this.nameIndex(tmpObj));
                        this.emit(OP.GET_PROP, this.nameIndex(arg.property.name));
                    }
                    this.emit(OP.DUP);
                    this.emit(OP.BIND, this.nameIndex(tmpOld));
                    this.emit(OP.POS);
                    this.emit(OP.PUSH, one);
                    this.emit(binOp);
                    this.emit(OP.BIND, this.nameIndex(tmpNew));
                    this.emit(OP.LOAD, this.nameIndex(tmpObj));
                    if (arg.computed) {
                        this.emit(OP.LOAD, this.nameIndex(tmpKey));
                        this.emit(OP.LOAD, this.nameIndex(tmpNew));
                        this.emit(OP.SET_ELEM);
                    } else {
                        this.emit(OP.LOAD, this.nameIndex(tmpNew));
                        this.emit(OP.SET_PROP, this.nameIndex(arg.property.name));
                    }
                    this.emit(OP.POP); // discard assignment value
                    this.emit(OP.LOAD, this.nameIndex(node.prefix ? tmpNew : tmpOld));
                    break;
                }
                throw new CompileError('unsupported update target: ' + arg.type);
            }

            case 'AssignmentExpression':
                this.compileAssignment(node);
                break;

            case 'ConditionalExpression': {
                this.compileExpression(node.test);
                const jFalse = this.emit(OP.JMP_FALSE, 0);
                this.compileExpression(node.consequent);
                const jEnd = this.emit(OP.JMP, 0);
                this.patch(jFalse, this.here());
                this.compileExpression(node.alternate);
                this.patch(jEnd, this.here());
                break;
            }

            case 'SequenceExpression': {
                const exprs = node.expressions;
                for (let i = 0; i < exprs.length; i++) {
                    this.compileExpression(exprs[i]);
                    if (i < exprs.length - 1) this.emit(OP.POP);
                }
                break;
            }

            case 'CallExpression':
                this.compileCall(node);
                break;

            case 'NewExpression': {
                this.compileExpression(node.callee);
                if (this.hasSpread(node.arguments)) {
                    this.compileArgList(node.arguments);
                    this.emit(OP.NEW_SPREAD);
                } else {
                    this.compileArguments(node.arguments);
                    this.emit(OP.NEW, node.arguments.length);
                }
                break;
            }

            case 'MemberExpression':
                if (node.object.type === 'Super') {
                    this.emitSuperBase();
                    if (node.computed) {
                        this.compileExpression(node.property);
                        this.emit(OP.GET_ELEM);
                    } else {
                        if (node.property.type !== 'Identifier') {
                            throw new CompileError('unsupported property: ' + node.property.type);
                        }
                        this.emit(OP.GET_PROP, this.nameIndex(node.property.name));
                    }
                } else {
                    this.compileMemberRead(node);
                }
                break;

            case 'ChainExpression': {
                const jumps = [];
                this.compileChain(node.expression, jumps);
                const end = this.here();
                for (const p of jumps) this.patch(p, end);
                break;
            }

            case 'ObjectExpression': {
                this.emit(OP.NEW_OBJ);
                for (const prop of node.properties) {
                    if (prop.type === 'SpreadElement') {
                        this.compileExpression(prop.argument);
                        this.emit(OP.OBJ_SPREAD);
                        continue;
                    }
                    if (prop.type !== 'Property') {
                        throw new CompileError('unsupported object literal element: ' + prop.type);
                    }
                    if (prop.kind !== 'init') {
                        throw new CompileError('getter/setter properties not supported yet');
                    }
                    this.emit(OP.DUP);
                    if (prop.computed) {
                        this.compileExpression(prop.key);
                        this.compileExpression(prop.value);
                        this.emit(OP.SET_ELEM);
                        this.emit(OP.POP);
                    } else {
                        const key = this.staticPropertyKey(prop.key);
                        this.compileExpression(prop.value);
                        this.emit(OP.SET_PROP, this.nameIndex(key));
                        this.emit(OP.POP);
                    }
                }
                break;
            }

            case 'ArrayExpression': {
                const hasSpread = node.elements.some(function (el) {
                    return el && el.type === 'SpreadElement';
                });
                const hasHole = node.elements.some(function (el) { return el === null; });
                if (!hasSpread && !hasHole) {
                    for (const el of node.elements) this.compileExpression(el);
                    this.emit(OP.NEW_ARR, node.elements.length);
                    break;
                }
                this.emit(OP.NEW_ARR, 0);
                for (const el of node.elements) {
                    if (el === null) {
                        this.emit(OP.ARR_HOLE);
                    } else if (el.type === 'SpreadElement') {
                        this.compileExpression(el.argument);
                        this.emit(OP.ARR_SPREAD);
                    } else {
                        this.compileExpression(el);
                        this.emit(OP.ARR_APPEND);
                    }
                }
                break;
            }

            case 'FunctionExpression':
            case 'ArrowFunctionExpression': {
                const descIdx = this.queueFunction(node);
                this.emit(OP.MK_FUNC, descIdx);
                break;
            }

            case 'ClassExpression':
                this.compileClass(node);
                break;

            case 'MetaProperty': {
                if (node.meta && node.meta.name === 'new' && node.property && node.property.name === 'target') {
                    this.emit(OP.NEW_TARGET);
                    break;
                }
                throw new CompileError('unsupported meta property: ' + (node.meta && node.meta.name) + '.' + (node.property && node.property.name));
            }

            default:
                throw new CompileError('unsupported expression: ' + node.type);
        }
    }

    hasSpread(args) {
        for (const arg of args) {
            if (arg.type === 'SpreadElement') return true;
        }
        return false;
    }

    compileArguments(args) {
        for (const arg of args) {
            if (arg.type === 'SpreadElement') {
                throw new CompileError('internal: spread argument not handled');
            }
            this.compileExpression(arg);
        }
    }

    // Build an arguments array on the stack (handles spreads):
    //   stack [...] -> [..., argsArray]
    compileArgList(args) {
        this.emit(OP.NEW_ARR, 0);
        for (const arg of args) {
            if (arg.type === 'SpreadElement') {
                this.compileExpression(arg.argument);
                this.emit(OP.ARR_SPREAD);
            } else {
                this.compileExpression(arg);
                this.emit(OP.ARR_APPEND);
            }
        }
    }

    compileMemberRead(node) {
        this.compileExpression(node.object);
        if (node.computed) {
            this.compileExpression(node.property);
            this.emit(OP.GET_ELEM);
        } else {
            if (node.property.type !== 'Identifier') {
                throw new CompileError('unsupported property: ' + node.property.type);
            }
            this.emit(OP.GET_PROP, this.nameIndex(node.property.name));
        }
    }

    compileCall(node) {
        const callee = node.callee;
        const spread = this.hasSpread(node.arguments);
        if (callee.type === 'Super') {
            this.emit(OP.LOAD, this.nameIndex(HIDDEN_SUPER));
            if (spread) {
                this.compileArgList(node.arguments);
                this.emit(OP.SUPER_CALL_SPREAD);
            } else {
                this.compileArguments(node.arguments);
                this.emit(OP.SUPER_CALL, node.arguments.length);
            }
            return;
        }
        if (callee.type === 'MemberExpression' && callee.object.type === 'Super') {
            this.emit(OP.THIS);
            this.emitSuperBase();
            if (callee.computed) {
                this.compileExpression(callee.property);
                this.emit(OP.GET_ELEM);
            } else {
                if (callee.property.type !== 'Identifier') {
                    throw new CompileError('unsupported property: ' + callee.property.type);
                }
                this.emit(OP.GET_PROP, this.nameIndex(callee.property.name));
            }
            if (spread) {
                this.compileArgList(node.arguments);
                this.emit(OP.CALL_METHOD_SPREAD);
            } else {
                this.compileArguments(node.arguments);
                this.emit(OP.CALL_METHOD, node.arguments.length);
            }
            return;
        }
        if (callee.type === 'MemberExpression') {
            // Method call: keep `this` = receiver object.
            this.compileExpression(callee.object);
            this.emit(OP.DUP);
            if (callee.computed) {
                this.compileExpression(callee.property);
                this.emit(OP.GET_ELEM);
            } else {
                if (callee.property.type !== 'Identifier') {
                    throw new CompileError('unsupported property: ' + callee.property.type);
                }
                this.emit(OP.GET_PROP, this.nameIndex(callee.property.name));
            }
            if (spread) {
                this.compileArgList(node.arguments);
                this.emit(OP.CALL_METHOD_SPREAD);
            } else {
                this.compileArguments(node.arguments);
                this.emit(OP.CALL_METHOD, node.arguments.length);
            }
        } else {
            this.compileExpression(callee);
            if (spread) {
                this.compileArgList(node.arguments);
                this.emit(OP.CALL_SPREAD);
            } else {
                this.compileArguments(node.arguments);
                this.emit(OP.CALL, node.arguments.length);
            }
        }
    }

    // Optional chaining: evaluates the whole chain; any nullish optional link
    // short-circuits to undefined by jumping to the shared chain end.
    compileChain(node, jumps) {
        switch (node.type) {
            case 'ChainExpression':
                this.compileChain(node.expression, jumps);
                return;

            case 'MemberExpression':
                this.compileChain(node.object, jumps);
                if (node.optional) this.emitOptionalCheck(jumps);
                if (node.computed) {
                    this.compileExpression(node.property);
                    this.emit(OP.GET_ELEM);
                } else {
                    if (node.property.type !== 'Identifier') {
                        throw new CompileError('unsupported property: ' + node.property.type);
                    }
                    this.emit(OP.GET_PROP, this.nameIndex(node.property.name));
                }
                return;

            case 'CallExpression': {
                const callee = node.callee;
                const spread = this.hasSpread(node.arguments);
                if (callee.type === 'MemberExpression') {
                    this.compileChain(callee.object, jumps);
                    if (callee.optional) this.emitOptionalCheck(jumps);
                    this.emit(OP.DUP);
                    if (callee.computed) {
                        this.compileExpression(callee.property);
                        this.emit(OP.GET_ELEM);
                    } else {
                        if (callee.property.type !== 'Identifier') {
                            throw new CompileError('unsupported property: ' + callee.property.type);
                        }
                        this.emit(OP.GET_PROP, this.nameIndex(callee.property.name));
                    }
                    // stack: [receiver, fn]
                    if (node.optional) {
                        this.emit(OP.DUP);
                        const jCont = this.emit(OP.JMP_NNULL, 0);
                        this.emit(OP.POP); // fn
                        this.emit(OP.POP); // receiver
                        this.emit(OP.PUSH, this.constIndex(undefined));
                        jumps.push(this.emit(OP.JMP, 0));
                        this.patch(jCont, this.here());
                    }
                    if (spread) {
                        this.compileArgList(node.arguments);
                        this.emit(OP.CALL_METHOD_SPREAD);
                    } else {
                        this.compileArguments(node.arguments);
                        this.emit(OP.CALL_METHOD, node.arguments.length);
                    }
                } else {
                    this.compileChain(callee, jumps);
                    if (node.optional) this.emitOptionalCheck(jumps);
                    if (spread) {
                        this.compileArgList(node.arguments);
                        this.emit(OP.CALL_SPREAD);
                    } else {
                        this.compileArguments(node.arguments);
                        this.emit(OP.CALL, node.arguments.length);
                    }
                }
                return;
            }

            default:
                this.compileExpression(node);
        }
    }

    emitOptionalCheck(jumps) {
        this.emit(OP.DUP);
        const jCont = this.emit(OP.JMP_NNULL, 0);
        this.emit(OP.POP);
        this.emit(OP.PUSH, this.constIndex(undefined));
        jumps.push(this.emit(OP.JMP, 0));
        this.patch(jCont, this.here());
    }

    emitSuperBase() {
        this.emit(OP.LOAD, this.nameIndex(HIDDEN_SUPER));
        if (!this.currentSuperStatic) {
            this.emit(OP.GET_PROP, this.nameIndex('prototype'));
        }
    }

    // Class <=> constructor function + prototype methods + inheritance links.
    // Leaves the constructor function on the stack.
    compileClass(node) {
        const body = node.body.body;
        let ctorMethod = null;
        const methods = [];
        for (const el of body) {
            if (el.type !== 'MethodDefinition') {
                throw new CompileError('unsupported class element: ' + el.type);
            }
            if (el.computed) {
                throw new CompileError('computed class method names not supported yet');
            }
            if (el.kind === 'constructor') {
                ctorMethod = el;
                continue;
            }
            if (el.kind !== 'method' && el.kind !== 'get' && el.kind !== 'set') {
                throw new CompileError('unsupported class method kind: ' + el.kind);
            }
            methods.push(el);
        }

        // Class scope: holds hidden superclass / derived prototype bindings that
        // method closures capture.
        this.emit(OP.SCOPE_ENTER);
        this.scopeDepth++;

        if (node.superClass) this.compileExpression(node.superClass);
        else this.emit(OP.PUSH, this.constIndex(undefined));
        this.emit(OP.BIND, this.nameIndex(HIDDEN_SUPER));

        const isDerived = !!node.superClass;
        const ctorNode = ctorMethod ? ctorMethod.value : this.makeDefaultConstructor(isDerived);
        const ctorDesc = this.queueFunction(ctorNode, false);
        this.emit(OP.MK_FUNC, ctorDesc); // [ctor]
        if (node.id) this.emit(OP.SET_FUNC_NAME, this.nameIndex(node.id.name));

        // Hidden binding to ctor.prototype for native-superclass construction.
        this.emit(OP.DUP);
        this.emit(OP.GET_PROP, this.nameIndex('prototype'));
        this.emit(OP.BIND, this.nameIndex(HIDDEN_PROTO)); // [ctor]

        if (node.id) {
            this.emit(OP.DUP);
            this.emit(OP.BIND, this.nameIndex(node.id.name)); // [ctor]
        }

        if (isDerived) {
            this.emit(OP.LOAD, this.nameIndex(HIDDEN_SUPER));
            this.emit(OP.CLASS_EXTEND); // [ctor]
        }

        for (const el of methods) {
            const key = this.staticPropertyKey(el.key);
            const keyIdx = this.nameIndex(key);
            const isStatic = !!el.static;
            this.emit(OP.DUP); // [ctor, ctor]
            if (!isStatic) {
                this.emit(OP.GET_PROP, this.nameIndex('prototype')); // [ctor, target]
            }
            const mdesc = this.queueFunction(el.value, isStatic);
            this.emit(OP.MK_FUNC, mdesc); // [ctor, target, fn]
            if (el.kind === 'get' || el.kind === 'set') {
                this.emit(OP.DEF_ACCESSOR, keyIdx, el.kind === 'get' ? 0 : 1);
            } else {
                this.emit(OP.DEF_METHOD, keyIdx);
            }
        }

        this.scopeDepth--;
        this.emit(OP.SCOPE_EXIT); // [ctor]
    }

    // Synthetic constructor AST used when a class has no explicit constructor.
    makeDefaultConstructor(isDerived) {
        if (!isDerived) {
            return {
                type: 'FunctionExpression',
                id: null,
                params: [],
                body: { type: 'BlockStatement', body: [] },
                generator: false,
                async: false,
                expression: false
            };
        }
        const restName = '\u0000rest';
        return {
            type: 'FunctionExpression',
            id: null,
            generator: false,
            async: false,
            expression: false,
            params: [{ type: 'RestElement', argument: { type: 'Identifier', name: restName } }],
            body: {
                type: 'BlockStatement',
                body: [{
                    type: 'ExpressionStatement',
                    expression: {
                        type: 'CallExpression',
                        optional: false,
                        callee: { type: 'Super' },
                        arguments: [{ type: 'SpreadElement', argument: { type: 'Identifier', name: restName } }]
                    }
                }]
            }
        };
    }

    compileAssignment(node) {
        const left = node.left;
        if (node.operator === '=') {
            if (left.type === 'ObjectPattern' || left.type === 'ArrayPattern') {
                // Destructuring assignment: result is the RHS value.
                this.compileExpression(node.right);
                this.emit(OP.DUP);
                this.compilePattern(left, 'assign');
            } else if (left.type === 'Identifier') {
                this.compileExpression(node.right);
                this.emit(OP.DUP);
                this.emit(OP.STORE, this.nameIndex(left.name));
            } else if (left.type === 'MemberExpression') {
                this.compileExpression(left.object);
                if (left.computed) {
                    this.compileExpression(left.property);
                    this.compileExpression(node.right);
                    this.emit(OP.SET_ELEM);
                } else {
                    this.compileExpression(node.right);
                    this.emit(OP.SET_PROP, this.nameIndex(left.property.name));
                }
            } else {
                throw new CompileError('unsupported assignment target: ' + left.type);
            }
            return;
        }

        const baseOp = node.operator.slice(0, -1);
        if (baseOp === '&&' || baseOp === '||' || baseOp === '??') {
            throw new CompileError('logical assignment not supported yet');
        }
        const binOp = BINARY_OPS[baseOp];
        if (binOp === undefined) {
            throw new CompileError('unsupported assignment operator: ' + node.operator);
        }

        if (left.type === 'Identifier') {
            const name = this.nameIndex(left.name);
            this.emit(OP.LOAD, name);
            this.compileExpression(node.right);
            this.emit(binOp);
            this.emit(OP.DUP);
            this.emit(OP.STORE, name);
        } else if (left.type === 'MemberExpression') {
            if (left.computed) {
                this.compileExpression(left.object);
                this.compileExpression(left.property);
                this.emit(OP.DUP2);
                this.emit(OP.GET_ELEM);
                this.compileExpression(node.right);
                this.emit(binOp);
                this.emit(OP.SET_ELEM);
            } else {
                this.compileExpression(left.object);
                this.emit(OP.DUP);
                this.emit(OP.GET_PROP, this.nameIndex(left.property.name));
                this.compileExpression(node.right);
                this.emit(binOp);
                this.emit(OP.SET_PROP, this.nameIndex(left.property.name));
            }
        } else {
            throw new CompileError('unsupported assignment target: ' + left.type);
        }
    }
}

function compile(source, options) {
    const opts = options || {};
    // UTF-8 BOM: Node tolerates it in source files, acorn does not.
    if (source.charCodeAt(0) === 0xFEFF) source = source.slice(1);
    // Hashbang: kept aside so the generated artifact can preserve it.
    let shebang = '';
    const sbMatch = /^#!([^\r\n]*)/.exec(source);
    if (sbMatch) shebang = sbMatch[0];

    let ast;
    try {
        ast = acorn.parse(source, {
            ecmaVersion: 2022,
            sourceType: 'script',
            allowHashBang: true,
            // Node CommonJS modules allow `return` at the top level (the module
            // body is wrapped in a function); the VM entry frame is a function too.
            allowReturnOutsideFunction: true,
            locations: false
        });
    } catch (e) {
        // Give ES module syntax a clear message instead of a raw parse error.
        let moduleParses = false;
        try {
            acorn.parse(source, {
                ecmaVersion: 2022,
                sourceType: 'module',
                allowHashBang: true,
                locations: false
            });
            moduleParses = true;
        } catch (e2) { /* real syntax error */ }
        if (moduleParses || /\b(import|export)\b/.test(e.message)) {
            throw new CompileError('ES module syntax (import/export) is not supported; compile CommonJS code instead');
        }
        throw new CompileError('parse error: ' + e.message);
    }
    precheck(ast);
    // Protection configuration: explicit `protection` object when called
    // through build(), otherwise derive everything from `obfuscate`.
    const prot = opts.protection || {
        identifierRenaming: !!opts.obfuscate,
        hashCompare: !!opts.obfuscate,
        deadCode: !!opts.obfuscate,
        deadCodeLevel: 1,
        deadCodeFnBudget: 8
    };
    if (prot.identifierRenaming) renameIdentifiers(ast);
    if (prot.deadCode) injectDeadCode(ast, prot.deadCodeLevel, prot.deadCodeFnBudget);
    const compiler = new Compiler({ protection: prot });
    const compiled = compiler.compileProgram(ast);
    compiled.shebang = shebang;
    return compiled;
}

module.exports = { compile, CompileError };
