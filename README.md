# JobHunter AI

Assistant personnel de recherche d’emploi en France, auto-hébergé. Node.js 20+, aucune dépendance npm.

## Fonctions

- Compte par e-mail et mot de passe (le premier compte possède le serveur ; inscriptions fermées ensuite).
- Description de sa situation à l’écrit ou à la voix, analysée par une IA ; critères vérifiés avant enregistrement.
- Import d’un CV en PDF.
- Veille des offres : Adzuna, pages carrières Greenhouse / Lever / Ashby, France Travail (accès restreint), Apify (facultatif, payant). Doublons écartés, offres notées avec leurs raisons.
- Lettre de motivation par offre.
- Envoi par e-mail avec le CV, manuel ou automatique, **uniquement quand l’offre demande une candidature par e-mail**.
- Lecture de la boîte mail (IMAP, lecture seule) et rattachement des réponses aux candidatures : accusé, entretien, refus, proposition. Les cas douteux sont à confirmer.

## Limites

- Les formulaires de candidature des sites (la majorité des offres) ne sont pas remplis automatiquement : ils comportent des questions, des connexions ou des protections anti-robots.
- La couverture se limite aux sources configurées.
- Le classement des réponses repose sur des règles et, au besoin, sur l’IA : il peut se tromper.
- La voix exige HTTPS (ou localhost).

## Lancer en local

```sh
npm start
```

Ouvrir http://localhost:3000.

## Installer sur CasaOS

1. Copier le dossier du projet sur le serveur, sans `data/` ni `.env`.
2. En SSH, dans ce dossier :

```sh
sudo mkdir -p /DATA/AppData/jobhunter && sudo chown 1000:1000 /DATA/AppData/jobhunter
```

```sh
sudo docker compose up -d --build
```

3. Ouvrir `http://IP-DU-SERVEUR:3000` et **créer immédiatement votre compte**.
4. Pour un accès hors de chez vous et pour le micro, passer par HTTPS (Tailscale Serve, Cloudflare Tunnel ou proxy inverse). Ne pas exposer le port 3000 directement sur Internet.

Sauvegarder `/DATA/AppData/jobhunter` : il contient les comptes, le CV, les candidatures et la clé de chiffrement.

## API externes

| Service | Rôle | Accès |
|---|---|---|
| Adzuna | offres en France | clé gratuite, developer.adzuna.com |
| Greenhouse, Lever, Ashby | pages carrières | publiques, sans clé |
| France Travail Offres d’emploi | offres | restreint, sur demande |
| geo.api.gouv.fr | calcul des distances | publique, sans clé |
| Groq / Gemini / OpenRouter / Mistral / OpenAI | analyse, lettres, voix (Groq, OpenAI) | clé du fournisseur |
| SMTP + IMAP | envoi et réponses | mot de passe d’application |
| Apify | boards ATS | payant |

L’API de candidature de La Bonne Alternance n’est pas accordée aux particuliers. HelloWork, Indeed et LinkedIn ne sont pas collectés.

## Sécurité

Mots de passe hachés (scrypt), sessions en cookie HttpOnly, clés et mot de passe mail chiffrés (AES-256-GCM). Le CV, le profil et les offres sont stockés en clair dans le dossier de données.
