/**
 * The problems of a content against the rules of its type: errors (the code
 * does not work as meant) and warnings (it works, but not everywhere or not
 * for long). Each problem marks the part of the content it is about (the
 * places come from payload-place.js). The payment codes are checked in
 * payload-check-payment.js, contacts, events and crypto payments in
 * payload-check-cards.js.
 *
 * getContentProblems() runs these steps:
 *   1. an empty content has one warning and nothing else;
 *   2. the content is read into the fields of its type;
 *   3. the check of the type adds its problems in the order of the form.
 */

import { parseContent } from './payload.js?v=6';
import { addEpcProblems, addSwissProblems } from './payload-check-payment.js?v=3';
import { addContactProblems, addEventProblems, addCryptoProblems } from './payload-check-cards.js?v=1';
import { convertFromUriValue } from './payload-text.js?v=2';
import { findPartRange, findMatchRange, getSchemeRange, getTrimmedRange } from './payload-place.js?v=1';

/**
 * A problem of the content.
 * @typedef {Object} ContentProblem
 * @property {string} kind - "error", "warn" or "info".
 * @property {string} msg - what is wrong (English; the language pack translates it).
 * @property {number} [at] - the line of the content it is about, from 0 (its whole line is marked).
 * @property {number} [pos] - the offset in the content where the part it is about starts.
 * @property {number} [end] - the offset after that part.
 */

/**
 * The problems found so far, with the commands that add to them.
 * @typedef {Object} ProblemList
 * @property {Array<ContentProblem>} items - the problems in the order they were found.
 * @property {function(string, number=): void} addError - adds an error, optionally with its line.
 * @property {function(string, number=): void} addWarning - adds a warning, optionally with its line.
 * @property {function(string, ?import('./payload-place.js').ContentRange): void} addRangeError - adds an error at a range of the content.
 * @property {function(string, ?import('./payload-place.js').ContentRange): void} addRangeWarning - adds a warning at a range of the content.
 */

/**
 * Link shorteners and the redirect services of QR code generators: a code that points
 * there stops working when the service ends or the plan expires.
 */
