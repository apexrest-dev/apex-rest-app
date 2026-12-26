"""Assemble the App Builder archive from the same package sources used by APEXREST."""
import json
import re
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

ROOT = Path(__file__).resolve().parents[1]
APP = ROOT / "app"
CONFIG = json.loads((APP / "apexrest.json").read_text())
APX = APP / CONFIG["application"]["sourceDir"]
SCRIPTS = APP / CONFIG["database"]["packagesDir"]
SUPPORT = APX / "supporting-objects"
OUT = ROOT / "install" / "rest-workshop-10001.zip"


def installation_steps():
    scripts = sorted(SCRIPTS.glob("*.sql"))
    assert [s.name for s in scripts] == [
        "0010__rest_workshop_api.sql",
        "0020__rest_workshop_import.sql",
        "0030__rest_workshop_access.sql",
    ]
    for script in scripts:
        code = script.read_text(encoding="utf-8").strip()
        assert "```" not in code
        for source in re.split(r"(?m)^/\s*$", code):
            source = source.strip()
            if source:
                match = re.match(r"create or replace package (body )?(\w+)", source, re.I)
                assert match, f"Unexpected install unit in {script}"
                yield match[2].upper() + (" body" if match[1] else " spec"), source + "\n/"
    yield "Verify REST Workshop packages", """declare
  valid_units number;
begin
  select count(*) into valid_units from user_objects
   where object_name in ('REST_WORKSHOP_API','REST_WORKSHOP_IMPORT','REST_WORKSHOP_ACCESS')
     and object_type in ('PACKAGE','PACKAGE BODY') and status='VALID';
  if valid_units <> 6 then
    raise_application_error(-20001,'REST Workshop package compilation failed. Inspect USER_ERRORS.');
  end if;
end;
/"""


def render(operation):
    items = []
    folder = SUPPORT / f"{operation}-scripts"
    folder.mkdir(exist_ok=True)
    for i, (name, code) in enumerate(installation_steps(), 1):
        filename = re.sub(r"[ _]+", "-", name.lower()) + ".sql"
        (folder / filename).write_text(code, encoding="utf-8")
        items.append(f'''{operation}Script "{name}" (
    execution {{
        sequence: {10*i}
    }}
    script {{
        contentFile: {filename}
    }}
)
''')
    return "\n".join(sorted(items)) + "\n"


def build():
    (APP / CONFIG["database"]["migrationsDir"]).mkdir(parents=True, exist_ok=True)
    for operation in ("install", "upgrade"):
        (SUPPORT / f"{operation}-scripts.apx").write_text(render(operation), encoding="utf-8")
    OUT.parent.mkdir(exist_ok=True)
    with ZipFile(OUT, "w", compression=ZIP_DEFLATED) as archive:
        for path in sorted(APX.rglob("*")):
            if not path.is_file() or path.name == ".DS_Store":
                continue
            if path.is_symlink() or path.suffix not in {".apx", ".sql", ".json", ".png", ".js", ".css", ".svg", ".woff2", ".txt"}:
                raise ValueError(f"Unexpected file in application source: {path}")
            entry = ZipInfo(path.relative_to(APX).as_posix())
            entry.external_attr = 0o100644 << 16
            archive.writestr(entry, path.read_bytes(), compress_type=ZIP_DEFLATED)
    print(OUT)


if __name__ == "__main__":
    build()
