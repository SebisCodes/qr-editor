/* The payment part with receipt of a Swiss QR bill in the Export dialog: the group
   of its two formats, in the format list only while the document is a Swiss QR
   bill, the first language of the bill, and its files as PDF and SVG, laid out by
   bill.js with the code of the document. */

import { renderSvg } from './draw.js?v=4';
import { convertToPdf } from './export.js?v=5';
import { createLayout } from './render.js?v=5';
import { parseSwiss } from './payload-payment.js?v=3';
import { createBillLayout, BILL_SIZE } from './bill.js?v=1';
import { BILL_FONT } from './bill-section.js?v=1';
import { getBillLanguage } from './bill-text.js?v=1';
import { getBillChoices, hasRememberedBillLanguage } from './export-settings.js?v=3';

/** The formats of the payment part and the kind of file each one is. */
const FORMATS = { 'bill-pdf': 'pdf', 'bill-svg': 'svg' };

/** The format the dialog falls back to when the group leaves the list. */
const FALLBACK_FORMAT = 'svg';

/** The code of the payment part has no quiet zone: the section around it keeps 5 mm free. */
const NO_MARGIN = '0';

const SVG_TYPE = 'image/svg+xml';

/**
 * Tells whether a format of the dialog is the payment part.
 * @param {string} format - the value of the format list.
 * @returns {boolean} true for the PDF and the SVG of the payment part.
 */
export function isBillFormat(format) {
    return Object.hasOwn(FORMATS, format);
}

/**
 * Sets the first language of the bill: the language of the page when the bill has it, unless
 * the browser remembers a choice.
 * @param {Object<string, HTMLElement>} elements - the elements of the dialog (export-settings.js).
 * @returns {void}
 */
export function startBillChoices(elements) {
    if (!hasRememberedBillLanguage()) elements.billLanguage.value = getBillLanguage(document.documentElement.lang);
}

/**
 * Puts the group of the payment part into the format list for a Swiss QR bill and takes it out
 * for any other content; a chosen format of the group then falls back to SVG.
 * @param {Object<string, HTMLElement>} elements - the elements of the dialog (export-settings.js).
 * @param {boolean} isSwiss - whether the document is a Swiss QR bill.
 * @returns {void}
 */
export function showBillGroup(elements, isSwiss) {
    const { billGroup, otherEditors, format } = elements;
    if (isSwiss && !billGroup.isConnected) otherEditors.before(billGroup);
    if (isSwiss || !billGroup.isConnected) return;
    const isChosen = isBillFormat(format.value);
    billGroup.remove();
    if (isChosen || !format.value) format.value = FALLBACK_FORMAT;
}

/**
 * Lays out the payment part of the document with the choices of the dialog.
 * @param {import('./state.js').EditorState} state - the document, a Swiss QR bill with its code.
 * @param {function(string, number, string=, number=): number} getCaptionWidth - the width of a text at a font size, font and weight.
 * @returns {import('./render.js').Layout} the layout in mm.
 */
export function createDocumentBillLayout(state, getCaptionWidth) {
    const codeLayout = createLayout(state.enc, { ...state.eff, margin: NO_MARGIN });
    return createBillLayout(parseSwiss(state.content), codeLayout, {
        ...getBillChoices(),
        measureText: (text, size, weight) => getCaptionWidth(text, size, BILL_FONT, weight),
    });
}

/**
 * Writes the payment part as SVG text, sized in mm.
 * @param {import('./render.js').Layout} layout - the layout of the payment part.
 * @param {string} title - the title written into the file.
 * @returns {string} the SVG document.
 */
export function renderBillSvg(layout, title) {
    return renderSvg(layout, { width: `${layout.w}mm`, height: `${layout.h}mm`, title });
}

/**
 * Makes the file of the payment part: one PDF page or one SVG of the part alone or of the A4 page.
 * @param {string} format - "bill-pdf" or "bill-svg".
 * @param {import('./state.js').EditorState} state - the document, a Swiss QR bill with its code.
 * @param {string} title - the title written into the SVG.
 * @param {function(string, number, string=, number=): number} getCaptionWidth - the width of a text at a font size, font and weight.
 * @returns {Promise<Blob>} the file.
 */
export async function createBillFile(format, state, title, getCaptionWidth) {
    const layout = createDocumentBillLayout(state, getCaptionWidth);
    if (FORMATS[format] === 'pdf') return convertToPdf(layout, BILL_SIZE.width, getCaptionWidth);
    return new Blob([renderBillSvg(layout, title)], { type: SVG_TYPE });
}

/**
 * Returns the size of the page of the payment part as shown in the dialog.
 * @returns {string} e.g. "210 × 105 mm".
 */
export function getBillSizeText() {
    const height = getBillChoices().page === 'a4' ? BILL_SIZE.pageHeight : BILL_SIZE.height;
    return `${BILL_SIZE.width} × ${height} mm`;
}
