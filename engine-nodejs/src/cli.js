#!/usr/bin/env node
// Command line interface for nodejs_obfuscator.
//
//   node src/cli.js input.js -o output.js [options]
//
// Protection is ON by default; use --no-obfuscate to build without the P8
// protection layer (still bytecode-compiled, but strings/names stay readable).
'use strict';

const fs = require('fs');
const path = require('path');
const { build } = require('./index.js');
const pkg = require('../package.json');

const USAGE = `nodejs_obfuscator ${pkg.version} — JavaScript bytecode VM obfuscator

Usage:
  node src/cli.js <input.js> [-o <output.js>] [options]

Options:
  -o, --output <file>       Output file (default: <input>.protected.js)
  --no-obfuscate            Disable the protection layer
  --strength <level>        Protection strength: light | standard | max (default: standard)
  --no-strings              Disable constant-pool string XOR encoding
  --no-hash-compare         Disable DJB2 hash comparisons for string literals
  --no-rename               Disable identifier renaming
  --no-dead-code            Disable dead-code injection
  --no-runtime-obfuscation  Disable embedded runtime source obfuscation
  --no-opcode-variants      Use a single opcode variant per instruction
  -h, --help                Show this help
  -v, --version             Show version

Examples:
  node src/cli.js app.js -o app.protected.js
  node src/cli.js app.js -o app.protected.js --strength max
  node src/cli.js app.js -o app.protected.js --no-obfuscate
`;

function fail(message) {
    console.error('Error: ' + message);
    console.error('');
    console.error('Run with --help for usage.');
    process.exit(1);
}

function parseArgs(argv) {
    const opts = {
        input: null,
        output: null,
        obfuscate: undefined,
        strength: undefined,
        flags: {}
    };
    function valueAt(i, name) {
        if (i + 1 >= argv.length || argv[i + 1].startsWith('-')) {
            fail('missing value for ' + name);
        }
        return argv[i + 1];
    }
    for (let i = 0; i < argv.length; i++) {
        const arg = argv[i];
        switch (arg) {
            case '-h':
            case '--help':
                opts.help = true;
                break;
            case '-v':
            case '--version':
                opts.version = true;
                break;
            case '-o':
            case '--output':
                opts.output = valueAt(i, arg);
                i++;
                break;
            case '--obfuscate':
                opts.obfuscate = true;
                break;
            case '--no-obfuscate':
                opts.obfuscate = false;
                break;
            case '--strength': {
                const level = valueAt(i, arg);
                if (['light', 'standard', 'max'].indexOf(level) < 0) {
                    fail('invalid --strength value "' + level + '" (expected light, standard or max)');
                }
                opts.strength = level;
                i++;
                break;
            }
            case '--no-strings':
                opts.flags.stringEncryption = false;
                break;
            case '--no-hash-compare':
                opts.flags.hashCompare = false;
                break;
            case '--no-rename':
                opts.flags.identifierRenaming = false;
                break;
            case '--no-dead-code':
                opts.flags.deadCode = false;
                break;
            case '--no-runtime-obfuscation':
                opts.flags.runtimeObfuscation = false;
                break;
            case '--no-opcode-variants':
                opts.flags.opcodeVariants = false;
                break;
            default:
                if (arg.startsWith('-')) {
                    fail('unknown option "' + arg + '"');
                }
                if (opts.input !== null) {
                    fail('unexpected extra argument "' + arg + '"');
                }
                opts.input = arg;
        }
    }
    return opts;
}

function defaultOutput(input) {
    const dir = path.dirname(input);
    const base = path.basename(input);
    const ext = path.extname(base) || '.js';
    const stem = base.slice(0, base.length - ext.length);
    return path.join(dir, stem + '.protected' + ext);
}

function main() {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) {
        process.stdout.write(USAGE);
        return;
    }
    if (opts.version) {
        console.log(pkg.version);
        return;
    }
    if (!opts.input) {
        fail('missing input file');
    }
    const inputPath = path.resolve(opts.input);
    let stat;
    try {
        stat = fs.statSync(inputPath);
    } catch (e) {
        fail('cannot read input file "' + opts.input + '"');
    }
    if (!stat.isFile()) {
        fail('input is not a file: "' + opts.input + '"');
    }
    const outputPath = path.resolve(opts.output || defaultOutput(opts.input));
    if (outputPath === inputPath) {
        fail('output path must differ from input path');
    }

    const protectOn = opts.obfuscate === false ? false : true;
    let buildOptions;
    if (!protectOn) {
        buildOptions = false;
    } else {
        buildOptions = Object.assign({
            obfuscate: true,
            strength: opts.strength || 'standard'
        }, opts.flags);
    }

    let result;
    try {
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        result = build(inputPath, outputPath, buildOptions);
    } catch (e) {
        console.error('Build failed: ' + (e && e.message ? e.message : String(e)));
        process.exit(1);
    }

    const mode = result.options.obfuscate
        ? 'protected (strength=' + result.options.strength + ')'
        : 'unprotected';
    console.log('input    : ' + inputPath);
    console.log('output   : ' + outputPath);
    console.log('mode     : ' + mode);
    console.log('bytecode : ' + result.bytecodeSize + ' words');
    console.log('pool     : ' + result.poolSize + ' entries');
    console.log('size     : ' + result.outputSize + ' bytes');

    // Keep executable bit when the input carried a shebang.
    if (process.platform !== 'win32') {
        try {
            if (fs.readFileSync(inputPath, 'utf8').slice(0, 2) === '#!') {
                fs.chmodSync(outputPath, stat.mode | 0o111);
            }
        } catch (e) { /* non-fatal */ }
    }
}

main();
