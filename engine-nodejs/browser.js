// Browser / Workers entry point for the nodejs_obfuscator engine.
// Pure string-to-string: no fs, no process, no eval / new Function — safe to
// bundle for the browser page and for the Cloudflare Worker API.
//
// Mirrors build() in src/index.js minus the file I/O.

'use strict';

const { normalizeOptions } = require('./src/options.js');
const { compile } = require('./src/compiler/compiler.js');
const { generate } = require('./src/vm/generator.js');

function ObfuscateSource(source, options) {
    if (typeof source !== 'string') {
        throw new TypeError('source must be a string');
    }
    const flags = normalizeOptions(options === undefined ? undefined : options);
    const compiled = compile(source, {
        protection: {
            identifierRenaming: flags.identifierRenaming,
            hashCompare: flags.hashCompare,
            deadCode: flags.deadCode,
            deadCodeLevel: flags.deadCodeLevel,
            deadCodeFnBudget: flags.deadCodeFnBudget
        }
    });
    const code = generate(compiled, {
        protection: {
            stringEncryption: flags.stringEncryption,
            runtimeObfuscation: flags.runtimeObfuscation,
            opcodeVariantMin: flags.opcodeVariantMin,
            opcodeVariantMax: flags.opcodeVariantMax
        }
    });
    return {
        code: code,
        stats: {
            sourceSize: source.length,
            bytecodeSize: compiled.code.length,
            constantCount: compiled.pool.length,
            outputSize: code.length,
            excludedFunctions: [],
            warnings: []
        }
    };
}

module.exports = { ObfuscateSource: ObfuscateSource };