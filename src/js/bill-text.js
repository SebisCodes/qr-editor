/**
 * The words of the payment part with receipt of a Swiss QR bill (bill.js): the
 * headings in the four languages of the bill (SIX Implementation Guidelines,
 * Annex C), the printed forms of IBAN, references, amount and addresses, and
 * the fitting of a text into the width of its section.
 */

import { formatIban } from './payload-bank.js?v=2';

/** The languages a bill is printed in, in the order of the Export dialog. */
export const BILL_LANGUAGES = ['de', 'fr', 'it', 'en'];

/** The language of a bill when the interface speaks none of BILL_LANGUAGES. */
export const DEFAULT_BILL_LANGUAGE = 'de';

/**
 * The headings and notes of a bill in one language.
 * @typedef {Object} BillHeadings
 * @property {string} receipt - the title of the receipt.
 * @property {string} paymentPart - the title of the payment part.
 * @property {string} account - "Account / Payable to".
 * @property {string} reference - "Reference".
 * @property {string} additional - "Additional information".
 * @property {string} payableBy - "Payable by", above the debtor's address.
 * @property {string} payableByBlank - "Payable by (name/address)", above the blank field.
 * @property {string} currency - "Currency".
 * @property {string} amount - "Amount".
 * @property {string} acceptance - "Acceptance point".
 * @property {string} separate - "Separate before paying in", above a cut line.
 */

/** @type {Object<string, BillHeadings>} */
const HEADINGS = {
    de: {
        receipt: 'Empfangsschein', paymentPart: 'Zahlteil', account: 'Konto / Zahlbar an', reference: 'Referenz', additional: 'Zusätzliche Informationen',
        payableBy: 'Zahlbar durch', payableByBlank: 'Zahlbar durch (Name/Adresse)', currency: 'Währung', amount: 'Betrag', acceptance: 'Annahmestelle',
        separate: 'Vor der Einzahlung abzutrennen',
    },
    fr: {
        receipt: 'Récépissé', paymentPart: 'Section paiement', account: 'Compte / Payable à', reference: 'Référence', additional: 'Informations supplémentaires',
        payableBy: 'Payable par', payableByBlank: 'Payable par (nom/adresse)', currency: 'Monnaie', amount: 'Montant', acceptance: 'Point de dépôt',
        separate: 'A détacher avant le versement',
    },
    it: {
        receipt: 'Ricevuta', paymentPart: 'Sezione pagamento', account: 'Conto / Pagabile a', reference: 'Riferimento', additional: 'Informazioni supplementari',
        payableBy: 'Pagabile da', payableByBlank: 'Pagabile da (nome/indirizzo)', currency: 'Valuta', amount: 'Importo', acceptance: 'Punto di accettazione',
        separate: 'Da staccare prima del versamento',
    },
    en: {
        receipt: 'Receipt', paymentPart: 'Payment part', account: 'Account / Payable to', reference: 'Reference', additional: 'Additional information',
        payableBy: 'Payable by', payableByBlank: 'Payable by (name/address)', currency: 'Currency', amount: 'Amount', acceptance: 'Acceptance point',
        separate: 'Separate before paying in',
    },
};

const IBAN_GROUP = 4;                   // an IBAN is printed in groups of four
const CREDITOR_REFERENCE_GROUP = 4;     // a creditor reference too
const QR_REFERENCE_HEAD = 2;            // a QR reference: the first two digits, then groups of five
const QR_REFERENCE_GROUP = 5;
const THOUSANDS = /\B(?=(\d{3})+(?!\d))/g;
const AMOUNT_DECIMALS = 2;
const HOME_COUNTRY = 'CH';              // the country code is printed for addresses outside Switzerland
const ELLIPSIS = '...';                 // the end of a shortened text, as the guidelines write it

/**
 * The width of a text in mm.
 * @callback MeasureText
 * @param {string} text - the text.
 * @param {number} size - the font size in mm.
 * @param {number} weight - the font weight, 400 or 700.
 * @returns {number} the width in mm.
 */

/**
 * Returns the headings of a bill in its language.
 * @param {string} language - de, fr, it or en.
 * @returns {BillHeadings} the headings; German for any other language.
 */
export function getBillHeadings(language) {
    return HEADINGS[language] || HEADINGS[DEFAULT_BILL_LANGUAGE];
}

/**
 * Returns the language of a bill for a language of the interface.
 * @param {string} interfaceLanguage - the language code of the page (de, en, fr, ...).
 * @returns {string} the same code when the bill has it, else the default language.
 */
export function getBillLanguage(interfaceLanguage) {
    const code = String(interfaceLanguage || '').slice(0, 2).toLowerCase();
    return BILL_LANGUAGES.includes(code) ? code : DEFAULT_BILL_LANGUAGE;
}

/**
 * Writes a text in groups of characters separated by spaces.
 * @param {string} text - the text without spaces.
 * @param {number} size - the length of each group.
 * @returns {string} the groups.
 */
function formatGroups(text, size) {
    return text.match(new RegExp(`.{1,${size}}`, 'g'))?.join(' ') || '';
}

/**
 * Writes an IBAN as printed on a bill: groups of four.
 * @param {string} iban - the IBAN as in the code.
 * @returns {string} e.g. "CH44 3199 9123 0008 8901 2".
 */
