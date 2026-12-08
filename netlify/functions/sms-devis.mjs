/* =========================================================================
   ALERTE SMS À CHAQUE DEMANDE DE DEVIS
   =========================================================================

   Appelée par index.html juste après l'envoi réussi du formulaire, en
   « tire et oublie » : si le SMS échoue, le visiteur ne voit rien, sa
   demande est déjà partie par e-mail via Web3Forms.

   ADRESSE : /api/sms-devis (réécriture déclarée dans netlify.toml).
   Celle-ci passe bien par /api/, contrairement aux webhooks Twilio : ce
   n'est pas Twilio qui l'appelle, mais notre propre page, et aucune
   signature n'est en jeu.

   HISTORIQUE : cette fonction passait par Brevo jusqu'au 07/11/2026.
   Brevo exige un « addon » SMS transactionnel distinct des crédits de
   campagne, impossible à activer sans passer par leur support. Tout est
   désormais chez Twilio, qui sert aussi à la téléphonie : un fournisseur,
   une facture, un jeu d'identifiants.
   ========================================================================= */

import { court, envoyerSms } from './lib/twilio.mjs';

export default async (request) => {
  const env = process.env;

  if (request.method !== 'POST') {
    return new Response('Methode non autorisee', { status: 405 });
  }

  /* --- Lecture de la demande ------------------------------------------------ */
  let donnees;
  try {
    donnees = await request.json();
  } catch {
    return Response.json({ envoye: false, raison: 'corps-illisible' }, { status: 400 });
  }

  /* --- Filtres anti-abus -----------------------------------------------------
     a) le pot de miel : un champ invisible que seuls les robots remplissent ;
     b) les champs obligatoires du vrai formulaire doivent être présents. */
  if (donnees.botcheck) {
    return Response.json({ envoye: false, raison: 'robot' });
  }
  if (!donnees.nom || !donnees.telephone) {
    return Response.json({ envoye: false, raison: 'champs-manquants' }, { status: 400 });
  }

  /* --- Composition du message ------------------------------------------------
     Sans accent et sous 160 caractères : un seul SMS facturé.
     Les champs de qualification (nombre de menuiseries, budget, code postal)
     sont inclus : ce sont eux qui disent à l'artisan si ça vaut le
     déplacement. Le nombre passe en premier, c'est lui qui prédit le montant. */
  const message = [
    'Devis ' + court(donnees.prestation, 26),
    court(donnees.nom, 22),
    court(donnees.telephone, 20),
    donnees.nombre_menuiseries ? court(donnees.nombre_menuiseries, 20) + ' menuis.' : '',
    court(donnees.budget, 22),
    court(donnees.code_postal, 5)
  ].filter(Boolean).join(' | ').slice(0, 155);

  /* --- Envoi à l'artisan, et à toi si SMS_SUPERVISION est renseigné ---------- */
  const destinataires = [env.SMS_DESTINATAIRE, env.SMS_SUPERVISION].filter(Boolean);

  if (destinataires.length === 0) {
    console.warn('SMS non envoye : SMS_DESTINATAIRE absent.');
    return Response.json({ envoye: false, raison: 'configuration-absente' });
  }

  const resultats = await Promise.all(
    destinataires.map((d) => envoyerSms({ destinataire: d, message, env }))
  );

  return Response.json({ envoye: resultats.some((r) => r.envoye) });
};
