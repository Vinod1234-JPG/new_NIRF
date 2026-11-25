"""Read-only source audit and local OOXML preservation proof; not an export service.

Full cell values are written ONLY to ignored artifacts/private. No original is
modified. This Python harness does not establish Supabase/Deno compatibility.
"""
from __future__ import annotations

import hashlib
from copy import copy
import json
import posixpath
import re
import time
from pathlib import Path
from io import BytesIO
from zipfile import ZipFile, ZIP_DEFLATED
import xml.etree.ElementTree as ET
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parents[1]
MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
NS = {'s': MAIN}
EXPECTED = {'TLR': (7, 535), 'RP': (9, 25), 'GO': (6, 1676), 'OI': (7, 36), 'PR': (7, 10)}
UI_FILES = ('index.html', 'collection.html', 'data-collection.html', 'login.html', 'style.css')


def point(address):
    match = re.fullmatch(r'([A-Z]+)([0-9]+)', address.replace('$', ''))
    if not match:
        raise ValueError('Invalid source dependency address')
    column = 0
    for c in match[1]:
        column = column * 26 + ord(c) - 64
    return column, int(match[2])


def translate_formula(expression, origin, target):
    dx, dy = (b - a for a, b in zip(point(origin), point(target)))
    def translate(match):
        absolute_col, col, absolute_row, row = match.groups()
        x, y = point(col + row)
        x += 0 if absolute_col else dx
        y += 0 if absolute_row else dy
        if x < 1 or x > 16384 or y < 1 or y > 1048576:
            raise ValueError('Shared formula translation exceeds Excel bounds')
        letters = ''
        while x:
            x, remainder = divmod(x - 1, 26)
            letters = chr(65 + remainder) + letters
        return absolute_col + letters + absolute_row + str(y)
    # Do not translate quoted criteria, literal values or quoted sheet names.
    tokens = re.split(r'("(?:[^"]|"")*"|\'(?:[^\']|\'\')*\')', expression)
    for i in range(0, len(tokens), 2):
        tokens[i] = re.sub(r'(?<![A-Za-z0-9_])(\$?)([A-Z]{1,3})(\$?)([1-9][0-9]*)(?![A-Za-z0-9_(])', translate, tokens[i])
    return ''.join(tokens)


def expand_shared_formulas(formulas):
    anchors = {(f['sheet'], f['attributes'].get('si')): f for f in formulas
               if f['attributes'].get('t') == 'shared' and f['expression']}
    for f in formulas:
        f['normalizedExpression'] = f['expression']
        if f['attributes'].get('t') == 'shared':
            anchor = anchors.get((f['sheet'], f['attributes'].get('si')))
            if not anchor:
                raise ValueError('Missing shared formula anchor')
            f['sharedAnchor'] = anchor['cell']
            bounds = anchor['attributes'].get('ref', '').split(':')
            if len(bounds) != 2:
                raise ValueError('Shared formula range is missing')
            x1, y1 = point(bounds[0]); x2, y2 = point(bounds[1]); x, y = point(f['cell'])
            if not (x1 <= x <= x2 and y1 <= y <= y2):
                raise ValueError('Shared formula outside anchor range')
            f['normalizedExpression'] = translate_formula(anchor['expression'], anchor['cell'], f['cell'])


