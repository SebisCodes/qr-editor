"""The payment part with receipt of a Swiss QR bill and "Open in another editor"
(Playwright, Google Chrome; Poppler's pdftotext, pdfinfo and pdftoppm).

    php -S 127.0.0.1:8107 -t src src/php/router.php          (in the project folder)
    php -S 127.0.0.1:8093 -t src src/php/router.php          (in the SVG Editor's folder)
    python tests/bill_test.py

Lays out the payment part with receipt and checks it against the measures of the SIX
guidelines for the QR-bill and their style guide, in mm: the titles, the sections, the code
46 x 46 mm at 67 / 17 mm with the 7 mm Swiss cross, the headings in the bill's language, the
blank fields with their corner marks, the groups of IBAN, reference and amount, long values
inside their section, the cut lines; then the PDF (text positions read back with pdftotext,
the code read back from a picture of the page) and the SVG, the part alone and at the bottom
of an A4 page; the group of formats only for a Swiss QR bill, its choices of one height; and
"Open in another editor", the last format, opening the SVG of the code in the SVG Editor.
With SHOTS=<folder> it writes pictures of the PDF pages and the SVG there."""
import base64
import os
import re
import sys

from playwright.sync_api import sync_playwright

from bill_tools import (TOLERANCE, find_labels, get_blob, get_corner_boxes, get_label_width, get_layout, is_inside_page, is_near,
                        read_pdf_fonts, read_pdf_words, render_pdf, set_bill, set_choices)

URL = os.environ.get('EDITOR_URL', 'http://127.0.0.1:8107/')
SHOTS = os.environ.get('SHOTS', '')
MM_PER_POINT = 25.4 / 72
FIRST = 9 * MM_PER_POINT                 # the baseline of a section's first line below its top
PDF_TOLERANCE = 0.6                      # points, for positions read back from the PDF
RECEIPT_LEFT, RECEIPT_RIGHT = 5, 57      # mm: the text of the receipt
PAYMENT_LEFT, INFO_LEFT = 67, 118        # mm: the left column and the information of the payment part
CODE_TOP, CODE_SIZE = 17, 46             # mm: the code of the payment part
failures = []

CREDITOR = {'iban': 'CH4431999123000889012', 'name': 'John Doe', 'street': 'Main Street', 'house': '1', 'zip': '8000', 'city': 'Springfield', 'country': 'CH'}
DEBTOR = {'dname': 'Jane Doe', 'dstreet': 'Main Street', 'dhouse': '2', 'dzip': '8000', 'dcity': 'Springfield', 'dcountry': 'CH'}
FULL_BILL = {**CREDITOR, **DEBTOR, 'amount': '1949.75', 'currency': 'CHF', 'reftype': 'QRR', 'reference': '210000000003139471430009017',
             'message': 'Order 1234', 'billing': '//S1/10/10201409/20/14000000/30/106017086',
             'procedure1': 'eBill/B/john.doe@example.com', 'procedure2': 'Pay/1234567890'}
EMPTY_BILL = {**CREDITOR, 'iban': 'CH5604835012345678009', 'amount': '', 'currency': 'CHF', 'reftype': 'NON', 'reference': ''}


def check_that(condition, what):
    """Print one result line and note a failure.

    Args:
        condition (bool): whether the check holds.
        what (str): what is checked, as printed.

    Returns:
        None: the result is printed and a failure is added to failures.
    """
    print(('ok    ' if condition else 'FAIL  ') + what)
    if not condition:
        failures.append(what)


