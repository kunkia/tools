// Differential test fixtures.
//
// Each entry: { src, phase, reject?, files? }
//   phase   — the implementation phase from which this case must pass (see docs/PLAN.md)
//   reject  — true if the compiler must reject it at compile time (never silently emit)
//   files   — extra files written next to the fixture (for require() tests)
//
// Fixtures migrated from KrakVm/tests/diff.test.js are marked "KrakVm".

function manyVars(n) {
    const lines = [];
    for (let i = 0; i < n; i++) lines.push('var v' + i + ' = ' + i + ';');
    for (let i = 0; i < n; i++) lines.push('console.log(v' + i + ');');
    return lines.join('\n');
}

module.exports = {

    // ---------------------------------------------------------------- P1
    // Core: literals, variables, arithmetic, control flow, functions, closures.

    'arith': {
        phase: 1,
        src: `
var a = 10, b = 20;
console.log(a + b);
console.log(a - b);
console.log(a * b);
console.log(b / a);
console.log(b % a);
console.log(a < b, a > b, a === b, a !== b);
`
    },

    'strings-ascii': {
        phase: 1,
        src: `
var s = "hello world";
console.log(s);
console.log(s.length);
console.log(s + "!");
`
    },

    'strings-unicode': {
        phase: 1,
        src: `
var s = "中文测试";
console.log(s);
console.log(s.length);
var mixed = "价格 100 元";
console.log(mixed);
`
    },

    'loop-basic': {
        phase: 1,
        src: `
var s = 0;
for (var i = 0; i < 5; i++) { s = s + i; }
console.log(s);
`
    },

    'loop-with-function': {
        phase: 1,
        src: `
function double(x) { return x * 2; }
var items = [1, 3, 12];
for (var i = 0; i < items.length; i++) {
    console.log(double(items[i]));
}
`
    },

    'nested-function-calls': {
        phase: 1,
        src: `
function add(a, b) { return a + b; }
function mul(a, b) { return a * b; }
function calc(a, b) { return add(mul(a, b), add(a, b)); }
console.log(calc(3, 4));
console.log(calc(10, 2));
`
    },

    'closure': {
        phase: 1,
        src: `
function makeCounter() {
    var n = 0;
    return function () { n = n + 1; return n; };
}
var c = makeCounter();
console.log(c());
console.log(c());
console.log(c());
`
    },

    'closure-shared-state': {
        phase: 1,
        src: `
function makePair() {
    var n = 0;
    return {
        inc: function () { n = n + 1; return n; },
        get: function () { return n; }
    };
}
var p = makePair();
p.inc(); p.inc();
console.log(p.get());
var q = makePair();
console.log(q.get());
`
    },

    'while-dowhile': {
        phase: 1,
        src: `
var i = 0;
while (i < 3) { console.log(i); i++; }
var j = 0;
do { console.log("do" + j); j++; } while (j < 2);
`
    },

    'break-continue': {
        phase: 1,
        src: `
for (var i = 0; i < 10; i++) {
    if (i === 3) continue;
    if (i === 6) break;
    console.log(i);
}
`
    },

    'ternary-logical': {
        phase: 1,
        src: `
var a = 5;
console.log(a > 3 ? "big" : "small");
console.log(a > 3 && a < 10);
console.log(a < 3 || a > 4);
console.log(!false);
`
    },

    'recursion': {
        phase: 1,
        src: `
function fact(n) {
    if (n <= 1) return 1;
    return n * fact(n - 1);
}
console.log(fact(5));
console.log(fact(10));
`
    },

    'typeof-instanceof': {
        phase: 1,
        src: `
console.log(typeof 1);
console.log(typeof "s");
console.log(typeof true);
console.log(typeof undefined);
console.log(typeof {});
var d = new Date(0);
console.log(d instanceof Date);
`
    },

    'global-access': {
        phase: 1,
        src: `
console.log(typeof console);
console.log(typeof Math);
console.log(typeof JSON);
`
    },

    'many-variables': {
        phase: 1,
        // KrakVm's register VM capped at 196 slots; the scope-chain VM must not.
        src: manyVars(300)
    },

    'function-as-value': {
        phase: 1,
        src: `
function double(x) { return x * 2; }
var f = double;
console.log(f(21));
var arr = [1, 2, 3];
console.log(arr.map(double).join(","));
`
    },

    'arguments-object': {
        phase: 1,
        src: `
function sum() {
    var t = 0;
    for (var i = 0; i < arguments.length; i++) t += arguments[i];
    return t;
}
console.log(sum(1, 2, 3));
console.log(sum());
`
    },

    'hoisting': {
        phase: 1,
        src: `
console.log(typeof later);
function later() { return 1; }
var v = typeof notYet;
console.log(v);
var notYet = 5;
console.log(notYet);
`
    },

    // ---------------------------------------------------------------- P2
    // Objects, arrays, properties, this, new, prototype chain.

    'objects': {
        phase: 2,
        src: `
var o = { name: "test", value: 42 };
console.log(o.name);
console.log(o.value);
o.value = 100;
console.log(o.value);
o.extra = "added";
console.log(o.extra);
`
    },

    'arrays': {
        phase: 2,
        src: `
var arr = [1, 2, 3];
console.log(arr.length);
arr.push(4);
console.log(arr.length);
console.log(arr[0]);
console.log(arr[3]);
for (var i = 0; i < arr.length; i++) { console.log(arr[i]); }
`
    },

    'array-methods': {
        phase: 2,
        src: `
var arr = [1, 2, 3, 4];
var doubled = arr.map(function (x) { return x * 2; });
console.log(doubled[0], doubled[1], doubled[2], doubled[3]);
var evens = arr.filter(function (x) { return x % 2 === 0; });
console.log(evens.length);
console.log(evens[0]);
console.log(arr.reduce(function (a, b) { return a + b; }, 0));
console.log(arr.forEach(function (x) { console.log("fe " + x); }) === undefined);
`
    },

    'string-methods': {
        phase: 2,
        src: `
var s = "Hello World";
console.log(s.toUpperCase());
console.log(s.toLowerCase());
console.log(s.indexOf("World"));
console.log(s.substring(0, 5));
console.log(s.split(" ").length);
console.log(s.replace("World", "There"));
console.log(s.trim());
`
    },

    'math-json': {
        phase: 2,
        src: `
console.log(Math.max(1, 5, 3));
console.log(Math.floor(3.7));
console.log(Math.round(3.5));
console.log(JSON.stringify({ a: 1 }));
console.log(JSON.parse('{"b":2}').b);
console.log(parseInt("42", 10));
`
    },

    'object-methods': {
        phase: 2,
        src: `
var o = {
    n: 10,
    get: function () { return this.n; },
    add: function (x) { this.n = this.n + x; return this.n; }
};
console.log(o.get());
console.log(o.add(5));
console.log(o.n);
console.log(Object.keys(o).length);
`
    },

    'this-binding': {
        phase: 2,
        src: `
var obj = {
    name: "obj",
    regular: function () { return this.name; },
    arrow: () => "arrow"
};
console.log(obj.regular());
console.log(obj.arrow());

var detached = obj.regular;
console.log(typeof detached);
`
    },

    'constructor-new': {
        phase: 2,
        src: `
function Point(x, y) {
    this.x = x;
    this.y = y;
}
Point.prototype.sum = function () { return this.x + this.y; };
var p = new Point(3, 4);
console.log(p.x, p.y);
console.log(p.sum());
console.log(p instanceof Point);
`
    },

    'prototype-chain': {
        phase: 2,
        src: `
function Base() { this.kind = "base"; }
Base.prototype.describe = function () { return "I am " + this.kind; };
function Derived() { this.kind = "derived"; }
Derived.prototype = Object.create(Base.prototype);
Derived.prototype.constructor = Derived;
var d = new Derived();
console.log(d.describe());
console.log(d instanceof Base);
console.log(d instanceof Derived);
`
    },

    'computed-property': {
        phase: 2,
        src: `
var key = "dynamic";
var o = {};
o[key] = 42;
console.log(o.dynamic);
console.log(o["dyn" + "amic"]);
var arr = [];
arr[2] = "third";
console.log(arr.length);
console.log(arr[2]);
`
    },

    // ---------------------------------------------------------------- P3
    // Exceptions.

    'try-catch': {
        phase: 3,
        src: `
try {
    throw new Error("boom");
} catch (e) {
    console.log("caught: " + e.message);
}
console.log("after");
`
    },

    'try-catch-no-throw': {
        phase: 3,
        src: `
try {
    console.log("in try");
} catch (e) {
    console.log("should not run");
}
console.log("after");
`
    },

    'try-finally': {
        phase: 3,
        src: `
try {
    console.log("try body");
} finally {
    console.log("finally body");
}
console.log("after");
`
    },

    'try-catch-finally': {
        phase: 3,
        src: `
try {
    throw new Error("x");
} catch (e) {
    console.log("caught " + e.message);
} finally {
    console.log("finally");
}
console.log("after");
`
    },

    'try-catch-nested': {
        phase: 3,
        src: `
try {
    try {
        throw new Error("inner");
    } catch (e1) {
        console.log("inner caught " + e1.message);
        throw new Error("outer");
    }
} catch (e2) {
    console.log("outer caught " + e2.message);
}
console.log("done");
`
    },

    'try-in-loop': {
        phase: 3,
        src: `
for (var i = 0; i < 3; i++) {
    try {
        if (i === 1) throw new Error("skip " + i);
        console.log("ok " + i);
    } catch (e) {
        console.log("caught " + e.message);
    }
}
`
    },

    'try-with-return': {
        phase: 3,
        src: `
function f(x) {
    try {
        if (x === 0) throw new Error("zero");
        return "positive";
    } catch (e) {
        return "caught";
    } finally {
        console.log("finally ran");
    }
}
console.log(f(1));
console.log(f(0));
`
    },

    'finally-with-return': {
        phase: 3,
        src: `
function f() {
    try {
        return "from try";
    } finally {
        console.log("finally before return");
    }
}
console.log(f());
`
    },

    'break-out-of-try': {
        phase: 3,
        src: `
for (var i = 0; i < 5; i++) {
    try {
        if (i === 2) break;
        console.log("i=" + i);
    } finally {
        console.log("fin " + i);
    }
}
console.log("after loop");
`
    },

    'continue-out-of-try': {
        phase: 3,
        src: `
for (var i = 0; i < 4; i++) {
    try {
        if (i % 2 === 1) continue;
        console.log("even " + i);
    } finally {
        console.log("fin " + i);
    }
}
`
    },

    'throw-rethrow': {
        phase: 3,
        src: `
function f() {
    try {
        throw new Error("original");
    } catch (e) {
        throw new Error("wrapped: " + e.message);
    }
}
try {
    f();
} catch (e) {
    console.log(e.message);
}
`
    },

    'throw-non-error': {
        phase: 3,
        src: `
try { throw "a string"; } catch (e) { console.log(typeof e, e); }
try { throw { code: 42 }; } catch (e) { console.log(e.code); }
try { throw null; } catch (e) { console.log(e === null); }
`
    },

    'null-property-access': {
        phase: 3,
        // Real JS throws TypeError; the VM must too, otherwise try/catch is useless.
        src: `
var x = null;
try { console.log(x.length); } catch (e) { console.log("caught: " + e.constructor.name); }
var u;
try { console.log(u.foo); } catch (e) { console.log("caught undefined"); }
console.log("after");
`
    },

    // ---------------------------------------------------------------- P4
    // Modern syntax.

    'destructuring-object': {
        phase: 4,
        src: `
var { a, b } = { a: 1, b: 2 };
console.log(a, b);
var { x, y = 10 } = { x: 5 };
console.log(x, y);
var { p: renamed } = { p: "value" };
console.log(renamed);
`
    },

    'destructuring-array': {
        phase: 4,
        src: `
var [first, second] = [1, 2, 3];
console.log(first, second);
var [, skip, third] = [1, 2, 3];
console.log(skip, third);
var [head, ...tail] = [1, 2, 3, 4];
console.log(head, tail.length, tail[0]);
`
    },

    'destructuring-nested': {
        phase: 4,
        src: `
var { user: { name, age } } = { user: { name: "n", age: 3 } };
console.log(name, age);
var [{ id }, other] = [{ id: 7 }, "x"];
console.log(id, other);
`
    },

    'destructuring-params': {
        phase: 4,
        src: `
function f({ a, b }) { return a + b; }
console.log(f({ a: 1, b: 2 }));
function g([x, y]) { return x * y; }
console.log(g([3, 4]));
`
    },

    'spread-array': {
        phase: 4,
        src: `
var a = [1, 2];
var b = [...a, 3];
console.log(b.length, b[0], b[2]);
var c = [...a, ...b];
console.log(c.length);
`
    },

    'spread-call': {
        phase: 4,
        src: `
function sum(x, y, z) { return x + y + z; }
var args = [1, 2, 3];
console.log(sum(...args));
console.log(sum(...[4, 5, 6]));
`
    },

    'spread-object': {
        phase: 4,
        src: `
var base = { a: 1, b: 2 };
var extended = { ...base, b: 20, c: 3 };
console.log(extended.a, extended.b, extended.c);
`
    },

    'rest-params': {
        phase: 4,
        src: `
function f(first, ...rest) {
    return first + ":" + rest.length;
}
console.log(f(1));
console.log(f(1, 2, 3));
`
    },

    'default-params': {
        phase: 4,
        src: `
function f(a, b = 10) { return a + b; }
console.log(f(1));
console.log(f(1, 2));
console.log(f(1, undefined));
`
    },

    'template-literal': {
        phase: 4,
        src: `
var name = "world";
var n = 42;
console.log(\`hello \${name}\`);
console.log(\`n is \${n}\`);
console.log(\`sum \${1 + 2}\`);
console.log(\`multi
line\`);
`
    },

    'for-of-array': {
        phase: 4,
        src: `
var arr = [1, 2, 3];
for (const x of arr) { console.log(x); }
var total = 0;
for (const x of arr) { total += x; }
console.log(total);
`
    },

    'for-of-string': {
        phase: 4,
        src: `
var out = [];
for (const ch of "abc") { out.push(ch); }
console.log(out.join("-"));
`
    },

    'for-of-map': {
        phase: 4,
        src: `
var m = new Map();
m.set("a", 1);
m.set("b", 2);
for (const [k, v] of m) { console.log(k + "=" + v); }
`
    },

    'for-in-object': {
        phase: 4,
        src: `
var o = { a: 1, b: 2, c: 3 };
var keys = [];
for (const k in o) { keys.push(k); }
console.log(keys.sort().join(","));
`
    },

    'switch': {
        phase: 4,
        src: `
function classify(n) {
    switch (n) {
        case 1: return "one";
        case 2: return "two";
        default: return "many";
    }
}
console.log(classify(1));
console.log(classify(2));
console.log(classify(9));

function fallthrough(n) {
    var out = "";
    switch (n) {
        case 1: out += "1";
        case 2: out += "2"; break;
        case 3: out += "3";
    }
    return out;
}
console.log(fallthrough(1));
console.log(fallthrough(3));
`
    },

    'nullish-coalescing': {
        phase: 4,
        src: `
var a = null;
var b = undefined;
var c = 0;
console.log(a ?? "default");
console.log(b ?? "default");
console.log(c ?? "default");
console.log(c || "or-default");
`
    },

    'optional-chaining': {
        phase: 4,
        src: `
var o = { a: { b: { c: 42 } } };
console.log(o?.a?.b?.c);
console.log(o?.x?.y);
var n = null;
console.log(n?.value);
`
    },

    // ---------------------------------------------------------------- P5
    // Classes.

    'class-basic': {
        phase: 5,
        src: `
class Point {
    constructor(x, y) { this.x = x; this.y = y; }
    sum() { return this.x + this.y; }
}
var p = new Point(3, 4);
console.log(p.x, p.y);
console.log(p.sum());
console.log(p instanceof Point);
`
    },

    'class-methods': {
        phase: 5,
        src: `
class Counter {
    constructor() { this.n = 0; }
    inc() { this.n++; return this; }
    get value() { return this.n; }
}
var c = new Counter();
c.inc().inc().inc();
console.log(c.value);
`
    },

    'class-static': {
        phase: 5,
        src: `
class Util {
    static double(x) { return x * 2; }
    static create() { return new Util(); }
}
console.log(Util.double(21));
console.log(Util.create() instanceof Util);
`
    },

    'class-getter-setter': {
        phase: 5,
        src: `
class Temp {
    constructor() { this._c = 0; }
    get celsius() { return this._c; }
    set celsius(v) { this._c = v; }
    get fahrenheit() { return this._c * 9 / 5 + 32; }
}
var t = new Temp();
t.celsius = 100;
console.log(t.celsius);
console.log(t.fahrenheit);
`
    },

    'class-inherit': {
        phase: 5,
        src: `
class Animal {
    constructor(name) { this.name = name; }
    speak() { return this.name + " makes a sound"; }
}
class Dog extends Animal {
    constructor(name) { super(name); }
    speak() { return super.speak() + " (woof)"; }
}
var d = new Dog("Rex");
console.log(d.speak());
console.log(d.name);
console.log(d instanceof Animal);
console.log(d instanceof Dog);
`
    },

    'class-extends-error': {
        phase: 5,
        // Known hard case: native constructors use internal slots. The VM must
        // degrade gracefully — message and instanceof must still behave.
        src: `
class IntegrityError extends Error {
    constructor(msg) { super(msg); this.name = "IntegrityError"; }
}
try {
    throw new IntegrityError("bad checksum");
} catch (e) {
    console.log(e.name);
    console.log(e.message);
    console.log(e instanceof Error);
    console.log(e instanceof IntegrityError);
}
`
    },

    // ---------------------------------------------------------------- P6
    // async / await — the milestone phase.

    'async-basic': {
        phase: 6,
        src: `
async function f() { return 1; }
f().then(function (v) { console.log("got " + v); });
`
    },

    'async-await': {
        phase: 6,
        src: `
function delay(v) {
    return new Promise(function (resolve) { setTimeout(function () { resolve(v); }, 1); });
}
async function main() {
    var a = await delay(1);
    var b = await delay(2);
    console.log(a + b);
}
main();
`
    },

    'async-then-chain': {
        phase: 6,
        src: `
function step(v) { return Promise.resolve(v + 1); }
step(0)
    .then(function (v) { return step(v); })
    .then(function (v) { return step(v); })
    .then(function (v) { console.log("final " + v); });
`
    },

    'async-promise-all': {
        phase: 6,
        src: `
async function main() {
    var results = await Promise.all([
        Promise.resolve(1),
        Promise.resolve(2),
        Promise.resolve(3)
    ]);
    console.log(results.join(","));
}
main();
`
    },

    'async-try-catch': {
        phase: 6,
        src: `
async function failing() { throw new Error("async boom"); }
async function main() {
    try {
        await failing();
    } catch (e) {
        console.log("caught " + e.message);
    }
    try {
        await Promise.reject(new Error("rejected"));
    } catch (e) {
        console.log("caught " + e.message);
    }
    console.log("done");
}
main();
`
    },

    'async-loop': {
        phase: 6,
        src: `
async function main() {
    var total = 0;
    for (var i = 0; i < 5; i++) {
        total += await Promise.resolve(i);
    }
    console.log(total);
    var arr = [1, 2, 3];
    for (const x of arr) {
        await Promise.resolve();
        console.log("item " + x);
    }
}
main();
`
    },

    'async-arrow': {
        phase: 6,
        src: `
var f = async function (x) { return x * 2; };
var g = async (x) => { return x + 1; };
(async function () {
    console.log(await f(21));
    console.log(await g(41));
})();
`
    },

    'async-nested': {
        phase: 6,
        src: `
async function inner(x) { return x * 2; }
async function outer(x) { return await inner(x) + 1; }
async function main() {
    console.log(await outer(5));
    console.log(await outer(await outer(1)));
}
main();
`
    },

    // ---------------------------------------------------------------- P7
    // Node environment.

    'require-builtin': {
        phase: 7,
        src: `
var path = require('path');
var os = require('os');
console.log(typeof path.join);
console.log(path.join("a", "b"));
console.log(typeof os.tmpdir());
`
    },

    'require-relative': {
        phase: 7,
        files: { 'helper.js': 'module.exports = { greet: function (n) { return "hi " + n; } };' },
        src: `
var helper = require('./helper.js');
console.log(helper.greet("there"));
`
    },

    'dirname-filename': {
        phase: 7,
        src: `
console.log(typeof __dirname);
console.log(typeof __filename);
console.log(__filename.indexOf("dirname-filename") >= 0);
`
    },

    'process-env': {
        phase: 7,
        src: `
console.log(typeof process);
console.log(typeof process.env);
console.log(typeof process.cwd());
console.log(typeof process.platform);
process.env.NJSOBF_TEST = "yes";
console.log(process.env.NJSOBF_TEST);
`
    },

    'buffer-usage': {
        phase: 7,
        src: `
var b = Buffer.from("abc");
console.log(b.length);
console.log(b.toString());
console.log(typeof Buffer.isBuffer);
`
    },

    'shebang': {
        phase: 7,
        src: `#!/usr/bin/env node
console.log("shebang ok");
`
    },

    'module-exports': {
        phase: 7,
        src: `
console.log(typeof module);
console.log(typeof module.exports);
module.exports.something = 1;
console.log(module.exports.something);
`
    },

    'top-level-return': {
        phase: 7,
        src: `
console.log("before");
if (true) return;
console.log("after");
`
    },

    'exports-alias': {
        phase: 7,
        src: `
exports.a = 1;
exports.b = "x";
console.log(Object.keys(exports).sort().join(","));
console.log(Object.keys(module.exports).sort().join(","));
`
    },

    'require-meta': {
        phase: 7,
        src: `
console.log(typeof require.resolve);
console.log(typeof require.cache);
console.log(require.main === module);
console.log(module.filename === __filename);
console.log(typeof module.id);
`
    },

    'require-json': {
        phase: 7,
        files: { 'data.json': '{"k":42,"items":[1,2]}' },
        src: `
var data = require('./data.json');
console.log(data.k, data.items.join("-"));
`
    },

    'string-equality-hash': {
        phase: 8,
        src: `
function isMagic(v) { return v === "MAGIC-LITERAL-42"; }
console.log(isMagic("MAGIC-LITERAL-42"), isMagic("other"), isMagic(42), isMagic(null),
    isMagic({ toString: function () { return "MAGIC-LITERAL-42"; } }));
console.log("abc" === "abc", "abc" !== "abc", "你好" === "你好", "x" === "X");
function kindOf(v) { return typeof v === "string" ? "str" : v !== "number" ? "other" : "num"; }
console.log(kindOf("a"), kindOf(1), kindOf(true), kindOf(undefined));
`
    },

    'identifier-renaming': {
        phase: 8,
        src: `
var outerValue = 1;
function shadow(outerValue) { var innerValue = outerValue * 2; return innerValue; }
function readOuter() { return outerValue; }
console.log(shadow(5), readOuter(), outerValue);
var { a: renamedA, b } = { a: 7, b: 8 };
var obj = { a: "keep-prop", b: 9, shorthandCheck: renamedA };
console.log(renamedA, b, obj.a, obj.shorthandCheck);
var recurse = function selfName(n) { return n <= 1 ? 1 : n * selfName(n - 1); };
console.log(recurse(5));
try { throw new Error("caught-value"); } catch (caughtErr) { console.log(caughtErr.message); }
class RenamedClass { constructor(v) { this.v = v; } getV() { return this.v; } }
console.log(new RenamedClass(3).getV());
`
    },

    // ------------------------------------------------- compile-time rejections
    // These must be rejected loudly. Silently emitting a wrong artifact is the
    // worst possible failure mode.

    'reject-generator': {
        phase: 1,
        reject: true,
        src: `
function* gen() { yield 1; }
console.log(gen().next().value);
`
    },

    'reject-tagged-template': {
        phase: 1,
        reject: true,
        src: `
function tag(strings) { return strings[0]; }
console.log(tag\`hello\`);
`
    },

    'reject-esm-import': {
        phase: 7,
        reject: true,
        src: `
import fs from 'fs';
console.log(typeof fs);
`
    },

    'reject-esm-export': {
        phase: 7,
        reject: true,
        src: `
export const a = 1;
`
    },

    'reject-runtime-eval': {
        phase: 1,
        reject: true,
        src: `
var s = "1+1";
console.log(eval(s));
`
    },

    'reject-new-function': {
        phase: 1,
        reject: true,
        src: `
var f = new Function("a", "return a * 2");
console.log(f(21));
`
    }
};
