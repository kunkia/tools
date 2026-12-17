// Opcode table — single source of truth shared by the compiler and the VM
// runtime. The runtime receives this object serialized in the generated output
// (see src/vm/generator.js), so the factory source can stay a plain JS function.
//
// P1: plain opcodes. P8 will add a per-build variant table (byte -> group).
'use strict';

module.exports = {
    // stack
    PUSH: 1,
    POP: 2,
    DUP: 3,
    DUP2: 4,

    // variables
    LOAD: 5,
    STORE: 6,
    DECL: 7,

    // unary
    NOT: 8,
    NEG: 9,
    POS: 10,
    TYPEOF: 11,
    VOID: 12,
    BITNOT: 13,

    // binary arithmetic
    ADD: 14,
    SUB: 15,
    MUL: 16,
    DIV: 17,
    MOD: 18,
    POW: 19,

    // bitwise
    BAND: 20,
    BOR: 21,
    BXOR: 22,
    SHL: 23,
    SHR: 24,
    USHR: 25,

    // comparison
    LT: 26,
    GT: 27,
    LE: 28,
    GE: 29,
    EQ: 30,
    NEQ: 31,
    SEQ: 32,
    SNEQ: 33,
    INSTANCEOF: 34,
    IN: 35,

    // control flow
    JMP: 36,
    JMP_FALSE: 37,
    JMP_TRUE: 38,
    JMP_NNULL: 39,

    // functions
    MK_FUNC: 40,
    CALL: 41,
    CALL_METHOD: 42,
    NEW: 43,
    RETURN: 44,

    // objects & properties
    NEW_OBJ: 45,
    NEW_ARR: 46,
    GET_PROP: 47,
    SET_PROP: 48,
    GET_ELEM: 49,
    SET_ELEM: 50,

    // misc
    THIS: 51,

    // exceptions (P3)
    THROW: 52,
    TRY_PUSH: 53,      // operands: catchAddr, finallyAddr, endAddr
    TRY_OK: 54,        // normal completion of try body / catch body
    FINALLY_END: 55,   // end of finally block; resumes pending completion
    SCOPE_ENTER: 56,
    SCOPE_EXIT: 57,
    UNWIND_JUMP: 58,   // operands: target, tryDepth (break/continue through finally)
    BIND: 59,          // pop value, create/overwrite binding in current scope (catch param)

    // modern syntax (P4)
    TO_ARRAY: 60,      // pop iterable -> array (array destructuring)
    ARR_REST: 61,      // operand index; [arr] -> [arr, arr.slice(index)]
    ARR_APPEND: 62,    // [arr, val] -> [arr] (push)
    ARR_SPREAD: 63,    // [arr, iterable] -> [arr] (append iterable items)
    ARR_HOLE: 64,      // [arr] -> [arr] (extend length by 1, hole)
    OBJ_SPREAD: 65,    // [target, src] -> [target] (own enumerable copy)
    OBJ_REST: 66,      // [src, excludedKeys] -> [restObject]
    CALL_SPREAD: 67,   // [fn, argsArray] -> result
    CALL_METHOD_SPREAD: 68, // [thisObj, fn, argsArray] -> result
    NEW_SPREAD: 69,    // [ctor, argsArray] -> instance
    ARGS_SLICE: 70,    // operand start index; push raw args slice
    ITER_OPEN: 71,     // pop iterable -> push iterator
    ITER_NEXT: 72,     // operand doneAddr; peek iterator, if done jump, else push value
    FOR_IN_KEYS: 73,   // pop object -> push for-in key array

    // classes (P5)
    DEF_METHOD: 74,    // operand keyIdx; [target, fn] -> [] (define non-enumerable method)
    DEF_ACCESSOR: 75,  // operands keyIdx, kind (0 get, 1 set); [target, fn] -> []
    CLASS_EXTEND: 76,  // [ctor, superCtor] -> [ctor] (prototype + static inheritance)
    SUPER_CALL: 77,    // operand argc; [superCtor, args...] -> [this]
    SUPER_CALL_SPREAD: 78, // [superCtor, argsArray] -> [this]
    SET_FUNC_NAME: 79, // operand nameIdx; set name of function on top of stack
    NEW_TARGET: 80,    // push new.target (or undefined)

    // async / await (P6)
    AWAIT: 81,         // pop value/promise, suspend until settled, push result

    // protection layer (P8)
    HASH_EQ: 82        // [value, djb2Hash] -> boolean (string equality without plaintext literal)
};
