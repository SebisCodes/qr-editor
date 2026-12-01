/**
 * The QR document: optional design lines "key: value", a line "---", then the
 * content exactly as it goes into the code. Text without such a header is all
 * content. One final line break of the document is not part of the content.
 *
 * parseDoc() reads a document in these steps:
 *   1. read the header lines up to the line "---" with the place of every line
 *      (for the problems and the highlighting);
 *   2. take the content after it, without the document's final line break;
 *   3. read the design from the key lines, with a problem for every line that
 *      has no effect (marking its key or its value);
 *   4. without a header: a note when the text starts with a valid design line
 *      but its header cannot be read (a line that is not "key: value" above
 *      "---", or no "---" below the design lines).
 *
 * setKey(), setKeys(), setContent() and resetDesign() change a document with
 * small edits that keep the rest as it is.
 */

import { ICONS, KEYS, DEFAULTS, isValidValue, getNormalValue, findNearKey } from './design-keys.js?v=1';

export { ICONS, KEYS, DEFAULTS };

/** @typedef {import('./design-keys.js').Design} Design */
/** @typedef {import('./design-keys.js').KeyRule} KeyRule */

const KEY_LINE_PATTERN = /^([A-Za-z][A-Za-z0-9-]*)[ \t]*:[ \t]?(.*)$/;
const COMMENT_LINE_PATTERN = /^\s*#/;
const LEADING_BLANKS_PATTERN = /^\s*/;          // the white space trim() removes in front of a value
const SEPARATOR = '---';
const FINAL_LINE_BREAK = /\r?\n$/;
const VALUE_PREVIEW_LENGTH = 40;        // a value longer than this is shortened in a problem text
const KEY_WITHOUT_COLON_PATTERN = /^([A-Za-z][A-Za-z0-9-]*)(?:[ \t]*=[ \t]*|[ \t]+)(\S.*)$/;   // "ecc H" or "ecc = H"
const FREE_TEXT_KEY = 'caption';        // the design key that takes any text

/**
 * One header line of a document; lines are counted from 0.
 * @typedef {Object} DocLine
 * @property {number} n - the line number.
 * @property {number} start - the offset of the line's first character.
 * @property {number} end - the offset of the line's end (its line break or the end of the text).
 * @property {string} kind - "key", "comment", "blank" or "sep" (the line "---").
 * @property {string} [key] - the key in lower case (key lines).
 * @property {string} [value] - the value without surrounding blanks (key lines).
 * @property {number} [valueStart] - the offset of the value (key lines).
 */

/**
 * A problem of a design line.
 * @typedef {Object} DocProblem
 * @property {number} line - the line number, from 0.
 * @property {string} kind - "warn".
 * @property {string} msg - what is wrong.
 * @property {number} [column] - the 0-based column where its range starts (the key or the value).
 * @property {number} [endColumn] - the 0-based column after its range.
 */

/**
 * A document as parseDoc() reads it.
 * @typedef {Object} QrDocument
 * @property {boolean} header - whether the document has a header (a line "---").
 * @property {Array<DocLine>} lines - the header lines including "---", empty without a header.
 * @property {number} sepLine - the line number of "---", -1 without a header.
 * @property {number} contentStart - the offset where the content starts.
 * @property {string} content - the content as it goes into the code.
 * @property {number} contentLine - the line number where the content starts.
 * @property {Design} design - the defaults with the valid design lines applied.
 * @property {Object<string, number>} set - the line number of every key that is set.
 * @property {Array<DocProblem>} problems - the problems of the design lines.
 */

/**
 * Reads a document: its header lines, its content and its design.
 * @param {string} text - the document.
 * @returns {QrDocument} the parts of the document.
 */
