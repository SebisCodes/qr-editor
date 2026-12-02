"""Helpers of bill_test.py: the layout of the payment part as the editor makes it, its labels and
blank fields, the files of the Export dialog, and the words and pictures of a PDF (Poppler)."""
import base64
import os
import re
import subprocess
import tempfile

SHOTS = os.environ.get('SHOTS', '')
TOLERANCE = 0.01                         # mm, for positions of the layout


def is_near(value, expected, tolerance=TOLERANCE):
    """Tell whether a number is within a tolerance of another.

    Args:
        value (float): the number found.
        expected (float): the number wanted.
        tolerance (float): the largest difference allowed.

    Returns:
        bool: True when they are that close.
    """
    return value is not None and abs(value - expected) <= tolerance


def set_bill(page, fields):
    """Make the open document a Swiss QR bill of these fields and wait until it is drawn.

    Args:
        page (Page): the editor page.
        fields (dict): the fields of the bill as the content form has them.

    Returns:
        None: the editor shows the bill.
    """
    content = page.evaluate("async f => { const P = await import('/js/payload.js?v=7'); return P.buildContent('swiss', f); }", fields)
    page.evaluate('t => qrEditor.change(t)', content)
    page.wait_for_function("() => qrEditor.state.type === 'swiss' && !!qrEditor.state.layout")


def set_choices(page, bill_page='alone', language='en', lines='scissors'):
    """Set the choices of the payment part in the Export dialog.

    Args:
        page (Page): the editor page.
        bill_page (str): "alone" or "a4".
        language (str): de, fr, it or en.
        lines (str): "scissors", "note" or "none".

    Returns:
        None: the selects hold the choices.
    """
    page.evaluate("""([p, l, c]) => { for (const [id, v] of [['ex-bill-page', p], ['ex-bill-language', l], ['ex-bill-lines', c]]) {
        const s = document.getElementById(id); s.value = v; s.dispatchEvent(new Event('change')); } }""", [bill_page, language, lines])


def get_layout(page):
    """Return the payment part of the open document as the Export dialog lays it out.

    Args:
        page (Page): the editor page.

    Returns:
        dict: w, h, top and the items, each path with its bounding box (box: x0, y0, x1, y1).
    """
    return page.evaluate("""async () => {
        const E = await import('/js/export-bill.js?v=1'); const D = await import('/js/drawing.js?v=5');
        const L = E.createDocumentBillLayout(qrEditor.state, D.getCaptionWidth);
        /**
         * Returns the box around a path.
         * @param {Array<Array<(string|number)>>} path - the path of M / L / C / Z commands.
         * @returns {Array<number>} the smallest x and y, then the largest x and y.
         */
        function getPathBox(path) {
            const xs = [], ys = [];
            for (const command of path) for (let i = 1; i < command.length; i += 2) { xs.push(command[i]); ys.push(command[i + 1]); }
            return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        }
        return { w: L.w, h: L.h, top: L.top, items: L.items.map(i => i.d ? { ...i, d: undefined, box: getPathBox(i.d) } : i) };
    }""")


def find_labels(layout, text):
    """Return the labels of a layout with a text.

    Args:
        layout (dict): the layout from get_layout.
        text (str): the text.

    Returns:
        list[dict]: the label items, in layout order.
    """
    return [item for item in layout['items'] if item['t'] == 'label' and item['text'] == text]


def get_label_width(page, label):
    """Return the width of a label in mm, measured as the layout measures it.

    Args:
        page (Page): the editor page.
        label (dict): the label item.

    Returns:
        float: the width in mm.
    """
    return page.evaluate("async l => { const D = await import('/js/drawing.js?v=5'); return D.getCaptionWidth(l.text, l.size, l.font, l.weight); }", label)


def get_blob(page, fmt):
    """Return the file the Export dialog makes for a format.

    Args:
        page (Page): the editor page.
        fmt (str): the format (bill-pdf, bill-svg, svg ...).

    Returns:
        bytes: the file.
    """
    data = page.evaluate("""async f => { const b = await qrEditor.exp.createBlob(f); const u = new Uint8Array(await b.arrayBuffer());
        let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); }""", fmt)
    return base64.b64decode(data)


def get_corner_boxes(layout):
    """Return the blank fields of a layout: the box around each group of four corner marks.

    Args:
        layout (dict): the layout from get_layout.

    Returns:
        list[tuple]: x, y, width, height of each field in mm, rounded to 0.01.
    """
    marks = [item for item in layout['items'] if item['t'] == 'stroke' and item.get('cap') == 'butt' and item['box'][2] - item['box'][0] < 3.01 and item['box'][3] - item['box'][1] < 3.01]
    boxes = []
    for start in range(0, len(marks), 4):
        group = marks[start:start + 4]
        x0, y0 = min(m['box'][0] for m in group), min(m['box'][1] for m in group)
        x1, y1 = max(m['box'][2] for m in group), max(m['box'][3] for m in group)
        boxes.append((round(x0, 2), round(y0, 2), round(x1 - x0, 2), round(y1 - y0, 2)))
    return boxes


def read_pdf_words(pdf):
    """Return the words of the first page of a PDF with their boxes in points (pdftotext -bbox).

    Args:
        pdf (bytes): the PDF file.

    Returns:
        tuple: the page width and height in points, and a list of (word, xMin, yMin, xMax, yMax).
    """
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, 'bill.pdf')
        with open(path, 'wb') as file:
            file.write(pdf)
        html = subprocess.run(['pdftotext', '-bbox', path, '-'], capture_output=True, text=True, check=True).stdout
    size = re.search(r'<page width="([\d.]+)" height="([\d.]+)"', html)
    words = [(m.group(5), float(m.group(1)), float(m.group(2)), float(m.group(3)), float(m.group(4)))
             for m in re.finditer(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>', html)]
    return float(size.group(1)), float(size.group(2)), words


def render_pdf(pdf, dpi, name=''):
    """Render the first page of a PDF as PNG, kept in SHOTS when a name is given.

    Args:
        pdf (bytes): the PDF file.
        dpi (int): the resolution.
        name (str): the file name in SHOTS, '' for none.

    Returns:
        bytes: the PNG.
    """
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, 'bill.pdf')
        with open(path, 'wb') as file:
            file.write(pdf)
        subprocess.run(['pdftoppm', '-r', str(dpi), '-png', '-singlefile', path, os.path.join(folder, 'page')], check=True)
        with open(os.path.join(folder, 'page.png'), 'rb') as file:
            png = file.read()
    if SHOTS and name:
        with open(os.path.join(SHOTS, name), 'wb') as file:
            file.write(png)
    return png


def is_inside_page(item, layout):
    """Tell whether a shape lies on the page.

    Args:
        item (dict): a path or line with its box.
        layout (dict): the layout.

    Returns:
        bool: True when its box is inside the page.
    """
    x0, y0, x1, y1 = item['box']
    return x0 >= -TOLERANCE and y0 >= -TOLERANCE and x1 <= layout['w'] + TOLERANCE and y1 <= layout['h'] + TOLERANCE


def read_pdf_fonts(pdf):
    """Return the font list of a PDF as pdffonts prints it.

    Args:
        pdf (bytes): the PDF file.

    Returns:
        str: the table of fonts.
    """
    with tempfile.TemporaryDirectory() as folder:
        path = os.path.join(folder, 'bill.pdf')
        with open(path, 'wb') as file:
            file.write(pdf)
        return subprocess.run(['pdffonts', path], capture_output=True, text=True, check=True).stdout
