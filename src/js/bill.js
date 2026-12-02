/**
 * The payment part with receipt of a Swiss QR bill as one layout in millimeters,
 * laid out as the SIX Implementation Guidelines (chapter 3) and the Style Guide
 * QR-bill ask: the receipt on the left (62 mm), the payment part on the right
 * (148 mm), together 210 x 105 mm, alone or at the bottom of an A4 page. The
 * layout holds the shapes of a code (render.js) and lines of text at their
 * baseline ("label" items), so the PDF and SVG writers draw it as they draw a code.
 * The information sections are laid out by bill-section.js, the marks and cut
 * lines by bill-marks.js.
 *
 * createBillLayout() runs these steps; the items are listed in this order:
 *   1. the cut lines, with the scissors or the note as chosen;
 *   2. the receipt: title, information, amount, acceptance point;
 *   3. the payment part: title, the code, amount, information, further information.
 */

import { getBillHeadings, formatBillAmount, formatToWidth } from './bill-text.js?v=1';
import { createCornerMarkItems, createCutLineItems } from './bill-marks.js?v=1';
import { MM_PER_POINT, FIRST_BASELINE, REGULAR, BOLD, createLabel, getMeasure, buildInformationBlocks, getSectionBottom, createSectionItems } from './bill-section.js?v=1';
import { getPlacedPath } from './shapes.js?v=2';

/** The payment part with receipt, and the A4 page it can sit on, in mm. */
export const BILL_SIZE = { width: 210, height: 105, pageHeight: 297 };

const TITLE_SIZE = 11;                          // points, bold
const ADDRESS_LINE_MAX = 2;                     // a late step of fitting: one line of an address on two lines at most
const ELLIPSIS = '...';                         // the least room the rest of a procedure line needs after its name
const NOTE = { size: 7, gap: 1.5 };             // the note above the cut line: points, and mm between its baseline and the line

/** The receipt, in mm from the top left corner of the part. */
const RECEIPT = { x: 5, width: 52, right: 57, titleY: 5, infoY: 12, infoBottom: 68, amountY: 68, amountX: 27, amountBlankX: 18, acceptanceY: 82 };
/** The font sizes and line spacing of the receipt, in points. */
const RECEIPT_TEXT = { heading: 6, value: 8, spacing: 9, amountSpacing: 11 };
/** The payment part, in mm from the top left corner of the part. */
const PAYMENT = {
    x: 67, titleY: 5, codeX: 67, codeY: 17, codeSize: 46, amountY: 68, amountX: 89,
    infoX: 118, infoY: 5, infoWidth: 87, infoBottom: 90, furtherY: 90, furtherWidth: 138,
};
/** The font sizes and line spacing of the payment part's information, in points, from the recommended down to the smallest. */
const PAYMENT_TEXT = [{ heading: 8, value: 10, spacing: 11 }, { heading: 7, value: 9, spacing: 10 }, { heading: 6, value: 8, spacing: 9 }];
/** The amount section of the payment part, in points. */
const PAYMENT_AMOUNT_TEXT = { heading: 8, value: 10, spacing: 13 };
/** The further information (alternative procedures), in points. */
const FURTHER_TEXT = { size: 7, spacing: 8 };
/** The blank fields, in mm: the debtor's under its heading, the amount's at a fixed place. */
const BLANK = {
    receiptDebtor: { w: 52, h: 20 }, paymentDebtor: { w: 65, h: 25 },
    receiptAmount: { x: 27, y: 69.5, w: 30, h: 10 }, paymentAmount: { x: 78, y: 72.5, w: 40, h: 15 },
};
const PROCEDURE_NAME = /^[\p{L}\p{N}]+/u;       // the name of an alternative procedure: its letters and digits up to the first separator

/**
 * The choices a payment part is made with.
 * @typedef {Object} BillOptions
 * @property {string} language - the language of the headings: de, fr, it or en.
 * @property {string} page - "alone" (210 x 105 mm) or "a4" (at the bottom of an A4 page).
 * @property {string} lines - the cut lines: "scissors", "note" or "none".
 * @property {import('./bill-text.js').MeasureText} measureText - the width of a text in mm.
 */

/**
 * Lays out the payment part with receipt of a Swiss QR bill.
 * @param {Object<string, string>} fields - the fields of the bill as parseSwiss() returns them.
 * @param {import('./render.js').Layout} codeLayout - the layout of the code without quiet zone, in modules.
 * @param {BillOptions} options - language, page and cut lines.
 * @returns {import('./render.js').Layout} the layout in mm with the top of the part as `top`.
 */
