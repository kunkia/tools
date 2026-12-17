// Differential test harness.
//
// The single most important quality gate for this project: run a fixture as plain
// JS and as a protected script, then compare stdout. Any mismatch means the
// compiler is silently wrong — which is the worst failure mode for an obfuscator.
//
// The `build` function is injected so the harness can be verified independently
// of the compiler (see tests/run.js --selftest).

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

function createHarness(options) {
    const opts = options || {};
    const build = opts.build;
    const obfuscate = !!opts.obfuscate;
    const maxPhase = opts.maxPhase === undefined ? Infinity : opts.maxPhase;
    const quiet = !!opts.quiet;
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'njsobf-diff-'));

    const results = {
        pass: 0,
        fail: 0,
        pending: 0,
        failures: []
    };

    function log(line) {
        if (!quiet) console.log(line);
    }

    function runScript(file) {
        try {
            return execFileSync(process.execPath, [file], {
                encoding: 'utf8',
                timeout: opts.timeout || 20000,
                stdio: ['ignore', 'pipe', 'pipe']
            });
        } catch (e) {
            return 'EXIT_ERROR: ' + (e.stderr || e.message);
        }
    }

    function compileQuietly(srcFile, outFile) {
        const origLog = console.log;
        console.log = function () {};
        try {
            return build(srcFile, outFile, obfuscate);
        } finally {
            console.log = origLog;
        }
    }

    // fixture: { src, phase, reject?, skip? }
    function runFixture(name, fixture) {
        if (fixture.phase > maxPhase) {
            results.pending++;
            log('SKIP  ' + name + '  (phase ' + fixture.phase + ' not reached)');
            return;
        }

        const srcFile = path.join(tmp, name + '.js');
        const outFile = path.join(tmp, name + '.protected.js');
        fs.writeFileSync(srcFile, fixture.src);

        // Extra sibling files (e.g. for require('./helper.js') cases).
        if (fixture.files) {
            const extra = Object.keys(fixture.files);
            for (let i = 0; i < extra.length; i++) {
                fs.writeFileSync(path.join(tmp, extra[i]), fixture.files[extra[i]]);
            }
        }

        // Compile-time rejection cases: the compiler must throw, never emit a
        // silently-wrong artifact.
        if (fixture.reject) {
            let rejected = false;
            let msg = '';
            try {
                compileQuietly(srcFile, outFile);
            } catch (e) {
                rejected = true;
                msg = e.message;
            }
            if (rejected) {
                results.pass++;
                log('PASS  reject/' + name + '  (' + String(msg).slice(0, 70) + ')');
            } else {
                results.fail++;
                results.failures.push({ name: 'reject/' + name, reason: 'compiled without error but should have been rejected' });
                log('FAIL  reject/' + name + '  (compiled without error)');
            }
            return;
        }

        const expected = runScript(srcFile);

        try {
            compileQuietly(srcFile, outFile);
        } catch (e) {
            results.fail++;
            results.failures.push({ name, reason: 'BUILD FAILED: ' + e.message });
            log('FAIL  ' + name + '  (build error: ' + e.message + ')');
            return;
        }

        const actual = runScript(outFile);

        if (expected === actual) {
            results.pass++;
            log('PASS  ' + name);
        } else {
            results.fail++;
            results.failures.push({ name, expected, actual });
            log('FAIL  ' + name);
            log('  expected: ' + JSON.stringify(expected));
            log('  actual:   ' + JSON.stringify(actual));
        }
    }

    function runAll(fixtures) {
        const names = Object.keys(fixtures);
        for (let i = 0; i < names.length; i++) {
            runFixture(names[i], fixtures[names[i]]);
        }
        return results;
    }

    function cleanup() {
        try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }

    function report() {
        log('');
        log('=== ' + results.pass + ' passed, ' + results.fail + ' failed, ' + results.pending + ' pending ===');
        if (results.fail > 0) {
            log('');
            log('Failures:');
            results.failures.forEach(function (f) {
                log('  - ' + f.name + (f.reason ? ': ' + f.reason : ''));
            });
        }
    }

    return { runAll, runFixture, cleanup, report, results };
}

module.exports = { createHarness };
