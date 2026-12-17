// Output generator: bytecode + constant pool + self-contained VM runtime.
//
// P8 protection layer (enabled when options.obfuscate is true):
//   - polymorphic opcode variants: every logical opcode gets 2-5 byte variants
//     assigned randomly per build, dispatched through a `v2g` table
//   - bytecode XOR packing with a per-build rolling key
//   - constant pool strings encoded as char-code arrays XORed with per-site keys
//   - runtime interpreter source obfuscated (identifier rename, string codec,
//     constant folding, minification) via src/obfuscator/obfuscate.js
//
// Opcode variants and bytecode XOR are applied on every build so the normal
// test suite exercises the exact same VM decode/dispatch path as protected
// builds; the textual/pool/runtime protections only run with obfuscate=true.
'use strict';

const OP = require('../compiler/opcodes.js');
const { runtimeFactory } = require('./runtime.js');
const { obfuscate } = require('../obfuscator/obfuscate.js');

// Number of operand words following each opcode in the instruction stream.
// Must stay in sync with the dispatch switch in src/vm/runtime.js.
const OPERAND_COUNTS = {};
(function () {
    const zero = [
        'POP', 'DUP', 'DUP2',
        'NOT', 'NEG', 'POS', 'TYPEOF', 'VOID', 'BITNOT',
        'ADD', 'SUB', 'MUL', 'DIV', 'MOD', 'POW',
        'BAND', 'BOR', 'BXOR', 'SHL', 'SHR', 'USHR',
        'LT', 'GT', 'LE', 'GE', 'EQ', 'NEQ', 'SEQ', 'SNEQ', 'INSTANCEOF', 'IN',
        'RETURN', 'THROW', 'AWAIT', 'TRY_OK', 'FINALLY_END', 'SCOPE_ENTER', 'SCOPE_EXIT',
        'TO_ARRAY', 'ARR_APPEND', 'ARR_SPREAD', 'ARR_HOLE', 'OBJ_SPREAD', 'OBJ_REST',
        'CALL_SPREAD', 'CALL_METHOD_SPREAD', 'NEW_SPREAD', 'ITER_OPEN', 'FOR_IN_KEYS',
        'CLASS_EXTEND', 'SUPER_CALL_SPREAD', 'NEW_TARGET', 'HASH_EQ',
        'NEW_OBJ', 'GET_ELEM', 'SET_ELEM', 'THIS'
    ];
    const one = [
        'PUSH', 'LOAD', 'STORE', 'DECL',
        'JMP', 'JMP_FALSE', 'JMP_TRUE', 'JMP_NNULL',
        'MK_FUNC', 'CALL', 'CALL_METHOD', 'NEW',
        'BIND', 'ARR_REST', 'ARGS_SLICE', 'ITER_NEXT', 'DEF_METHOD',
        'SUPER_CALL', 'SET_FUNC_NAME', 'NEW_ARR', 'GET_PROP', 'SET_PROP'
    ];
    const two = ['DEF_ACCESSOR'];
    const three = ['TRY_PUSH', 'UNWIND_JUMP'];
    for (const name of zero) OPERAND_COUNTS[OP[name]] = 0;
    for (const name of one) OPERAND_COUNTS[OP[name]] = 1;
    for (const name of two) OPERAND_COUNTS[OP[name]] = 2;
    for (const name of three) OPERAND_COUNTS[OP[name]] = 3;
    for (const key of Object.keys(OP)) {
        if (OPERAND_COUNTS[OP[key]] === undefined) {
            throw new Error('generator: missing operand count for ' + key);
        }
    }
})();

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const t = arr[i];
        arr[i] = arr[j];
        arr[j] = t;
    }
    return arr;
}

// Serialize a constant-pool value as a JS expression. Unlike JSON this keeps
// undefined / NaN / Infinity / -0 exact.
function serialize(value) {
    if (value === undefined) return 'void 0';
    if (value === null) return 'null';
    if (typeof value === 'number') {
        if (Number.isNaN(value)) return 'NaN';
        if (value === Infinity) return 'Infinity';
        if (value === -Infinity) return '-Infinity';
        if (Object.is(value, -0)) return '-0';
        return String(value);
    }
    if (typeof value === 'string') return JSON.stringify(value);
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    if (typeof value === 'bigint') return value.toString() + 'n';
    if (Array.isArray(value)) return '[' + value.map(serialize).join(',') + ']';
    if (typeof value === 'object') {
        return '{' + Object.keys(value).map(function (k) {
            return JSON.stringify(k) + ':' + serialize(value[k]);
        }).join(',') + '}';
    }
    throw new Error('cannot serialize constant of type ' + typeof value);
}

