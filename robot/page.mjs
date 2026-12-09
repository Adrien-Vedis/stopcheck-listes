// La page d'accueil du site : où en est l'entretien des listes. Du texte, rien d'autre.

const ECHAPPEMENTS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const texte = (v) => String(v).replace(/[&<>"']/g, (c) => ECHAPPEMENTS[c]);

/** « 2026-12-08 » -> « 8 décembre 2026 ». */
export function enClair(jour) {
  return new Date(`${jour}T00:00:00Z`).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/** Ce que l'on sait, dit sans juger : une adresse retirée n'est pas une adresse douteuse. */
export function motifEnClair(retrait) {
  if (retrait.motif === 'reenregistre') {
    const quand = retrait.creeDeNouveau ? ` le ${enClair(retrait.creeDeNouveau)}` : '';
    return `Ce nom de site a été enregistré de nouveau${quand}, après notre vérification. Nous ne savons pas à qui il appartient aujourd'hui.`;
  }
  return "Ce nom de site n'existe plus.";
}

/**
 * @param nom             nom de l'extension
 * @param version         version de la liste publiée
 * @param dernierControle « AAAA-MM-JJ », ou `null` si le robot n'a encore jamais contrôlé
 * @param nbAdresses      nombre d'adresses dans la liste publiée
 * @param bilan           ce que le dernier contrôle a vu (facultatif)
 * @param retraits        retraits en cours
 * @param pages           fichiers publiés à côté (politique de confidentialité…)
 */
export function pageEtat({ nom, version, dernierControle, bilan, nbAdresses, retraits, pages = [] }) {
  const lignes = retraits.map(
    (r) =>
      `      <tr><td>${texte(r.domaine)}</td><td>${texte(enClair(r.le))}</td><td>${texte(motifEnClair(r))}</td></tr>`,
  );
  const tableau = retraits.length
    ? `    <table>
      <thead><tr><th>Adresse</th><th>Retirée le</th><th>Pourquoi</th></tr></thead>
      <tbody>
${lignes.join('\n')}
      </tbody>
    </table>
    <p>Une adresse retirée n'est pas jugée : elle n'est simplement plus vérifiée. Elle revient dans la liste quand une personne l'a vérifiée de nouveau.</p>`
    : '    <p>Aucune adresse n\'a été retirée.</p>';
  const confidentialite = pages.includes('confidentialite.html')
    ? '\n    <p><a href="confidentialite.html">Politique de confidentialité de l\'extension</a></p>'
    : '';
  const controle = dernierControle
    ? `Dernier contrôle des adresses : <strong>${texte(enClair(dernierControle))}</strong>.`
    : "Les adresses n'ont pas encore été contrôlées par le robot.";
  const vu = dernierControle && bilan
    ? `
    <p>Ce jour-là : ${bilan.presentes} noms trouvés dans l'annuaire d'Internet sur ${bilan.adresses} ; date d'enregistrement donnée par un registre pour ${bilan.dates} d'entre eux.</p>`
    : '';

  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="robots" content="noindex">
  <title>${texte(nom)} — entretien des listes</title>
  <style>
    body { font: 1.2rem/1.6 system-ui, sans-serif; max-width: 46rem; margin: 2rem auto; padding: 0 1rem; color: #1b1b1b; background: #fff; }
    h1 { font-size: 1.7rem; }
    h2 { font-size: 1.35rem; margin-top: 2rem; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #767676; padding: 0.5rem; text-align: left; vertical-align: top; }
    a { color: #0b4f9e; }
  </style>
</head>
<body>
  <main>
    <h1>${texte(nom)} — entretien des listes</h1>
    <p>L'extension « ${texte(nom)} » reconnaît les sites officiels grâce à une liste d'adresses vérifiées à la main. Chaque semaine, un robot regarde si ces adresses existent toujours et si leur nom n'a pas été enregistré de nouveau. Il retire celles dont on ne peut plus être sûr. Il n'ajoute jamais rien.</p>
    <p>${controle}</p>${vu}
    <p>Liste publiée : version ${texte(version)}, ${nbAdresses} adresses. <a href="listes.json">Fichier de la liste</a></p>

    <h2>Adresses retirées par le robot</h2>
${tableau}
${confidentialite}
  </main>
</body>
</html>
`;
}
