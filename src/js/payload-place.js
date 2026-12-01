/**
 * The places of the parts of a content, for the problems of payload-check.js: each function
 * returns the range of a part as offsets in the content ({pos, end}), or null when the part is
 * not there. Where a part may stand twice, the range is that of the part the reader of payload.js
 * keeps: the last one, or the first one where the reader keeps the first. The formats are those of payload.js: KEY:value parts separated by ";" (WiFi,
 * MeCard, MATMSG), properties on lines (vCard, iCalendar), the scheme of a URI, and lines.
 */

import { ITEM_GROUP } from './payload-contact.js?v=3';

const ESCAPE_CHARACTER = '\\';
const PART_SEPARATOR = ';';
const KEY_SEPARATOR = ':';
const LINE_BREAK = '\n';
const CARRIAGE_RETURN = '\r';
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * A range in the content.
 * @typedef {Object} ContentRange
 * @property {number} pos - the offset of its first character.
 * @property {number} end - the offset after its last character (pos for an empty part).
 */

/**
 * Returns the range of the value of a part "KEY:value" in a text of parts separated by ";"
 * (backslash escapes kept), the last part with the key, as the readers keep the last one.
 * @param {string} content - the content.
 * @param {string} key - the key in upper case, for example "P".
 * @param {number} start - the offset where the parts start (after "WIFI:" or "MECARD:").
 * @returns {?ContentRange} the range of the value, null when no part has the key.
 */
export function findPartRange(content, key, start) {
    let partStart = start, found = null;
    for (let index = start; index <= content.length; index++) {
        if (content[index] === ESCAPE_CHARACTER && index + 1 < content.length) { index++; continue; }
        if (index < content.length && content[index] !== PART_SEPARATOR) continue;
        found = getPartValueRange(content, key, partStart, index) || found;
        partStart = index + 1;
    }
    return found;
}

/**
 * Returns the range of a part's value when the part has the key.
 * @param {string} content - the content.
 * @param {string} key - the key in upper case.
 * @param {number} partStart - the offset of the part.
 * @param {number} partEnd - the offset after the part.
 * @returns {?ContentRange} the range of the value, null for a part with another key.
 */
function getPartValueRange(content, key, partStart, partEnd) {
    const colon = content.slice(partStart, partEnd).indexOf(KEY_SEPARATOR);
    if (colon < 0 || content.slice(partStart, partStart + colon).toUpperCase() !== key) return null;
    return { pos: partStart + colon + 1, end: partEnd };
}

/**
 * Returns the range of the value of a property line "NAME;PARAMETERS:value" (vCard, iCalendar):
 * the last line with the name, or the first one with a value when the reader keeps the first (a
 * vCard's EMAIL).
 * @param {string} content - the content.
 * @param {string} name - the property name in upper case, for example "DTSTART".
 * @param {boolean} [isFirst=false] - true for the first line with the name and a value.
 * @returns {?ContentRange} the range of the value on its line, null when no line has the property.
 */
export function findPropertyRange(content, name, isFirst = false) {
    let lineStart = 0, found = null;
    while (lineStart >= 0) {
        const lineEnd = getLineEnd(content, lineStart);
        const colon = content.slice(lineStart, lineEnd).indexOf(KEY_SEPARATOR);
        if (colon >= 0 && getPropertyName(content.slice(lineStart, lineStart + colon)) === name) {
            found = { pos: lineStart + colon + 1, end: lineEnd };
            if (isFirst && found.end > found.pos) return found;
        }
        lineStart = getNextLineStart(content, lineStart);
    }
    return found;
}

/**
 * Returns the range of a part of the content without the white space around it.
 * @param {string} content - the content.
 * @param {?ContentRange} range - the part, or null.
 * @returns {?ContentRange} the part without its leading and trailing white space, null without a part.
 */
export function getTrimmedRange(content, range) {
    if (!range) return null;
    let { pos, end } = range;
    while (pos < end && /\s/.test(content[pos])) pos++;
    while (end > pos && /\s/.test(content[end - 1])) end--;
    return { pos, end };
}

/**
 * Returns the name of a property from the text before its colon: without parameters and group.
 * @param {string} head - the text before the colon, for example "item1.EMAIL;TYPE=WORK".
 * @returns {string} the name in upper case, for example "EMAIL".
 */
function getPropertyName(head) {
    return head.split(PART_SEPARATOR)[0].toUpperCase().replace(ITEM_GROUP, '');
}

/**
 * Returns the range of the first match of a pattern, or of one of its groups.
 * @param {string} content - the content.
 * @param {RegExp} pattern - the pattern, with the flag d (match indices).
 * @param {number} [group=0] - the group whose range is wanted, 0 for the whole match.
 * @returns {?ContentRange} the range, null without a match or when the group took no part.
 */
export function findMatchRange(content, pattern, group = 0) {
    pattern.lastIndex = 0;
    const match = pattern.exec(content);
    const indices = match && match.indices && match.indices[group];
    return indices ? { pos: indices[0], end: indices[1] } : null;
}

/**
 * Returns the range of a line of the content, without its line break.
 * @param {string} content - the content.
 * @param {number} lineIndex - the 0-based line.
 * @returns {?ContentRange} the range, null past the last line.
 */
export function getLineRange(content, lineIndex) {
    let lineStart = 0;
    for (let line = 0; line < lineIndex; line++) {
        lineStart = getNextLineStart(content, lineStart);
        if (lineStart < 0) return null;
    }
    return { pos: lineStart, end: getLineEnd(content, lineStart) };
}

/**
 * Returns the range of the last line of the content that holds text.
 * @param {string} content - the content.
 * @returns {ContentRange} the range of that line (the first line when none holds text).
 */
export function getLastTextLineRange(content) {
    let lineStart = 0, last = { pos: 0, end: getLineEnd(content, 0) };
    while (lineStart >= 0) {
        const range = { pos: lineStart, end: getLineEnd(content, lineStart) };
        if (content.slice(range.pos, range.end).trim()) last = range;
        lineStart = getNextLineStart(content, lineStart);
    }
    return last;
}

/**
 * Returns the range of the scheme at the start of the content, colon included ("WIFI:", "tel:").
 * @param {string} content - the content.
 * @returns {?ContentRange} the range, null when the content starts with no scheme.
 */
export function getSchemeRange(content) {
    const match = SCHEME.exec(content);
    return match ? { pos: 0, end: match[0].length } : null;
}

/**
 * Returns where a line ends: at its line break (before a carriage return) or at the end of the content.
 * @param {string} content - the content.
 * @param {number} lineStart - the offset of the line.
 * @returns {number} the offset after the line's last character.
 */
function getLineEnd(content, lineStart) {
    const lineBreak = content.indexOf(LINE_BREAK, lineStart);
    const end = lineBreak < 0 ? content.length : lineBreak;
    return end > lineStart && content[end - 1] === CARRIAGE_RETURN ? end - 1 : end;
}

/**
 * Returns where the next line starts.
 * @param {string} content - the content.
 * @param {number} lineStart - the offset of a line.
 * @returns {number} the offset of the next line, -1 after the last line.
 */
function getNextLineStart(content, lineStart) {
    const lineBreak = content.indexOf(LINE_BREAK, lineStart);
    return lineBreak < 0 ? -1 : lineBreak + 1;
}
