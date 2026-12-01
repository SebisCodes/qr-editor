/**
 * Reads a JSON list of QR documents (argv[3]) and reads each through the QR editor's modules in
 * src/js (argv[2]) as analysis.js does for the header and the content: the problems of the design
 * lines and of the content, each with its place in the document. Prints, per document, every
 * problem with its 1-based line and column, its kind, its message and the text of its range, as
 * JSON for problems_test.py.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const scriptFolder = process.argv[2];
const documents = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const qrdoc = await loadModule('qrdoc.js');
const payload = await loadModule('payload.js');
const payloadCheck = await loadModule('payload-check.js');
const places = await loadModule('doc-places.js');

/**
 * Imports a module of the editor by its file name.
 * @param {string} fileName - the file in src/js, e.g. "qrdoc.js".
 * @returns {Promise<object>} the module's exports.
 */
function loadModule(fileName) {
    return import(pathToFileURL(join(scriptFolder, fileName)).href);
}

/**
 * Returns the problems of one document as the list shows them, with the text of each range.
 * @param {string} code - the QR document.
 * @returns {Array<object>} line and column (1-based), kind, message and the text of the range.
 */
function buildDocumentReport(code) {
    const doc = qrdoc.parseDoc(code);
    const type = payload.getContentType(doc.content);
    const problems = [...doc.problems];
    for (const problem of payloadCheck.getContentProblems(type, doc.content)) problems.push({ ...places.getContentProblemPlace(code, doc, problem), kind: problem.kind, msg: problem.msg });
    const codeLines = code.split('\n');
    return problems.map(problem => ({
        line: problem.line + 1,
        column: problem.column == null ? null : problem.column + 1,
        kind: problem.kind,
        msg: problem.msg,
        text: problem.column == null ? null : (codeLines[problem.line] || '').slice(problem.column, problem.endColumn ?? problem.column),
    }));
}

console.log(JSON.stringify(documents.map(buildDocumentReport)));