export function createBillLayout(fields, codeLayout, options) {
    const top = options.page === 'a4' ? BILL_SIZE.pageHeight - BILL_SIZE.height : 0;
    const headings = getBillHeadings(options.language);
    const height = top + BILL_SIZE.height;
    const items = [
        { t: 'path', d: [['M', 0, 0], ['L', BILL_SIZE.width, 0], ['L', BILL_SIZE.width, height], ['L', 0, height], ['Z']], fill: '#ffffff' },
        ...createCutItems(top, options, headings),
        ...createReceiptItems(fields, headings, top, options.measureText),
        ...createPaymentItems(fields, headings, top, codeLayout, options.measureText),
    ];
    return { w: BILL_SIZE.width, h: height, items, top };
}

/**
 * Returns the cut lines with the scissors, or with the note "Separate before paying in" above the
 * line across the page (only on a page, where there is room above the part).
 * @param {number} top - the top of the part on the page, in mm.
 * @param {BillOptions} options - the page and the kind of cut lines.
 * @param {import('./bill-text.js').BillHeadings} headings - the headings with the note.
 * @returns {Array<import('./render.js').LayoutItem>} the items.
 */
function createCutItems(top, options, headings) {
    const items = createCutLineItems(top, BILL_SIZE, options.lines);
    if (options.lines === 'note' && top) items.push(createLabel(headings.separate, BILL_SIZE.width / 2, top - NOTE.gap, NOTE.size, REGULAR, 'middle'));
    return items;
}

/* ---------- The receipt ---------- */

/**
 * Returns the receipt: title, information, amount and acceptance point.
 * @param {Object<string, string>} fields - the fields of the bill.
 * @param {import('./bill-text.js').BillHeadings} headings - the headings in the bill's language.
 * @param {number} top - the top of the part on the page, in mm.
 * @param {import('./bill-text.js').MeasureText} measureText - the width of a text in mm.
 * @returns {Array<import('./render.js').LayoutItem>} the items.
 */
function createReceiptItems(fields, headings, top, measureText) {
    const sizes = { heading: RECEIPT_TEXT.heading, value: RECEIPT_TEXT.value, spacing: RECEIPT_TEXT.spacing };
    const bottom = top + RECEIPT.infoBottom;
    const steps = [
        { hasStreet: true, addressLines: Infinity }, { hasStreet: false, addressLines: Infinity },
        { hasStreet: false, addressLines: ADDRESS_LINE_MAX }, { hasStreet: false, addressLines: 1 },
    ];
    let blocks = [];
    for (const step of steps) {
        blocks = buildReceiptBlocks(fields, headings, measureText, step);
        if (getSectionBottom(blocks, top + RECEIPT.infoY, sizes) <= bottom) break;
    }
    return [
        createLabel(headings.receipt, RECEIPT.x, top + RECEIPT.titleY + FIRST_BASELINE, TITLE_SIZE, BOLD),
        ...createSectionItems(blocks, RECEIPT.x, top + RECEIPT.infoY, sizes),
        ...createReceiptAmountItems(fields, headings, top),
        createLabel(headings.acceptance, RECEIPT.right, top + RECEIPT.acceptanceY + FIRST_BASELINE, RECEIPT_TEXT.heading, BOLD, 'end'),
    ];
}

/**
 * Builds the blocks of the receipt's information: account and creditor, reference, debtor.
 * @param {Object<string, string>} fields - the fields of the bill.
 * @param {import('./bill-text.js').BillHeadings} headings - the headings.
 * @param {import('./bill-text.js').MeasureText} measureText - the width of a text in mm.
 * @param {{hasStreet: boolean, addressLines: number}} step - whether the addresses keep their street lines, and the
 *   most lines one line of an address takes.
 * @returns {Array<import('./bill-section.js').TextBlock>} the blocks in order.
 */
function buildReceiptBlocks(fields, headings, measureText, step) {
    const measure = getMeasure(measureText, RECEIPT_TEXT.value, REGULAR);
    return buildInformationBlocks(fields, headings, { width: RECEIPT.width, measure, ...step, blank: BLANK.receiptDebtor, additional: null });
}

/**
 * Returns the receipt's amount section: currency and amount, or a blank field for the amount.
 * @param {Object<string, string>} fields - the fields of the bill.
 * @param {import('./bill-text.js').BillHeadings} headings - the headings.
 * @param {number} top - the top of the part, in mm.
 * @returns {Array<import('./render.js').LayoutItem>} the items.
 */
