"""The problems of a QR document with their exact place: line, column and the text of the range.

    python3 tests/problems_test.py

Each case is a QR document with a broken design line, header or content and the problems the
editor lists for it: the line and column (1-based) where the range starts, the kind, the start of
the message and the text the code view underlines. Runs in Node (tests/problems/report.mjs) on the
modules in src/js; the design problems of the drawn code (contrast, quiet zone, logo) and the scan
check are tested in gui_test.py."""
import json
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
SCRIPTS = os.path.join(os.path.dirname(HERE), 'src', 'js')
failed = []

# (name, document, [(line, column, kind, start of the message, underlined text)])
CASES = [
    ('an unknown key near a design key', 'colour: #ff0000\n---\nhttps://example.com', [(1, 1, 'warn', 'Unknown key "colour" - it has no effect; did you mean "color"?', 'colour')]),
    ('an unknown key', 'shadow: yes\n---\nhttps://example.com', [(1, 1, 'warn', 'Unknown key "shadow" - it is kept, but has no effect', 'shadow')]),
    ('a bad color', 'color: #ff00\n---\nhttps://example.com', [(1, 8, 'warn', '"color: #ff00" is not valid (a color like #1d2b53)', '#ff00')]),
    ('a word for a number', 'margin:   four\n---\nhttps://example.com', [(1, 11, 'warn', '"margin: four" is not valid (0 to 20 modules)', 'four')]),
    ('a number out of range', 'logo-size: 50\n---\nhttps://example.com', [(1, 12, 'warn', '"logo-size: 50" is not valid (5 to 30 percent)', '50')]),
    ('a value outside the list', 'ecc: X\n---\nhttps://example.com', [(1, 6, 'warn', '"ecc: X" is not valid (L, M, Q, H)', 'X')]),
    ('a key twice', 'ecc: H\necc: Q\n---\nhttps://example.com', [(2, 1, 'warn', '"ecc" is set twice', 'ecc')]),
    ('a design line without its colon', 'ecc H\n---\nhttps://example.com', [(1, 1, 'warn', 'This line is not "key: value"', 'ecc H')]),
    ('design lines without ---', 'ecc: H\nhttps://example.com', [(1, 1, 'warn', '"ecc" looks like a design line, but no line "---" follows', 'ecc')]),
    ('a text that only looks like a design line', 'Version: 2.1\nThe release notes', []),
    ('a link with a space', '---\nhttps://example.com/my file.pdf', [(2, 23, 'warn', 'This looks like a link, but it holds a space', ' ')]),
    ('a text that starts with a link', 'https://example.com is our site', []),
    ('a link shortener', 'https://bit.ly/abc', [(1, 9, 'warn', 'bit.ly is a link shortener', 'bit.ly')]),
    ('a link with http', 'http://example.com', [(1, 1, 'warn', 'The address uses http://', 'http://')]),
    ('a WiFi password that is too short', 'WIFI:T:WPA;S:Home;P:abc;;', [(1, 21, 'warn', 'A WPA password has 8 to 63 characters', 'abc')]),
    ('a WiFi network without name', 'WIFI:T:WPA;P:abcdefgh;;', [(1, 1, 'error', 'The network name (SSID) is missing', 'WIFI:')]),
    ('a WiFi network without password', 'WIFI:T:WPA;S:Home;;', [(1, 8, 'error', 'The password is missing', 'WPA')]),
    ('a vCard email', 'BEGIN:VCARD\nVERSION:3.0\nN:Doe;John\nEMAIL;TYPE=WORK:john@@example.com\nEND:VCARD', [(4, 17, 'warn', 'The email address looks wrong', 'john@@example.com')]),
    ('a mailto list with one bad address', 'mailto:john@example.com,jane.example.com?subject=Hi', [(1, 25, 'warn', 'The email address looks wrong', 'jane.example.com')]),
    ('a phone number without country code', 'tel:0791234567', [(1, 5, 'warn', 'Without the country code', '0791234567')]),
    ('a latitude out of range', 'geo:95.1,8.6', [(1, 5, 'error', 'The latitude lies between -90 and 90', '95.1')]),
    ('a longitude that is no number', 'geo:47.1,east', [(1, 10, 'error', 'Latitude and longitude are needed as numbers', 'east')]),
    ('an event start that is no date', 'BEGIN:VEVENT\nSUMMARY:Meeting\nDTSTART:20261345T100000\nEND:VEVENT', [(3, 9, 'error', 'The start "20261345T100000" is not a date', '20261345T100000')]),
    ('an event with a start that is no date and an end', 'BEGIN:VEVENT\nSUMMARY:Meeting\nDTSTART:20261345T100000\nDTEND:20260104T100000\nEND:VEVENT', [(3, 9, 'error', 'The start "20261345T100000" is not a date', '20261345T100000')]),
    ('a folded start', 'BEGIN:VEVENT\r\nSUMMARY:Meeting\r\nDTSTART:20260105T\r\n 100000\r\nEND:VEVENT', []),
    ('an event that ends before it starts', 'BEGIN:VEVENT\nSUMMARY:Meeting\nDTSTART:20260105T100000\nDTEND:20260104T100000\nEND:VEVENT', [(4, 7, 'error', 'The event ends before it starts', '20260104T100000')]),
    ('an event without END', 'BEGIN:VEVENT\nSUMMARY:Meeting\nDTSTART:20260105', [(3, 1, 'error', 'The event has no END:VEVENT', 'DTSTART:20260105')]),
    ('a crypto amount with a comma', 'bitcoin:bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq?amount=1,5', [(1, 59, 'error', 'The amount must be a number with a point', '1,5')]),
    ('a wrong IBAN in a SEPA code', '---\nBCD\n002\n1\nSCT\n\nJohn Doe\nDE89370400440532013001\nEUR12.50', [(8, 1, 'error', 'The check digits of the IBAN do not match', 'DE89370400440532013001')]),
    ('a payment line beyond its limit', 'SPC\n0200\n1\nCH4431999123000889012\nS\nJohn Doe\n1 Main Street\n\n8000\nSpringfield in the long valley of the river\nCH\n\n\n\n\n\n\n\n12.50\nCHF\n\n\n\n\n\n\n\nQRR\n210000000003139471430009017\n\nEPD',
     [(10, 36, 'error', 'Line 10 has more than 35 characters', 'he river')]),
    ('a character outside the Latin set', 'SPC\n0200\n1\nCH4431999123000889012\nS\nJohn Doe \u2600\n1 Main Street\n\n8000\nSpringfield\nCH\n\n\n\n\n\n\n\n12.50\nCHF\n\n\n\n\n\n\n\nQRR\n210000000003139471430009017\n\nEPD',
     [(6, 10, 'error', 'The Swiss QR bill allows only Latin characters', '\u2600')]),
    ('a valid document', 'ecc: H\ncolor: #1d2b53\n---\nhttps://example.com', []),
]