export function parseDoc(text) {
    const source = String(text ?? '');
    const { lines, sepLine, contentStart } = readHeaderLines(source);
    const header = sepLine >= 0;
    const content = (header ? source.slice(contentStart) : source).replace(FINAL_LINE_BREAK, '');
    const contentLine = header ? sepLine + 1 : 0;
    const { design, set, problems } = header ? readDesign(lines) : { design: { ...DEFAULTS }, set: {}, problems: getHeaderShapeProblems(source) };
    return { header, lines: header ? lines : [], sepLine, contentStart: header ? contentStart : 0, content, contentLine, design, set, problems };
}

/**
 * Reads the lines at the top of a text that can belong to a header, up to the line "---".
 * @param {string} source - the document.
 * @returns {{lines: Array<DocLine>, sepLine: number, contentStart: number}} the lines read,
 *   the line number of "---" (-1 when there is none) and the offset after it (0 when there is none).
 */
function readHeaderLines(source) {
    const lines = [];
    let position = 0, lineNumber = 0;
    while (position <= source.length) {
        const lineBreak = source.indexOf('\n', position);
        const end = lineBreak < 0 ? source.length : lineBreak;
        const line = createHeaderLine(source.slice(position, end).replace(/\r$/, ''), lineNumber, position, end);
        if (!line) break;
        lines.push(line);
        if (line.kind === 'sep') return { lines, sepLine: lineNumber, contentStart: lineBreak < 0 ? source.length : lineBreak + 1 };
        if (lineBreak < 0) break;
        position = lineBreak + 1;
        lineNumber++;
    }
    return { lines, sepLine: -1, contentStart: 0 };
}

/**
 * Describes one line as a header line, or returns null when it cannot be one.
 * @param {string} raw - the line without its line break.
 * @param {number} lineNumber - the line number, from 0.
 * @param {number} start - the offset of the line in the document.
 * @param {number} end - the offset of the line's end.
 * @returns {DocLine|null} the header line, or null for a line of content.
 */
function createHeaderLine(raw, lineNumber, start, end) {
    if (raw.trim() === SEPARATOR) return { n: lineNumber, start, end, kind: 'sep' };
    const keyMatch = KEY_LINE_PATTERN.exec(raw);
    if (!raw.trim()) return { n: lineNumber, start, end, kind: 'blank' };
    if (COMMENT_LINE_PATTERN.test(raw)) return { n: lineNumber, start, end, kind: 'comment' };
    if (!keyMatch) return null;
    const colon = raw.indexOf(':');
    const valueStart = start + colon + 1 + LEADING_BLANKS_PATTERN.exec(raw.slice(colon + 1))[0].length;
    return { n: lineNumber, start, end, kind: 'key', key: keyMatch[1].toLowerCase(), value: keyMatch[2].trim(), valueStart };
}

/**
 * Applies the key lines of a header to the defaults; the last valid line of a key counts.
 * @param {Array<DocLine>} lines - the header lines.
 * @returns {{design: Design, set: Object<string, number>, problems: Array<DocProblem>}} the design,
 *   the line of every key set and the problems of the lines.
 */
function readDesign(lines) {
    const design = { ...DEFAULTS }, set = {}, problems = [];
    for (const line of lines) {
        if (line.kind !== 'key') continue;
        const rule = Object.hasOwn(KEYS, line.key) ? KEYS[line.key] : null;     // "constructor" is an unknown key, not Object's
        if (!rule) { problems.push({ line: line.n, kind: 'warn', msg: getUnknownKeyText(line.key), ...getKeyRange(line) }); continue; }
        if (set[line.key] != null) problems.push({ line: line.n, kind: 'warn', msg: `"${line.key}" is set twice - the last line counts`, ...getKeyRange(line) });
        if (!isValidValue(line.key, line.value)) { problems.push({ line: line.n, kind: 'warn', msg: getInvalidValueText(line, rule), ...getValueRange(line) }); continue; }
        design[line.key] = getNormalValue(line.key, line.value);
        set[line.key] = line.n;
    }
    return { design, set, problems };
}

/**
 * Returns the range of the key of a key line; the key stands at the start of its line.
 * @param {DocLine} line - the key line.
 * @returns {{column: number, endColumn: number}} the 0-based columns of the key.
 */
