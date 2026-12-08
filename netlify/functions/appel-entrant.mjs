/* =========================================================================
   APPEL ENTRANT — renvoi vers le téléphone de l'artisan
   =========================================================================

   Quand quelqu'un compose le numéro affiché sur le site, Twilio ne sait pas
   quoi en faire : il interroge cette fonction, qui lui répond « fais sonner
   ce téléphone-là ».

   À RENSEIGNER DANS TWILIO
   Console > Phone Numbers > ton numéro > Voice > "A call comes in" :
     Webhook, POST,
     https://www.menuiserie-troyes10.fr/.netlify/functions/appel-entrant

   On vise l'adresse directe de la fonction, sans passer par /api/ : la
   signature de sécurité porte sur l'adresse exacte, et une réécriture
   intermédiaire la ferait échouer.
   ========================================================================= */

import {
  normaliserNumero, signatureValide, urlPublique, lireFormulaire, twiml
} from './lib/twilio.mjs';

export default async (request) => {
  const env = process.env;

  /* --- Lecture de la requête ---------------------------------------------- */
  const donnees = await lireFormulaire(request);

  /* --- Contrôle de la signature -------------------------------------------
     Choix assumé : si la signature est invalide, on ENREGISTRE l'anomalie
     mais on laisse quand même passer l'appel.

     Pourquoi : un appel frauduleux coûte deux centimes de renvoi, alors
     qu'un appel légitime bloqué par une erreur de configuration coûte un
     chantier à plusieurs milliers d'euros. Le rapport de risque est sans
     appel. La fonction appel-fin, elle, qui envoie des SMS payants, refuse
     strictement les requêtes non signées. */
  const signee = signatureValide(
    urlPublique(request),
    donnees,
    request.headers.get('x-twilio-signature'),
    env.TWILIO_AUTH_TOKEN
  );
  if (!signee) {
    console.warn('Appel entrant sans signature Twilio valide — laisse passer, a surveiller.');
  }

  /* --- Vers quel téléphone renvoyer ? --------------------------------------
     APPEL_DESTINATAIRE contient ton portable au début, celui de l'artisan
     ensuite. Changer cette variable suffit à rediriger tout le flux : c'est
     ce qui te garde la main si l'artisan part. */
  const destinataire = normaliserNumero(env.APPEL_DESTINATAIRE);
  const numeroAffiche = normaliserNumero(env.TWILIO_NUMERO);

  if (!destinataire) {
    console.error('APPEL_DESTINATAIRE absent ou invalide : appel impossible a router.');
    return twiml(
      '<Say language="fr-FR" voice="Polly.Lea">' +
      'Nous rencontrons un probleme technique. Merci de renouveler votre appel ' +
      'dans quelques instants.' +
      '</Say><Hangup/>'
    );
  }

  /* --- Adresse de la fonction appelée à la fin de l'appel ------------------ */
  const urlFin = new URL(urlPublique(request));
  urlFin.pathname = urlFin.pathname.replace(/appel-entrant$/, 'appel-fin');

  /* --- La consigne donnée à Twilio -----------------------------------------
     answerOnBridge : l'appelant entend la sonnerie réelle, et n'est facture
                      qu'a partir du decroche.
     timeout 25     : on laisse sonner 25 secondes avant de considerer
                      l'appel comme manque.
     record         : aucun enregistrement. C'est un engagement ecrit dans
                      la convention avec l'artisan, et cela nous dispense de
                      toute la procedure CNIL (annonce vocale, conservation).
     callerId       : l'appelant affiche est notre numero Twilio, pas celui
                      du prospect, que Twilio n'a pas le droit d'usurper.
                      Le numero du prospect part par SMS en cas d'appel
                      manque, via la fonction appel-fin. */
  const dial =
    `<Dial answerOnBridge="true" timeout="25" record="do-not-record"` +
    (numeroAffiche ? ` callerId="${numeroAffiche}"` : '') +
    ` action="${urlFin.toString()}" method="POST">` +
    `<Number>${destinataire}</Number>` +
    `</Dial>`;

  return twiml(dial);
};
