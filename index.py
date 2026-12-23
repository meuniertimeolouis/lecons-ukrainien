"""Met à jour index.json d’après lecons/*.json. À lancer après chaque ajout ou correction."""
import json, pathlib
l = [json.loads(f.read_text("utf8")) for f in sorted(pathlib.Path("lecons").glob("*.json"))]
pathlib.Path("index.json").write_text(json.dumps({"lecons": [{"id": x["id"], "version": x["version"]} for x in l]}, indent=1) + "\n", "utf8")