def check_that(ok, text):
    """Prints one result line and notes a failure.

    Args:
        ok (bool): True when the check holds.
        text (str): what is checked.

    Returns:
        None: the result is printed and a failure is noted.
    """
    print(('ok    ' if ok else 'FAIL  ') + text, flush=True)
    if not ok:
        failed.append(text)


def run_report(cases):
    """Runs tests/problems/report.mjs in Node on the cases.

    Args:
        cases (list[str]): the QR documents.

    Returns:
        list[list[dict]]: the problems of each case, in order.
    """
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False, encoding='utf-8') as file:
        json.dump(cases, file)
    try:
        run = subprocess.run(['node', os.path.join(HERE, 'problems', 'report.mjs'), SCRIPTS, file.name],
                             capture_output=True, text=True, timeout=120)
    finally:
        os.unlink(file.name)
    if run.returncode:
        print(run.stderr)
        sys.exit('report.mjs failed')
    return json.loads(run.stdout)


def is_expected(problem, expected):
    """Tells whether a problem of the report is the expected one.

    Args:
        problem (dict): line, column, kind, msg and text of the report.
        expected (tuple): line, column, kind, start of the message, underlined text.

    Returns:
        bool: True when all five match.
    """
    line, column, kind, message, text = expected
    return (problem['line'], problem['column'], problem['kind'], problem['text']) == (line, column, kind, text) and problem['msg'].startswith(message)


def check_cases():
    """Checks every case of CASES: the same number of problems, each at its place with its range.

    Returns:
        None: the results are printed.
    """
    reports = run_report([code for _, code, _ in CASES])
    for (name, _, expected), problems in zip(CASES, reports):
        matches = len(problems) == len(expected) and all(is_expected(problem, item) for problem, item in zip(problems, expected))
        check_that(matches, f'{name}: {[(p["line"], p["column"], p["kind"], p["text"], p["msg"][:60]) for p in problems]}')


if __name__ == '__main__':
    check_cases()
    print(f'\n{len(CASES) - len(failed)} of {len(CASES)} cases ok')
    sys.exit(1 if failed else 0)
