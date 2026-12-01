/**
 * The problems of contacts (vCard, MeCard), events (iCalendar VEVENT) and crypto payments
 * (BIP21, EIP-681), each at the part of the content it is about (payload-place.js). The list
 * they add to is the ProblemList of payload-check.js.
 */

import { ICS_DATE_TIME, FOLDED_LINE } from './payload-event.js?v=3';
import { findPartRange, findPropertyRange, findMatchRange, getLineRange, getLastTextLineRange, getSchemeRange } from './payload-place.js?v=1';

const EMAIL_ADDRESS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MECARD_PREFIX = /^MECARD:/i;
const MECARD_PARTS_START = 'MECARD:'.length;
const BEGIN_EVENT = /^BEGIN:VEVENT/im;
const END_EVENT = /^END:VEVENT/im;
/** The line BEGIN:VEVENT, for the problems that belong to the event as a whole. */
const BEGIN_EVENT_LINE = /^BEGIN:VEVENT[^\r\n]*/imd;
const PLAIN_AMOUNT = /^\d+(\.\d+)?$/;
const ETHEREUM = 'ethereum';
const ETHEREUM_ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const ENS_NAME = /\.eth$/i;
const BITCOIN_ADDRESS = /^(bc1[02-9ac-hj-np-z]{11,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/i;
/** The scheme of a crypto payment ("bitcoin:"), after the blanks at the start. */
const CRYPTO_SCHEME = /^\s*([a-z]+:)/id;
/** The address of a crypto payment: coin:address@chain?…, after the blanks at the start. */
const CRYPTO_ADDRESS = /^\s*[a-z]+:([^?@]*)/id;
/** The amount parameter of a BIP21 request and the value in wei of an EIP-681 request. */
const CRYPTO_AMOUNT = /[?&]amount=([^&]*)/id;
const ETHEREUM_VALUE = /[?&]value=([^&]*)/id;
/** The parts of an iCalendar date-time that are checked for a real date and time. */
const MONTHS_PER_YEAR = 12;
const HOURS_PER_DAY = 24;
const MINUTES_PER_HOUR = 60;
const SECONDS_PER_MINUTE = 60;

/**
 * Adds the problems of a contact: no name and no company (at the name, else at the first line),
 * an email address of the wrong form (at the address).
 * @param {Object<string, string>} fields - the fields of the contact.
 * @param {string} content - the content.
 * @param {import('./payload-check.js').ProblemList} problems - the list to add to.
 * @returns {void}
 */
export function addContactProblems(fields, content, problems) {
    const isMecard = MECARD_PREFIX.test(content);
    if (!fields.first && !fields.last && !fields.org) problems.addRangeError('The contact has no name and no company', getContactNameRange(content, isMecard));
    if (fields.email && !EMAIL_ADDRESS.test(fields.email)) problems.addRangeWarning('The email address looks wrong', isMecard ? findPartRange(content, 'EMAIL', MECARD_PARTS_START) : findPropertyRange(content, 'EMAIL', true));
}

/**
 * Returns where the name of a contact belongs: its name part or line when it is there, else the
 * MeCard's start or the vCard's first line.
 * @param {string} content - the content.
 * @param {boolean} isMecard - whether the contact is a MeCard.
 * @returns {?import('./payload-place.js').ContentRange} the range.
 */
function getContactNameRange(content, isMecard) {
    if (isMecard) return findPartRange(content, 'N', MECARD_PARTS_START) || getSchemeRange(content);
    return findPropertyRange(content, 'N') || findPropertyRange(content, 'FN') || getLineRange(content, 0);
}

/**
 * Adds the problems of an event: BEGIN and END missing, no title, a start or end that is no date,
 * no start, an end ahead of the start (compared when both are dates).
 * @param {Object<string, *>} fields - the fields of the event.
 * @param {string} content - the content.
 * @param {import('./payload-check.js').ProblemList} problems - the list to add to.
 * @returns {void}
 */
export function addEventProblems(fields, content, problems) {
    const beginRange = findMatchRange(content, BEGIN_EVENT_LINE) || getLineRange(content, 0);
    if (!BEGIN_EVENT.test(content)) problems.addRangeError('The event has no BEGIN:VEVENT', getLineRange(content, 0));
    if (!END_EVENT.test(content)) problems.addRangeError('The event has no END:VEVENT', getLastTextLineRange(content));
    if (!fields.title) problems.addRangeWarning('The event has no title', beginRange);
    const startRange = findPropertyRange(content, 'DTSTART');
    const endRange = findPropertyRange(content, 'DTEND');
    const startText = getPropertyText(content, 'DTSTART');
    const endText = getPropertyText(content, 'DTEND');
    const isStartDate = !startText || isIcsDateTime(startText);
    const isEndDate = !endText || isIcsDateTime(endText);
    if (!isStartDate) problems.addRangeError(`The start "${startText}" is not a date - write it as YYYYMMDD or YYYYMMDDTHHMMSS`, startRange);
    else if (!fields.start) problems.addRangeError('The event has no start', startRange || beginRange);
    if (!isEndDate) problems.addRangeError(`The end "${endText}" is not a date - write it as YYYYMMDD or YYYYMMDDTHHMMSS`, endRange);
    else if (isStartDate && fields.start && fields.end && fields.end < fields.start) problems.addRangeError('The event ends before it starts', endRange);
}

/**
 * Returns the value of a property as the reader of payload-event.js reads it: lines folded onto
 * the next line joined, without the blanks around it.
 * @param {string} content - the content.
 * @param {string} name - the property name in upper case, for example "DTSTART".
 * @returns {string} the value, '' when no line has the property.
 */
function getPropertyText(content, name) {
    const unfolded = content.replace(FOLDED_LINE, '');
    const range = findPropertyRange(unfolded, name);
    return range ? unfolded.slice(range.pos, range.end).trim() : '';
}

/**
 * Tells whether a text is an iCalendar date or date-time of a day and a time that exist.
 * @param {string} text - the value, for example 20260105T100000.
 * @returns {boolean} true for YYYYMMDD, YYYYMMDDTHHMM(SS) or with Z, with a real month, day, hour and minute.
 */
function isIcsDateTime(text) {
    const match = ICS_DATE_TIME.exec(text);
    if (!match) return false;
    const [, year, month, day, hour = '0', minute = '0', second = '0'] = match;
    const date = new Date(Date.UTC(+year, +month - 1, +day));
    const isDay = +month >= 1 && +month <= MONTHS_PER_YEAR && date.getUTCMonth() === +month - 1 && date.getUTCDate() === +day;
    return isDay && +hour < HOURS_PER_DAY && +minute < MINUTES_PER_HOUR && +second < SECONDS_PER_MINUTE;
}

/**
 * Adds the problems of a payment request in a cryptocurrency, at its part: no address, an amount
 * of the wrong form, an address that does not look like one of the coin.
 * @param {Object<string, string>} fields - the fields of the request.
 * @param {string} content - the content.
 * @param {import('./payload-check.js').ProblemList} problems - the list to add to.
 * @returns {void}
 */
export function addCryptoProblems(fields, content, problems) {
    const { coin, address, amount } = fields;
    const addressRange = findMatchRange(content, CRYPTO_ADDRESS, 1);
    if (!address) problems.addRangeError('The address is missing', findMatchRange(content, CRYPTO_SCHEME, 1));
    if (amount && !PLAIN_AMOUNT.test(amount)) problems.addRangeError('The amount must be a number with a point, for example 0.005', findMatchRange(content, coin === ETHEREUM ? ETHEREUM_VALUE : CRYPTO_AMOUNT, 1));
    if (coin === ETHEREUM && address && !ETHEREUM_ADDRESS.test(address) && !ENS_NAME.test(address)) problems.addRangeWarning('An Ethereum address has 0x and 40 hex digits', addressRange);
    if (coin === 'bitcoin' && address && !BITCOIN_ADDRESS.test(address)) problems.addRangeWarning('This does not look like a Bitcoin address', addressRange);
}
