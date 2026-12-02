/**
 * The marks of the payment part with receipt (bill.js), in mm: the corner marks
 * of a blank field, the cut lines between receipt and payment part and above
 * the part on a page, and the scissors symbol on a cut line.
 */

import { createEllipsePath, createPolygonPath, getPlacedPath } from './shapes.js?v=2';

const MM_PER_POINT = 25.4 / 72;
const BLACK = '#000000';
const WHITE = '#ffffff';
const MARK = { length: 3, width: 0.75 * MM_PER_POINT };         // the corner marks of a blank field
const CUT_WIDTH = 0.75 * MM_PER_POINT;                           // a cut line
const RECEIPT_WIDTH = 62;                                        // the cut line between receipt and payment part
/** Where the scissors sit: on the line between receipt and payment part below its top, on the line across the page from its left end; mm. */
const SCISSORS_PLACE = { fromTop: 10, fromLeft: 10 };
const SCISSORS_SCALE = 0.5;                                      // the scissors are drawn on a grid of 10 x 6, here 5 x 3 mm
const SCISSORS_CLEAR = { w: 11, h: 6.6 };                        // the white ground under the scissors on that grid
/** The scissors on a grid centered on 0, 0, the blades pointing to the right: two rings and two blades. */
const SCISSORS = {
    rings: [...createEllipsePath(-3.6, -1.6, 1.1, 1.35), ...createEllipsePath(-3.6, -1.6, 0.55, 0.75),
        ...createEllipsePath(-3.6, 1.6, 1.1, 1.35), ...createEllipsePath(-3.6, 1.6, 0.55, 0.75)],
    blades: [createPolygonPath([-2.55, -0.95, -2.15, -1.55, 0, -0.45, 5, 0.95, -0.4, 0.55]), createPolygonPath([-2.55, 0.95, -2.15, 1.55, 0, 0.45, 5, -0.95, -0.4, -0.55])],
    pivot: createEllipsePath(-0.2, 0, 0.22),
};

/**
 * A rectangle in mm.
 * @typedef {Object} MarkBox
 * @property {number} x - the left edge.
 * @property {number} y - the top edge.
 * @property {number} w - the width.
 * @property {number} h - the height.
 */

/**
 * Returns the corner marks of a blank field: an angle of two 3 mm lines at each corner, 0.75 pt.
 * @param {MarkBox} box - the field.
 * @returns {Array<import('./render.js').LayoutItem>} one line per corner.
 */
export function createCornerMarkItems(box) {
    const { x, y, w, h } = box, length = MARK.length, right = x + w, bottom = y + h;
    const corners = [
        [x, y + length, x, y, x + length, y],
        [right - length, y, right, y, right, y + length],
        [right, bottom - length, right, bottom, right - length, bottom],
        [x + length, bottom, x, bottom, x, bottom - length],
    ];
    return corners.map(points => ({ t: 'stroke', d: createPolygonPath(points, false), color: BLACK, width: MARK.width, cap: 'butt' }));
}

/**
 * Returns the cut lines: between receipt and payment part, and on a page also above the part
 * across the page; with "scissors" the scissors on each line. "none" has no lines.
 * @param {number} top - the top of the part on the page, in mm (0 for the part alone).
 * @param {{width: number, height: number}} size - the size of the part in mm.
 * @param {string} kind - "scissors", "note" or "none".
 * @returns {Array<import('./render.js').LayoutItem>} the lines and scissors.
 */
export function createCutLineItems(top, size, kind) {
    if (kind === 'none') return [];
    const items = [{ t: 'stroke', d: [['M', RECEIPT_WIDTH, top], ['L', RECEIPT_WIDTH, top + size.height]], color: BLACK, width: CUT_WIDTH, cap: 'butt' }];
    if (top) items.push({ t: 'stroke', d: [['M', 0, top], ['L', size.width, top]], color: BLACK, width: CUT_WIDTH, cap: 'butt' });
    if (kind !== 'scissors') return items;
    items.push(...createScissorsItems(RECEIPT_WIDTH, top + SCISSORS_PLACE.fromTop, true));
    if (top) items.push(...createScissorsItems(SCISSORS_PLACE.fromLeft, top, false));
    return items;
}

/**
 * Returns the scissors on a cut line, on a white ground that interrupts the line.
 * @param {number} cx - the middle, horizontally, in mm.
 * @param {number} cy - the middle, vertically, in mm.
 * @param {boolean} isDown - whether the blades point down (on an upright line) or to the right.
 * @returns {Array<import('./render.js').LayoutItem>} ground, rings, blades and pivot.
 */
function createScissorsItems(cx, cy, isDown) {
    /**
     * Returns a path of the grid turned and placed on the line.
     * @param {import('./shapes.js').Path} path - the path on the grid.
     * @returns {import('./shapes.js').Path} the path in mm.
     */
    const getPlacedScissorsPath = path => getPlacedPath(isDown ? getTurnedPath(path) : path, cx, cy, SCISSORS_SCALE);
    const { w, h } = SCISSORS_CLEAR;
    const ground = createPolygonPath([-w / 2, -h / 2, w / 2, -h / 2, w / 2, h / 2, -w / 2, h / 2]);
    return [
        { t: 'path', d: getPlacedScissorsPath(ground), fill: WHITE },
        { t: 'path', d: getPlacedScissorsPath(SCISSORS.rings), fill: BLACK, rule: 'evenodd' },
        ...SCISSORS.blades.map(blade => ({ t: 'path', d: getPlacedScissorsPath(blade), fill: BLACK })),
        { t: 'path', d: getPlacedScissorsPath(SCISSORS.pivot), fill: WHITE },
    ];
}

/**
 * Returns a path turned by a quarter turn clockwise on the screen: right becomes down.
 * @param {import('./shapes.js').Path} path - the path, centered on 0, 0.
 * @returns {import('./shapes.js').Path} the turned path.
 */
function getTurnedPath(path) {
    return path.map(command => (command[0] === 'Z' ? command : [command[0], ...command.slice(1).map((value, i, values) => (i % 2 ? values[i - 1] : -values[i + 1]))]));
}