def check_full_layout(page):
    """Check the payment part of a bill with every field against the measures, alone and in English.

    Args:
        page (Page): the editor page.

    Returns:
        None: the results are printed.
    """
    set_bill(page, FULL_BILL)
    set_choices(page)
    layout = get_layout(page)
    check_that(layout['w'] == 210 and layout['h'] == 105 and layout['top'] == 0, 'alone: 210 x 105 mm')
    receipt, payment = find_labels(layout, 'Receipt'), find_labels(layout, 'Payment part')
    check_that(len(receipt) == 1 and is_near(receipt[0]['x'], RECEIPT_LEFT) and is_near(receipt[0]['y'], 5 + FIRST) and is_near(receipt[0]['size'], 11 * MM_PER_POINT) and receipt[0]['weight'] == 700,
               'title "Receipt": 11 pt bold in the title section at 5 / 5 mm')
    check_that(len(payment) == 1 and is_near(payment[0]['x'], PAYMENT_LEFT) and is_near(payment[0]['y'], 5 + FIRST) and payment[0]['weight'] == 700, 'title "Payment part": 11 pt bold at 67 / 5 mm')
    accounts = find_labels(layout, 'Account / Payable to')
    check_that(len(accounts) == 2 and is_near(accounts[0]['x'], RECEIPT_LEFT) and is_near(accounts[0]['y'], 12 + FIRST) and is_near(accounts[0]['size'], 6 * MM_PER_POINT)
               and is_near(accounts[1]['x'], INFO_LEFT) and is_near(accounts[1]['y'], 5 + FIRST) and is_near(accounts[1]['size'], 8 * MM_PER_POINT),
               'information: receipt at 5 / 12 mm (6 pt), payment part at 118 / 5 mm (8 pt)')
    check_code(layout, 0)
    ibans = find_labels(layout, 'CH44 3199 9123 0008 8901 2')
    check_that(len(ibans) == 2 and is_near(ibans[0]['y'] - accounts[0]['y'], 9 * MM_PER_POINT) and is_near(ibans[1]['y'] - accounts[1]['y'], 11 * MM_PER_POINT),
               'IBAN in groups of four, 9 pt (receipt) and 11 pt (payment part) below its heading')
    check_that(len(find_labels(layout, '21 00000 00003 13947 14300 09017')) == 2, 'QR reference: two digits, then groups of five')
    amounts = find_labels(layout, '1 949.75')
    check_that(len(amounts) == 2 and is_near(amounts[0]['x'], 27) and is_near(amounts[1]['x'], 89) and is_near(amounts[0]['y'], 68 + FIRST + 11 * MM_PER_POINT)
               and is_near(amounts[1]['y'], 68 + FIRST + 13 * MM_PER_POINT), 'amount "1 949.75" at 27 mm (receipt) and 89 mm (payment part), 11 and 13 pt below its heading')
    currencies = find_labels(layout, 'CHF')
    check_that(len(currencies) == 2 and is_near(currencies[0]['x'], RECEIPT_LEFT) and is_near(currencies[1]['x'], PAYMENT_LEFT), 'currency at the left of the amount sections')
    acceptance = find_labels(layout, 'Acceptance point')
    check_that(len(acceptance) == 1 and acceptance[0]['align'] == 'end' and is_near(acceptance[0]['x'], RECEIPT_RIGHT) and is_near(acceptance[0]['y'], 82 + FIRST) and acceptance[0]['weight'] == 700,
               '"Acceptance point": 6 pt bold, right-aligned at 57 mm, in its section at 82 mm')
    additional = find_labels(layout, 'Additional information')
    check_that(len(additional) == 1 and is_near(additional[0]['x'], INFO_LEFT), '"Additional information" only on the payment part')
    check_that(len(find_labels(layout, 'Order 1234')) == 1 and len(find_labels(layout, '//S1/10/10201409/20/14000000/30/106017086')) == 1,
               'the message and the billing information on a line of its own')
    headings = [find_labels(layout, text) for text in ('Account / Payable to', 'Reference', 'Additional information', 'Payable by')]
    order = [group[-1]['y'] for group in headings if group]
    check_that(len(order) == 4 and order == sorted(order), 'payment part: account, reference, additional information, payable by, in this order')
    check_sections(page, layout)
    name = find_labels(layout, 'eBill')
    rest = find_labels(layout, '/B/john.doe@example.com')
    check_that(len(name) == 1 and name[0]['weight'] == 700 and is_near(name[0]['x'], PAYMENT_LEFT) and is_near(name[0]['y'], 90 + FIRST) and len(rest) == 1 and rest[0]['weight'] == 400
               and rest[0]['x'] > 67 and is_near(rest[0]['y'], name[0]['y']), 'further information: the procedure\'s name bold at 67 / 90 mm, the rest regular after it')
    second = find_labels(layout, 'Pay')
    check_that(len(second) == 1 and is_near(second[0]['y'] - name[0]['y'], 8 * MM_PER_POINT), 'the second procedure 8 pt below')
    cuts = [item for item in layout['items'] if item['t'] == 'stroke' and item['box'][3] - item['box'][1] > 50]
    check_that(len(cuts) == 1 and is_near(cuts[0]['box'][0], 62) and is_near(cuts[0]['box'][1], 0) and is_near(cuts[0]['box'][3], 105) and is_near(cuts[0]['width'], 0.75 * MM_PER_POINT),
               'alone: one cut line between receipt and payment part, 0.75 pt')
    check_that(any(60 < item['box'][0] < 64 and item['box'][3] < 15 for item in find_scissors(layout)), 'the scissors on it near the top')
    check_that(not [item for item in layout['items'] if item['t'] == 'stroke' and item.get('cap') == 'butt' and item['box'][3] - item['box'][1] <= 3.01 and item['box'][2] - item['box'][0] <= 3.01],
               'no blank fields when payer and amount are in the code')


