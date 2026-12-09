// La page d'accueil du site : où en est l'entretien des listes. Du texte et trois chiffres,
// aux couleurs de l'extension (les mêmes que dans sa charte, écrites ici en clair : ce dossier
// est publié seul).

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
  const chiffres = [
    [nbAdresses, 'adresses dans la liste'],
    ...(dernierControle && bilan ? [[bilan.presentes, 'retrouvées au dernier contrôle']] : []),
    [retraits.length, retraits.length > 1 ? 'adresses retirées' : 'adresse retirée'],
  ]
    .map(([nombre, quoi]) => `      <li><strong>${texte(nombre)}</strong> ${quoi}</li>`)
    .join('\n');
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
    :root { color-scheme: light dark; }
    body { margin: 0; padding: 28px 16px 64px; font: 1.2rem/1.6 system-ui, 'Segoe UI', Roboto, sans-serif; color: #2a3147; background: #f5eee2; }
    .marque { display: flex; align-items: center; justify-content: center; gap: 10px; max-width: 46rem; margin: 0 auto 20px; color: #18203a; font-weight: 700; }
    main { max-width: 46rem; margin: 0 auto; padding: 28px 32px 32px; border: 1px solid #e6dccb; border-radius: 28px; background: #fffdf8; box-sizing: border-box; }
    h1, h2, h3, strong { color: #18203a; }
    h1 { margin-top: 0; font-size: 1.7rem; line-height: 1.25; }
    h2 { font-size: 1.35rem; margin-top: 2rem; }
    a { color: #1f2d5c; text-underline-offset: 3px; }
    .logo-fond { fill: #1f2d5c; stroke: #1f2d5c; }
    .logo-verre { stroke: #fffdf8; }
    .logo-manche { stroke: #f6b73c; }
    .chiffres { display: flex; flex-wrap: wrap; gap: 12px; margin: 1.4rem 0; padding: 0; list-style: none; }
    .chiffres li { flex: 1 1 9rem; padding: 14px 18px; border-radius: 18px; background: #f6efe2; line-height: 1.3; }
    .chiffres strong { display: block; font-size: 2rem; line-height: 1.1; }
    table { border-collapse: collapse; width: 100%; }
    th, td { border: 1px solid #857c6b; padding: 0.5rem; text-align: left; vertical-align: top; }
    th { background: #f6efe2; color: #18203a; }
    @media (max-width: 600px) { main { padding: 20px 18px 24px; border-radius: 22px; } }
    @media (prefers-color-scheme: dark) {
      body { color: #e6dfd2; background: #111528; }
      main { border-color: #333a5a; background: #1a2038; }
      .marque, h1, h2, h3, strong, a { color: #f7f1e6; }
      .logo-fond { fill: #f7f1e6; stroke: #f7f1e6; }
      .logo-verre { stroke: #1a2038; }
      .logo-manche { stroke: #8a4300; }
      .chiffres li, th { background: #232a47; }
      th { color: #f7f1e6; }
      th, td { border-color: #8a8c9d; }
    }
  </style>
</head>
<body>
  <header class="marque"><svg viewBox="0 0 24 24" width="30" height="30" aria-hidden="true"><path class="logo-fond" d="M7.86 2h8.28L22 7.86v8.28L16.14 22H7.86L2 16.14V7.86z" stroke-width="2.2" stroke-linejoin="round"/><circle class="logo-verre" cx="10.7" cy="10.7" r="4.2" fill="none" stroke-width="2.1"/><path class="logo-manche" d="M14.3 14.3l3.3 3.3" fill="none" stroke-width="2.5" stroke-linecap="round"/></svg>${texte(nom)}</header>
  <main>
    <h1>Entretien des listes</h1>
    <p>L'extension « ${texte(nom)} » reconnaît les sites officiels grâce à une liste d'adresses vérifiées à la main. Chaque semaine, un robot regarde si ces adresses existent toujours et si leur nom n'a pas été enregistré de nouveau. Il retire celles dont on ne peut plus être sûr. Il n'ajoute jamais rien.</p>
    <ul class="chiffres">
${chiffres}
    </ul>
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
