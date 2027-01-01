"""Met à jour index.json d’après lecons/*.json. À lancer après chaque ajout ou correction."""
import json, pathlib
l = [json.loads(f.read_text("utf8")) for f in sorted(pathlib.Path("lecons").glob("*.json"))]
i = pathlib.Path("interface.json")  # présentation de l’appli, signée ; seul son numéro va dans l’index
n = {"interface": json.loads(json.loads(i.read_text("utf8"))["contenu"])["v"]} if i.exists() else {}
pathlib.Path("index.json").write_text(json.dumps(n | {"lecons": [{"id": x["id"], "version": x["version"]} for x in l]}, indent=1) + "\n", "utf8")
