"""Actual original-template checks. Never writes to References/."""
import importlib.util
from copy import copy
import json
from pathlib import Path
from io import BytesIO
import subprocess
import tempfile
import time
import unittest
from zipfile import ZipFile, ZIP_DEFLATED
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('source_audit', ROOT / 'scripts/source_audit.py')
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)
TARGETS = {
    'TLR': ('SS UG-PG Data', 'C5'), 'RP': ('Publications PU', 'C5'),
    'GO': ('GPH Placement Higher Studies', 'C5'), 'OI': ('RD Student Origin', 'B5'),
    'PR': ('Stakeholder Universe', 'C5'),
}


def formulas(z):
    return {(part, c.get('r')): ET.tostring(c.find('s:f', audit.NS))
            for _, part in audit.sheet_parts(z)
            for c in audit.xml(z.read(part)).findall('s:sheetData/s:row/s:c', audit.NS)
            if c.find('s:f', audit.NS) is not None}


class SourceAuditTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.paths = sorted((ROOT / 'References/Excels').glob('*.xlsx'))
        cls.hashes = {str(p): audit.sha(p.read_bytes()) for p in cls.paths}
        cls.metrics = []

    @classmethod
    def tearDownClass(cls):
        for p in cls.paths:
            if audit.sha(p.read_bytes()) != cls.hashes[str(p)]:
                raise AssertionError('Original template was modified')
        (ROOT / 'artifacts/phase-0/local-benchmark.json').write_text(json.dumps(cls.metrics, indent=2))

    def test_actual_inventory_and_duplicate_identity(self):
        self.assertEqual(len(self.paths), 5)
        manifests = [audit.audit_workbook(p) for p in self.paths]
        self.assertEqual(sum(len(m['sheets']) for m in manifests), 36)
        self.assertEqual(sum(len(m['formulas']) for m in manifests), 2282)
        for p in self.paths:
            self.assertEqual(p.read_bytes(), (ROOT / 'References' / p.name).read_bytes())

    def test_no_change_round_trip_all_original_package_parts(self):
        for p in self.paths:
            with self.subTest(workbook=p.name):
                z = audit.checked_zip(p.read_bytes(), trusted_source=True)
                out = BytesIO()
                with ZipFile(out, 'w', ZIP_DEFLATED) as target:
                    for info in z.infolist():
                        target.writestr(copy(info), z.read(info.filename))
                result = audit.checked_zip(out.getvalue(), trusted_source=True)
                self.assertEqual(z.namelist(), result.namelist())
                for part in z.namelist():
                    self.assertEqual(z.read(part), result.read(part), part)

    def test_controlled_edit_all_five_templates_and_independent_reader(self):
        for p in self.paths:
            code = next(c for c in TARGETS if f'_{c}_' in p.name)
            sheet, address = TARGETS[code]
            with self.subTest(workbook=code):
                start = time.perf_counter()
                result = audit.patch_existing_input(p.read_bytes(), sheet, address, 'SYNTHETIC & <fixture> 001', authorized_scope='institutional')
                self.metrics.append({'module': code, 'seconds': round(time.perf_counter() - start, 6),
                                     'runtime': 'local Python, NOT Supabase Edge', 'bytes': len(result)})
                original, changed = audit.checked_zip(p.read_bytes(), trusted_source=True), audit.checked_zip(result, trusted_source=True)
                self.assertEqual(original.namelist(), changed.namelist())
                self.assertEqual(formulas(original), formulas(changed))
                target_part = dict((s.get('name'), part) for s, part in audit.sheet_parts(original))[sheet]
                for part in original.namelist():
                    if part == 'xl/workbook.xml':
                        before, after = audit.xml(original.read(part)), audit.xml(changed.read(part))
                        for tree in (before, after):
                            calc = tree.find('s:calcPr', audit.NS)
                            if calc is not None:
                                tree.remove(calc)
                        self.assertEqual(ET.tostring(before), ET.tostring(after))
                    elif part.startswith('xl/worksheets/') and part.endswith('.xml'):
                        before, after = audit.xml(original.read(part)), audit.xml(changed.read(part))
                        for tree in (before, after):
                            for cell in tree.findall('s:sheetData/s:row/s:c', audit.NS):
                                if cell.find('s:f', audit.NS) is not None:
                                    cache = cell.find('s:v', audit.NS)
                                    if cache is not None:
                                        if tree is after:
                                            self.fail('Stale formula cache retained')
                                        cell.remove(cache)
                                if part == target_part and cell.get('r') == address:
                                    style = cell.get('s')
                                    cell.clear()
                                    cell.set('r', address)
                                    if style is not None:
                                        cell.set('s', style)
                        self.assertEqual(ET.tostring(before), ET.tostring(after), part)
                    else:
                        self.assertEqual(original.read(part), changed.read(part), part)
                # ExcelJS is a separate parser, not the patch implementation.
                with tempfile.TemporaryDirectory() as directory:
                    output = Path(directory) / 'fixture.xlsx'
                    output.write_bytes(result)
                    check = subprocess.run(['node', '-e', '''
const ExcelJS = require('exceljs');
(async () => {
 const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(process.argv[1]);
 if (wb.getWorksheet(process.argv[2]).getCell(process.argv[3]).value !== 'SYNTHETIC & <fixture> 001') throw Error('Value differs');
 let formulas = 0; wb.eachSheet(s => s.eachRow(r => r.eachCell(c => {if(c.formula) formulas++}))); 
 if(formulas !== Number(process.argv[4])) throw Error('Formula count differs');
 console.log('Independent XLSX parser passed');
})().catch(() => {console.error('Independent XLSX parser failed'); process.exit(1)});
''', str(output), sheet, address, str(audit.EXPECTED[code][1])], cwd=ROOT, capture_output=True, text=True)
                    self.assertEqual(check.returncode, 0, check.stderr)

    def test_formula_edits_denied(self):
        for p in self.paths:
            m = audit.audit_workbook(p)
            f = m['formulas'][0]
            with self.assertRaisesRegex(ValueError, 'immutable'):
                audit.patch_existing_input(p.read_bytes(), f['sheet'], f['cell'], '123', authorized_scope='institutional')

    def test_restricted_exports_fail_closed(self):
        with self.assertRaisesRegex(ValueError, 'Restricted export'):
            audit.patch_existing_input(self.paths[0].read_bytes(), 'SS UG-PG Data', 'C5', 'fixture', authorized_scope='department')

    def test_capacity_expansion_denied(self):
        with self.assertRaisesRegex(ValueError, 'capacity expansion'):
            audit.patch_existing_input(self.paths[0].read_bytes(), 'SS UG-PG Data', 'C10000', 'fixture', authorized_scope='institutional')

    def test_unsafe_paths_denied(self):
        data = BytesIO()
        with ZipFile(data, 'w') as z:
            z.writestr('../outside', 'data')
        with self.assertRaisesRegex(ValueError, 'Unsafe'):
            audit.checked_zip(data.getvalue())

    def test_dtd_denied(self):
        with self.assertRaisesRegex(ValueError, 'DTD'):
            audit.xml(b'<!DOCTYPE a [<!ENTITY b "bad">]><a>&b;</a>')

    def test_external_relationships_denied(self):
        data = BytesIO()
        with ZipFile(data, 'w') as z:
            z.writestr('test.rels', '<Relationships><Relationship TargetMode="External" Target="https://example.org"/></Relationships>')
        with self.assertRaisesRegex(ValueError, 'External'):
            audit.checked_zip(data.getvalue())

    def test_known_source_circular_defects_reproduced(self):
        actual = {(f['workbook'], f['sheet'], f['cell']) for p in self.paths for f in audit.audit_workbook(p)['formulas'] if f['status'] == 'PENDING_CORRECTION'}
        self.assertTrue({('RP', 'RP Summary', 'C16'), ('RP', 'RP Summary', 'C18'), ('GO', 'GO Summary', 'C17')}.issubset(actual))

    def test_sources_with_no_department_require_trusted_mapping(self):
        for sheet in ('RD Student Origin', 'WD Student Gender', 'ESCS Fee Reimbursement'):
            self.assertEqual(audit.view_scope('OI', sheet)[1], 'trusted-identity-mapping-required')
        self.assertEqual(audit.view_scope('PR', 'Academic Peer Contacts')[1], 'institutional')

    def test_dependency_scope_ranges_and_string_literals(self):
        formulas = [
            {'sheet': 'Input', 'cell': 'A1', 'expression': '1+2', 'attributes': {}, 'status': 'NOT_EVALUATED'},
            {'sheet': 'Report', 'cell': 'A1', 'expression': 'SUM(\'Input\'!$A$1:$B$4)+COUNTIF(B5:B9,"A1")', 'attributes': {}, 'status': 'NOT_EVALUATED'},
        ]
        audit.dependency_inventory([{'name': 'Input'}, {'name': 'Report'}], formulas)
        self.assertEqual(formulas[1]['formulaDependencies'], [{'sheet': 'Input', 'cell': 'A1'}])
        self.assertEqual(formulas[1]['status'], 'NOT_EVALUATED')
        self.assertEqual(formulas[1]['dependencies'][0], {'sheet': 'Input', 'start': 'A1', 'end': 'B4'})

    def test_indirect_cycles_and_downstream_unavailability(self):
        formulas = [{'sheet': 'Data', 'cell': c, 'expression': expr, 'attributes': {}, 'status': 'NOT_EVALUATED'}
                    for c, expr in [('A1', 'B1+1'), ('B1', 'A1+1'), ('C1', 'SUM(A1:B1)')]]
        audit.dependency_inventory([{'name': 'Data'}], formulas)
        self.assertEqual([f['status'] for f in formulas], ['PENDING_CORRECTION', 'PENDING_CORRECTION', 'PENDING_SOURCE_DEPENDENCY'])

    def test_unknown_sheet_remains_unvalidated(self):
        formulas = [{'sheet': 'Data', 'cell': 'A1', 'expression': "'Unknown'!B1", 'attributes': {}, 'status': 'NOT_EVALUATED'}]
        audit.dependency_inventory([{'name': 'Data'}], formulas)
        self.assertEqual(formulas[0]['dependencyValidation'], 'PENDING_SPECIAL_EXPRESSION')
        self.assertTrue(formulas[0]['dependencyIssues'])

    def test_shared_formula_translation_preserves_absolute_and_quoted_tokens(self):
        result = audit.translate_formula('IF(A1="B2",\'Sheet A1\'!$C2+D$3+$E$4,0)', 'A1', 'B3')
        self.assertEqual(result, 'IF(B3="B2",\'Sheet A1\'!$C4+E$3+$E$4,0)')

    def test_all_normalized_expressions_match_independent_exceljs(self):
        for p in self.paths:
            manifest = audit.audit_workbook(p)
            check = subprocess.run(['node', '-e', '''
const ExcelJS = require('exceljs');
(async () => {const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(process.argv[1]);
 const result = {}; wb.eachSheet(s => s.eachRow(r => r.eachCell(c => {if(c.formula) result[s.name+'!'+c.address]=c.formula})));
 console.log(JSON.stringify(result));
})().catch(() => process.exit(1));
''', str(p)], cwd=ROOT, capture_output=True, text=True)
            self.assertEqual(check.returncode, 0)
            actual = json.loads(check.stdout)
            self.assertEqual({f['sheet'] + '!' + f['cell']: f['normalizedExpression'] for f in manifest['formulas']}, actual)


if __name__ == '__main__':
    unittest.main()