def check_code(layout, top):
    """Check the code of the payment part: 46 x 46 mm at 67 / 17 mm, the Swiss cross 7 x 7 mm in its middle.

    Args:
        layout (dict): the layout from get_layout.
        top (float): the top of the part on the page in mm.

    Returns:
        None: the results are printed.
    """
    modules = [item for item in layout['items'] if item['t'] == 'path' and item.get('fill') == '#000000' and 66.9 < item['box'][0] < 114 and top + 16.9 < item['box'][1] < top + 64]
    x0, y0 = min(m['box'][0] for m in modules), min(m['box'][1] for m in modules)
    x1, y1 = max(m['box'][2] for m in modules), max(m['box'][3] for m in modules)
    check_that(is_near(x0, PAYMENT_LEFT) and is_near(y0, top + 17) and is_near(x1, 113) and is_near(y1, top + 63), f'the code 46 x 46 mm at 67 / {17 + top:g} mm without quiet zone ({x0:.2f}, {y0:.2f}, {x1:.2f}, {y1:.2f})')
    white = [item for item in layout['items'] if item['t'] == 'path' and item.get('fill') == '#ffffff' and is_near(item['box'][2] - item['box'][0], 7) and is_near(item['box'][3] - item['box'][1], 7)]
    black = [item for item in layout['items'] if item['t'] == 'path' and item.get('fill') == '#000000' and is_near(item['box'][2] - item['box'][0], 6) and is_near(item['box'][3] - item['box'][1], 6)]
    check_that(len(white) == 1 and len(black) == 1 and is_near((white[0]['box'][0] + white[0]['box'][2]) / 2, 90) and is_near((white[0]['box'][1] + white[0]['box'][3]) / 2, top + 40),
               'the Swiss cross: 7 x 7 mm with its white border, black 6 mm, in the middle of the code')


def check_sections(page, layout):
    """Check that every line of the information sections stays inside its section.

    Args:
        page (Page): the editor page.
        layout (dict): the layout from get_layout.

    Returns:
        None: the results are printed.
    """
    top = layout['top']
    labels = [item for item in layout['items'] if item['t'] == 'label']
    receipt = [item for item in labels if is_near(item['x'], RECEIPT_LEFT) and top + 12 < item['y'] < top + 68]
    payment = [item for item in labels if is_near(item['x'], INFO_LEFT)]
    check_that(receipt and all(get_label_width(page, item) <= 52 + TOLERANCE for item in receipt), f'receipt: {len(receipt)} lines, none wider than 52 mm')
    check_that(payment and all(get_label_width(page, item) <= 87 + TOLERANCE and top + 5 < item['y'] < top + 90 for item in payment), f'payment part: {len(payment)} lines inside 87 x 85 mm')


