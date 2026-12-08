/* =========================================================================
   OUTILS PARTAGÉS TWILIO
   =========================================================================

   Ce fichier n'est pas une fonction : il est rangé dans lib/, donc Netlify
   ne lui attribue aucune adresse publique. Il sert de boîte à outils aux
   trois fonctions voisines (appel-entrant, appel-fin, sms-devis).

   VARIABLES D'ENVIRONNEMENT UTILISÉES
   (Netlify > Site configuration > Environment variables)

     TWILIO_ACCOUNT_SID    commence par AC...   — type Secret
     TWILIO_AUTH_TOKEN     le jeton d'API       — type Secret
     TWILIO_NUMERO         le numéro acheté, ex. +33353350004
     APPEL_DESTINATAIRE    le portable qui doit sonner, ex. 0612345678
     SMS_DESTINATAIRE      le portable de l'artisan pour les alertes SMS
     SMS_SUPERVISION       ton propre portable (facultatif, copie des alertes)
     SMS_EXPEDITEUR        le nom affiché à la réception, 11 car. max

   Aucune de ces valeurs ne doit jamais figurer dans le dépôt.
   ========================================================================= */

import crypto from 'node:crypto';

/* --- Met un numéro français au format international attendu par Twilio ----
   Twilio veut le format E.164 AVEC le plus : +33612345678.
   (Brevo le voulait sans le plus — c'est la seule différence notable.) */
export function normaliserNumero(brut) {
  if (!brut) return null;

  let n = String(brut).replace(/[^\d]/g, '');

  if (n.startsWith('0033')) n = n.slice(2);          // 0033612345678
  else if (n.startsWith('33') && n.length === 11) {} // déjà 33612345678
  else if (n.startsWith('0')) n = '33' + n.slice(1); // 0612345678
  else if (n.length === 9) n = '33' + n;             // 612345678

  // Fixe ou mobile français : 33 suivi de 9 chiffres, le premier non nul.
  return /^33[1-9]\d{8}$/.test(n) ? '+' + n : null;
}

/* --- Retire les accents ---------------------------------------------------
   Un SMS sans accent tient sur 160 caractères et compte pour un seul SMS.
   Avec accents, la limite tombe à 70 : le message serait facturé double. */
export function sansAccent(texte) {
  return String(texte || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .trim();
}

/* --- Raccourcit un champ en gardant le message lisible -------------------- */
export function court(valeur, max) {
  const v = sansAccent(valeur);
  return v.length > max ? v.slice(0, max - 1) + '.' : v;
}

/* =========================================================================
   VÉRIFICATION DE LA SIGNATURE TWILIO
   =========================================================================

   Nos fonctions sont des adresses publiques : n'importe qui peut leur
   envoyer une requête. Sans contrôle, un robot pourrait déclencher des
   envois de SMS à répétition, à nos frais.

   Twilio signe donc chaque appel : il calcule une empreinte à partir de
   l'adresse appelée, des paramètres envoyés et de notre jeton secret, et
   la place dans l'en-tête X-Twilio-Signature. Comme nous seuls connaissons
   le jeton, nous pouvons refaire le calcul et comparer.

   Recette officielle : HMAC-SHA1(jeton, URL + concaténation des paires
   clé+valeur triées par clé), encodé en base64.
   ========================================================================= */
export function signatureValide(url, parametres, signatureRecue, jeton) {
  if (!signatureRecue || !jeton) return false;

  // Les clés sont triées par ordre alphabétique, puis clé et valeur
  // sont collées bout à bout, sans séparateur.
  const donnees = Object.keys(parametres)
    .sort()
    .reduce((acc, cle) => acc + cle + parametres[cle], url);

  const attendue = crypto
    .createHmac('sha1', jeton)
    .update(Buffer.from(donnees, 'utf-8'))
    .digest('base64');

  // Comparaison à temps constant : évite de révéler la signature
  // attendue par le temps de réponse.
  const a = Buffer.from(attendue);
  const b = Buffer.from(signatureRecue);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/* --- Reconstruit l'adresse exacte que Twilio a appelée ---------------------
   La signature porte sur cette adresse : au moindre écart (http au lieu de
   https, www oublié), la vérification échoue. On la reconstruit donc à
   partir des en-têtes transmis par Netlify. */
export function urlPublique(request) {
  const u = new URL(request.url);
  const hote = request.headers.get('x-forwarded-host') || request.headers.get('host');
  if (hote) u.host = hote;
  u.protocol = 'https:';
  return u.toString();
}

/* --- Lit un corps de requête au format formulaire -------------------------
   Twilio envoie ses webhooks en application/x-www-form-urlencoded,
   jamais en JSON. */
export async function lireFormulaire(request) {
  const texte = await request.text();
  const params = new URLSearchParams(texte);
  const objet = {};
  for (const [cle, valeur] of params) objet[cle] = valeur;
  return objet;
}

/* =========================================================================
   ENVOI D'UN SMS
   =========================================================================

   Appel direct à l'API REST de Twilio, sans bibliothèque à installer.
   L'authentification est un simple Basic Auth : identifiant = Account SID,
   mot de passe = Auth Token.

   L'expéditeur est un nom alphanumérique (« MenuTroyes ») et non un numéro,
   parce que les numéros fixes français achetés chez Twilio ne savent pas
   envoyer de SMS. Conséquence : le destinataire ne peut pas répondre au
   SMS — ce n'est pas gênant, il doit rappeler le client, pas nous.
   ========================================================================= */
export async function envoyerSms({ destinataire, message, env }) {
  const sid    = env.TWILIO_ACCOUNT_SID;
  const jeton  = env.TWILIO_AUTH_TOKEN;
  const depuis = (env.SMS_EXPEDITEUR || 'MenuTroyes').slice(0, 11);

  const vers = normaliserNumero(destinataire);
  if (!sid || !jeton || !vers) {
    console.warn('SMS non envoye : identifiants Twilio ou destinataire manquant.');
    return { envoye: false, raison: 'configuration-absente' };
  }

  const corps = new URLSearchParams({
    To: vers,
    From: depuis,
    Body: sansAccent(message).slice(0, 320) // 2 SMS maximum
  });

  try {
    const reponse = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
      {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(`${sid}:${jeton}`).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: corps
      }
    );

    if (!reponse.ok) {
      console.error('Twilio a refuse le SMS :', reponse.status, await reponse.text());
      return { envoye: false, raison: 'refus-twilio' };
    }

    return { envoye: true };

  } catch (erreur) {
    console.error('Echec de l appel a Twilio :', erreur);
    return { envoye: false, raison: 'erreur-reseau' };
  }
}

/* --- Réponse TwiML --------------------------------------------------------
   TwiML est le petit langage XML par lequel on dicte à Twilio ce qu'il doit
   faire de l'appel en cours : faire sonner un numéro, parler, raccrocher. */
export function twiml(contenu) {
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?>\n<Response>${contenu}</Response>`,
    { headers: { 'Content-Type': 'text/xml; charset=utf-8' } }
  );
}
