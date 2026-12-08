# Menuiserie Troyes — landing page de demandes de devis

Site statique (HTML/CSS/JS, sans build), même système que elagage-troyes10.fr :
formulaire Web3Forms + preuve de consentement SMS, alerte SMS Twilio à l'artisan,
numéro de suivi d'appel avec journal « facturable / non facturable ».

## Contenu

| Fichier | Rôle |
|---|---|
| `index.html` | La landing page (styles et script inclus) |
| `mentions-legales.html`, `politique-de-confidentialite.html` | Pages légales, artisan partenaire **à compléter** |
| `netlify.toml` | Fonctions, réécriture `/api/sms-devis`, en-têtes de sécurité, cache |
| `netlify/functions/` | `sms-devis` (SMS sur demande de devis), `appel-entrant` / `appel-fin` (renvoi d'appel + journal) |
| `assets/fonts/` | Raleway en local (pas de Google Fonts) |
| `scripts/telecharger-unsplash.ps1` | Rapatrie les photos Unsplash en local |

## Avant la mise en ligne

1. **Numéro de suivi** : remplacer partout `06 XX XX XX XX` et `+33600000000`
   (index + pages légales) par le numéro Twilio mobile.
2. **Artisan partenaire** : compléter `[raison sociale…]`, `[SIREN]`, `[adresse]`
   dans les deux pages légales, puis supprimer l'encadré jaune « À compléter ».
3. **Photos** : `powershell -ExecutionPolicy Bypass -File scripts\telecharger-unsplash.ps1`
   pour les héberger en local, puis commit.
4. **Section « Types de projets »** : ce sont des fiches génériques. Les remplacer
   par les vrais chantiers de l'artisan (photos + commune) dès qu'il les fournit.
5. **Seuil facturable** : `SEUIL_FACTURABLE` dans `netlify/functions/appel-fin.mjs`
   (60 s, repris de la convention élagage) à aligner sur la nouvelle convention.

## Netlify

Import du dépôt GitHub → réglages par défaut → Deploy. Puis variables d'environnement :
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (Secret), `TWILIO_NUMERO`, `APPEL_DESTINATAIRE`,
`SMS_DESTINATAIRE`, `SMS_SUPERVISION`, `SMS_EXPEDITEUR` (`MenuTroyes`). Redéployer après.

Webhook Twilio (Voice, « A call comes in », POST) :
`https://www.menuiserie-troyes10.fr/.netlify/functions/appel-entrant`

DNS Hostinger : `A @ → 75.2.60.5`, `CNAME www → <projet>.netlify.app`.

## Formulaire

Champs transmis : `nom`, `telephone`, `email`, `code_postal`, `prestation`,
`nombre_menuiseries`, `materiau`, `budget`, `delai`, `message`, plus les 6 champs
de preuve du consentement SMS. Si le libellé de la case SMS change, incrémenter
`CONSENT_VERSION` dans le script d'`index.html`.