def dependency_inventory(sheets, formulas):
    """Structural A1 dependency map for these sources; never evaluates formulas.

    Range dependencies stay compact; formula-to-formula edges are expanded only
    across registered formula addresses. This is not a general Excel parser.
    """
    names = {s['name'] for s in sheets}
    nodes = {(f['sheet'], f['cell']): f for f in formulas}
    pattern = re.compile(r"(?<![A-Za-z0-9_])(?:(?:'((?:[^']|'')+)'|([A-Za-z_][A-Za-z0-9_ .]*))!)?(\$?[A-Z]{1,3}\$?[1-9][0-9]*)(?::(\$?[A-Z]{1,3}\$?[1-9][0-9]*))?(?![A-Za-z0-9_(])")
    for f in formulas:
        expression = re.sub(r'"(?:[^"]|"")*"', '""', f.get('normalizedExpression', f['expression']))
        references, edges, issues = [], set(), []
        if '[' in expression or f['attributes'].get('t') not in (None, 'shared'):
            issues.append('External/structured/shared/array expression needs dedicated validation')
        for match in pattern.finditer(expression):
            sheet = (match[1].replace("''", "'") if match[1] else match[2]) or f['sheet']
            start = match[3].replace('$', '')
            end = (match[4] or match[3]).replace('$', '')
            references.append({'sheet': sheet, 'start': start, 'end': end})
            if sheet not in names:
                issues.append('Unknown source sheet: ' + sheet)
                continue
            x1, y1 = point(start)
            x2, y2 = point(end)
            for candidate_sheet, candidate_address in nodes:
                if candidate_sheet != sheet:
                    continue
                x, y = point(candidate_address)
                if min(x1, x2) <= x <= max(x1, x2) and min(y1, y2) <= y <= max(y1, y2):
                    edges.add((candidate_sheet, candidate_address))
        f['dependencies'] = references
        f['formulaDependencies'] = [{'sheet': s, 'cell': a} for s, a in sorted(edges)]
        f['dependencyValidation'] = 'PENDING_SPECIAL_EXPRESSION' if issues else 'A1_REFERENCES_EXTRACTED'
        f['dependencyIssues'] = issues
        f['functions'] = sorted(set(re.findall(r'\b([A-Z][A-Z0-9_.]*)\s*\(', expression)))
        if (f['sheet'], f['cell']) in edges:
            f['status'] = 'PENDING_CORRECTION'
    # Detect indirect cycles as well as self-references.
    visited, active, stack = set(), set(), []
    def visit(key):
        if key in active:
            for cyclic in stack[stack.index(key):]:
                nodes[cyclic]['status'] = 'PENDING_CORRECTION'
            return
        if key in visited:
            return
        active.add(key)
        stack.append(key)
        for d in nodes[key]['formulaDependencies']:
            visit((d['sheet'], d['cell']))
        stack.pop()
        active.remove(key)
        visited.add(key)
    for key in nodes:
        visit(key)
    # Propagate unavailable cycles to dependent formulas without inventing results.
    blocked = {key for key, f in nodes.items() if f['status'] == 'PENDING_CORRECTION'}
    changed = True
    while changed:
        changed = False
        for key, f in nodes.items():
            if key not in blocked and any((d['sheet'], d['cell']) in blocked for d in f['formulaDependencies']):
                blocked.add(key)
                f['status'] = 'PENDING_SOURCE_DEPENDENCY'
                changed = True


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def xml(data: bytes):
    if re.search(br'<!\s*(DOCTYPE|ENTITY)', data, re.I):
        raise ValueError('DTD and entity declarations are forbidden')
    return ET.fromstring(data)


def checked_zip(data: bytes, *, trusted_source: bool = False) -> ZipFile:
    if len(data) > 50 * 1024 * 1024:
        raise ValueError('Compressed package exceeds 50 MiB')
    z = ZipFile(BytesIO(data))
    names = set()
    total = 0
    for item in z.infolist():
        name = item.filename
        if name in names or name.startswith('/') or '\\' in name or '..' in name.split('/'):
            raise ValueError('Unsafe or duplicate archive path')
        names.add(name)
        total += item.file_size
        if total > 256 * 1024 * 1024 or item.file_size > 32 * 1024 * 1024:
            raise ValueError('Expanded package exceeds audit limits')
        if item.file_size > max(1, item.compress_size) * 1000:
            raise ValueError('Excessive compression ratio')
        if name.lower().endswith('vbaproject.bin'):
            raise ValueError('Macros are forbidden')
        if name.endswith('.xml') or name.endswith('.rels'):
            tree = xml(z.read(name))
            if not trusted_source and name.endswith('.rels') and any(x.get('TargetMode') == 'External' for x in tree):
                raise ValueError('External relationships require quarantine')
    if 'xl/workbook.xml' not in names:
        raise ValueError('Not an XLSX workbook')
    return z


def sheet_parts(z: ZipFile):
    relationships = {r.get('Id'): r.get('Target') for r in xml(z.read('xl/_rels/workbook.xml.rels'))}
    result = []
    for sheet in xml(z.read('xl/workbook.xml')).find('s:sheets', NS):
        target = relationships[sheet.get('{' + REL + '}id')]
        part = target.lstrip('/') if target.startswith('/') else posixpath.normpath('xl/' + target)
        result.append((sheet, part))
    return result


def values(z: ZipFile):
    if 'xl/sharedStrings.xml' not in z.namelist():
        return []
    return [''.join(t.text or '' for t in si.iter('{' + MAIN + '}t')) for si in xml(z.read('xl/sharedStrings.xml'))]