function getKeyRange(line) {
    return { column: 0, endColumn: line.key.length };
}

/**
 * Returns the range of the value of a key line, without the blanks around it.
 * @param {DocLine} line - the key line.
 * @returns {{column: number, endColumn: number}} the 0-based columns of the value (equal for an empty value).
 */
export function getValueRange(line) {
    const column = line.valueStart - line.start;
    return { column, endColumn: column + line.value.length };
}

/**
 * Returns the problem text of an unknown key, naming the design key it is close to.
 * @param {string} key - the unknown key in lower case.
 * @returns {string} the problem text.
 */
function getUnknownKeyText(key) {
    const suggestion = findNearKey(key);
    return suggestion ? `Unknown key "${key}" - it has no effect; did you mean "${suggestion}"?` : `Unknown key "${key}" - it is kept, but has no effect`;
}

/**
 * Returns the notes of a text without a header that starts with a valid design line: the line that
 * keeps the header from being read (above a later line "---"), or the missing "---" below the design.
 * @param {string} source - the document.
 * @returns {Array<DocProblem>} one note, or none when the text reads as plain content.
 */
function getHeaderShapeProblems(source) {
    const rows = source.split('\n').map(row => row.replace(/\r$/, ''));
    let stop = 0;
    while (stop < rows.length && isHeaderRow(rows[stop])) stop++;
    const separator = rows.findIndex(row => row.trim() === SEPARATOR);
    const designRow = rows.slice(0, stop).findIndex(isValidDesignRow);
    if (separator > stop && (designRow >= 0 || isDesignRowWithoutColon(rows[stop]))) {
        return [{ line: stop, kind: 'warn', msg: 'This line is not "key: value", so the design lines above "---" are read as content - write it as key: value, or put # in front for a comment', column: 0, endColumn: rows[stop].trimEnd().length }];
    }
    if (separator < 0 && designRow >= 0) {
        const key = KEY_LINE_PATTERN.exec(rows[designRow])[1];
        return [{ line: designRow, kind: 'warn', msg: `"${key}" looks like a design line, but no line "---" follows - the whole text is the content; add a line "---" below the design lines`, column: 0, endColumn: key.length }];
    }
    return [];
}

/**
 * Tells whether a line of text can stand in a header: a key line, a comment or a blank line.
 * @param {string} row - the line without its line break.
 * @returns {boolean} true for a line a header may hold.
 */
function isHeaderRow(row) {
    return !row.trim() || COMMENT_LINE_PATTERN.test(row) || KEY_LINE_PATTERN.test(row);
}

/**
 * Tells whether a line is a design line as the editor writes it: a known key in lower case with a
 * valid value; a caption takes any text, so a line "caption: …" counts as text here.
 * @param {string} row - the line without its line break.
 * @returns {boolean} true for a line such as "ecc: H".
 */
function isValidDesignRow(row) {
    const match = KEY_LINE_PATTERN.exec(row);
    const key = match && match[1];
    return Boolean(key) && key !== FREE_TEXT_KEY && Object.hasOwn(KEYS, key) && isValidValue(key, match[2].trim());
}

/**
 * Tells whether a line is a design line written without its colon, such as "ecc H" or "ecc = H":
 * a design key followed by a valid value of it.
 * @param {string|undefined} row - the line, undefined past the end.
 * @returns {boolean} true for a design key and a valid value with a space or "=" between them.
 */
function isDesignRowWithoutColon(row) {
    const match = KEY_WITHOUT_COLON_PATTERN.exec(row || '');
    const key = match && match[1].toLowerCase();
    return Boolean(key) && key !== FREE_TEXT_KEY && Object.hasOwn(KEYS, key) && isValidValue(key, match[2].trim());
}

/**
 * Returns the problem text of a key line with a value that is not valid.
 * @param {DocLine} line - the key line.
 * @param {KeyRule} rule - the rule of its key.
 * @returns {string} the problem text.
 */
