// Bytecode VM runtime.
//
// `runtimeFactory` is serialized with Function.prototype.toString() and
// injected into the generated output, so it MUST NOT reference anything from
// this module's scope. Everything it needs comes in through arguments:
//
//   code    flat number array (instruction stream)
//   pool    constant pool (literals, regex markers, function descriptors)
//   entry   entry address in `code`
//   O       opcode name -> number map (src/compiler/opcodes.js)
//
// Deliberately NOT strict mode: the VM runs in sloppy mode, matching the
// documented semantics (plain calls bind `this` to the global object).
//
// Frame model (docs/ARCHITECTURE.md):
//   { s: value stack, i: ip, c: Map scope (with __p parent), y: try stack,
//     t: this, _retv: return value }

function __runtimeFactory(packedCode, pool, entry, O, topThis, hostEnv, v2g, bytecodeKey) {
    var G = typeof globalThis !== 'undefined' ? globalThis
        : (typeof global !== 'undefined' ? global
            : (typeof window !== 'undefined' ? window : this));

    // Decode the XOR-packed bytecode stream (P8). Opcode words in the stream
    // are per-build variant ids; dispatch maps them through `v2g`.
    var code = new Array(packedCode.length);
    var bstate = bytecodeKey >>> 0;
    for (var bi = 0; bi < packedCode.length; bi++) {
        bstate = (Math.imul(bstate, 1664525) + 1013904223) >>> 0;
        code[bi] = packedCode[bi] ^ ((bstate >>> 16) & 0xffff);
    }

    // Hydrate constants: decode XOR-encoded strings recursively, then rebuild
    // regex literals from their markers.
    function decodePoolValue(v) {
        if (v === null || typeof v !== 'object') return v;
        if (Object.prototype.hasOwnProperty.call(v, '__x')) {
            var ds = '';
            for (var dci = 0; dci < v.__x.length; dci++) ds += String.fromCharCode(v.__x[dci] ^ v.__k);
            return ds;
        }
        if (Array.isArray(v)) {
            for (var dai = 0; dai < v.length; dai++) v[dai] = decodePoolValue(v[dai]);
            return v;
        }
        for (var dk in v) {
            if (Object.prototype.hasOwnProperty.call(v, dk)) v[dk] = decodePoolValue(v[dk]);
        }
        return v;
    }
    for (var pi = 0; pi < pool.length; pi++) {
        var pe = decodePoolValue(pool[pi]);
        if (pe && typeof pe === 'object' && pe.__re !== undefined) {
            pe = new RegExp(pe.__re, pe.__fl);
        }
        pool[pi] = pe;
    }

    var PUSH = O.PUSH, POP = O.POP, DUP = O.DUP, DUP2 = O.DUP2;
    var LOAD = O.LOAD, STORE = O.STORE, DECL = O.DECL;
    var NOT = O.NOT, NEG = O.NEG, POS = O.POS, TYPEOF = O.TYPEOF, VOID = O.VOID, BITNOT = O.BITNOT;
    var ADD = O.ADD, SUB = O.SUB, MUL = O.MUL, DIV = O.DIV, MOD = O.MOD, POW = O.POW;
    var BAND = O.BAND, BOR = O.BOR, BXOR = O.BXOR, SHL = O.SHL, SHR = O.SHR, USHR = O.USHR;
    var LT = O.LT, GT = O.GT, LE = O.LE, GE = O.GE;
    var EQ = O.EQ, NEQ = O.NEQ, SEQ = O.SEQ, SNEQ = O.SNEQ;
    var INSTANCEOF = O.INSTANCEOF, IN = O.IN;
    var JMP = O.JMP, JMP_FALSE = O.JMP_FALSE, JMP_TRUE = O.JMP_TRUE, JMP_NNULL = O.JMP_NNULL;
    var MK_FUNC = O.MK_FUNC, CALL = O.CALL, CALL_METHOD = O.CALL_METHOD, NEW = O.NEW, RETURN = O.RETURN;
    var NEW_OBJ = O.NEW_OBJ, NEW_ARR = O.NEW_ARR;
    var GET_PROP = O.GET_PROP, SET_PROP = O.SET_PROP, GET_ELEM = O.GET_ELEM, SET_ELEM = O.SET_ELEM;
    var THIS = O.THIS;
    var THROW = O.THROW, TRY_PUSH = O.TRY_PUSH, TRY_OK = O.TRY_OK, FINALLY_END = O.FINALLY_END;
    var SCOPE_ENTER = O.SCOPE_ENTER, SCOPE_EXIT = O.SCOPE_EXIT, UNWIND_JUMP = O.UNWIND_JUMP;
    var BIND = O.BIND;
    var TO_ARRAY = O.TO_ARRAY, ARR_REST = O.ARR_REST, ARR_APPEND = O.ARR_APPEND, ARR_SPREAD = O.ARR_SPREAD;
    var ARR_HOLE = O.ARR_HOLE, OBJ_SPREAD = O.OBJ_SPREAD, OBJ_REST = O.OBJ_REST;
    var CALL_SPREAD = O.CALL_SPREAD, CALL_METHOD_SPREAD = O.CALL_METHOD_SPREAD, NEW_SPREAD = O.NEW_SPREAD;
    var ARGS_SLICE = O.ARGS_SLICE, ITER_OPEN = O.ITER_OPEN, ITER_NEXT = O.ITER_NEXT, FOR_IN_KEYS = O.FOR_IN_KEYS;
    var DEF_METHOD = O.DEF_METHOD, DEF_ACCESSOR = O.DEF_ACCESSOR, CLASS_EXTEND = O.CLASS_EXTEND;
    var SUPER_CALL = O.SUPER_CALL, SUPER_CALL_SPREAD = O.SUPER_CALL_SPREAD;
    var SET_FUNC_NAME = O.SET_FUNC_NAME, NEW_TARGET = O.NEW_TARGET;
    var AWAIT = O.AWAIT, HASH_EQ = O.HASH_EQ;

    // Variable lookup: scope chain -> host global object -> undefined.
    function loadVar(frame, name) {
        var sc = frame.c;
        while (sc) {
            if (sc.has(name)) return sc.get(name);
            sc = sc.__p;
        }
        if (hostEnv && Object.prototype.hasOwnProperty.call(hostEnv, name)) {
            var hv = hostEnv[name];
            if (hv !== undefined) return hv;
        }
        if (name in G) return G[name];
        return undefined;
    }

    // Assignment: update the nearest existing binding, otherwise create it in
    // the current scope.
    function storeVar(frame, name, value) {
        var sc = frame.c;
        while (sc) {
            if (sc.has(name)) {
                sc.set(name, value);
                return;
            }
            sc = sc.__p;
        }
        frame.c.set(name, value);
    }

    // A VM function value is a real JS function (closure over its scope), so it
    // can be passed to host methods like Array.prototype.map and constructed
    // with `new`. Arrow functions capture `this` lexically and have no own
    // `arguments`; they are marked non-constructible.
    var arrowFns = new WeakSet();
    // Maps a VM function wrapper to a helper that calls it as a superclass
    // constructor on an existing `this`, returning the final `this` binding.
    var superCallers = new WeakMap();

    function mkClosure(descIdx, frame) {
        var desc = pool[descIdx];
        var scope = frame.c;
        if (desc.arr) {
            var lexicalThis = frame.t;
            var lexicalNT = frame._nt;
            var lexicalNP = frame._np;
            if (desc.async) {
                function aa() {
                    return callAsyncFunction(desc, scope, lexicalThis, arguments, aa, lexicalNT, lexicalNP);
                }
                if (desc.n) Object.defineProperty(aa, 'name', { value: desc.n, configurable: true });
                arrowFns.add(aa);
                return aa;
            }
            function a() {
                return callFunction(desc, scope, lexicalThis, arguments, a, undefined, lexicalNT, lexicalNP);
            }
            if (desc.n) Object.defineProperty(a, 'name', { value: desc.n, configurable: true });
            arrowFns.add(a);
            return a;
        }
        if (desc.async) {
            function aw() {
                return callAsyncFunction(desc, scope, this, arguments, aw);
            }
            if (desc.n) Object.defineProperty(aw, 'name', { value: desc.n, configurable: true });
            arrowFns.add(aw);
            return aw;
        }
        function w() {
            var out = {};
            var r = callFunction(desc, scope, this, arguments, w, out, new.target,
                new.target ? new.target.prototype : undefined);
            if (new.target) {
                // Constructor semantics: explicit object return wins, otherwise
                // the (possibly replaced via super()) `this` is returned.
                if (r !== null && (typeof r === 'object' || typeof r === 'function')) return r;
                return out.t;
            }
            return r;
        }
        if (desc.n) {
            Object.defineProperty(w, 'name', { value: desc.n, configurable: true });
        }
        superCallers.set(w, function (thisArg, args, nt, np) {
            var out = {};
            var r = callFunction(desc, scope, thisArg, args, w, out, nt, np);
            if (r !== null && (typeof r === 'object' || typeof r === 'function')) return r;
            return out.t;
        });
        return w;
    }

    function makeFrame(desc, closureScope, thisArg, args, self, newTarget, newProto) {
        var baseScope = new Map();
        var frame = {
            s: [],
            i: desc.a,
            c: baseScope,
            z: [baseScope],
            y: [],
            t: thisArg === undefined ? G : thisArg,
            _retv: undefined,
            _exc: undefined,
            _nt: newTarget,
            _np: newProto
        };
        frame.c.__p = closureScope;
        // Raw arguments always available under a name that cannot be a JS identifier
        // (used by compiler-generated parameter initialisation; arrows have no `arguments`).
        frame.c.set('\u0000args', args);

        var params = desc.p;
        for (var k = 0; k < params.length; k++) {
            var pn = params[k];
            if (pn !== null) frame.c.set(pn, args[k]);
        }
        // Arrow functions do not bind their own `arguments` (lexical lookup).
        if (!desc.arr && !frame.c.has('arguments')) frame.c.set('arguments', args);
        if (desc.e && desc.n && !frame.c.has(desc.n)) frame.c.set(desc.n, self);
        return frame;
    }

    function callFunction(desc, closureScope, thisArg, args, self, out, newTarget, newProto) {
        var frame = makeFrame(desc, closureScope, thisArg, args, self, newTarget, newProto);
        execSync(frame);
        if (out) {
            out.t = frame.t;
            out.r = frame._retv;
        }
        return frame._retv;
    }

    // Async functions always return a Promise (the async interpreter resolves
    // with frame._retv or rejects on an uncaught exception).
    function callAsyncFunction(desc, closureScope, thisArg, args, self, newTarget, newProto) {
        var frame = makeFrame(desc, closureScope, thisArg, args, self, newTarget, newProto);
        return execAsync(frame);
    }

    function hiddenLookup(frame, name) {
        var sc = frame.c;
        while (sc) {
            if (sc.has(name)) return sc.get(name);
            sc = sc.__p;
        }
        return undefined;
    }

    // Shared by SUPER_CALL / SUPER_CALL_SPREAD. Handles both VM superclasses
    // (run on the existing `this`) and native ones (construct a fresh instance
    // with internal slots, then re-point its prototype to the derived class).
    function doSuperCall(frame, superCtor, args, stack) {
        if (typeof superCtor !== 'function') {
            throw new TypeError(String(superCtor) + ' is not a constructor');
        }
        var helper = superCallers.get(superCtor);
        if (helper) {
            frame.t = helper(frame.t, args, frame._nt, frame._np);
        } else {
            var obj = Reflect.construct(superCtor, args);
            var dproto = (frame._np !== undefined && frame._np !== null)
                ? frame._np
                : hiddenLookup(frame, '\u0000proto');
            if (dproto !== undefined && dproto !== null) {
                Object.setPrototypeOf(obj, dproto);
            }
            frame.t = obj;
        }
        stack.push(frame.t);
    }

    // Restore the lexical scope stack to `len` entries (try records / abrupt jumps).
    function restoreScope(frame, len) {
        frame.z.length = len;
        frame.c = frame.z[len - 1];
    }

    function callValue(fn, thisArg, args) {
        if (typeof fn !== 'function') {
            throw new TypeError(String(fn) + ' is not a function');
        }
        return fn.apply(thisArg, args);
    }

    function construct(ctor, args) {
        if (typeof ctor !== 'function') {
            throw new TypeError(String(ctor) + ' is not a constructor');
        }
        if (arrowFns.has(ctor)) {
            throw new TypeError('arrow function is not a constructor');
        }
        return Reflect.construct(ctor, args);
    }

    // Abrupt completion unwinding.
    //   signal kinds: 1 = throw, 2 = return, 3 = jump (break/continue)
    //   try entry: { c: catchAddr, f: finallyAddr, end, sp: stack depth,
    //                sl: scope-stack length, state: 0 try / 1 catch / 2 finally,
    //                p: pending completion }
    // Returns: >= 0 new ip, -1 function returned (frame._retv set),
    //          -2 uncaught exception (frame._exc set).
    function unwind(frame, sig) {
        var y = frame.y;
        var stack = frame.s;
        for (;;) {
            if (y.length === 0) {
                if (sig.k === 1) {
                    frame._exc = sig.v;
                    return -2;
                }
                if (sig.k === 2) {
                    frame._retv = sig.v;
                    return -1;
                }
                if (frame.z.length > sig.z) restoreScope(frame, sig.z);
                return sig.target;
            }
            var t = y[y.length - 1];
            if (sig.k === 1) {
                // Throw: catch first (only from try body), otherwise finally.
                if (t.state === 0 && t.c >= 0) {
                    t.state = 1;
                    stack.length = t.sp;
                    restoreScope(frame, t.sl);
                    stack.push(sig.v);
                    return t.c;
                }
                if (t.f >= 0 && t.state !== 2) {
                    t.state = 2;
                    t.p = sig;
                    stack.length = t.sp;
                    restoreScope(frame, t.sl);
                    return t.f;
                }
                y.pop();
                continue;
            }
            if (sig.k === 2) {
                // Return: run every enclosing finally before leaving.
                if (t.f >= 0 && t.state !== 2) {
                    t.state = 2;
                    t.p = sig;
                    stack.length = t.sp;
                    restoreScope(frame, t.sl);
                    return t.f;
                }
                y.pop();
                continue;
            }
            // Jump: unwind try records lexically inside the jump target.
            if (y.length > sig.d) {
                if (t.f >= 0 && t.state !== 2) {
                    t.state = 2;
                    t.p = sig;
                    stack.length = t.sp;
                    restoreScope(frame, t.sl);
                    return t.f;
                }
                y.pop();
                stack.length = t.sp;
                restoreScope(frame, t.sl);
                continue;
            }
            if (frame.z.length > sig.z) restoreScope(frame, sig.z);
            return sig.target;
        }
    }

    function execSync(frame) {
        var stack = frame.s;
        var ip = frame.i;
        var UNCAUGHT = {};
        for (;;) {
        try {
        while (ip < code.length) {
            var op = v2g[code[ip++]];
            switch (op) {
                // ---- stack
                case PUSH: stack.push(pool[code[ip++]]); break;
                case POP: stack.pop(); break;
                case DUP: stack.push(stack[stack.length - 1]); break;
                case DUP2: {
                    var b2 = stack.pop();
                    var a2 = stack.pop();
                    stack.push(a2, b2, a2, b2);
                    break;
                }

                // ---- variables
                case LOAD: stack.push(loadVar(frame, pool[code[ip++]])); break;
                case STORE: {
                    var sv0 = stack.pop();
                    storeVar(frame, pool[code[ip++]], sv0);
                    break;
                }
                case DECL: {
                    var dn = pool[code[ip++]];
                    if (!frame.c.has(dn)) frame.c.set(dn, undefined);
                    break;
                }

                // ---- unary
                case NOT: stack.push(!stack.pop()); break;
                case NEG: stack.push(-stack.pop()); break;
                case POS: stack.push(+stack.pop()); break;
                case BITNOT: stack.push(~stack.pop()); break;
                case TYPEOF: stack.push(typeof stack.pop()); break;
                case VOID: stack.pop(); stack.push(undefined); break;

                // ---- binary arithmetic
                case ADD: { var ab = stack.pop(), aa = stack.pop(); stack.push(aa + ab); break; }
                case SUB: { var sb = stack.pop(), sa = stack.pop(); stack.push(sa - sb); break; }
                case MUL: { var mb = stack.pop(), ma = stack.pop(); stack.push(ma * mb); break; }
                case DIV: { var db = stack.pop(), da = stack.pop(); stack.push(da / db); break; }
                case MOD: { var rb = stack.pop(), ra = stack.pop(); stack.push(ra % rb); break; }
                case POW: { var pb = stack.pop(), pa = stack.pop(); stack.push(Math.pow(pa, pb)); break; }

                // ---- bitwise
                case BAND: { var n2 = stack.pop(), n1 = stack.pop(); stack.push(n1 & n2); break; }
                case BOR: { var o2 = stack.pop(), o1 = stack.pop(); stack.push(o1 | o2); break; }
                case BXOR: { var x2 = stack.pop(), x1 = stack.pop(); stack.push(x1 ^ x2); break; }
                case SHL: { var l2 = stack.pop(), l1 = stack.pop(); stack.push(l1 << l2); break; }
                case SHR: { var r2 = stack.pop(), r1 = stack.pop(); stack.push(r1 >> r2); break; }
                case USHR: { var u2 = stack.pop(), u1 = stack.pop(); stack.push(u1 >>> u2); break; }

                // ---- comparison
                case LT: { var lt2 = stack.pop(), lt1 = stack.pop(); stack.push(lt1 < lt2); break; }
                case GT: { var gt2 = stack.pop(), gt1 = stack.pop(); stack.push(gt1 > gt2); break; }
                case LE: { var le2 = stack.pop(), le1 = stack.pop(); stack.push(le1 <= le2); break; }
                case GE: { var ge2 = stack.pop(), ge1 = stack.pop(); stack.push(ge1 >= ge2); break; }
                case EQ: { var eq2 = stack.pop(), eq1 = stack.pop(); stack.push(eq1 == eq2); break; }
                case NEQ: { var ne2 = stack.pop(), ne1 = stack.pop(); stack.push(ne1 != ne2); break; }
                case SEQ: { var se2 = stack.pop(), se1 = stack.pop(); stack.push(se1 === se2); break; }
                case SNEQ: { var sn2 = stack.pop(), sn1 = stack.pop(); stack.push(sn1 !== sn2); break; }
                case INSTANCEOF: {
                    var io2 = stack.pop(), io1 = stack.pop();
                    stack.push(io1 instanceof io2);
                    break;
                }
                case IN: {
                    var in2 = stack.pop(), in1 = stack.pop();
                    stack.push(in1 in in2);
                    break;
                }

                // ---- control flow
                case JMP: ip = code[ip]; break;
                case JMP_FALSE: {
                    var jf = code[ip++];
                    if (!stack.pop()) ip = jf;
                    break;
                }
                case JMP_TRUE: {
                    var jt = code[ip++];
                    if (stack.pop()) ip = jt;
                    break;
                }
                case JMP_NNULL: {
                    var jn = code[ip++];
                    var jv = stack.pop();
                    if (jv !== null && jv !== undefined) ip = jn;
                    break;
                }

                // ---- functions
                case MK_FUNC: stack.push(mkClosure(code[ip++], frame)); break;
                case CALL: {
                    var argc = code[ip++];
                    var cargs = new Array(argc);
                    for (var ci = argc - 1; ci >= 0; ci--) cargs[ci] = stack.pop();
                    var cfn = stack.pop();
                    stack.push(callValue(cfn, undefined, cargs));
                    break;
                }
                case CALL_METHOD: {
                    var margc = code[ip++];
                    var margs = new Array(margc);
                    for (var mi = margc - 1; mi >= 0; mi--) margs[mi] = stack.pop();
                    var mfn = stack.pop();
                    var mobj = stack.pop();
                    stack.push(callValue(mfn, mobj, margs));
                    break;
                }
                case NEW: {
                    var nargc = code[ip++];
                    var nargs = new Array(nargc);
                    for (var ni = nargc - 1; ni >= 0; ni--) nargs[ni] = stack.pop();
                    var ctor = stack.pop();
                    stack.push(construct(ctor, nargs));
                    break;
                }
                case RETURN: {
                    var rv = stack.pop();
                    var rr = unwind(frame, { k: 2, v: rv });
                    if (rr === -1) { frame.i = ip; return; }
                    ip = rr;
                    break;
                }
                case THROW: throw stack.pop();
                case AWAIT:
                    throw new Error('vm: await outside async function');
                case TRY_PUSH: {
                    var tc = code[ip++];
                    var tf = code[ip++];
                    var te = code[ip++];
                    frame.y.push({
                        c: tc,
                        f: tf,
                        end: te,
                        sp: stack.length,
                        sl: frame.z.length,
                        state: 0,
                        p: null
                    });
                    break;
                }
                case TRY_OK: {
                    var tk = frame.y[frame.y.length - 1];
                    if (tk.f >= 0) {
                        tk.state = 2;
                        tk.p = null;
                        ip = tk.f;
                    } else {
                        frame.y.pop();
                        ip = tk.end;
                    }
                    break;
                }
                case FINALLY_END: {
                    var tfy = frame.y[frame.y.length - 1];
                    frame.y.pop();
                    var pend = tfy.p;
                    if (pend === null) {
                        ip = tfy.end;
                    } else {
                        var fr = unwind(frame, pend);
                        if (fr === -1) { frame.i = ip; return; }
                        if (fr === -2) { frame.i = ip; throw UNCAUGHT; }
                        ip = fr;
                    }
                    break;
                }
                case SCOPE_ENTER: {
                    var nsc = new Map();
                    nsc.__p = frame.c;
                    frame.z.push(nsc);
                    frame.c = nsc;
                    break;
                }
                case SCOPE_EXIT: {
                    frame.z.pop();
                    frame.c = frame.z[frame.z.length - 1];
                    break;
                }
                case UNWIND_JUMP: {
                    var utgt = code[ip++];
                    var udepth = code[ip++];
                    var uscope = code[ip++];
                    if (frame.y.length <= udepth && frame.z.length <= uscope) {
                        ip = utgt;
                    } else {
                        ip = unwind(frame, { k: 3, target: utgt, d: udepth, z: uscope });
                    }
                    break;
                }
                case BIND: {
                    var bn = pool[code[ip++]];
                    frame.c.set(bn, stack.pop());
                    break;
                }

                // ---- modern syntax (P4)
                case TO_ARRAY: {
                    var tav = stack.pop();
                    if (tav === null || tav === undefined) {
                        throw new TypeError(String(tav) + ' is not iterable');
                    }
                    if (Array.isArray(tav)) {
                        stack.push(tav);
                    } else if (typeof tav === 'string' || typeof tav[Symbol.iterator] === 'function') {
                        stack.push(Array.from(tav));
                    } else {
                        throw new TypeError(String(tav) + ' is not iterable');
                    }
                    break;
                }
                case ARR_REST: {
                    var arIdx = code[ip++];
                    var arSrc = stack[stack.length - 1];
                    stack.push(arSrc.slice(arIdx));
                    break;
                }
                case ARR_APPEND: {
                    var aaVal = stack.pop();
                    stack[stack.length - 1].push(aaVal);
                    break;
                }
                case ARR_SPREAD: {
                    var asIt = stack.pop();
                    var asArr = stack[stack.length - 1];
                    if (asIt === null || asIt === undefined) {
                        throw new TypeError(String(asIt) + ' is not iterable');
                    }
                    var asIter = asIt[Symbol.iterator]();
                    var asStep;
                    while (!(asStep = asIter.next()).done) asArr.push(asStep.value);
                    break;
                }
                case ARR_HOLE: {
                    var ahArr = stack[stack.length - 1];
                    ahArr[ahArr.length] = undefined;
                    delete ahArr[ahArr.length - 1];
                    break;
                }
                case OBJ_SPREAD: {
                    var osSrc = stack.pop();
                    var osTgt = stack[stack.length - 1];
                    if (osSrc !== null && osSrc !== undefined) {
                        var osKeys = Object.keys(osSrc);
                        for (var oi = 0; oi < osKeys.length; oi++) {
                            osTgt[osKeys[oi]] = osSrc[osKeys[oi]];
                        }
                        var osSyms = Object.getOwnPropertySymbols(osSrc);
                        for (var si2 = 0; si2 < osSyms.length; si2++) {
                            var sym = osSyms[si2];
                            if (Object.prototype.propertyIsEnumerable.call(osSrc, sym)) {
                                osTgt[sym] = osSrc[sym];
                            }
                        }
                    }
                    break;
                }
                case OBJ_REST: {
                    var orEx = stack.pop();
                    var orSrc = stack.pop();
                    var orRest = {};
                    if (orSrc !== null && orSrc !== undefined) {
                        var orKeys = Object.keys(orSrc);
                        for (var rk = 0; rk < orKeys.length; rk++) {
                            var keyName = orKeys[rk];
                            if (orEx.indexOf(keyName) < 0) orRest[keyName] = orSrc[keyName];
                        }
                        var orSyms = Object.getOwnPropertySymbols(orSrc);
                        for (var rs = 0; rs < orSyms.length; rs++) {
                            var rsym = orSyms[rs];
                            if (orEx.indexOf(rsym) < 0 && Object.prototype.propertyIsEnumerable.call(orSrc, rsym)) {
                                orRest[rsym] = orSrc[rsym];
                            }
                        }
                    }
                    stack.push(orRest);
                    break;
                }
                case CALL_SPREAD: {
                    var csArgs = stack.pop();
                    var csFn = stack.pop();
                    stack.push(callValue(csFn, undefined, csArgs));
                    break;
                }
                case CALL_METHOD_SPREAD: {
                    var cmsArgs = stack.pop();
                    var cmsFn = stack.pop();
                    var cmsObj = stack.pop();
                    stack.push(callValue(cmsFn, cmsObj, cmsArgs));
                    break;
                }
                case NEW_SPREAD: {
                    var nsArgs = stack.pop();
                    var nsCtor = stack.pop();
                    stack.push(construct(nsCtor, nsArgs));
                    break;
                }
                case ARGS_SLICE: {
                    var asIdx = code[ip++];
                    var rawArgs = frame.c.get('\u0000args');
                    stack.push(Array.prototype.slice.call(rawArgs, asIdx));
                    break;
                }
                case ITER_OPEN: {
                    var ioIt = stack.pop();
                    if (ioIt === null || ioIt === undefined) {
                        throw new TypeError(String(ioIt) + ' is not iterable');
                    }
                    var ioFn = ioIt[Symbol.iterator];
                    if (typeof ioFn !== 'function') {
                        throw new TypeError(String(ioIt) + ' is not iterable');
                    }
                    stack.push(ioFn.call(ioIt));
                    break;
                }
                case ITER_NEXT: {
                    var inDone = code[ip++];
                    var inIter = stack[stack.length - 1];
                    var inStep = inIter.next();
                    if (inStep.done) {
                        ip = inDone;
                    } else {
                        stack.push(inStep.value);
                    }
                    break;
                }
                case FOR_IN_KEYS: {
                    var fio = stack.pop();
                    var fikeys = [];
                    if (fio !== null && fio !== undefined) {
                        for (var fik in fio) fikeys.push(fik);
                    }
                    stack.push(fikeys);
                    break;
                }

                // ---- classes (P5)
                case DEF_METHOD: {
                    var dmKey = pool[code[ip++]];
                    var dmFn = stack.pop();
                    var dmTgt = stack.pop();
                    Object.defineProperty(dmTgt, dmKey, {
                        value: dmFn,
                        writable: true,
                        enumerable: false,
                        configurable: true
                    });
                    break;
                }
                case DEF_ACCESSOR: {
                    var daKey = pool[code[ip++]];
                    var daKind = code[ip++];
                    var daFn = stack.pop();
                    var daTgt = stack.pop();
                    var daDesc = Object.getOwnPropertyDescriptor(daTgt, daKey) || {};
                    var daNew = { enumerable: false, configurable: true };
                    if (daKind === 0) {
                        daNew.get = daFn;
                        daNew.set = daDesc.set;
                    } else {
                        daNew.set = daFn;
                        daNew.get = daDesc.get;
                    }
                    Object.defineProperty(daTgt, daKey, daNew);
                    break;
                }
                case CLASS_EXTEND: {
                    var ceSuper = stack.pop();
                    var ceCtor = stack[stack.length - 1];
                    if (ceSuper === null) {
                        Object.setPrototypeOf(ceCtor.prototype, null);
                    } else {
                        if (typeof ceSuper !== 'function') {
                            throw new TypeError('class extends value is not a constructor or null');
                        }
                        if (ceSuper.prototype !== null && ceSuper.prototype !== undefined) {
                            Object.setPrototypeOf(ceCtor.prototype, ceSuper.prototype);
                        }
                        Object.setPrototypeOf(ceCtor, ceSuper);
                    }
                    break;
                }
                case SUPER_CALL: {
                    var scArgc = code[ip++];
                    var scArgs = new Array(scArgc);
                    for (var sci = scArgc - 1; sci >= 0; sci--) scArgs[sci] = stack.pop();
                    var scSuper = stack.pop();
                    doSuperCall(frame, scSuper, scArgs, stack);
                    break;
                }
                case SUPER_CALL_SPREAD: {
                    var scsArgs = stack.pop();
                    var scsSuper = stack.pop();
                    doSuperCall(frame, scsSuper, scsArgs, stack);
                    break;
                }
                case SET_FUNC_NAME: {
                    var sfnName = pool[code[ip++]];
                    var sfn = stack[stack.length - 1];
                    Object.defineProperty(sfn, 'name', { value: sfnName, configurable: true });
                    break;
                }
                case NEW_TARGET: {
                    stack.push(frame._nt);
                    break;
                }

                // ---- objects & properties
                case NEW_OBJ: stack.push({}); break;
                case NEW_ARR: {
                    var cnt = code[ip++];
                    var arr = cnt ? stack.splice(stack.length - cnt, cnt) : [];
                    stack.push(arr);
                    break;
                }
                case GET_PROP: {
                    var gpn = pool[code[ip++]];
                    var gpo = stack.pop();
                    stack.push(gpo[gpn]);
                    break;
                }
                case SET_PROP: {
                    var spn = pool[code[ip++]];
                    var spv = stack.pop();
                    var spo = stack.pop();
                    spo[spn] = spv;
                    stack.push(spv);
                    break;
                }
                case GET_ELEM: {
                    var gek = stack.pop();
                    var geo = stack.pop();
                    stack.push(geo[gek]);
                    break;
                }
                case SET_ELEM: {
                    var sev = stack.pop();
                    var sek = stack.pop();
                    var seo = stack.pop();
                    seo[sek] = sev;
                    stack.push(sev);
                    break;
                }

                // ---- misc
                case THIS: stack.push(frame.t); break;

                case HASH_EQ: {
                    var heh = stack.pop();
                    var hev = stack.pop();
                    if (typeof hev !== 'string') {
                        stack.push(false);
                    } else {
                        var heHash = 5381;
                        for (var hei = 0; hei < hev.length; hei++) {
                            heHash = ((heHash << 5) + heHash + hev.charCodeAt(hei)) >>> 0;
                        }
                        stack.push(heHash === heh);
                    }
                    break;
                }
                default:
                    throw new Error('vm: unknown opcode ' + op + ' at ' + (ip - 1));
            }
        }
        frame.i = ip;
        return;
        } catch (e) {
            if (e === UNCAUGHT) {
                frame.i = ip;
                throw frame._exc;
            }
            var ur = unwind(frame, { k: 1, v: e });
            if (ur === -1) { frame.i = ip; return; }
            if (ur === -2) { frame.i = ip; throw frame._exc; }
            ip = ur;
        }
        }
    }

    async function execAsync(frame) {
        var stack = frame.s;
        var ip = frame.i;
        var UNCAUGHT = {};
        for (;;) {
        try {
        while (ip < code.length) {
            var op = v2g[code[ip++]];
            switch (op) {
                // ---- stack
                case PUSH: stack.push(pool[code[ip++]]); break;
                case POP: stack.pop(); break;
                case DUP: stack.push(stack[stack.length - 1]); break;
                case DUP2: {
                    var b2 = stack.pop();
                    var a2 = stack.pop();
                    stack.push(a2, b2, a2, b2);
                    break;
                }

                // ---- variables
                case LOAD: stack.push(loadVar(frame, pool[code[ip++]])); break;
                case STORE: {
                    var sv0 = stack.pop();
                    storeVar(frame, pool[code[ip++]], sv0);
                    break;
                }
                case DECL: {
                    var dn = pool[code[ip++]];
                    if (!frame.c.has(dn)) frame.c.set(dn, undefined);
                    break;
                }

                // ---- unary
                case NOT: stack.push(!stack.pop()); break;
                case NEG: stack.push(-stack.pop()); break;
                case POS: stack.push(+stack.pop()); break;
                case BITNOT: stack.push(~stack.pop()); break;
                case TYPEOF: stack.push(typeof stack.pop()); break;
                case VOID: stack.pop(); stack.push(undefined); break;

                // ---- binary arithmetic
                case ADD: { var ab = stack.pop(), aa = stack.pop(); stack.push(aa + ab); break; }
                case SUB: { var sb = stack.pop(), sa = stack.pop(); stack.push(sa - sb); break; }
                case MUL: { var mb = stack.pop(), ma = stack.pop(); stack.push(ma * mb); break; }
                case DIV: { var db = stack.pop(), da = stack.pop(); stack.push(da / db); break; }
                case MOD: { var rb = stack.pop(), ra = stack.pop(); stack.push(ra % rb); break; }
                case POW: { var pb = stack.pop(), pa = stack.pop(); stack.push(Math.pow(pa, pb)); break; }

                // ---- bitwise
                case BAND: { var n2 = stack.pop(), n1 = stack.pop(); stack.push(n1 & n2); break; }
                case BOR: { var o2 = stack.pop(), o1 = stack.pop(); stack.push(o1 | o2); break; }
                case BXOR: { var x2 = stack.pop(), x1 = stack.pop(); stack.push(x1 ^ x2); break; }
                case SHL: { var l2 = stack.pop(), l1 = stack.pop(); stack.push(l1 << l2); break; }
                case SHR: { var r2 = stack.pop(), r1 = stack.pop(); stack.push(r1 >> r2); break; }
                case USHR: { var u2 = stack.pop(), u1 = stack.pop(); stack.push(u1 >>> u2); break; }

                // ---- comparison
                case LT: { var lt2 = stack.pop(), lt1 = stack.pop(); stack.push(lt1 < lt2); break; }
                case GT: { var gt2 = stack.pop(), gt1 = stack.pop(); stack.push(gt1 > gt2); break; }
                case LE: { var le2 = stack.pop(), le1 = stack.pop(); stack.push(le1 <= le2); break; }
                case GE: { var ge2 = stack.pop(), ge1 = stack.pop(); stack.push(ge1 >= ge2); break; }
                case EQ: { var eq2 = stack.pop(), eq1 = stack.pop(); stack.push(eq1 == eq2); break; }
                case NEQ: { var ne2 = stack.pop(), ne1 = stack.pop(); stack.push(ne1 != ne2); break; }
                case SEQ: { var se2 = stack.pop(), se1 = stack.pop(); stack.push(se1 === se2); break; }
                case SNEQ: { var sn2 = stack.pop(), sn1 = stack.pop(); stack.push(sn1 !== sn2); break; }
                case INSTANCEOF: {
                    var io2 = stack.pop(), io1 = stack.pop();
                    stack.push(io1 instanceof io2);
                    break;
                }
                case IN: {
                    var in2 = stack.pop(), in1 = stack.pop();
                    stack.push(in1 in in2);
                    break;
                }

                // ---- control flow
                case JMP: ip = code[ip]; break;
                case JMP_FALSE: {
                    var jf = code[ip++];
                    if (!stack.pop()) ip = jf;
                    break;
                }
                case JMP_TRUE: {
                    var jt = code[ip++];
                    if (stack.pop()) ip = jt;
                    break;
                }
                case JMP_NNULL: {
                    var jn = code[ip++];
                    var jv = stack.pop();
                    if (jv !== null && jv !== undefined) ip = jn;
                    break;
                }

                // ---- functions
                case MK_FUNC: stack.push(mkClosure(code[ip++], frame)); break;
                case CALL: {
                    var argc = code[ip++];
                    var cargs = new Array(argc);
                    for (var ci = argc - 1; ci >= 0; ci--) cargs[ci] = stack.pop();
                    var cfn = stack.pop();
                    stack.push(callValue(cfn, undefined, cargs));
                    break;
                }
                case CALL_METHOD: {
                    var margc = code[ip++];
                    var margs = new Array(margc);
                    for (var mi = margc - 1; mi >= 0; mi--) margs[mi] = stack.pop();
                    var mfn = stack.pop();
                    var mobj = stack.pop();
                    stack.push(callValue(mfn, mobj, margs));
                    break;
                }
                case NEW: {
                    var nargc = code[ip++];
                    var nargs = new Array(nargc);
                    for (var ni = nargc - 1; ni >= 0; ni--) nargs[ni] = stack.pop();
                    var ctor = stack.pop();
                    stack.push(construct(ctor, nargs));
                    break;
                }
                case RETURN: {
                    var rv = stack.pop();
                    var rr = unwind(frame, { k: 2, v: rv });
                    if (rr === -1) { frame.i = ip; return frame._retv; }
                    ip = rr;
                    break;
                }
                case THROW: throw stack.pop();
                case TRY_PUSH: {
                    var tc = code[ip++];
                    var tf = code[ip++];
                    var te = code[ip++];
                    frame.y.push({
                        c: tc,
                        f: tf,
                        end: te,
                        sp: stack.length,
                        sl: frame.z.length,
                        state: 0,
                        p: null
                    });
                    break;
                }
                case TRY_OK: {
                    var tk = frame.y[frame.y.length - 1];
                    if (tk.f >= 0) {
                        tk.state = 2;
                        tk.p = null;
                        ip = tk.f;
                    } else {
                        frame.y.pop();
                        ip = tk.end;
                    }
                    break;
                }
                case FINALLY_END: {
                    var tfy = frame.y[frame.y.length - 1];
                    frame.y.pop();
                    var pend = tfy.p;
                    if (pend === null) {
                        ip = tfy.end;
                    } else {
                        var fr = unwind(frame, pend);
                        if (fr === -1) { frame.i = ip; return frame._retv; }
                        if (fr === -2) { frame.i = ip; throw UNCAUGHT; }
                        ip = fr;
                    }
                    break;
                }
                case SCOPE_ENTER: {
                    var nsc = new Map();
                    nsc.__p = frame.c;
                    frame.z.push(nsc);
                    frame.c = nsc;
                    break;
                }
                case SCOPE_EXIT: {
                    frame.z.pop();
                    frame.c = frame.z[frame.z.length - 1];
                    break;
                }
                case UNWIND_JUMP: {
                    var utgt = code[ip++];
                    var udepth = code[ip++];
                    var uscope = code[ip++];
                    if (frame.y.length <= udepth && frame.z.length <= uscope) {
                        ip = utgt;
                    } else {
                        ip = unwind(frame, { k: 3, target: utgt, d: udepth, z: uscope });
                    }
                    break;
                }
                case BIND: {
                    var bn = pool[code[ip++]];
                    frame.c.set(bn, stack.pop());
                    break;
                }

                // ---- modern syntax (P4)
                case TO_ARRAY: {
                    var tav = stack.pop();
                    if (tav === null || tav === undefined) {
                        throw new TypeError(String(tav) + ' is not iterable');
                    }
                    if (Array.isArray(tav)) {
                        stack.push(tav);
                    } else if (typeof tav === 'string' || typeof tav[Symbol.iterator] === 'function') {
                        stack.push(Array.from(tav));
                    } else {
                        throw new TypeError(String(tav) + ' is not iterable');
                    }
                    break;
                }
                case ARR_REST: {
                    var arIdx = code[ip++];
                    var arSrc = stack[stack.length - 1];
                    stack.push(arSrc.slice(arIdx));
                    break;
                }
                case ARR_APPEND: {
                    var aaVal = stack.pop();
                    stack[stack.length - 1].push(aaVal);
                    break;
                }
                case ARR_SPREAD: {
                    var asIt = stack.pop();
                    var asArr = stack[stack.length - 1];
                    if (asIt === null || asIt === undefined) {
                        throw new TypeError(String(asIt) + ' is not iterable');
                    }
                    var asIter = asIt[Symbol.iterator]();
                    var asStep;
                    while (!(asStep = asIter.next()).done) asArr.push(asStep.value);
                    break;
                }
                case ARR_HOLE: {
                    var ahArr = stack[stack.length - 1];
                    ahArr[ahArr.length] = undefined;
                    delete ahArr[ahArr.length - 1];
                    break;
                }
                case OBJ_SPREAD: {
                    var osSrc = stack.pop();
                    var osTgt = stack[stack.length - 1];
                    if (osSrc !== null && osSrc !== undefined) {
                        var osKeys = Object.keys(osSrc);
                        for (var oi = 0; oi < osKeys.length; oi++) {
                            osTgt[osKeys[oi]] = osSrc[osKeys[oi]];
                        }
                        var osSyms = Object.getOwnPropertySymbols(osSrc);
                        for (var si2 = 0; si2 < osSyms.length; si2++) {
                            var sym = osSyms[si2];
                            if (Object.prototype.propertyIsEnumerable.call(osSrc, sym)) {
                                osTgt[sym] = osSrc[sym];
                            }
                        }
                    }
                    break;
                }
                case OBJ_REST: {
                    var orEx = stack.pop();
                    var orSrc = stack.pop();
                    var orRest = {};
                    if (orSrc !== null && orSrc !== undefined) {
                        var orKeys = Object.keys(orSrc);
                        for (var rk = 0; rk < orKeys.length; rk++) {
                            var keyName = orKeys[rk];
                            if (orEx.indexOf(keyName) < 0) orRest[keyName] = orSrc[keyName];
                        }
                        var orSyms = Object.getOwnPropertySymbols(orSrc);
                        for (var rs = 0; rs < orSyms.length; rs++) {
                            var rsym = orSyms[rs];
                            if (orEx.indexOf(rsym) < 0 && Object.prototype.propertyIsEnumerable.call(orSrc, rsym)) {
                                orRest[rsym] = orSrc[rsym];
                            }
                        }
                    }
                    stack.push(orRest);
                    break;
                }
                case CALL_SPREAD: {
                    var csArgs = stack.pop();
                    var csFn = stack.pop();
                    stack.push(callValue(csFn, undefined, csArgs));
                    break;
                }
                case CALL_METHOD_SPREAD: {
                    var cmsArgs = stack.pop();
                    var cmsFn = stack.pop();
                    var cmsObj = stack.pop();
                    stack.push(callValue(cmsFn, cmsObj, cmsArgs));
                    break;
                }
                case NEW_SPREAD: {
                    var nsArgs = stack.pop();
                    var nsCtor = stack.pop();
                    stack.push(construct(nsCtor, nsArgs));
                    break;
                }
                case ARGS_SLICE: {
                    var asIdx = code[ip++];
                    var rawArgs = frame.c.get('\u0000args');
                    stack.push(Array.prototype.slice.call(rawArgs, asIdx));
                    break;
                }
                case ITER_OPEN: {
                    var ioIt = stack.pop();
                    if (ioIt === null || ioIt === undefined) {
                        throw new TypeError(String(ioIt) + ' is not iterable');
                    }
                    var ioFn = ioIt[Symbol.iterator];
                    if (typeof ioFn !== 'function') {
                        throw new TypeError(String(ioIt) + ' is not iterable');
                    }
                    stack.push(ioFn.call(ioIt));
                    break;
                }
                case ITER_NEXT: {
                    var inDone = code[ip++];
                    var inIter = stack[stack.length - 1];
                    var inStep = inIter.next();
                    if (inStep.done) {
                        ip = inDone;
                    } else {
                        stack.push(inStep.value);
                    }
                    break;
                }
                case FOR_IN_KEYS: {
                    var fio = stack.pop();
                    var fikeys = [];
                    if (fio !== null && fio !== undefined) {
                        for (var fik in fio) fikeys.push(fik);
                    }
                    stack.push(fikeys);
                    break;
                }

                // ---- classes (P5)
                case DEF_METHOD: {
                    var dmKey = pool[code[ip++]];
                    var dmFn = stack.pop();
                    var dmTgt = stack.pop();
                    Object.defineProperty(dmTgt, dmKey, {
                        value: dmFn,
                        writable: true,
                        enumerable: false,
                        configurable: true
                    });
                    break;
                }
                case DEF_ACCESSOR: {
                    var daKey = pool[code[ip++]];
                    var daKind = code[ip++];
                    var daFn = stack.pop();
                    var daTgt = stack.pop();
                    var daDesc = Object.getOwnPropertyDescriptor(daTgt, daKey) || {};
                    var daNew = { enumerable: false, configurable: true };
                    if (daKind === 0) {
                        daNew.get = daFn;
                        daNew.set = daDesc.set;
                    } else {
                        daNew.set = daFn;
                        daNew.get = daDesc.get;
                    }
                    Object.defineProperty(daTgt, daKey, daNew);
                    break;
                }
                case CLASS_EXTEND: {
                    var ceSuper = stack.pop();
                    var ceCtor = stack[stack.length - 1];
                    if (ceSuper === null) {
                        Object.setPrototypeOf(ceCtor.prototype, null);
                    } else {
                        if (typeof ceSuper !== 'function') {
                            throw new TypeError('class extends value is not a constructor or null');
                        }
                        if (ceSuper.prototype !== null && ceSuper.prototype !== undefined) {
                            Object.setPrototypeOf(ceCtor.prototype, ceSuper.prototype);
                        }
                        Object.setPrototypeOf(ceCtor, ceSuper);
                    }
                    break;
                }
                case SUPER_CALL: {
                    var scArgc = code[ip++];
                    var scArgs = new Array(scArgc);
                    for (var sci = scArgc - 1; sci >= 0; sci--) scArgs[sci] = stack.pop();
                    var scSuper = stack.pop();
                    doSuperCall(frame, scSuper, scArgs, stack);
                    break;
                }
                case SUPER_CALL_SPREAD: {
                    var scsArgs = stack.pop();
                    var scsSuper = stack.pop();
                    doSuperCall(frame, scsSuper, scsArgs, stack);
                    break;
                }
                case SET_FUNC_NAME: {
                    var sfnName = pool[code[ip++]];
                    var sfn = stack[stack.length - 1];
                    Object.defineProperty(sfn, 'name', { value: sfnName, configurable: true });
                    break;
                }
                case NEW_TARGET: {
                    stack.push(frame._nt);
                    break;
                }

                // ---- objects & properties
                case NEW_OBJ: stack.push({}); break;
                case NEW_ARR: {
                    var cnt = code[ip++];
                    var arr = cnt ? stack.splice(stack.length - cnt, cnt) : [];
                    stack.push(arr);
                    break;
                }
                case GET_PROP: {
                    var gpn = pool[code[ip++]];
                    var gpo = stack.pop();
                    stack.push(gpo[gpn]);
                    break;
                }
                case SET_PROP: {
                    var spn = pool[code[ip++]];
                    var spv = stack.pop();
                    var spo = stack.pop();
                    spo[spn] = spv;
                    stack.push(spv);
                    break;
                }
                case GET_ELEM: {
                    var gek = stack.pop();
                    var geo = stack.pop();
                    stack.push(geo[gek]);
                    break;
                }
                case SET_ELEM: {
                    var sev = stack.pop();
                    var sek = stack.pop();
                    var seo = stack.pop();
                    seo[sek] = sev;
                    stack.push(sev);
                    break;
                }

                // ---- misc
                case THIS: stack.push(frame.t); break;

                case AWAIT: {
                    var awaitVal = stack.pop();
                    stack.push(await awaitVal);
                    break;
                }
                case HASH_EQ: {
                    var heh = stack.pop();
                    var hev = stack.pop();
                    if (typeof hev !== 'string') {
                        stack.push(false);
                    } else {
                        var heHash = 5381;
                        for (var hei = 0; hei < hev.length; hei++) {
                            heHash = ((heHash << 5) + heHash + hev.charCodeAt(hei)) >>> 0;
                        }
                        stack.push(heHash === heh);
                    }
                    break;
                }
                default:
                    throw new Error('vm: unknown opcode ' + op + ' at ' + (ip - 1));
            }
        }
        frame.i = ip;
        return frame._retv;
        } catch (e) {
            if (e === UNCAUGHT) {
                frame.i = ip;
                throw frame._exc;
            }
            var ur = unwind(frame, { k: 1, v: e });
            if (ur === -1) { frame.i = ip; return frame._retv; }
            if (ur === -2) { frame.i = ip; throw frame._exc; }
            ip = ur;
        }
        }
    }

    return callFunction({ a: entry, p: [], n: '' }, null, topThis, [], null);
}

module.exports = { runtimeFactory: __runtimeFactory };
