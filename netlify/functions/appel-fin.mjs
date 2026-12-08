/* =========================================================================
   FIN D'APPEL — journal et alerte sur appel manqué
   =========================================================================

   Twilio appelle cette fonction dès que la tentative de mise en relation
   est terminée, quelle qu'en soit l'issue. Elle fait trois choses :

     1. elle écrit une ligne de journal exploitable pour la facturation ;
     2. si l'artisan n'a pas décroché, elle envoie le numéro du prospect
        par SMS, pour qu'il soit rappelé ;
     3. elle dit un mot à l'appelant resté en ligne, plutôt que de lui
        raccrocher au nez.

   Elle n'est jamais renseignée nulle part à la main : c'est appel-entrant
   qui transmet son adresse à Twilio, dans l'attribut action du Dial.

   RÈGLE DE FACTURATION
   La convention avec l'artisan retient 45 secondes de conversation comme
   seuil d'un lead facturable. Le journal marque donc chaque ligne
   FACTURABLE ou NON-FACTURABLE, pour qu'aucun décompte ne soit à refaire
   à la main en fin de mois.
   ========================================================================= */

import {
  signatureValide, urlPublique, lireFormulaire, envoyerSms, twiml
} from './lib/twilio.mjs';

/* Durée minimale de conversation, en secondes, pour qu'un appel compte
   comme une demande de devis facturable. Doit rester aligné sur
   l'article 3 de la convention signée avec l'artisan menuisier partenaire
   (60 s dans la convention élagage ; à ajuster si la nouvelle dit autre chose). */
const SEUIL_FACTURABLE = 60;

export default async (request) => {
  const env = process.env;

  const donnees = await lireFormulaire(request);

  /* --- Contrôle strict de la signature -------------------------------------
     Contrairement à appel-entrant, ici on refuse tout ce qui n'est pas
     signé : cette fonction envoie des SMS, donc dépense de l'argent. Une
     adresse publique qui dépense doit être verrouillée. */
  const signee = signatureValide(
    urlPublique(request),
    donnees,
    request.headers.get('x-twilio-signature'),
    env.TWILIO_AUTH_TOKEN
  );
  if (!signee) {
    console.error('Requete refusee : signature Twilio absente ou invalide.');
    return new Response('Signature invalide', { status: 403 });
  }

  /* --- Ce que Twilio nous transmet ------------------------------------------
     From             le numéro du prospect
     DialCallStatus   completed | no-answer | busy | failed | canceled
     DialCallDuration durée de conversation en secondes (0 si non décroché) */
  const prospect = donnees.From || 'inconnu';
  const statut   = donnees.DialCallStatus || 'inconnu';
  const duree    = parseInt(donnees.DialCallDuration || '0', 10);

  const repondu    = statut === 'completed';
  const facturable = repondu && duree >= SEUIL_FACTURABLE;

  /* --- Ligne de journal ------------------------------------------------------
     Visible dans Netlify > Cloud compute > Functions > appel-fin.
     Format volontairement régulier, pour pouvoir être copié dans un
     tableur ou récupéré plus tard par un script. */
  console.log(
    [
      'APPEL',
      new Date().toISOString(),
      prospect,
      statut,
      duree + 's',
      facturable ? 'FACTURABLE' : 'NON-FACTURABLE'
    ].join(' | ')
  );

  /* --- Appel manqué : on prévient tout de suite ------------------------------
     C'est la partie qui rapporte le plus : un appel manqué dont le numéro
     est rappelé dans les dix minutes reste très souvent un chantier. Sans
     ce SMS, c'est un lead payé à Google et perdu. */
  if (!repondu) {
    const message =
      'APPEL MANQUE menuiserie-troyes10.fr - ' + prospect +
      ' - a rappeler rapidement';

    const destinataires = [env.SMS_DESTINATAIRE, env.SMS_SUPERVISION].filter(Boolean);
    await Promise.all(
      destinataires.map((d) => envoyerSms({ destinataire: d, message, env }))
    );
  }

  /* --- Ce qu'entend l'appelant -----------------------------------------------
     S'il y a eu conversation, l'appel est terminé des deux côtés : on
     raccroche simplement. Sinon, l'appelant est encore en ligne et mérite
     autre chose qu'un silence. */
  if (repondu) {
    return twiml('<Hangup/>');
  }

  return twiml(
    '<Say language="fr-FR" voice="Polly.Lea">' +
    'Nous sommes actuellement en intervention. ' +
    'Nous avons bien note votre numero et vous rappelons dans les plus brefs delais. ' +
    'Vous pouvez egalement demander un devis sur notre site. Merci de votre appel.' +
    '</Say><Hangup/>'
  );
};
