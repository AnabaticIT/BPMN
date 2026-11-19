"""Validate exported examples against the bundled OMG BPMN 2.0 schemas."""
from pathlib import Path
import sys
from lxml import etree

root = Path(__file__).resolve().parent.parent
schema_path = root / "node_modules/bpmn-moddle/resources/bpmn/xsd/BPMN20.xsd"
schema = etree.XMLSchema(etree.parse(str(schema_path)))
examples = sorted((root / "examples").rglob("*.bpmn"))
if not examples:
    raise SystemExit("No BPMN examples found to validate.")
invalid = []
for path in examples:
    document = etree.parse(str(path))
    if not schema.validate(document):
        invalid.append(path)
        print(f"INVALID: {path.relative_to(root)}", file=sys.stderr)
        for error in schema.error_log:
            print(f"  Line {error.line}: {error.message}", file=sys.stderr)
if invalid:
    raise SystemExit(1)
print(f"All {len(examples)} BPMN examples pass the OMG schema checks.")