def cell_value(cell, strings):
    raw = cell.find('s:v', NS)
    if cell.get('t') == 'inlineStr':
        return ''.join(t.text or '' for t in cell.iter('{' + MAIN + '}t'))
    if raw is None:
        return None
    return strings[int(raw.text)] if cell.get('t') == 's' else raw.text


def view_scope(code: str, name: str):
    if name == 'Read Me':
        return 'guidance', 'authenticated-guidance'
    if name.endswith('Summary') or name in ('TLR Dashboard', 'FSR Denominator_Locked'):
        return 'analytics', 'institutional'
    if code == 'PR' or name in ('FRU Data', 'FRQ Faculty Base', 'Quality QP', 'PCS Facilities Checklist'):
        return 'mixed' if name != 'Read Me' else 'guidance', 'institutional'
    if name in ('RD Student Origin', 'WD Student Gender', 'ESCS Fee Reimbursement'):
        return 'mixed', 'trusted-identity-mapping-required'
    return 'records', 'verified-department-and-category-assignment'


def audit_workbook(path: Path):
    code = next(code for code in EXPECTED if f'_{code}_' in path.name)
    data = path.read_bytes()
    z = checked_zip(data, trusted_source=True)
    strings = values(z)
    sheets, formulas = [], []
    for sheet, part in sheet_parts(z):
        tree = xml(z.read(part))
        cells = []
        for c in tree.findall('s:sheetData/s:row/s:c', NS):
            f = c.find('s:f', NS)
            item = {'address': c.get('r'), 'type': c.get('t'), 'style': c.get('s'),
                    'value': cell_value(c, strings), 'xml': ET.tostring(c, encoding='unicode')}
            cells.append(item)
            if f is not None:
                expression = f.text or ''
                formulas.append({'workbook': code, 'sheet': sheet.get('name'), 'cell': c.get('r'),
                                 'expression': expression, 'attributes': dict(f.attrib),
                                 'status': 'NOT_EVALUATED',
                                 'implementationVersion': None, 'referenceTest': None,
                                 'dependencyValidation': 'PENDING', 'precision': 'source-number-format',
                                 'scope': view_scope(code, sheet.get('name'))[1]})
        def extract(tag):
            element = tree.find('s:' + tag, NS)
            return ET.tostring(element, encoding='unicode') if element is not None else None
        headers = [{'address': c['address'], 'label': c['value']} for c in cells
                   if re.fullmatch('[A-Z]+4', c['address']) and c['value'] is not None]
        kind, scope = view_scope(code, sheet.get('name'))
        if kind == 'records' and any(f['sheet'] == sheet.get('name') for f in formulas):
            kind = 'mixed'
        sheets.append({'name': sheet.get('name'), 'state': sheet.get('state', 'visible'), 'part': part,
                       'dimension': tree.find('s:dimension', NS).get('ref'), 'view': kind, 'scope': scope,
                       'headers': headers, 'cells': cells,
                       'rows': [dict(r.attrib) for r in tree.findall('s:sheetData/s:row', NS)],
                       'columns': extract('cols'), 'merges': extract('mergeCells'),
                       'validations': extract('dataValidations'), 'protection': extract('sheetProtection'),
                       'views': extract('sheetViews'), 'format': extract('sheetFormatPr'),
                       'formulaCount': sum(1 for f in formulas if f['sheet'] == sheet.get('name'))})
    expand_shared_formulas(formulas)
    dependency_inventory(sheets, formulas)
    result = {'code': code, 'path': str(path.relative_to(ROOT)), 'sha256': sha(data),
              'parts': {n: sha(z.read(n)) for n in z.namelist()}, 'sheets': sheets, 'formulas': formulas,
              'externalRelationshipCount': sum(1 for n in z.namelist() if n.endswith('.rels') for r in xml(z.read(n)) if r.get('TargetMode') == 'External'),
              'stylesXml': z.read('xl/styles.xml').decode(),
              'workbookXml': z.read('xl/workbook.xml').decode()}
    if (len(sheets), len(formulas)) != EXPECTED[code]:
        raise ValueError(f'{code}: actual workbook inventory differs from required baseline')
    return result