const REDIRECTS = /^(?:[a-z0-9-]+\.)?(bit\.ly|bitly\.com|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|rebrand\.ly|cutt\.ly|shorturl\.at|tiny\.cc|rb\.gy|s\.id|t\.ly|bl\.ink|short\.io|qrco\.de|qr-code-generator\.com|qrcode-monkey\.com|qrs\.ly|l\.ead\.me|me-qr\.com|qr\.io|scnv\.io|qrfy\.com|qr\.codes|qrcodechimp\.com|linqr\.app|qr1\.be|q-r\.to|uqr\.me|qrstud\.io|beaconstac\.com|uniqode\.com|flowcode\.com|qrd\.by)$/i;
const WWW_PREFIX = /^www\./i;
const HTTP_PREFIX = /^http:\/\//i;
const SECURE_SCHEME = 'https://';
const EMAIL_ADDRESS = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const WEP_KEY_LENGTHS = [5, 13, 16, 29];
const WEP_HEX_KEY = /^([0-9a-f]{10}|[0-9a-f]{26}|[0-9a-f]{32}|[0-9a-f]{58})$/i;
const WPA_PASSWORD_MIN = 8;
const WPA_PASSWORD_MAX = 63;
const WPA_HEX_KEY = /^[0-9a-f]{64}$/i;
const SMS_NUMBER = /^\+?[\d\s()/-]{3,}$/;
const PHONE_NUMBER = /^\+?[\d*#,;]{3,}$/;
const PHONE_SEPARATORS = /[\s()/.-]/g;
const LATITUDE_LIMIT = 90;
const LONGITUDE_LIMIT = 180;
/** A text of one line that starts like an address and goes on as one after a space (a path or a domain part). */
const LINK_WITH_SPACE = /^(?:https?|ftp):\/\/\S*([ \t]+)\S*[./]/id;
/** The parts of a WiFi text start after "WIFI:", those of a MATMSG text after "MATMSG:". */
const WIFI_PARTS_START = 'WIFI:'.length;
const MATMSG_PARTS_START = 'MATMSG:'.length;
const MATMSG_PREFIX = /^MATMSG:/i;
/** The address list of a mailto: link, up to its "?". */
const MAILTO_ADDRESSES = /^mailto:([^?]*)/id;
/** The number of an SMS: sms:number?… or SMSTO:number:text. */
const SMS_URI_NUMBER = /^sms:([^?]*)/d;
const SMSTO_NUMBER = /^(?:SMSTO|SMS):([^:]*)/id;
/** Latitude and longitude of a geo: link. */
const GEO_NUMBERS = /^\s*geo:([^,;?]*),([^,;?]*)/id;
const LATITUDE_GROUP = 1;
const LONGITUDE_GROUP = 2;
const ADDRESS_SEPARATOR = ',';

const PROBLEM_FINDERS = {
    link: addLinkProblems, text: addTextProblems, wifi: addWifiProblems, contact: addContactProblems, email: addEmailProblems, sms: addSmsProblems,
    phone: addPhoneProblems, location: addLocationProblems, event: addEventProblems, crypto: addCryptoProblems,
    epc: addEpcProblems, swiss: addSwissProblems,
};

/**
 * Returns the problems of a content of a type.
 * @param {string} type - one of TYPES of payload.js.
 * @param {string} content - the content of the code.
 * @returns {Array<ContentProblem>} the problems, in the order of the form; empty when there are none.
 */
export function getContentProblems(type, content) {
    const text = String(content || '');
    const fields = parseContent(type, text);
    const problems = createProblemList();
    if (!text.length) problems.addWarning('The code has no content yet');
    else if (Object.hasOwn(PROBLEM_FINDERS, type)) PROBLEM_FINDERS[type](fields, text, problems);
    return problems.items;
}

/**
 * Creates an empty list of problems.
 * @returns {ProblemList} the list with its commands.
 */
function createProblemList() {
    const items = [];
    return { items, addError, addWarning, addRangeError, addRangeWarning };

    /**
     * Adds an error.
     * @param {string} msg - what is wrong.
     * @param {number} [at] - the line of the content.
     * @returns {void}
     */
    function addError(msg, at) {
        items.push({ kind: 'error', msg, at });
    }

    /**
     * Adds a warning.
     * @param {string} msg - what is wrong.
     * @param {number} [at] - the line of the content.
     * @returns {void}
     */
    function addWarning(msg, at) {
        items.push({ kind: 'warn', msg, at });
    }

    /**
     * Adds an error at a range of the content.
     * @param {string} msg - what is wrong.
     * @param {?import('./payload-place.js').ContentRange} range - the part it is about, null when it is not in the content.
     * @returns {void}
     */
    function addRangeError(msg, range) {
        items.push({ kind: 'error', msg, ...range });
    }

    /**
     * Adds a warning at a range of the content.
     * @param {string} msg - what is wrong.
     * @param {?import('./payload-place.js').ContentRange} range - the part it is about, null when it is not in the content.
     * @returns {void}
     */
    function addRangeWarning(msg, range) {
        items.push({ kind: 'warn', msg, ...range });
    }
}

/**
 * Adds the problems of a link, each at its part of the address: spaces, a missing or insecure
 * scheme, an address that is none, a redirect service.
 * @param {Object<string, string>} fields - the fields of the link: url.
 * @param {string} content - the content.
 * @param {ProblemList} problems - the list to add to.
 * @returns {void}
 */
function addLinkProblems(fields, content, problems) {
    const url = fields.url;
    const start = content.length - content.trimStart().length;
    const space = url.search(/\s/);
    if (space >= 0) problems.addRangeError('The address contains spaces - encode them as %20', { pos: start + space, end: start + space + 1 });
    if (WWW_PREFIX.test(url)) problems.addRangeWarning('The address has no https:// - some scanners show it as text instead of opening it', { pos: start, end: start + 'www.'.length });
    if (HTTP_PREFIX.test(url)) problems.addRangeWarning('The address uses http:// - the browser may warn that the page is not secure; use https:// if the site has it', { pos: start, end: start + 'http://'.length });
    const host = getHostName(url);
    if (host === null && !WWW_PREFIX.test(url)) problems.addRangeError('This is not a valid address', { pos: start, end: start + url.length });
    if (host && REDIRECTS.test(host)) problems.addRangeWarning(`${host} is a link shortener or redirect service: the code works only as long as that service keeps the link - for printed codes put the real address in the code`, getHostRange(url, host, start));
}

/**
 * Returns the host of an address; an address starting with www. is read with https://.
 * @param {string} url - the address.
 * @returns {?string} the host name, null when the address cannot be read.
 */
function getHostName(url) {
    try { return new URL(WWW_PREFIX.test(url) ? SECURE_SCHEME + url : url).hostname; } catch (error) { return null; }
}

/**
 * Returns the range of the host in an address: in its authority, after a user name and "@".
 * @param {string} url - the address.
 * @param {string} host - its host name, in lower case.
 * @param {number} start - the offset of the address in the content.
 * @returns {?import('./payload-place.js').ContentRange} the range, null when the host is written another way (an IDN).
 */
function getHostRange(url, host, start) {
    const authorityStart = url.indexOf('//') + 2;
    const authorityEnd = url.slice(authorityStart).search(/[/?#]|$/) + authorityStart;
    const hostStart = Math.max(authorityStart, url.lastIndexOf('@', authorityEnd) + 1);
    const index = url.toLowerCase().indexOf(host, hostStart);
    return index < 0 ? null : { pos: start + index, end: start + index + host.length };
}

/**
 * Adds the problem of a text that looks like an address with a space in it: it is read as text,
 * so it opens nothing.
 * @param {Object<string, string>} fields - the fields of the text.
 * @param {string} content - the content.
 * @param {ProblemList} problems - the list to add to.
 * @returns {void}
 */
function addTextProblems(fields, content, problems) {
    if (content.trim().includes('\n')) return;
    const range = findMatchRange(content.trimStart(), LINK_WITH_SPACE, 1);
    if (!range) return;
    const start = content.length - content.trimStart().length;
    problems.addRangeWarning('This looks like a link, but it holds a space, so it is read as text - write a space in an address as %20', { pos: start + range.pos, end: start + range.end });
}

/**
 * Adds the problems of a WiFi network, each at its part: name, password and its length, the insecure
 * WEP and the T:SAE some scanners do not read.
 * @param {Object<string, *>} fields - the fields of the network.
 * @param {string} content - the content.
 * @param {ProblemList} problems - the list to add to.
 * @returns {void}
 */
function addWifiProblems(fields, content, problems) {
    const { ssid, auth, password, rawT } = fields;
    const prefix = getSchemeRange(content);
    const ssidRange = findPartRange(content, 'S', WIFI_PARTS_START);
    const passwordRange = findPartRange(content, 'P', WIFI_PARTS_START);
    const typeRange = findPartRange(content, 'T', WIFI_PARTS_START);
    if (!ssid) problems.addRangeError('The network name (SSID) is missing', ssidRange || prefix);
    if (auth !== 'nopass' && !password) problems.addRangeError('The password is missing (or choose "None" for an open network)', passwordRange || typeRange || prefix);
    if (auth === 'WEP' && password && !WEP_KEY_LENGTHS.includes(password.length) && !WEP_HEX_KEY.test(password)) problems.addRangeWarning('A WEP key has 5, 13, 16 or 29 characters (or 10, 26, 32, 58 hex digits)', passwordRange);
    if (auth === 'WEP') problems.addRangeWarning('WEP is not secure - use WPA2 or WPA3 if your router has it', typeRange);
    if (/^SAE$/i.test(rawT || '')) problems.addRangeWarning('T:SAE is not in the WiFi standard and some scanners do not read it - T:WPA works for WPA2 and WPA3', typeRange);
    if (auth === 'WPA' && password && (password.length < WPA_PASSWORD_MIN || password.length > WPA_PASSWORD_MAX) && !WPA_HEX_KEY.test(password)) problems.addRangeWarning('A WPA password has 8 to 63 characters', passwordRange);
}

/**
 * Adds the problems of an email: no address, or an address of the wrong form (marking the first
 * wrong one).
 * @param {Object<string, string>} fields - the fields of the email: to.
 * @param {string} content - the content.
 * @param {ProblemList} problems - the list to add to.
 * @returns {void}
 */
function addEmailProblems(fields, content, problems) {
    const to = fields.to;
    const isMatmsg = MATMSG_PREFIX.test(content);
    const toRange = isMatmsg ? findPartRange(content, 'TO', MATMSG_PARTS_START) : findMatchRange(content, MAILTO_ADDRESSES, 1);
    if (!to) problems.addRangeWarning('No address - the email app opens with an empty "To"', toRange && toRange.end > toRange.pos ? toRange : getSchemeRange(content));
    else if (!to.split(ADDRESS_SEPARATOR).every(isEmailAddress)) problems.addRangeWarning('The email address looks wrong', isMatmsg ? toRange : findWrongAddressRange(content, toRange));
}

/**
 * Tells whether one address of a mailto: list has the form of an email address.
 * @param {string} address - the address, percent-encoded as in the link.
 * @returns {boolean} true for a name, "@", a domain and a top-level domain.
 */
function isEmailAddress(address) {
    return EMAIL_ADDRESS.test(convertFromUriValue(address).trim());
}

/**
 * Returns the range of the first address of a mailto: list that has the wrong form.
 * @param {string} content - the content.
 * @param {?import('./payload-place.js').ContentRange} listRange - the range of the address list.
 * @returns {?import('./payload-place.js').ContentRange} the range of that address, the list when none is found.
 */
function findWrongAddressRange(content, listRange) {
    if (!listRange) return null;
    let pos = listRange.pos;
    for (const address of content.slice(listRange.pos, listRange.end).split(ADDRESS_SEPARATOR)) {
        if (!isEmailAddress(address)) return { pos, end: pos + address.length };
        pos += address.length + ADDRESS_SEPARATOR.length;
    }
    return listRange;
}

/**
 * Adds the problems of an SMS, at its number: no number, or other characters in it.
 * @param {Object<string, string>} fields - the fields of the SMS: number.
 * @param {string} content - the content.
 * @param {ProblemList} problems - the list to add to.
 * @returns {void}
 */
function addSmsProblems(fields, content, problems) {
    const number = fields.number;
    const numberRange = findMatchRange(content, SMS_URI_NUMBER, 1) || findMatchRange(content, SMSTO_NUMBER, 1);
    if (!number) problems.addRangeError('The phone number is missing', getSchemeRange(content));
    else if (!SMS_NUMBER.test(number)) problems.addRangeWarning('The phone number contains other characters than digits and +', numberRange);
}

/**
 * Adds the problems of a phone number, at the number: none, other characters in it, no country code.
 * @param {Object<string, string>} fields - the fields of the phone number: number.
 * @param {string} content - the content.
 * @param {ProblemList} problems - the list to add to.
 * @returns {void}
 */
function addPhoneProblems(fields, content, problems) {
    const number = fields.number;
    const scheme = getSchemeRange(content);
    const numberRange = scheme && getTrimmedRange(content, { pos: scheme.end, end: content.length });
    if (!number) problems.addRangeError('The phone number is missing', getSchemeRange(content));
    else if (!PHONE_NUMBER.test(number.replace(PHONE_SEPARATORS, ''))) problems.addRangeWarning('The phone number contains other characters than digits and +', numberRange);
    else if (!/^\+/.test(number)) problems.addRangeWarning('Without the country code (+41 …) the number only works within the country', numberRange);
}

/**
 * Adds the problems of a location, at the number they are about: latitude and longitude missing,
 * no numbers or out of range.
 * @param {Object<string, string>} fields - the fields of the location: lat, lon.
 * @param {string} content - the content.
 * @param {ProblemList} problems - the list to add to.
 * @returns {void}
 */
function addLocationProblems(fields, content, problems) {
    const latitude = +fields.lat, longitude = +fields.lon;
    const isLatitudeNumber = fields.lat !== '' && Number.isFinite(latitude);
    const isLongitudeNumber = fields.lon !== '' && Number.isFinite(longitude);
    if (!isLatitudeNumber || !isLongitudeNumber) problems.addRangeError('Latitude and longitude are needed as numbers, for example 47.6779 and 8.6152', getGeoRange(content, isLatitudeNumber ? LONGITUDE_GROUP : LATITUDE_GROUP));
    else if (Math.abs(latitude) > LATITUDE_LIMIT || Math.abs(longitude) > LONGITUDE_LIMIT) problems.addRangeError('The latitude lies between -90 and 90, the longitude between -180 and 180', getGeoRange(content, Math.abs(latitude) > LATITUDE_LIMIT ? LATITUDE_GROUP : LONGITUDE_GROUP));
}

/**
 * Returns the range of the latitude or the longitude of a geo: link.
 * @param {string} content - the content.
 * @param {number} group - LATITUDE_GROUP or LONGITUDE_GROUP.
 * @returns {?import('./payload-place.js').ContentRange} the range of the number, the scheme when the link has no numbers.
 */
function getGeoRange(content, group) {
    return findMatchRange(content, GEO_NUMBERS, group) || getSchemeRange(content);
}
