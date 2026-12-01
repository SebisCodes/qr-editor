/* The problem list above the code: the errors and warnings of the document
   with their lines and columns (notes are only in the Check tab). A click on a
   problem selects its range in the code; the list can be folded. */

import { state, ui, escapeHtml } from './state.js?v=3';
import { translate } from './translate.js?v=2';
import { renderMarks, showProblem } from './codeview.js?v=8';
import { formatPlace, getProblemRangesByLine } from './problem-marks.js?v=1';

/** At most this many problems are listed above the code. */
const MAX_LISTED = 60;

/**
 * Lets the problems be opened with the keyboard and the mouse, and the list be folded.
 * @returns {void}
 */
export function startProblems() {
    ui.problemBox.addEventListener('keydown', openProblemOnKey);
    ui.problemBox.addEventListener('click', handleProblemClick);
}

/**
 * Shows the errors and warnings above the code (and marks their lines), or hides the box without any.
 * @returns {void}
 */
export function renderProblems() {
    const problems = getListedProblems();
    const box = ui.problemBox;
    renderMarks();
    if (!problems.length) { box.hidden = true; return; }
    const errors = problems.filter(problem => problem.kind === 'error').length;
    const listed = problems.slice(0, MAX_LISTED);
    const ranges = getProblemRangesByLine(state.code, listed);
    const items = listed.map((problem, index) => renderProblemItem(problem, index, ranges[index])).join('');
    box.innerHTML = `<div class="pr-header"><span>${getProblemCounts(errors, problems.length - errors)}</span><button type="button" class="button small" data-toggle-probs>${state.showProblems ? translate('Hide') : translate('Show')}</button></div>${state.showProblems ? `<ul>${items}</ul>` : ''}`;
    box.classList.toggle('only-warnings', !errors);
    box.hidden = false;
}

/**
 * Returns the heading of the problem list: the number of errors and of notes.
 * @param {number} errors - the number of errors.
 * @param {number} warnings - the number of warnings.
 * @returns {string} its HTML.
 */
function getProblemCounts(errors, warnings) {
    const parts = [];
    if (errors) parts.push(`<b>${errors} ${errors === 1 ? translate('error') : translate('errors')}</b>`);
    if (warnings) parts.push(`${warnings} ${warnings === 1 ? translate('note') : translate('notes')}`);
    return parts.join(' · ');
}

/**
 * Returns the problems the list shows: the errors and warnings, without the notes.
 * @returns {import('./state.js').Problem[]} the problems in their order.
 */
function getListedProblems() {
    return state.problems.filter(problem => problem.kind !== 'info');
}

/**
 * Returns one problem of the list as a row that selects its range.
 * @param {import('./state.js').Problem} problem - the problem.
 * @param {number} index - its index in the listed problems.
 * @param {{line: number, column: number}} range - the 1-based line and column of its start.
 * @returns {string} its HTML.
 */
function renderProblemItem(problem, index, range) {
    const isError = problem.kind === 'error';
    const place = formatPlace(range.line, range.column);
    return `<li class="${isError ? 'err' : 'warn'}"><div class="pr-row" role="button" tabindex="0" data-prob="${index}"><span class="kind">${isError ? '✕' : '!'}</span><span class="line-number">${escapeHtml(translate(place))}</span><span>${escapeHtml(translate(problem.msg))}</span></div></li>`;
}

/**
 * Opens a problem with Enter or Space, as a button would.
 * @param {KeyboardEvent} event - the key on the problem list.
 * @returns {void}
 */
function openProblemOnKey(event) {
    if ((event.key === 'Enter' || event.key === ' ') && event.target.matches('[data-prob]')) { event.preventDefault(); event.target.click(); }
}

/**
 * Folds the list, or selects the range of the clicked problem (not while text in it is being selected).
 * @param {MouseEvent} event - the click on the problem list.
 * @returns {void}
 */
function handleProblemClick(event) {
    if (event.target.closest('[data-prob]') && String(getSelection())) return;
    if (event.target.closest('[data-toggle-probs]')) { state.showProblems = !state.showProblems; renderProblems(); return; }
    const row = event.target.closest('[data-prob]');
    const problem = row && getListedProblems()[+row.dataset.prob];
    if (problem) showProblem(problem);
}
