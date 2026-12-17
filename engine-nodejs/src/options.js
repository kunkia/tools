// Protection option normalization shared by the Node build entry (src/index.js)
// and the browser / Workers entry (browser.js). Pure: no Node APIs.

'use strict';

const STRENGTHS = ['light', 'standard', 'max'];

const STRENGTH_PRESETS = {
    light: { opcodeVariantMin: 2, opcodeVariantMax: 2, deadCodeLevel: 1, deadCodeFnBudget: 2 },
    standard: { opcodeVariantMin: 2, opcodeVariantMax: 5, deadCodeLevel: 1, deadCodeFnBudget: 8 },
    max: { opcodeVariantMin: 5, opcodeVariantMax: 8, deadCodeLevel: 2, deadCodeFnBudget: 20 }
};

function normalizeOptions(options) {
    if (options === undefined || options === null) {
        // Omitting options means "full protection" (same as an object with all
        // defaults). Pass false / { obfuscate: false } to disable protection.
        return buildFlags(true, 'standard', {});
    }
    if (typeof options === 'boolean') {
        return buildFlags(options, 'standard', {});
    }
    if (typeof options !== 'object') {
        throw new TypeError('build options must be a boolean or an object');
    }
    const obfuscate = options.obfuscate === undefined ? true : !!options.obfuscate;
    const strength = options.strength || 'standard';
    if (STRENGTHS.indexOf(strength) < 0) {
        throw new Error('invalid strength "' + strength + '" (expected light, standard or max)');
    }
    return buildFlags(obfuscate, strength, options);
}

function buildFlags(obfuscate, strength, o) {
    const preset = STRENGTH_PRESETS[strength] || STRENGTH_PRESETS.standard;
    // Protection toggles only apply when the master switch is on; individual
    // flags default to true and can be turned off explicitly.
    function flag(name) {
        return obfuscate && (o[name] === undefined ? true : !!o[name]);
    }
    const variantsOn = flag('opcodeVariants');
    const variantRange = obfuscate ? preset : STRENGTH_PRESETS.standard;
    return {
        obfuscate: obfuscate,
        strength: obfuscate ? strength : 'off',
        stringEncryption: flag('stringEncryption'),
        hashCompare: flag('hashCompare'),
        identifierRenaming: flag('identifierRenaming'),
        deadCode: flag('deadCode'),
        runtimeObfuscation: flag('runtimeObfuscation'),
        opcodeVariants: variantsOn,
        opcodeVariantMin: variantsOn ? variantRange.opcodeVariantMin : 1,
        opcodeVariantMax: variantsOn ? variantRange.opcodeVariantMax : 1,
        deadCodeLevel: preset.deadCodeLevel,
        deadCodeFnBudget: preset.deadCodeFnBudget
    };
}

module.exports = {
    STRENGTHS: STRENGTHS,
    STRENGTH_PRESETS: STRENGTH_PRESETS,
    normalizeOptions: normalizeOptions
};