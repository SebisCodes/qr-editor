/**
 * The information sections of the payment part with receipt (bill.js): blocks
 * of a heading and its values fitted to the width of the section, laid out as
 * lines of text at their baseline ("label" items), a blank field with corner
 * marks under its heading. The first line of a section has its baseline 9 pt
 * below the top of the section, as in the examples of the Style Guide QR-bill.
 */

import { formatIbanGroups, formatReferenceGroups, getAddressLines, splitTextToWidth, getFirstLines } from './bill-text.js?v=1';
import { createCornerMarkItems } from './bill-marks.js?v=1';

/** Millimeters per point. */
export const MM_PER_POINT = 25.4 / 72;

/** The font of the bill: one of the sans-serif fonts the guidelines allow. */
export const BILL_FONT = 'Helvetica, Arial, "Liberation Sans", sans-serif';

/** The baseline of a section's first line below the top of the section, in mm. */
export const FIRST_BASELINE = 9 * MM_PER_POINT;

/** The font weights of values and headings. */
export const REGULAR = 400;
export const BOLD = 700;

const BLACK = '#000000';
const BLANK_GAP = 1;                            // mm between a heading's baseline and its blank field
const NO_REFERENCE = 'NON';

/**
 * One block of the information section: a heading, its values, or a blank field below it.
 * @typedef {Object} TextBlock
 * @property {string} heading - the heading.
 * @property {Array<string>} values - the lines of the value, already fitted to the width.
 * @property {?{w: number, h: number}} blank - the blank field in mm, null for none.
 */

/**
 * Creates a line of text at its baseline.
 * @param {string} text - the text.
 * @param {number} x - where it starts (or ends or is centered, by align), in mm.
 * @param {number} y - its baseline, in mm.
 * @param {number} points - the font size in points.
 * @param {number} weight - 400 or 700.
 * @param {string} [align] - "start", "middle" or "end".
 * @returns {import('./render.js').LayoutItem} the label item.
 */
export function createLabel(text, x, y, points, weight, align = 'start') {
    return { t: 'label', text, x, y, size: points * MM_PER_POINT, weight, align, fill: BLACK, font: BILL_FONT };
}

/**
 * Returns a measure of texts at one font size and weight.
 * @param {import('./bill-text.js').MeasureText} measureText - the width of a text in mm.
 * @param {number} points - the font size in points.
 * @param {number} weight - 400 or 700.
 * @returns {function(string): number} the width of a text in mm.
 */
export function getMeasure(measureText, points, weight) {
    return text => measureText(text, points * MM_PER_POINT, weight);
}

/**
 * How the values of an information section are fitted.
 * @typedef {Object} InformationSection
 * @property {number} width - the width of the values in mm.
 * @property {function(string): number} measure - the width of a value in mm.
 * @property {boolean} hasStreet - whether the addresses keep their street lines.
 * @property {number} addressLines - the most lines one line of an address wraps onto.
 * @property {{w: number, h: number}} blank - the debtor's blank field in mm.
 * @property {?number} additional - the most lines of the additional information, null to leave it out.
 */

/**
 * Builds the blocks of an information section: account and creditor, reference, additional
 * information (payment part only), debtor or the blank field for it.
 * @param {Object<string, string>} fields - the fields of the bill.
 * @param {import('./bill-text.js').BillHeadings} headings - the headings.
 * @param {InformationSection} section - the width and measure of the values and what the section holds.
 * @returns {Array<TextBlock>} the blocks in order.
 */
export function buildInformationBlocks(fields, headings, section) {
    const { width, measure, hasStreet, addressLines, blank, additional } = section;
    /**
     * Returns the fitted lines of an address.
     * @param {Object<string, string>} address - name, street, house, zip, city, country.
     * @returns {Array<string>} the lines.
     */
    const getFittedAddress = address => getAddressLines(address, hasStreet).flatMap(line => splitTextToWidth(line, width, measure, addressLines));
    const blocks = [{ heading: headings.account, values: [formatIbanGroups(fields.iban), ...getFittedAddress(fields)], blank: null }];
    if (fields.reftype && fields.reftype !== NO_REFERENCE && fields.reference) blocks.push({ heading: headings.reference, values: splitTextToWidth(formatReferenceGroups(fields.reftype, fields.reference), width, measure), blank: null });
    if (additional !== null && (fields.message || fields.billing)) blocks.push({ heading: headings.additional, values: getAdditionalLines(fields, width, measure, additional), blank: null });
    if (fields.dname) {
        const debtor = { name: fields.dname, street: fields.dstreet, house: fields.dhouse, zip: fields.dzip, city: fields.dcity, country: fields.dcountry };
        blocks.push({ heading: headings.payableBy, values: getFittedAddress(debtor), blank: null });
    } else blocks.push({ heading: headings.payableByBlank, values: [], blank });
    return blocks;
}

/**
 * Returns the lines of the additional information: the message, then the billing information on
 * a line of its own; beyond the most lines the last one ends with "...".
 * @param {Object<string, string>} fields - the fields of the bill.
 * @param {number} width - the width in mm.
 * @param {function(string): number} measure - the width of a text in mm.
 * @param {number} maxLines - the most lines.
 * @returns {Array<string>} the lines.
 */
function getAdditionalLines(fields, width, measure, maxLines) {
    const lines = [fields.message, fields.billing].filter(Boolean).flatMap(text => splitTextToWidth(text, width, measure));
    return getFirstLines(lines, maxLines, width, measure);
}

/**
 * Returns where the text of a section ends: the baseline of its last line, or the bottom of its blank field.
 * @param {Array<TextBlock>} blocks - the blocks.
 * @param {number} sectionTop - the top of the section, in mm.
 * @param {{spacing: number}} sizes - the line spacing in points.
 * @returns {number} the bottom in mm.
 */
export function getSectionBottom(blocks, sectionTop, sizes) {
    const items = createSectionItems(blocks, 0, sectionTop, { heading: 1, value: 1, spacing: sizes.spacing });
    return Math.max(...items.map(item => (item.t === 'label' ? item.y : getPathBottom(item.d))));
}

/**
 * Returns the lowest point of a path.
 * @param {import('./shapes.js').Path} path - the path.
 * @returns {number} the largest y.
 */
function getPathBottom(path) {
    return Math.max(...path.filter(command => command[0] !== 'Z').map(command => command[command.length - 1]));
}

/**
 * Lays out the blocks of a section: each heading with its values below it, a blank line between
 * blocks, a blank field under its heading.
 * @param {Array<TextBlock>} blocks - the blocks.
 * @param {number} x - the left edge, in mm.
 * @param {number} sectionTop - the top of the section, in mm.
 * @param {{heading: number, value: number, spacing: number}} sizes - font sizes and line spacing in points.
 * @returns {Array<import('./render.js').LayoutItem>} the items.
 */
export function createSectionItems(blocks, x, sectionTop, sizes) {
    const spacing = sizes.spacing * MM_PER_POINT;
    const items = [];
    let baseline = sectionTop + FIRST_BASELINE;
    blocks.forEach((block, index) => {
        if (index) baseline += spacing;
        items.push(createLabel(block.heading, x, baseline, sizes.heading, BOLD));
        if (block.blank) items.push(...createCornerMarkItems({ x, y: baseline + BLANK_GAP, ...block.blank }));
        for (const value of block.values) {
            baseline += spacing;
            items.push(createLabel(value, x, baseline, sizes.value, REGULAR));
        }
        baseline += spacing;
    });
    return items;
}
