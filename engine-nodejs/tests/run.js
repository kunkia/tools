// Differential test runner.
//
//   node tests/run.js                 verify against the real compiler (needs src/index.js)
//   node tests/run.js --phase 3       only verify fixtures up to phase 3
//   node tests/run.js --obfuscate     build with the obfuscation layer enabled
//   node tests/run.js --selftest      verify the harness itself using an identity
//                                     "compiler" (copies source to output). Proves
//                                     the framework works before P1 exists.
//   node tests/run.js --list          list fixtures and their phases

const fs = require('fs');
const path = require('path');
const { createHarness } = require('./harness.js');
const fixtures = require('./fixtures.js');

const args = process.argv.slice(2);

function flag(name) {
    return args.includes(name);
}

function option(name, fallback) {
    const i = args.indexOf(name);
    if (i >= 0 && i + 1 < args.length) return args[i + 1];
    return fallback;
}

if (flag('--list')) {
    const names = Object.keys(fixtures);
    for (let i = 0; i < names.length; i++) {
        const f = fixtures[names[i]];
        console.log(
            'P' + f.phase +
            (f.reject ? '  [reject]' : '         ') +
            '  ' + names[i]
        );
    }
    console.log('\ntotal: ' + names.length + ' fixtures');
    process.exit(0);
}

const maxPhase = option('--phase', undefined);
const obfuscate = flag('--obfuscate');
const selftest = flag('--selftest');

// ---------------------------------------------------------------------------
// Build function
// ---------------------------------------------------------------------------

let build;

if (selftest) {
    // Identity compiler: output === input. Every non-reject fixture must pass,
    // every reject fixture must fail to build. This validates the harness and
    // the fixtures themselves, independent of any compiler implementation.
    build = function (srcFile, outFile) {
        const src = fs.readFileSync(srcFile, 'utf8');
        if (/\beval\s*\(|new\s+Function\s*\(|function\s*\*|tag`/.test(src)) {
            throw new Error('self-test: rejected by identity compiler');
        }
        fs.writeFileSync(outFile, src);
    };
} else {
    let mod;
    try {
        mod = require('../src/index.js');
    } catch (e) {
        console.error('Cannot load src/index.js: ' + e.message);
        console.error('The compiler is not implemented yet (see docs/PLAN.md).');
        console.error('Use --selftest to verify the harness itself.');
        process.exit(2);
    }
    if (typeof mod.build !== 'function') {
        console.error('src/index.js does not export a build() function.');
        process.exit(2);
    }
    build = mod.build;
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

console.log('=== nodejs_obfuscator differential test ===');
console.log('mode:      ' + (selftest ? 'SELFTEST (identity compiler)' : 'compiler'));
console.log('obfuscate: ' + obfuscate);
console.log('max phase: ' + (maxPhase === undefined ? 'all' : maxPhase));
console.log('fixtures:  ' + Object.keys(fixtures).length);
console.log('');

const harness = createHarness({
    build: build,
    obfuscate: obfuscate,
    maxPhase: maxPhase === undefined ? Infinity : Number(maxPhase)
});

const results = harness.runAll(fixtures);
harness.report();
harness.cleanup();

process.exit(results.fail > 0 ? 1 : 0);