def check_blank_fields(page):
    """Check a bill without payer, amount and reference: the blank fields and their headings.

    Args:
        page (Page): the editor page.

    Returns:
        None: the results are printed.
    """
    set_bill(page, EMPTY_BILL)
    set_choices(page)
    layout = get_layout(page)
    boxes = get_corner_boxes(layout)
    expected = {(27, 69.5, 30, 10), (78, 72.5, 40, 15)}
    check_that(expected <= set(boxes), f'blank amount fields 30 x 10 mm at 27 / 69.5 and 40 x 15 mm at 78 / 72.5 ({boxes})')
    blank_heads = find_labels(layout, 'Payable by (name/address)')
    debtor_boxes = [box for box in boxes if (box[2], box[3]) in ((52, 20), (65, 25))]
    check_that(len(blank_heads) == 2 and len(debtor_boxes) == 2 and is_near(debtor_boxes[0][0], RECEIPT_LEFT) and is_near(debtor_boxes[1][0], INFO_LEFT)
               and is_near(debtor_boxes[0][1], blank_heads[0]['y'] + 1, 0.011) and is_near(debtor_boxes[1][1], blank_heads[1]['y'] + 1, 0.011),
               'no payer: "Payable by (name/address)" with a blank field of 52 x 20 mm (receipt) and 65 x 25 mm (payment part) below it')
    check_that(debtor_boxes and debtor_boxes[0][1] + 20 <= 68 and debtor_boxes[1][1] + 25 <= 90, 'the blank fields stay inside their sections')
    marks = [item for item in layout['items'] if item['t'] == 'stroke' and item.get('cap') == 'butt' and item['box'][3] - item['box'][1] <= 3.01]
    check_that(len(marks) == 16 and all(is_near(item['width'], 0.75 * MM_PER_POINT) and is_near(max(item['box'][2] - item['box'][0], item['box'][3] - item['box'][1]), 3) for item in marks),
               'corner marks: 3 mm, 0.75 pt, four per field')
    check_that(not find_labels(layout, 'Reference') and not find_labels(layout, 'Additional information'), 'without reference (NON) and message: no heading for them')
    amount_heads = find_labels(layout, 'Amount')
    check_that(len(amount_heads) == 2 and is_near(amount_heads[0]['x'], 18) and is_near(amount_heads[1]['x'], 89), '"Amount" beside the receipt\'s field, above the payment part\'s field')


def check_languages(page):
    """Check the headings in the four languages of the bill, whatever the interface language.

    Args:
        page (Page): the editor page (English interface).

    Returns:
        None: the results are printed.
    """
    set_bill(page, FULL_BILL)
    wanted = {
        'de': ['Empfangsschein', 'Zahlteil', 'Konto / Zahlbar an', 'Referenz', 'Zusätzliche Informationen', 'Zahlbar durch', 'Währung', 'Betrag', 'Annahmestelle'],
        'fr': ['Récépissé', 'Section paiement', 'Compte / Payable à', 'Référence', 'Informations supplémentaires', 'Payable par', 'Monnaie', 'Montant', 'Point de dépôt'],
        'it': ['Ricevuta', 'Sezione pagamento', 'Conto / Pagabile a', 'Riferimento', 'Informazioni supplementari', 'Pagabile da', 'Valuta', 'Importo', 'Punto di accettazione'],
        'en': ['Receipt', 'Payment part', 'Account / Payable to', 'Reference', 'Additional information', 'Payable by', 'Currency', 'Amount', 'Acceptance point'],
    }
    for language, headings in wanted.items():
        set_choices(page, language=language)
        layout = get_layout(page)
        missing = [text for text in headings if not find_labels(layout, text)]
        check_that(not missing, f'{language}: the headings of the bill in its language on the English interface {missing}')
    set_bill(page, EMPTY_BILL)
    for language, heading in (('de', 'Zahlbar durch (Name/Adresse)'), ('fr', 'Payable par (nom/adresse)'), ('it', 'Pagabile da (nome/indirizzo)')):
        set_choices(page, language=language)
        check_that(len(find_labels(get_layout(page), heading)) == 2, f'{language}: "{heading}" above the blank fields')


