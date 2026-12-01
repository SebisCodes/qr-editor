/**
 * The places of problems in a QR document as line, column and endColumn (0-based, the range on
 * one line): a problem of the content by its range in the content or its line of the content,
 * a problem of the design by the value of its key's line.
 */

import { getLineColumn, getValueRange } from './qrdoc.js?v=5';

/**
 * The place of a problem in the document.
 * @typedef {Object} DocPlace
 * @property {number} line - the 0-based line.
 * @property {number} [column] - the 0-based column where the range starts, when known.
 * @property {number} [endColumn] - the 0-based column after the range on that line, when known.
 */

/**
 * Returns the place of a problem of the content: its range when the check knows it, else the
 * whole line of the content it names, else the first line of the content.
 * @param {string} code - the whole document.
 * @param {import('./qrdoc.js').QrDocument} doc - the parsed document.
 * @param {import('./payload-check.js').ContentProblem} problem - the problem.
 * @returns {DocPlace} the place.
 */
export function getContentProblemPlace(code, doc, problem) {
    if (problem.pos != null) return getRangePlace(code, doc.contentStart + problem.pos, doc.contentStart + (problem.end ?? problem.pos));
    if (problem.at != null) return getWholeLinePlace(code, doc.contentLine + problem.at);
    return { line: doc.contentLine };
}

/**
 * Returns the place of a range of the document, cut at the end of its first line (before a
 * carriage return).
 * @param {string} code - the whole document.
 * @param {number} start - the offset of the range.
 * @param {number} end - the offset after the range.
 * @returns {DocPlace} the line and the columns of the range.
 */
function getRangePlace(code, start, end) {
    const { line, column } = getLineColumn(code, start);
    const lineBreak = code.indexOf('\n', start);
    const breakAt = lineBreak < 0 ? code.length : lineBreak;
    const lineEnd = breakAt > start && code[breakAt - 1] === '\r' ? breakAt - 1 : breakAt;
    return { line, column, endColumn: column + Math.max(0, Math.min(end, lineEnd) - start) };
}

/**
 * Returns the place of a whole line: its text without the carriage return; past the last line,
 * the end of the document.
 * @param {string} code - the whole document.
 * @param {number} line - the 0-based line.
 * @returns {DocPlace} the place.
 */
function getWholeLinePlace(code, line) {
    const lines = code.split('\n');
    if (line >= lines.length) {
        const lastLine = lines.length - 1;
        return { line: lastLine, column: lines[lastLine].replace(/\r$/, '').length };
    }
    return { line, column: 0, endColumn: lines[line].replace(/\r$/, '').length };
}

/**
 * Returns the place of a design problem: the value of the line that sets its key, else the line
 * "---", else the first line.
 * @param {import('./qrdoc.js').QrDocument} doc - the parsed document.
 * @param {string} key - the design key the problem is about.
 * @returns {DocPlace} the place.
 */
export function getKeyPlace(doc, key) {
    const keyLine = doc.set[key] != null ? doc.lines.find(line => line.n === doc.set[key]) : null;
    if (keyLine) return { line: keyLine.n, ...getValueRange(keyLine) };
    return { line: doc.header ? doc.sepLine : 0 };
}