function getInvalidValueText(line, rule) {
    const shown = line.value.length > VALUE_PREVIEW_LENGTH ? line.value.slice(0, VALUE_PREVIEW_LENGTH) + '…' : line.value;
    return `"${line.key}: ${shown}" is not valid (${rule.hint || rule.values.join(', ')}) - the default is used`;
}

/**
 * Returns the document with a key set to a value: its line gets the new value (the last one
 * when it is there twice), a new key goes at the end of the header, a header is made
 * when there is none. The value '' or null removes the key's lines.
 * @param {string} text - the document.
 * @param {string} key - the design key.
 * @param {?string} value - the new value, '' or null to remove the key.
 * @returns {string} the changed document.
 */
export function setKey(text, key, value) {
    const doc = parseDoc(text);
    const isRemoval = value == null || value === '';
    const keyLine = `${key}: ${value}`;
    if (!doc.header) return isRemoval ? text : `${keyLine}\n${SEPARATOR}\n${text}`;
    const ownLines = doc.lines.filter(line => line.kind === 'key' && line.key === key);
    if (isRemoval) {
        let out = text;
        for (const line of ownLines.reverse()) out = out.slice(0, line.start) + out.slice(Math.min(out.length, line.end + 1));
        return out;
    }
    if (ownLines.length) {
        const last = ownLines[ownLines.length - 1];
        return text.slice(0, last.start) + keyLine + text.slice(last.end).replace(/^\r(?=\n)/, '');
    }
    const separator = doc.lines.find(line => line.kind === 'sep');
    return text.slice(0, separator.start) + keyLine + '\n' + text.slice(separator.start);
}

/**
 * Returns the document with several keys set at once (one undo step for the caller).
 * @param {string} text - the document.
 * @param {Object<string, ?string>} pairs - the keys and their new values ('' or null removes a key).
 * @returns {string} the changed document.
 */
export function setKeys(text, pairs) {
    let out = text;
    for (const [key, value] of Object.entries(pairs)) out = setKey(out, key, value);
    return out;
}

/**
 * Returns the document with another content; the header stays as it is. Content that
 * would be read as a header itself gets an empty header in front.
 * @param {string} text - the document.
 * @param {string} content - the new content.
 * @returns {string} the changed document.
 */
export function setContent(text, content) {
    const doc = parseDoc(text);
    // Content that ends with a line break keeps it: the document's own final line break comes after it.
    const tail = /\r?\n$/.test(doc.header ? text.slice(doc.contentStart) : text) || /\n$/.test(content) ? '\n' : '';
    const head = doc.header ? text.slice(0, doc.contentStart) : '';
    const out = head + content + tail;
    if (!doc.header && parseDoc(out).content !== content) return `${SEPARATOR}\n` + content + tail;
    return out;
}

/**
 * Returns the document without its design lines; comments and the content stay.
 * @param {string} text - the document.
 * @returns {string} the changed document.
 */
export function resetDesign(text) {
    const doc = parseDoc(text);
    if (!doc.header) return text;
    const comments = doc.lines.filter(line => line.kind === 'comment').map(line => text.slice(line.start, line.end));
    const rest = text.slice(doc.contentStart);
    // Content that would be read as a header of its own keeps an empty header in front.
    if (!comments.length && parseDoc(rest).content !== doc.content) return `${SEPARATOR}\n` + rest;
    return (comments.length ? comments.join('\n') + `\n${SEPARATOR}\n` : '') + rest;
}

/**
 * Returns the line and column of a character offset in a text.
 * @param {string} text - the whole document text.
 * @param {number} position - the character offset, 0-based.
 * @returns {{line: number, column: number}} 0-based line and column.
 */
export function getLineColumn(text, position) {
    let line = 0, lastBreak = -1;
    for (let i = text.indexOf('\n'); i >= 0 && i < position; i = text.indexOf('\n', i + 1)) { line++; lastBreak = i; }
    return { line, column: position - lastBreak - 1 };
}