function createReceiptAmountItems(fields, headings, top) {
    const amount = formatBillAmount(fields.amount);
    const baseline = top + RECEIPT.amountY + FIRST_BASELINE;
    const amountX = amount ? RECEIPT.amountX : RECEIPT.amountBlankX;
    const valueBaseline = baseline + RECEIPT_TEXT.amountSpacing * MM_PER_POINT;
    const items = [
        createLabel(headings.currency, RECEIPT.x, baseline, RECEIPT_TEXT.heading, BOLD),
        createLabel(headings.amount, amountX, baseline, RECEIPT_TEXT.heading, BOLD),
        createLabel(fields.currency, RECEIPT.x, valueBaseline, RECEIPT_TEXT.value, REGULAR),
    ];
    if (amount) items.push(createLabel(amount, amountX, valueBaseline, RECEIPT_TEXT.value, REGULAR));
    else items.push(...createCornerMarkItems({ ...BLANK.receiptAmount, y: top + BLANK.receiptAmount.y }));
    return items;
}

/* ---------- The payment part ---------- */

/**
 * Returns the payment part: title, the code, amount, information and further information.
 * @param {Object<string, string>} fields - the fields of the bill.
 * @param {import('./bill-text.js').BillHeadings} headings - the headings.
 * @param {number} top - the top of the part, in mm.
 * @param {import('./render.js').Layout} codeLayout - the layout of the code without quiet zone.
 * @param {import('./bill-text.js').MeasureText} measureText - the width of a text in mm.
 * @returns {Array<import('./render.js').LayoutItem>} the items.
 */
function createPaymentItems(fields, headings, top, codeLayout, measureText) {
    const { blocks, sizes } = getFittingPaymentBlocks(fields, headings, top, measureText);
    return [
        createLabel(headings.paymentPart, PAYMENT.x, top + PAYMENT.titleY + FIRST_BASELINE, TITLE_SIZE, BOLD),
        ...createCodeItems(codeLayout, PAYMENT.codeX, top + PAYMENT.codeY),
        ...createPaymentAmountItems(fields, headings, top),
        ...createSectionItems(blocks, PAYMENT.infoX, top + PAYMENT.infoY, sizes),
        ...createFurtherItems(fields, top, measureText),
    ];
}

/**
 * Returns the code placed in the Swiss QR Code section, 46 x 46 mm.
 * @param {import('./render.js').Layout} codeLayout - the layout of the code without quiet zone, in modules.
 * @param {number} x - the left edge, in mm.
 * @param {number} y - the top edge, in mm.
 * @returns {Array<import('./render.js').LayoutItem>} the paths of the code in mm.
 */
function createCodeItems(codeLayout, x, y) {
    const scale = PAYMENT.codeSize / codeLayout.w;
    return codeLayout.items.filter(item => item.t === 'path').map(item => ({ ...item, d: getPlacedPath(item.d, x, y, scale) }));
}

/**
 * Finds the largest font sizes at which the payment part's information fits its section; at the
 * smallest, the additional information is shortened until it fits, and then each line of an
 * address takes two lines at most.
 * @param {Object<string, string>} fields - the fields of the bill.
 * @param {import('./bill-text.js').BillHeadings} headings - the headings.
 * @param {number} top - the top of the part, in mm.
 * @param {import('./bill-text.js').MeasureText} measureText - the width of a text in mm.
 * @returns {{blocks: Array<import('./bill-section.js').TextBlock>, sizes: {heading: number, value: number, spacing: number}}} the blocks and their sizes.
 */
function getFittingPaymentBlocks(fields, headings, top, measureText) {
    const sectionTop = top + PAYMENT.infoY, bottom = top + PAYMENT.infoBottom;
    let blocks = [];
    for (const sizes of PAYMENT_TEXT) {
        blocks = buildPaymentBlocks(fields, headings, sizes, measureText, { additional: Infinity, addressLines: Infinity });
        if (getSectionBottom(blocks, sectionTop, sizes) <= bottom) return { blocks, sizes };
    }
    const sizes = PAYMENT_TEXT[PAYMENT_TEXT.length - 1];
    let maxLines = blocks.find(block => block.heading === headings.additional)?.values.length || 0;
    while (maxLines > 1) {
        maxLines--;
        blocks = buildPaymentBlocks(fields, headings, sizes, measureText, { additional: maxLines, addressLines: Infinity });
        if (getSectionBottom(blocks, sectionTop, sizes) <= bottom) return { blocks, sizes };
    }
    return { blocks: buildPaymentBlocks(fields, headings, sizes, measureText, { additional: Math.max(maxLines, 1), addressLines: ADDRESS_LINE_MAX }), sizes };
}