def patch_existing_input(data: bytes, sheet_name: str, address: str, value: str, *, authorized_scope: str) -> bytes:
    """Local institutional-only proof. Restricted export is deliberately blocked.

    Copy every package part unchanged except a single existing nonformula cell.
    Clear formula caches throughout; request recalculation without claiming values
    were evaluated. This is NOT a safe department-export or import implementation.
    """
    if authorized_scope != 'institutional':
        raise ValueError('Restricted export is blocked until package-wide leakage proof exists')
    if not re.fullmatch('[A-Z]{1,3}[1-9][0-9]*', address):
        raise ValueError('Invalid cell address')
    if any(ord(c) < 32 and c not in '\t\n\r' for c in value):
        raise ValueError('Invalid XML character')
    z = checked_zip(data, trusted_source=True)
    parts = dict((sheet.get('name'), part) for sheet, part in sheet_parts(z))
    if sheet_name not in parts:
        raise ValueError('Unknown source sheet')
    part = parts[sheet_name]
    original = z.read(part).decode()
    pattern = re.compile(r'<c\b(?=[^>]*\br="' + address + r'")[^>]*(?:/>|>.*?</c>)', re.S)
    matches = list(pattern.finditer(original))
    if len(matches) != 1:
        raise ValueError('Cell absent or ambiguous; capacity expansion is forbidden')
    cell = xml(matches[0].group().encode())
    if any(c.tag.split('}')[-1] == 'f' for c in cell):
        raise ValueError('Formula cells are immutable')
    attrs = re.sub(r'\s+t="[^"]*"', '', matches[0].group().split('>')[0].rstrip('/'))
    replacement = attrs + ' t="inlineStr"><is><t xml:space="preserve">' + escape(value) + '</t></is></c>'
    updated = original[:matches[0].start()] + replacement + original[matches[0].end():]
    out = BytesIO()
    with ZipFile(out, 'w', ZIP_DEFLATED) as target:
        for info in z.infolist():
            content = updated.encode() if info.filename == part else z.read(info.filename)
            if info.filename.startswith('xl/worksheets/') and info.filename.endswith('.xml'):
                text = content.decode()
                def clear_cache(m):
                    c = m.group()
                    return re.sub(r'<v(?:\s[^>]*)?(?:/>|>.*?</v>)', '', c, flags=re.S) if re.search(r'<f(?:\s|>)', c) else c
                content = re.sub(r'<c\b[^>]*>.*?</c>', clear_cache, text, flags=re.S).encode()
            if info.filename == 'xl/workbook.xml':
                text = content.decode()
                text = re.sub(r'<calcPr\b[^>]*(?:/>|>.*?</calcPr>)', '', text, flags=re.S)
                content = text.replace('</workbook>', '<calcPr calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/></workbook>').encode()
            target.writestr(copy(info), content)
    return out.getvalue()


def main():
    private = ROOT / 'artifacts/private'
    private.mkdir(parents=True, exist_ok=True)
    public = ROOT / 'artifacts/phase-0'
    public.mkdir(parents=True, exist_ok=True)
    inventory = []
    for folder in ('References', 'NIRF_Portal_Product_Documentation'):
        for p in sorted((ROOT / folder).rglob('*')):
            if p.is_file() and not p.name.startswith('.'):
                inventory.append({'path': str(p.relative_to(ROOT)), 'sha256': sha(p.read_bytes()), 'bytes': p.stat().st_size})
    workbooks = [audit_workbook(p) for p in sorted((ROOT / 'References/Excels').glob('*.xlsx'))]
    if len(workbooks) != 5:
        raise ValueError('Expected five original workbooks')
    (private / 'original-workbooks.json').write_text(json.dumps(workbooks, ensure_ascii=False, indent=2))
    manifest = [{k: w[k] for k in ('code', 'path', 'sha256', 'parts', 'externalRelationshipCount')} | {'sheets': [
        {k: s[k] for k in ('name', 'state', 'part', 'dimension', 'view', 'scope', 'headers', 'formulaCount')}
        for s in w['sheets']]} for w in workbooks]
    (public / 'source-manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
    (public / 'formula-registry.json').write_text(json.dumps([f for w in workbooks for f in w['formulas']], indent=2))
    (public / 'reference-inventory.json').write_text(json.dumps(inventory, indent=2))
    print(json.dumps({'uniqueWorkbooks': len(workbooks), 'sheets': sum(len(w['sheets']) for w in workbooks),
                      'formulas': sum(len(w['formulas']) for w in workbooks),
                      'runtimeVerification': 'BLOCKED: Deno/Supabase unavailable',
                      'privateValues': 'artifacts/private/original-workbooks.json (ignored)'}, indent=2))


if __name__ == '__main__':
    main()