export function formatIbanGroups(iban) {
    return formatGroups(formatIban(iban), IBAN_GROUP);
}

/**
 * Writes a reference as printed on a bill: a QR reference as two digits and groups of five,
 * a creditor reference in groups of four.
 * @param {string} type - QRR or SCOR.
 * @param {string} reference - the reference as in the code.
 * @returns {string} e.g. "21 00000 00003 13947 14300 09017".
 */
export function formatReferenceGroups(type, reference) {
    const plain = String(reference || '').replace(/\s+/g, '');
    if (type === 'QRR') return [plain.slice(0, QR_REFERENCE_HEAD), formatGroups(plain.slice(QR_REFERENCE_HEAD), QR_REFERENCE_GROUP)].filter(Boolean).join(' ');
    return formatGroups(plain, CREDITOR_REFERENCE_GROUP);
}

/**
 * Writes an amount as printed on a bill: a space between thousands and two decimals.
 * @param {string} amount - the amount as in the code, e.g. "1949.75".
 * @returns {string} e.g. "1 949.75"; '' for an empty amount.
 */
export function formatBillAmount(amount) {
    const value = Number(amount);
    if (!String(amount || '').trim() || !Number.isFinite(value)) return '';
    const [whole, decimals] = value.toFixed(AMOUNT_DECIMALS).split('.');
    return `${whole.replace(THOUSANDS, ' ')}.${decimals}`;
}

/**
 * Returns the printed lines of an address: name, street and number, postal code and town
 * (the country code in front when it is not CH).
 * @param {{name: string, street: string, house: string, zip: string, city: string, country: string}} address - the address.
 * @param {boolean} [hasStreet] - whether the street line is printed.
 * @returns {Array<string>} the lines that have text.
 */
export function getAddressLines(address, hasStreet = true) {
    const country = String(address.country || HOME_COUNTRY).toUpperCase();
    const place = [address.zip, address.city].filter(Boolean).join(' ');
    const street = hasStreet ? [address.street, address.house].filter(Boolean).join(' ') : '';
    return [address.name, street, place && country !== HOME_COUNTRY ? `${country} - ${place}` : place].filter(Boolean);
}

/**
 * Breaks a text into lines no wider than a width: at spaces, a word wider than the width
 * between its characters; the last allowed line ends with "..." when text is left over.
 * @param {string} text - the text.
 * @param {number} width - the width in mm.
 * @param {function(string): number} measure - the width of a text in mm.
 * @param {number} [maxLines] - the most lines.
 * @returns {Array<string>} the lines.
 */
export function splitTextToWidth(text, width, measure, maxLines = Infinity) {
    const lines = [];
    let line = '';
    for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
        const joined = line ? `${line} ${word}` : word;
        if (measure(joined) <= width) { line = joined; continue; }
        if (line) lines.push(line);
        line = '';
        for (const piece of splitWordToWidth(word, width, measure)) {
            if (line) lines.push(line);
            line = piece;
        }
    }
    if (line) lines.push(line);
    return getFirstLines(lines, maxLines, width, measure);
}

/**
 * Returns the first lines of a text; when lines are left out, the last one kept ends with "...".
 * @param {Array<string>} lines - the lines, each no wider than the width.
 * @param {number} maxLines - the most lines.
 * @param {number} width - the width in mm.
 * @param {function(string): number} measure - the width of a text in mm.
 * @returns {Array<string>} the lines kept.
 */
export function getFirstLines(lines, maxLines, width, measure) {
    if (lines.length <= maxLines) return lines;
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = formatWithEllipsis(kept[maxLines - 1], width, measure);
    return kept;
}

/**
 * Breaks one word into pieces no wider than a width.
 * @param {string} word - the word.
 * @param {number} width - the width in mm.
 * @param {function(string): number} measure - the width of a text in mm.
 * @returns {Array<string>} the pieces, at least one character each.
 */
function splitWordToWidth(word, width, measure) {
    const pieces = [];
    let piece = '';
    for (const character of word) {
        if (piece && measure(piece + character) > width) { pieces.push(piece); piece = ''; }
        piece += character;
    }
    if (piece) pieces.push(piece);
    return pieces;
}

/**
 * Formats a text to fit a width: the text itself, or its start ending with "..." when it is cut.
 * @param {string} text - the text.
 * @param {number} width - the width in mm.
 * @param {function(string): number} measure - the width of a text in mm.
 * @returns {string} the text, or its start with "...".
 */
export function formatToWidth(text, width, measure) {
    return measure(text) <= width ? text : formatWithEllipsis(text, width, measure);
}

/**
 * Formats a text as cut: as much of its start as fits the width together with "...", then "...".
 * @param {string} text - the text.
 * @param {number} width - the width in mm.
 * @param {function(string): number} measure - the width of a text in mm.
 * @returns {string} the start of the text with "...".
 */
function formatWithEllipsis(text, width, measure) {
    const characters = [...text];
    while (characters.length && measure(characters.join('').trimEnd() + ELLIPSIS) > width) characters.pop();
    return characters.join('').trimEnd() + ELLIPSIS;
}