def check_page_and_lines(page):
    """Check the part at the bottom of an A4 page and the three kinds of cut lines.

    Args:
        page (Page): the editor page.

    Returns:
        None: the results are printed.
    """
    set_bill(page, FULL_BILL)
    set_choices(page, bill_page='a4')
    layout = get_layout(page)
    check_that(layout['w'] == 210 and layout['h'] == 297 and layout['top'] == 192, 'A4: 210 x 297 mm, the part from 192 mm')
    check_that(is_near(find_labels(layout, 'Receipt')[0]['y'], 192 + 5 + FIRST), 'A4: the title 5 mm below the top of the part')
    check_code(layout, 192)
    lines = [item for item in layout['items'] if item['t'] == 'stroke' and max(item['box'][2] - item['box'][0], item['box'][3] - item['box'][1]) > 50]
    across = [item for item in lines if is_near(item['box'][1], 192) and is_near(item['box'][3], 192)]
    check_that(len(lines) == 2 and across and is_near(across[0]['box'][0], 0) and is_near(across[0]['box'][2], 210), 'A4: a cut line across the page at 192 mm and one between receipt and payment part')
    check_that(len(find_scissors(layout)) == 2, 'A4: the scissors on both lines')
    check_that(all(is_inside_page(item, layout) for item in layout['items'] if item.get('box')), 'A4: every shape inside the page')
    set_choices(page, bill_page='a4', lines='note')
    layout = get_layout(page)
    note = find_labels(layout, 'Separate before paying in')
    check_that(len(note) == 1 and note[0]['align'] == 'middle' and is_near(note[0]['x'], 105) and 186 < note[0]['y'] < 192, 'note: "Separate before paying in" centered above the line')
    check_that(not find_scissors(layout), 'note: no scissors')
    set_choices(page, bill_page='alone', lines='note')
    check_that(not find_labels(get_layout(page), 'Separate before paying in'), 'note: the part alone has no room above it, the note is left out')
    set_choices(page, bill_page='a4', lines='none')
    layout = get_layout(page)
    check_that(not [item for item in layout['items'] if item['t'] == 'stroke'], 'no lines: neither cut lines nor scissors (perforated paper)')
    set_choices(page)


def check_long_values(page):
    """Check long names, addresses and messages: wrapped, shortened and smaller, always inside their sections.

    Args:
        page (Page): the editor page.

    Returns:
        None: the results are printed.
    """
    long_name = 'John Doe Workshop for Precision Mechanics and Fine Instruments Lim'
    wide_reference = page.evaluate("async () => (await import('/js/payload-bank.js?v=2')).buildCreditorReference('W'.repeat(21))")
    fields = {**FULL_BILL, 'name': long_name, 'street': 'Long Avenue of the Old Town by the River Side', 'dname': long_name, 'reftype': 'SCOR', 'reference': wide_reference,
              'message': 'Payment of the order 1234 with the delivery of the parts in three boxes, please keep the reference', 'billing': '//S1/10/10201409/20/14000000/30/106017086/31/180508'}
    set_bill(page, fields)
    set_choices(page)
    layout = get_layout(page)
    starts = [item for item in layout['items'] if item['t'] == 'label' and item['text'].startswith('John Doe Workshop')]
    check_that(len(starts) == 4, 'a name of 66 characters is wrapped in both parts (receipt and payment part, creditor and payer)')
    reference_lines = [item for item in layout['items'] if item['t'] == 'label' and item['text'].startswith('WWWW')]
    check_that(reference_lines, 'a creditor reference of wide letters wraps between its groups')
    check_sections(page, layout)
    payment = [item for item in layout['items'] if item['t'] == 'label' and is_near(item['x'], INFO_LEFT)]
    bottom = max(item['y'] for item in payment)
    check_that(bottom <= 90, f'payment part: the last line ({bottom:.1f} mm) above the further information at 90 mm')


