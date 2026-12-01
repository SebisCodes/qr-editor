/**
 * The design keys of a QR document: the built-in logo symbols, every key with its default and how
 * a value is checked, a valid value in its normal form, and the design key nearest to an unknown
 * one (for the problem text of qrdoc.js).
 */

/** The built-in symbols a logo can be. */
export const ICONS = ['wifi', 'web', 'mail', 'phone', 'chat', 'pin', 'calendar', 'user', 'pay', 'star', 'heart'];

const COLOR_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const PICTURE_PATTERN = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/=\s]+$/;
const SUGGESTION_MAX_DISTANCE = 2;      // an unknown key this close to a design key names that key

/**
 * How a design key is checked: either a list of allowed values or a test.
 * @typedef {Object} KeyRule
 * @property {string} def - the default value.
 * @property {Array<string>} [values] - the allowed values (compared in lower case, or upper case with `upper`).
 * @property {boolean} [upper] - the values are upper case.
 * @property {function(string): boolean} [test] - tells whether a value is valid, when there is no list.
 * @property {string} [hint] - what a valid value looks like, for the problem text.
 */

/** Every design key with its default and how a value is checked (KeyRule). */
export const KEYS = {
    ecc: { def: 'M', values: ['L', 'M', 'Q', 'H'], upper: true },
    boost: { def: 'yes', values: ['yes', 'no'] },
    version: { def: 'auto', test: v => v === 'auto' || (/^\d+$/.test(v) && +v >= 1 && +v <= 40), hint: 'auto or 1 to 40' },
    mask: { def: 'auto', test: v => v === 'auto' || /^[0-7]$/.test(v), hint: 'auto or 0 to 7' },
    margin: { def: '4', test: v => /^\d+$/.test(v) && +v <= 20, hint: '0 to 20 modules' },
    color: { def: '#000000', test: v => COLOR_PATTERN.test(v), hint: 'a color like #1d2b53' },
    color2: { def: '', test: v => v === '' || COLOR_PATTERN.test(v), hint: 'a color like #1d2b53' },
    gradient: { def: 'none', values: ['none', 'linear', 'radial'] },
    angle: { def: '45', test: v => /^\d+$/.test(v) && +v <= 360, hint: '0 to 360 degrees' },
    background: { def: '#ffffff', test: v => v === 'transparent' || COLOR_PATTERN.test(v), hint: 'a color like #ffffff, or transparent' },
    modules: { def: 'square', values: ['square', 'rounded', 'dots', 'soft', 'diamond', 'bars-v', 'bars-h'] },
    'eye-frame': { def: 'square', values: ['square', 'rounded', 'circle', 'leaf'] },
    'eye-ball': { def: 'square', values: ['square', 'rounded', 'circle', 'diamond', 'leaf'] },
    'eye-color': { def: '', test: v => v === '' || COLOR_PATTERN.test(v), hint: 'a color like #1d2b53' },
    logo: { def: 'none', test: v => v === 'none' || ICONS.includes(v) || PICTURE_PATTERN.test(v), hint: `none, ${ICONS.join(', ')} or a picture as data:image/png;base64,…` },
    'logo-size': { def: '20', test: v => /^\d+$/.test(v) && +v >= 5 && +v <= 30, hint: '5 to 30 percent' },
    'logo-clear': { def: 'yes', values: ['yes', 'no'] },
    caption: { def: '', test: () => true },
    'caption-position': { def: 'below', values: ['below', 'above'] },
    frame: { def: 'none', values: ['none', 'line', 'filled'] },
    'frame-color': { def: '', test: v => v === '' || COLOR_PATTERN.test(v), hint: 'a color like #1d2b53' },
};

/** The default value of every design key. */
export const DEFAULTS = Object.fromEntries(Object.entries(KEYS).map(([key, rule]) => [key, rule.def]));

/**
 * The design of a code: every key of KEYS with its value.
 * @typedef {Object<string, string>} Design
 */

/**
 * Tells whether a value is valid for a key.
 * @param {string} key - a key of KEYS.
 * @param {string} value - the value as written.
 * @returns {boolean} true when the value is allowed.
 */
export function isValidValue(key, value) {
    const rule = KEYS[key];
    return rule.values ? rule.values.includes(rule.upper ? value.toUpperCase() : value.toLowerCase()) : rule.test(value);
}

/**
 * Returns a valid value in its normal form: list values in their case, colors as #rrggbb in lower case.
 * @param {string} key - a key of KEYS.
 * @param {string} value - a valid value as written.
 * @returns {string} the normal form.
 */
export function getNormalValue(key, value) {
    const rule = KEYS[key];
    if (rule.values) return rule.upper ? value.toUpperCase() : value.toLowerCase();
    return COLOR_PATTERN.test(value) ? expandColor(value) : value;
}

/**
 * Writes a color #rgb as #rrggbb, in lower case.
 * @param {string} color - a color #rgb or #rrggbb.
 * @returns {string} the color as #rrggbb.
 */
function expandColor(color) {
    return (color.length === 4 ? '#' + [...color.slice(1)].map(digit => digit + digit).join('') : color).toLowerCase();
}

/**
 * Finds the design key closest to a key, within SUGGESTION_MAX_DISTANCE edits.
 * @param {string} key - the unknown key in lower case.
 * @returns {?string} the closest design key, null when none is close.
 */
export function findNearKey(key) {
    let best = null, bestDistance = SUGGESTION_MAX_DISTANCE + 1;
    for (const name of Object.keys(KEYS)) {
        const distance = getEditDistance(key, name);
        if (distance < bestDistance) { best = name; bestDistance = distance; }
    }
    return best;
}

/**
 * Returns the number of single-character edits (insert, delete, replace) between two words.
 * @param {string} first - one word.
 * @param {string} second - the other word.
 * @returns {number} the Levenshtein distance.
 */
function getEditDistance(first, second) {
    let previous = Array.from({ length: second.length + 1 }, (unused, index) => index);
    for (let row = 1; row <= first.length; row++) {
        const current = [row];
        for (let column = 1; column <= second.length; column++) {
            const cost = first[row - 1] === second[column - 1] ? 0 : 1;
            current.push(Math.min(previous[column] + 1, current[column - 1] + 1, previous[column - 1] + cost));
        }
        previous = current;
    }
    return previous[second.length];
}