// Encode every string in the pool recursively as { __x: charCodes, __k: key }.
// The runtime decodes these markers at startup.
function encodePoolValue(value) {
    if (typeof value === 'string') {
        const key = 1 + Math.floor(Math.random() * 0x7fff);
        const codes = new Array(value.length);
        for (let i = 0; i < value.length; i++) codes[i] = value.charCodeAt(i) ^ key;
        return { __x: codes, __k: key };
    }
    if (Array.isArray(value)) return value.map(encodePoolValue);
    if (value && typeof value === 'object') {
        const out = {};
        for (const k of Object.keys(value)) out[k] = encodePoolValue(value[k]);
        return out;
    }
    return value;
}

// Rewrite canonical opcodes to random per-build variant ids and return both the
// rewritten bytecode and the variant -> canonical-opcode table.
function applyOpcodeVariants(code, variantMin, variantMax) {
    const minV = Math.max(1, variantMin || 2);
    const maxV = Math.max(minV, variantMax || 5);
    const variantsByOp = new Map();
    const slots = [];
    for (const key of Object.keys(OP)) {
        const op = OP[key];
        const count = minV + Math.floor(Math.random() * (maxV - minV + 1));
        variantsByOp.set(op, []);
        for (let i = 0; i < count; i++) slots.push(op);
    }
    shuffle(slots);
    const v2g = [0];
    for (let i = 0; i < slots.length; i++) {
        const id = i + 1;
        const op = slots[i];
        v2g.push(op);
        variantsByOp.get(op).push(id);
    }

    const out = code.slice();
    let pos = 0;
    while (pos < code.length) {
        const op = code[pos];
        const count = OPERAND_COUNTS[op];
        if (count === undefined) {
            throw new Error('generator: unknown opcode ' + op + ' at ' + pos);
        }
        const ids = variantsByOp.get(op);
        out[pos] = ids[Math.floor(Math.random() * ids.length)];
        pos += 1 + count;
    }
    return { code: out, v2g: v2g };
}

// XOR every code word with a rolling 16-bit key stream derived from `key`.
function packBytecode(code, key) {
    const out = new Array(code.length);
    let state = key >>> 0;
    for (let i = 0; i < code.length; i++) {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        out[i] = code[i] ^ ((state >>> 16) & 0xffff);
    }
    return out;
}

function generate(compiled, options) {
    const opts = options || {};
    const prot = opts.protection || {
        stringEncryption: !!opts.obfuscate,
        runtimeObfuscation: !!opts.obfuscate,
        opcodeVariantMin: 2,
        opcodeVariantMax: 5
    };

    const variant = applyOpcodeVariants(compiled.code,
        prot.opcodeVariantMin, prot.opcodeVariantMax);
    const bytecodeKey = (1 + Math.floor(Math.random() * 0x7ffffffe)) >>> 0;
    const packed = packBytecode(variant.code, bytecodeKey);
    const codeLiteral = '[' + packed.join(',') + ']';
    const v2gLiteral = '[' + variant.v2g.join(',') + ']';

    const poolToSerialize = prot.stringEncryption ? compiled.pool.map(encodePoolValue) : compiled.pool;
    const poolLiteral = '[' + poolToSerialize.map(serialize).join(',') + ']';
    const opLiteral = JSON.stringify(OP);

    let runtimeSource = '(' + runtimeFactory.toString() + ')';
    if (prot.runtimeObfuscation) {
        // obfuscate() emits a program (codec declaration + function declaration),
        // so wrap it in an IIFE that returns the preserved factory function.
        // Use the function's runtime name: after bundling/minification the
        // declaration inside toString() may no longer be called __runtimeFactory.
        const runtimeName = runtimeFactory.name || '__runtimeFactory';
        const obfRuntime = obfuscate(runtimeFactory.toString(), [runtimeName]);
        runtimeSource = '(function () {\n' + obfRuntime + ';\nreturn ' + runtimeName + ';\n})()';
    }

    const lines = [
        ...(compiled.shebang ? [compiled.shebang] : []),
        '// Generated by nodejs_obfuscator.',
        '(function (__top__, __host__) {',
        'var __code__ = ' + codeLiteral + ';',
        'var __pool__ = ' + poolLiteral + ';',
        'var __O__ = ' + opLiteral + ';',
        'var __V2G__ = ' + v2gLiteral + ';',
        'var __runtime__ = ' + runtimeSource + ';',
        '__runtime__(__code__, __pool__, ' + compiled.entry + ', __O__, __top__, __host__, __V2G__, ' + bytecodeKey + ');',
        '})(this, {',
        'require: typeof require !== "undefined" ? require : undefined,',
        'module: typeof module !== "undefined" ? module : undefined,',
        'exports: typeof exports !== "undefined" ? exports : undefined,',
        '__dirname: typeof __dirname !== "undefined" ? __dirname : undefined,',
        '__filename: typeof __filename !== "undefined" ? __filename : undefined,',
        'process: typeof process !== "undefined" ? process : undefined,',
        'Buffer: typeof Buffer !== "undefined" ? Buffer : undefined',
        '});',
        ''
    ];
    return lines.join('\n');
}

module.exports = { generate, serialize };