def check_pdf_and_svg(page):
    """Check the PDF and the SVG: page size, text positions read back from the PDF, fonts, the code read back.

    Args:
        page (Page): the editor page.

    Returns:
        None: the results are printed.
    """
    set_bill(page, FULL_BILL)
    for bill_page, top, height in (('alone', 0, 105), ('a4', 192, 297)):
        set_choices(page, bill_page=bill_page)
        pdf = get_blob(page, 'bill-pdf')
        width_pt, height_pt, words = read_pdf_words(pdf)
        check_that(is_near(width_pt, 210 / MM_PER_POINT, 0.05) and is_near(height_pt, height / MM_PER_POINT, 0.05), f'PDF {bill_page}: one page 210 x {height} mm')
        check_pdf_words(words, top, bill_page)
        fonts = read_pdf_fonts(pdf)
        check_that('Helvetica-Bold' in fonts and re.search(r'\bHelvetica\s', fonts), f'PDF {bill_page}: Helvetica and Helvetica Bold')
        png = render_pdf(pdf, 300, f'bill-{bill_page}.png')
        found = page.evaluate("""async png => { const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
            const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0);
            const r = jsQR(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height); return r ? r.data : null; }""", base64.b64encode(png).decode())
        check_that(found == page.evaluate('qrEditor.state.content'), f'PDF {bill_page}: the code on the page reads back the bill exactly')
        svg = get_blob(page, 'bill-svg').decode()
        check_that(f'width="210mm" height="{height}mm"' in svg and f'viewBox="0 0 210 {height}"' in svg, f'SVG {bill_page}: 210 x {height} mm, in mm')
        receipt = re.search(r'<text x="([\d.]+)" y="([\d.]+)"[^>]*font-weight="700"[^>]*>Receipt</text>', svg)
        check_that(receipt and is_near(float(receipt.group(1)), 5, 0.001) and is_near(float(receipt.group(2)), top + 5 + FIRST, 0.001), f'SVG {bill_page}: "Receipt" at its place')
        check_that('text-anchor="end"' in svg and "font-family='Helvetica, Arial, \"Liberation Sans\", sans-serif'" in svg, f'SVG {bill_page}: right-aligned acceptance point, the fonts of the guidelines')
        if SHOTS:
            shot = page.context.new_page()
            shot.set_viewport_size({'width': 1240, 'height': 620 if height == 105 else 1754})
            picture = svg.replace('width="210mm"', 'width="1240"').replace(f'height="{height}mm"', '')
            shot.set_content(f'<body style="margin:0;background:#fff">{picture}</body>')
            shot.screenshot(path=os.path.join(SHOTS, f'bill-{bill_page}-svg.png'), full_page=True)
            shot.close()
    set_choices(page)


def check_pdf_words(words, top, bill_page):
    """Check the places of words of the PDF against the layout's measures.

    Args:
        words (list): (word, xMin, yMin, xMax, yMax) in points.
        top (float): the top of the part on the page in mm.
        bill_page (str): "alone" or "a4", for the printed names.

    Returns:
        None: the results are printed.
    """
    point = 1 / MM_PER_POINT
    receipt, payment, accounts, points = ([w for w in words if w[0] == text] for text in ('Receipt', 'Payment', 'Account', 'point'))
    baseline = (top + 5 + FIRST) * point
    check_that(receipt and is_near(receipt[0][1], RECEIPT_LEFT * point, PDF_TOLERANCE) and receipt[0][2] < baseline < receipt[0][4], f'PDF {bill_page}: "Receipt" at 5 mm, its baseline at {top + 5 + FIRST:.2f} mm')
    check_that(payment and is_near(payment[0][1], PAYMENT_LEFT * point, PDF_TOLERANCE) and payment[0][2] < baseline < payment[0][4], f'PDF {bill_page}: "Payment part" at 67 mm')
    lefts = sorted(word[1] for word in accounts)
    check_that(len(lefts) == 2 and is_near(lefts[0], RECEIPT_LEFT * point, PDF_TOLERANCE) and is_near(lefts[1], INFO_LEFT * point, PDF_TOLERANCE), f'PDF {bill_page}: the information at 5 mm and 118 mm {lefts}')
    check_that(points and is_near(points[0][3], RECEIPT_RIGHT * point, PDF_TOLERANCE), f'PDF {bill_page}: "Acceptance point" ends at 57 mm')
    amounts = sorted(w[1] for w in words if w[0] == '949.75')
    check_that(len(amounts) == 2 and amounts[0] > 27 * point and amounts[1] > 89 * point, f'PDF {bill_page}: the amount in both parts')


