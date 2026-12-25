# Leçons d’ukrainien

Leçons lues par l’appli « Ukrainien » (Windows et Android).

- `lecons/` : une leçon par fichier. `date` est le jour prévu, `version` augmente à chaque correction, `module` range la leçon, `videos` (facultatif) donne des vidéos YouTube à regarder avec des questions.
- `sons/` : les enregistrements de chaque leçon (Opus, en base64). Voix de synthèse HolosTTS (https://github.com/patriotyk/HolosTTS, licence MIT) ; aucune n’imite une personne.
- `index.json` : liste des leçons, produite par `python3 index.py`.
