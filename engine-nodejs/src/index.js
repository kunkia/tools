// Build entry point (Node, file based).
//
//   build(inputPath, outputPath, options) ->
//     { outputPath, bytecodeSize, poolSize, outputSize, options }
//
//   inputPath   source .js file
//   outputPath  protected .js file to write
//   options     omitted/true = full protection, false = none, or object:
//     {
//       obfuscate: true,                 // master switch (default true for object options)
//       strength: 'light'|'standard'|'max',
//       stringEncryption: true,          // pool strings encoded as XOR char arrays
//       hashCompare: true,               // ===/!== against string literals -> DJB2 hash
//       identifierRenaming: true,        // rename user-declared identifiers
//       deadCode: true,                  // opaque-predicate dead blocks
//       runtimeObfuscation: true,        // obfuscate embedded VM runtime source
//       opcodeVariants: true             // polymorphic opcode variant table
//     }
//
// Option normalization lives in ./options.js so the browser entry (browser.js)
// can share it without pulling in Node's fs.

'use strict';

const fs = require('fs');
const { compile } = require('./compiler/compiler.js');
const { generate } = require('./vm/generator.js');
const { normalizeOptions } = require('./options.js');

function build(inputPath, outputPath, options) {
    const flags = normalizeOptions(options);
    const source = fs.readFileSync(inputPath, 'utf8');
    const compiled = compile(source, {
        filename: inputPath,
        protection: {
            identifierRenaming: flags.identifierRenaming,
            hashCompare: flags.hashCompare,
            deadCode: flags.deadCode,
            deadCodeLevel: flags.deadCodeLevel,
            deadCodeFnBudget: flags.deadCodeFnBudget
        }
    });
    const output = generate(compiled, {
        protection: {
            stringEncryption: flags.stringEncryption,
            runtimeObfuscation: flags.runtimeObfuscation,
            opcodeVariantMin: flags.opcodeVariantMin,
            opcodeVariantMax: flags.opcodeVariantMax
        }
    });
    fs.writeFileSync(outputPath, output, 'utf8');
    return {
        outputPath: outputPath,
        bytecodeSize: compiled.code.length,
        poolSize: compiled.pool.length,
        outputSize: output.length,
        options: flags
    };
}

module.exports = {
    build: build,
    normalizeOptions: normalizeOptions
};