def find_scissors(layout):
    """Return the rings of the scissors: the paths with holes outside the code.

    Args:
        layout (dict): the layout from get_layout.

    Returns:
        list[dict]: one path per pair of scissors.
    """
    top = layout['top']
    return [item for item in layout['items'] if item['t'] == 'path' and item.get('rule') == 'evenodd'
            and not (PAYMENT_LEFT - TOLERANCE <= item['box'][0] and item['box'][2] <= PAYMENT_LEFT + CODE_SIZE + TOLERANCE
                     and top + CODE_TOP - TOLERANCE <= item['box'][1] and item['box'][3] <= top + CODE_TOP + CODE_SIZE + TOLERANCE)]


def check_dialog(page):
    """Check the Export dialog: the group only for a Swiss QR bill, its choices of one height, the size shown.

    Args:
        page (Page): the editor page.

    Returns:
        None: the results are printed.
    """
    page.evaluate("t => qrEditor.change(t)", 'WIFI:T:WPA;S:Guest;P:sunny-day-42;;')
    page.wait_for_timeout(400)
    page.evaluate("document.getElementById('btn-export').click()")
    page.wait_for_selector('#export[open]')
    check_that(not page.locator('#ex-format option[value=bill-pdf]').count() and not page.locator('.ex-format input[value=bill-pdf]').count(), 'WiFi: no payment part in the format list')
    page.keyboard.press('Escape')
    set_bill(page, FULL_BILL)
    page.evaluate("document.getElementById('btn-export').click()")
    page.wait_for_selector('#export[open]')
    check_that(page.locator('.ex-format input[value=bill-pdf]').count() == 1 and page.locator('.ex-format input[value=bill-svg]').count() == 1, 'Swiss QR bill: PDF and SVG of the payment part in the list')
    page.click('.ex-format:has(input[value=bill-pdf])')
    check_that(page.locator('.ex-bill').is_visible() and not page.locator('#ex-mm').is_visible() and not page.locator('#ex-text').is_visible(), 'PDF of the part: its choices shown, width and text field hidden')
    check_that(page.text_content('#ex-info') == '210 × 105 mm', 'the size of the part shown')
    page.select_option('#ex-bill-page', 'a4')
    check_that(page.text_content('#ex-info') == '210 × 297 mm', 'A4: the size of the page shown')
    page.select_option('#ex-bill-page', 'alone')
    page.click('.ex-format:has(input[value=bill-svg])')
    check_that(page.locator('#ex-text').is_visible() and page.input_value('#ex-text').startswith('<svg'), 'SVG of the part: shown in the field')
    for width in (1440, 390, 320):
        page.set_viewport_size({'width': width, 'height': 900})
        page.wait_for_timeout(150)
        sizes = page.evaluate("[...document.querySelectorAll('.ex-bill select')].map(s => { const r = s.getBoundingClientRect(); return [Math.round(r.height), s.scrollWidth <= s.clientWidth + 1]; })")
        wide = page.evaluate("(() => { const c = document.querySelector('#export .dialog-content'); return c.scrollWidth <= c.clientWidth + 1; })()")
        check_that(len({s[0] for s in sizes}) == 1 and wide, f'{width} px: the three choices of one height, the dialog without sideways scrolling {sizes}')
        if SHOTS:
            page.screenshot(path=os.path.join(SHOTS, f'dialog-{width}.png'))
    page.set_viewport_size({'width': 1440, 'height': 900})
    page.keyboard.press('Escape')
    page.evaluate("t => qrEditor.change(t)", 'https://example.com/')
    page.wait_for_timeout(400)
    page.evaluate("document.getElementById('btn-export').click()")
    page.wait_for_selector('#export[open]')
    check_that(page.input_value('#ex-format') == 'svg' and not page.locator('.ex-format input[value=bill-svg]').count(), 'a link: the group leaves the list, the chosen format falls back to SVG')
    page.keyboard.press('Escape')