/**
 * Builds the blocks of the payment part's information at one font size.
 * @param {Object<string, string>} fields - the fields of the bill.
 * @param {import('./bill-text.js').BillHeadings} headings - the headings.
 * @param {{value: number}} sizes - the font size of the values in points.
 * @param {import('./bill-text.js').MeasureText} measureText - the width of a text in mm.
 * @param {{additional: number, addressLines: number}} limits - the most lines of the additional information, and
 *   the most lines one line of an address takes.
 * @returns {Array<import('./bill-section.js').TextBlock>} the blocks in order.
 */
function buildPaymentBlocks(fields, headings, sizes, measureText, limits) {
    const measure = getMeasure(measureText, sizes.value, REGULAR);
    return buildInformationBlocks(fields, headings, { width: PAYMENT.infoWidth, measure, hasStreet: true, blank: BLANK.paymentDebtor, ...limits });
}

/**
 * Returns the payment part's amount section: currency and amount, or a blank field for the amount.
 * @param {Object<string, string>} fields - the fields of the bill.
 * @param {import('./bill-text.js').BillHeadings} headings - the headings.
 * @param {number} top - the top of the part, in mm.
 * @returns {Array<import('./render.js').LayoutItem>} the items.
 */
function createPaymentAmountItems(fields, headings, top) {
    const amount = formatBillAmount(fields.amount);
    const baseline = top + PAYMENT.amountY + FIRST_BASELINE;
    const valueBaseline = baseline + PAYMENT_AMOUNT_TEXT.spacing * MM_PER_POINT;
    const items = [
        createLabel(headings.currency, PAYMENT.x, baseline, PAYMENT_AMOUNT_TEXT.heading, BOLD),
        createLabel(headings.amount, PAYMENT.amountX, baseline, PAYMENT_AMOUNT_TEXT.heading, BOLD),
        createLabel(fields.currency, PAYMENT.x, valueBaseline, PAYMENT_AMOUNT_TEXT.value, REGULAR),
    ];
    if (amount) items.push(createLabel(amount, PAYMENT.amountX, valueBaseline, PAYMENT_AMOUNT_TEXT.value, REGULAR));
    else items.push(...createCornerMarkItems({ ...BLANK.paymentAmount, y: top + BLANK.paymentAmount.y }));
    return items;
}

/**
 * Returns the further information: one line per alternative procedure, its name bold, cut with
 * "..." at the width of the section; a name too long for that is printed with the rest in one
 * regular line.
 * @param {Object<string, string>} fields - the fields of the bill.
 * @param {number} top - the top of the part, in mm.
 * @param {import('./bill-text.js').MeasureText} measureText - the width of a text in mm.
 * @returns {Array<import('./render.js').LayoutItem>} the items.
 */
function createFurtherItems(fields, top, measureText) {
    const bold = getMeasure(measureText, FURTHER_TEXT.size, BOLD), regular = getMeasure(measureText, FURTHER_TEXT.size, REGULAR);
    const items = [];
    let baseline = top + PAYMENT.furtherY + FIRST_BASELINE;
    for (const procedure of [fields.procedure1, fields.procedure2].filter(Boolean)) {
        const name = PROCEDURE_NAME.exec(procedure)?.[0] || '';
        const nameWidth = name ? bold(name) : 0;
        if (PAYMENT.furtherWidth - nameWidth < regular(ELLIPSIS)) {
            items.push(createLabel(formatToWidth(procedure, PAYMENT.furtherWidth, regular), PAYMENT.x, baseline, FURTHER_TEXT.size, REGULAR));
        } else {
            const rest = procedure.slice(name.length);
            if (name) items.push(createLabel(name, PAYMENT.x, baseline, FURTHER_TEXT.size, BOLD));
            if (rest) items.push(createLabel(formatToWidth(rest, PAYMENT.furtherWidth - nameWidth, regular), PAYMENT.x + nameWidth, baseline, FURTHER_TEXT.size, REGULAR));
        }
        baseline += FURTHER_TEXT.spacing * MM_PER_POINT;
    }
    return items;
}
