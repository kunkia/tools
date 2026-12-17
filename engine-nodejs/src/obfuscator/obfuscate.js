// VM runtime source obfuscator (JS -> JS).
//
// Migrated from KrakVm (MIT, Copyright (c) 2026 Krakes):
//   D:/dev/work_space_ts/KrakVm/src/obfuscator/obfuscate.js
//
// Purpose: obfuscate the generated VM interpreter source before it is embedded
// in the output script. This is orthogonal to bytecode compilation.
//
// What it does: identifier renaming, string -> char-code XOR codec, single-use
// constant folding, UglifyJS minification.
//
// Deliberately avoided (heuristic-AV triggers): custom base64 alphabets, LCG
// keystreams whose state is scattered across globals.
//
// Verified: output does not trip Windows Defender Obfuse-family detection.
var acorn = require('acorn');
var estraverse = require('estraverse');
var { generate } = require('astring');
// Vendored single-file build of uglify-js (see scripts/vendor-uglify.mjs):
// the upstream Node entry loads its lib files via fs + new Function, which
// does not work in browsers or Workers.
var UglifyJS = require('../../vendor/uglifyjs.bundle.cjs');
var RESERVED = new Set([
    'undefined', 'null', 'true', 'false', 'NaN', 'Infinity',
    'arguments', 'this', 'eval', 'console', 'window', 'global', 'globalThis',
    'require', 'module', 'exports', '__dirname', '__filename',
    'process', 'Buffer', 'setTimeout', 'setInterval', 'clearTimeout',
    'clearInterval', 'Date', 'Math', 'JSON', 'String', 'Number',
    'Boolean', 'Array', 'Object', 'Function', 'Error', 'TypeError',
    'RegExp', 'Map', 'Set', 'Promise', 'Symbol', 'Proxy', 'Reflect',
    'parseInt', 'parseFloat', 'isNaN', 'isFinite', 'encodeURIComponent',
    'decodeURIComponent', 'encodeURI', 'decodeURI', 'atob', 'btoa',
    'Uint8Array', 'Int32Array', 'Float64Array', 'ArrayBuffer',
    'DataView', 'WeakMap', 'WeakSet',
    'var', 'let', 'const', 'function', 'return', 'if', 'else',
    'for', 'while', 'do', 'switch', 'case', 'break', 'continue',
    'new', 'delete', 'typeof', 'instanceof', 'in', 'throw', 'try',
    'catch', 'finally', 'class', 'extends', 'super', 'yield',
    'async', 'await', 'import', 'export', 'default', 'void', 'with',
    'debugger', 'of'
]);
var generatedHexIds = new Set();
function genHexId(idx) {
    var hex;
    do {
        hex = '_0x' + Math.floor(Math.random() * 0xFFFFFF).toString(16);
    } while (generatedHexIds.has(hex) || RESERVED.has(hex));
    generatedHexIds.add(hex);
    return hex;
}
function shuffleArray(array) {
    var copy = array.slice();
    for (var i = copy.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1));
        var temp = copy[i];
        copy[i] = copy[j];
        copy[j] = temp;
    }
    return copy;
}
// Lightweight string codec: each string becomes a char-code array XORed with a
// per-site key. Deliberately simple — a custom base64 alphabet plus an LCG whose
// state is scattered across globals is exactly the shape heuristic AV engines
// associate with malware string encryption, so we avoid it.
function generateStringCodec(codecName) {
    var siteCounter = 0;
    var _s = genHexId(), _k = genHexId(), _r = genHexId();

    var decoderTemplate = `
    var ${codecName} = function(${_s}, ${_k}) {
        var ${_r} = '';
        for (var i = 0; i < ${_s}.length; i++) ${_r} += String.fromCharCode(${_s}[i] ^ ${_k});
        return ${_r};
    };
    `;

    var decoderAst = acorn.parse(decoderTemplate, { ecmaVersion: 2020 }).body[0];

    return {
        encodeAst: function (str) {
            var key = (siteCounter++ * 37 + 91) & 0x7FFF;
            var codes = [];
            for (var i = 0; i < str.length; i++) codes.push(str.charCodeAt(i) ^ key);
            return {
                type: 'ArrayExpression',
                elements: [
                    {
                        type: 'ArrayExpression',
                        elements: codes.map(function (c) { return { type: 'Literal', value: c }; })
                    },
                    { type: 'Literal', value: key }
                ]
            };
        },
        decoderAst: decoderAst,
        scatteredAsts: []
    };
}
function obfuscate(code, preserve) {
    var ast;
    try {
        ast = acorn.parse(code, { ecmaVersion: 2020 });
    } catch (e) {
        console.error("Parse Error during Obfuscation: ", e.message);
        return code;
    }
    var preserveSet = new Set(preserve || []);
    var nameIdx = 0;
    var codecName = genHexId(nameIdx++);
    var codecData = generateStringCodec(codecName);
    ast = estraverse.replace(ast, {
        leave: function (node, parent) {
            if (node.type === 'MemberExpression' && !node.computed && node.property.type === 'Identifier') {
                if (node.property.name.length <= 4) return node;
                if (Math.random() < 0.5) return node;

                var encodedAst = codecData.encodeAst(node.property.name);
                return {
                    type: 'MemberExpression',
                    computed: true,
                    object: node.object,
                    property: {
                        type: 'CallExpression',
                        callee: { type: 'Identifier', name: codecName },
                        arguments: encodedAst.elements
                    }
                };
            }
            if (node.type === 'Literal' && typeof node.value === 'string') {
                if (node.value.length <= 4 || Math.random() < 0.5) return node;
                if (parent && parent.type === 'Property' && parent.key === node && !parent.computed) return node;
                var encodedAst = codecData.encodeAst(node.value);
                return {
                    type: 'CallExpression',
                    callee: { type: 'Identifier', name: codecName },
                    arguments: encodedAst.elements
                };
            }
        }
    });
    var usageCounts = new Map();
    var varDecls = new Map();
    var validScope = new Map();
    estraverse.traverse(ast, {
        enter: function (node, parent) {
            if (node.type === 'Identifier') {
                if (parent.type === 'MemberExpression' && !parent.computed && parent.property === node) return;
                if (parent.type === 'Property' && !parent.computed && parent.key === node) return;
                var name = node.name;
                if (!(parent.type === 'VariableDeclarator' && parent.id === node) &&
                    !(parent.type === 'FunctionDeclaration' && parent.id === node)) {
                    usageCounts.set(name, (usageCounts.get(name) || 0) + 1);
                }
            }
            if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier' && node.init && node.init.type !== 'FunctionExpression') {
                var name = node.id.name;
                if (node.init.type === 'Literal' || node.init.type === 'Identifier' || node.init.type === 'MemberExpression') {
                    varDecls.set(name, node.init);
                }
            }
            if (node.type === 'AssignmentExpression' && node.left.type === 'Identifier') varDecls.delete(node.left.name);
            if (node.type === 'UpdateExpression' && node.argument.type === 'Identifier') varDecls.delete(node.argument.name);
        }
    });
    ast = estraverse.replace(ast, {
        leave: function (node, parent) {
            if (node.type === 'Identifier') {
                if (parent.type === 'MemberExpression' && !parent.computed && parent.property === node) return node;
                if (parent.type === 'Property' && !parent.computed && parent.key === node) return node;
                if (parent.type === 'VariableDeclarator' && parent.id === node) return node;
                var name = node.name;
                if (varDecls.has(name) && usageCounts.get(name) === 1 && Math.random() < 0.8) {
                    var foldedInit = varDecls.get(name);
                    validScope.set(name, true);
                    return foldedInit;
                }
            }
        }
    });
    ast = estraverse.replace(ast, {
        leave: function (node, parent) {
            if (node.type === 'VariableDeclaration') {
                var newDecls = node.declarations.filter(d => {
                    if (d.id.type === 'Identifier' && validScope.has(d.id.name)) return false;
                    return true;
                });
                if (newDecls.length === 0) return this.remove();
                node.declarations = newDecls;
                return node;
            }
        }
    });

    var renameMap = {};
    estraverse.traverse(ast, {
        enter: function (node, parent) {
            if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') {
                renameMap[node.id.name] = true;
            } else if (node.type === 'FunctionDeclaration' && node.id) {
                renameMap[node.id.name] = true;
                node.params.forEach(p => { if (p.type === 'Identifier') renameMap[p.name] = true; });
            } else if (node.type === 'FunctionExpression' && node.id) {
                renameMap[node.id.name] = true;
                node.params.forEach(p => { if (p.type === 'Identifier') renameMap[p.name] = true; });
            }
            if (node.type === 'CatchClause' && node.param && node.param.type === 'Identifier') {
                renameMap[node.param.name] = true;
            }
        }
    });
    Object.keys(renameMap).forEach(name => {
        if (!RESERVED.has(name) && !preserveSet.has(name) && name !== codecName) {
            renameMap[name] = genHexId(nameIdx++);
        } else {
            delete renameMap[name];
        }
    });
    ast = estraverse.replace(ast, {
        leave: function (node, parent) {
            if (node.type === 'Identifier' && renameMap[node.name]) {
                if (parent && parent.type === 'MemberExpression' && !parent.computed && parent.property === node) return node;
                if (parent && parent.type === 'Property' && !parent.computed && parent.key === node) return node;
                return { type: 'Identifier', name: renameMap[node.name] };
            }
        }
    });
    ast.body.unshift(codecData.decoderAst);
    var scatterNodes = shuffleArray(codecData.scatteredAsts);
    for (var si = 0; si < scatterNodes.length; si++) {
        ast.body.splice(1 + si, 0, scatterNodes[si]);
    }
    var obfCode = generate(ast, { format: { indent: { style: '' }, space: '' } });
    var minified = UglifyJS.minify(obfCode);
    if (!minified.error && minified.code) {
        obfCode = minified.code;
    }
    return obfCode;
}
module.exports = { obfuscate };