def check_open_in_svg_editor(context, page):
    """Check "Open in another editor": the last format, not chosen at first, opening the SVG of the code in the SVG Editor.

    Args:
        context (BrowserContext): the browser context, for the new tab.
        page (Page): the editor page.

    Returns:
        None: the results are printed.
    """
    page.evaluate("t => qrEditor.change(t)", 'https://example.com/')
    page.wait_for_timeout(400)
    page.evaluate("document.getElementById('btn-export').click()")
    page.wait_for_selector('#export[open]')
    values = page.evaluate("[...document.querySelectorAll('#ex-format option')].map(o => o.value)")
    check_that(values[-1] == 'convert' and page.input_value('#ex-format') != 'convert', f'"Open in another editor" is the last format and not chosen at first ({page.input_value("#ex-format")})')
    page.click('.ex-format:has(input[value=convert])')
    buttons = page.evaluate("[...document.querySelectorAll('.ex-convert button')].filter(b => b.offsetParent).map(b => b.dataset.to)")
    check_that(buttons == ['svg'], f'one button: the SVG Editor ({buttons})')
    expected = page.evaluate("async () => { const D = await import('/js/draw.js?v=4'); const S = await import('/js/export-settings.js?v=3'); const L = qrEditor.state.layout; return D.renderSvg(L, { ...S.getSvgSize(L), title: qrEditor.state.name }); }")
    with context.expect_page(timeout=15000) as new:
        page.click('.ex-convert [data-to="svg"]')
    tab = new.value
    tab.wait_for_selector('#code', state='attached')
    first_path = re.search(r'<path d="[^"]*"', expected).group(0)
    try:
        tab.wait_for_function("p => document.getElementById('code').value.includes(p)", arg=first_path, timeout=15000)
    except Exception as error:  # the check below reports what arrived
        print(f'      the drawing did not arrive in time: {str(error)[:80]}')
    code = tab.evaluate("document.getElementById('code').value")
    same = [re.search(pattern, code) and re.search(pattern, expected) and re.search(pattern, code).group(0) == re.search(pattern, expected).group(0)
            for pattern in (r'viewBox="[^"]*"', r'<title>[^<]*</title>', r'<path d="[^"]*"')]
    check_that(all(same) and code.count('<path') == expected.count('<path'), f'the SVG Editor opens the SVG of the code as Download gives it {same} {len(code)} {len(expected)}')
    check_that(tab.url.startswith('http://127.0.0.1:8093/') and tab.evaluate('window.opener === null'), 'in the SVG Editor, a new tab without opener')
    tab.close()
    page.keyboard.press('Escape')


def check_default_language(browser):
    """Check the first language of the bill: the page's language when the bill has it, else German.

    Args:
        browser (Browser): the browser.

    Returns:
        None: the results are printed.
    """
    for path, wanted in (('fr/', 'fr'), ('it/', 'it'), ('es/', 'de'), ('', 'en')):
        context = browser.new_context()
        tab = context.new_page()
        tab.goto(URL + path)
        tab.wait_for_function('() => !!window.qrEditor')
        check_that(tab.input_value('#ex-bill-language') == wanted, f'/{path}: the bill\'s language starts as {wanted}')
        context.close()


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 900})
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(URL)
    page.wait_for_function('() => !!window.qrEditor')
    check_full_layout(page)
    check_blank_fields(page)
    check_languages(page)
    check_page_and_lines(page)
    check_long_values(page)
    check_pdf_and_svg(page)
    check_dialog(page)
    check_open_in_svg_editor(context, page)
    check_default_language(browser)
    check_that(not errors, f'no script errors {errors[:3]}')
    browser.close()

print(f'\n{len(failures)} failed' if failures else '\nall passed')
sys.exit(1 if failures else 0)
