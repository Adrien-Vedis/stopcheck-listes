// Le robot d'entretien des listes.
//
// Chaque semaine (voir .github/workflows/entretien.yml), il demande pour chaque adresse des listes :
//   - à l'annuaire d'Internet (DNS) : ce nom existe-t-il encore ?
//   - au registre des noms de sites (RDAP) : quand ce nom a-t-il été enregistré ?
// Il n'ouvre aucun site. Puis il prépare le dossier à publier : la liste, moins les adresses
// retirées. Les règles de retrait sont dans decisions.mjs.
//
//   node robot/entretien.mjs                    contrôle complet
//   node robot/entretien.mjs --sans-controle    prépare seulement le dossier à publier
// Pour les essais :
//   --etat <fichier>          autre fichier d'état (celui du dépôt n'est pas touché)
//   --sortie <dossier>        autre dossier de sortie
//   --date AAAA-MM-JJ         faire comme si l'on était ce jour-là
//   --observations <fichier>  ne rien demander au réseau : lire les réponses dans ce fichier
//                             ({ "exemple.fr": { "dns": "absent", "cree": null } } ; les autres
//                             adresses sont tenues pour présentes)
//
// Code de sortie 1 : le robot s'est arrêté sans rien changer, et quelqu'un doit regarder.

import dns from 'node:dns/promises';
import { appendFile, copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  adressesDe,
  appliquerRetraits,
  decider,
  estJour,
  etatVide,
  lireCreation,
  lireEtat,
  reconcilier,
} from './decisions.mjs';
import { analyserDomaine, controlerListeDistante, validerListes } from './moteur.genere.mjs';
import { motifEnClair, pageEtat } from './page.mjs';

const racine = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// ------------------------------------------------------------------ options

const arguments_ = process.argv.slice(2);
const option = (nom) => {
  const i = arguments_.indexOf(nom);
  return i >= 0 ? arguments_[i + 1] : undefined;
};
const sansControle = arguments_.includes('--sans-controle');
const fichierEtat = path.resolve(option('--etat') ?? path.join(racine, 'etat', 'etat.json'));
const dossierSortie = path.resolve(option('--sortie') ?? path.join(racine, '_site'));
const fichierObservations = option('--observations');
const aujourdhui = option('--date') ?? new Date().toISOString().slice(0, 10);

function arreter(message) {
  console.error(`\nARRÊT : ${message}\nRien n'a été modifié.`);
  process.exit(1);
}
if (!estJour(aujourdhui)) arreter(`date mal écrite : « ${aujourdhui} »`);

const lireJson = async (fichier) => JSON.parse(await readFile(fichier, 'utf8'));
const attendre = (ms) => new Promise((suite) => setTimeout(suite, ms));

// ------------------------------------------------------------------ réseau

/** Le robot se présente sans rien dire de l'éditeur ni des utilisateurs. */
const EN_TETES = {
  'user-agent': 'Mozilla/5.0 (compatible; controle-de-listes)',
  accept: 'application/rdap+json, application/json',
};
const DELAI_MS = 15_000;
/** Pause entre deux questions au même registre : on ne le bouscule pas. */
const PAUSE_MS = 300;
const NOMS_EN_PARALLELE = 12;
/** Après autant d'échecs de suite, le registre ne veut pas répondre aujourd'hui. */
const ECHECS_DE_SUITE_MAX = 5;
/** Un registre qui ralentit ses réponses ne doit pas retenir le robot : le reste attendra la semaine suivante. */
const TEMPS_PAR_REGISTRE_MS = 30 * 60_000;

/** Trois annuaires indépendants : celui de la machine, et deux annuaires publics. */
function creerAnnuaires() {
  return [null, '1.1.1.1', '8.8.8.8'].map((adresse) => {
    const annuaire = new dns.Resolver({ timeout: 4000, tries: 2 });
    if (adresse) annuaire.setServers([adresse]);
    return annuaire;
  });
}

async function demanderAnnuaire(annuaire, nom) {
  try {
    await annuaire.resolveNs(nom);
    return 'present';
  } catch (erreur) {
    // « Le nom existe, mais pas ce renseignement » : il existe.
    if (erreur.code === 'ENODATA') return 'present';
    // Seule réponse qui dit « ce nom n'existe pas ».
    if (erreur.code === 'ENOTFOUND') return 'absent';
    return 'sans_reponse';
  }
}

/** Présent dès qu'un annuaire le trouve. Absent seulement si deux annuaires le disent. */
async function existence(annuaires, nom) {
  const reponses = await Promise.all(annuaires.map((a) => demanderAnnuaire(a, nom)));
  if (reponses.includes('present')) return 'present';
  return reponses.filter((r) => r === 'absent').length >= 2 ? 'absent' : 'sans_reponse';
}

/** Extension d'adresse (« fr ») -> adresse de son registre. */
async function annuaireDesRegistres() {
  const table = new Map();
  try {
    const reponse = await fetch('https://data.iana.org/rdap/dns.json', {
      headers: EN_TETES,
      signal: AbortSignal.timeout(DELAI_MS),
    });
    if (!reponse.ok) throw new Error(String(reponse.status));
    const annuaire = await reponse.json();
    if (!Array.isArray(annuaire.services) || annuaire.services.length < 100) throw new Error('incomplet');
    for (const [extensions, adresses] of annuaire.services) {
      const adresse = adresses.find((a) => a.startsWith('https://'));
      if (!adresse) continue;
      for (const e of extensions) table.set(e.toLowerCase(), adresse.endsWith('/') ? adresse : `${adresse}/`);
    }
    return { table, origine: `annuaire de l'IANA du ${String(annuaire.publication).slice(0, 10)}` };
  } catch {
    // L'annuaire officiel ne répond pas : la copie rangée à côté du robot fait l'affaire.
    const copie = await lireJson(path.join(racine, 'robot', 'rdap.json'));
    for (const [adresse, extensions] of Object.entries(copie.serveurs)) {
      if (adresse.startsWith('https://')) for (const e of extensions) table.set(e, adresse);
    }
    return { table, origine: `copie de l'annuaire du ${String(copie.publication).slice(0, 10)}` };
  }
}

/** Date d'enregistrement d'un nom, `null` si le registre ne la donne pas, `undefined` sans réponse. */
async function demanderRegistre(base, nom, dejaAttendu = false) {
  try {
    const reponse = await fetch(`${base}domain/${encodeURIComponent(nom)}`, {
      headers: EN_TETES,
      signal: AbortSignal.timeout(DELAI_MS),
    });
    if (reponse.status === 429 && !dejaAttendu) {
      await reponse.body?.cancel();
      const demande = Number(reponse.headers.get('retry-after'));
      await attendre(Math.min(Number.isFinite(demande) && demande > 0 ? demande : 10, 30) * 1000);
      return demanderRegistre(base, nom, true);
    }
    if (reponse.status === 404) {
      await reponse.body?.cancel();
      return null;
    }
    if (!reponse.ok) {
      await reponse.body?.cancel();
      return undefined;
    }
    return lireCreation(await reponse.json(), aujourdhui);
  } catch {
    return undefined;
  }
}

/** Interroge chaque registre à son rythme, plusieurs registres à la fois. */
async function datesDEnregistrement(noms, table) {
  const parRegistre = new Map();
  for (const nom of noms) {
    const base = table.get(nom.slice(nom.lastIndexOf('.') + 1));
    if (base) parRegistre.set(base, [...(parRegistre.get(base) ?? []), nom]);
  }
  const dates = new Map();
  let sansReponse = 0;
  await Promise.all(
    [...parRegistre].map(async ([base, liste]) => {
      let echecs = 0;
      let arret = null;
      const debut = Date.now();
      for (const nom of liste) {
        if (!arret && echecs >= ECHECS_DE_SUITE_MAX) arret = 'il ne répond plus';
        if (!arret && Date.now() - debut > TEMPS_PAR_REGISTRE_MS) arret = 'il répond trop lentement';
        if (arret) {
          sansReponse++;
          continue;
        }
        const date = await demanderRegistre(base, nom);
        if (date === undefined) {
          echecs++;
          sansReponse++;
        } else {
          echecs = 0;
          if (date) dates.set(nom, date);
        }
        await attendre(PAUSE_MS);
      }
      if (arret) console.log(`Registre ${base} : ${arret}, le reste de ses noms attendra le prochain contrôle.`);
    }),
  );
  return { dates, interroges: [...parRegistre.values()].flat().length, sansReponse };
}

async function observer(adresses) {
  /** Le nom acheté auprès d'un registre : « amazon.co.uk », « mediaroom.com » pour « tripadvisor.mediaroom.com ». */
  const nomEnregistre = new Map(adresses.map((a) => [a.domaine, analyserDomaine(a.domaine)?.domaineIcann ?? null]));

  const annuaires = creerAnnuaires();
  const presence = new Map();
  let curseur = 0;
  await Promise.all(
    Array.from({ length: NOMS_EN_PARALLELE }, async () => {
      while (curseur < adresses.length) {
        const { domaine } = adresses[curseur++];
        presence.set(domaine, await existence(annuaires, domaine));
      }
    }),
  );

  const { table, origine } = await annuaireDesRegistres();
  const noms = [...new Set([...nomEnregistre.values()].filter(Boolean))];
  const { dates, interroges, sansReponse } = await datesDEnregistrement(noms, table);
  console.log(
    `Registres (${origine}) : ${interroges} noms demandés, ${dates.size} dates reçues, ${sansReponse} sans réponse, ` +
      `${noms.length - interroges} sans registre interrogeable.`,
  );

  const observations = new Map();
  for (const { domaine } of adresses) {
    observations.set(domaine, { dns: presence.get(domaine), cree: dates.get(nomEnregistre.get(domaine)) ?? null });
  }
  return observations;
}

/** Pour les essais : les réponses sont lues dans un fichier, rien n'est demandé au réseau. */
async function observationsDEssai(adresses, fichier) {
  const donnees = await lireJson(path.resolve(fichier));
  return new Map(
    adresses.map(({ domaine }) => [domaine, { dns: 'present', cree: null, ...(donnees[domaine] ?? {}) }]),
  );
}

// ------------------------------------------------------------------ déroulement

const source = await lireJson(path.join(racine, 'source', 'listes.json'));
const defauts = validerListes(source).erreurs;
if (defauts.length) arreter(`la liste de départ est mal formée : ${defauts[0]}`);

let etatLu;
try {
  etatLu = lireEtat(await lireJson(fichierEtat));
} catch (erreur) {
  if (erreur.code !== 'ENOENT') arreter(erreur.message);
  etatLu = etatVide();
}

const adresses = adressesDe(source);
const { etat: etatAccorde, leves, oublies } = reconcilier(etatLu, adresses);
for (const r of leves) console.log(`De retour : ${r.domaine} (vérifiée de nouveau par une personne).`);
for (const r of oublies) console.log(`Oubliée : ${r.domaine} (elle n'est plus dans les listes).`);

let etat = etatAccorde;
const resume = [];
if (sansControle) {
  console.log('Pas de contrôle des adresses cette fois : préparation du dossier à publier.');
} else {
  console.log(`Contrôle du ${aujourdhui} : ${adresses.length} adresses.`);
  const observations = fichierObservations
    ? await observationsDEssai(adresses, fichierObservations)
    : await observer(adresses);
  const absentes = adresses.filter((a) => observations.get(a.domaine).dns === 'absent').length;
  const muettes = adresses.filter((a) => observations.get(a.domaine).dns === 'sans_reponse').length;
  console.log(`Annuaire d'Internet : noms présents ${adresses.length - absentes - muettes}, absents ${absentes}, sans réponse ${muettes}.`);

  const decision = decider({ adresses, etat, observations, aujourdhui });
  if (decision.alerte) arreter(decision.detail);
  etat = decision.etat;

  for (const r of decision.nouveaux) resume.push(`Retirée : ${r.domaine} (${r.qui}). ${motifEnClair(r)}`);
  for (const r of decision.requalifies) resume.push(`Déjà retirée : ${r.domaine}. ${motifEnClair(r)}`);
  for (const r of decision.retablis) resume.push(`De retour : ${r.domaine} (le nom existe de nouveau, sans avoir été enregistré de nouveau).`);
  for (const s of decision.surveilles) resume.push(`Sous surveillance : ${s.domaine} (${s.qui}), absente depuis le ${s.absentDepuis}, ${s.absences} constat(s).`);
  for (const ligne of resume) console.log(ligne);
  if (!resume.length) console.log('Rien à signaler.');
}

// --- La liste à publier, contrôlée comme l'extension la contrôlera.
const { listes: publiees, bilan } = appliquerRetraits(source, etat.retraits);
const rapport = validerListes(publiees);
if (rapport.erreurs.length) arreter(`la liste à publier serait mal formée : ${rapport.erreurs[0]}`);
const accueil = controlerListeDistante(publiees, source);
if (!accueil.ok) arreter(`l'extension refuserait la liste à publier : ${accueil.raison}`);
for (const nom of bilan.marques) console.log(`Marque sortie de la liste publiée : ${nom} (son site proposé n'est plus couvert).`);
for (const nom of bilan.sitesPublics) console.log(`Site public sorti de la liste publiée : ${nom}.`);
for (const nom of bilan.demarches) console.log(`Démarche sortie de la liste publiée : ${nom}.`);

// --- Écriture : l'état d'abord, puis le dossier à publier.
const texteEtat = JSON.stringify(etat, null, 2) + '\n';
let texteAvant = null;
try {
  texteAvant = await readFile(fichierEtat, 'utf8');
} catch {
  // Premier passage : le fichier n'existe pas encore.
}
if (texteAvant !== texteEtat) {
  await mkdir(path.dirname(fichierEtat), { recursive: true });
  await writeFile(fichierEtat, texteEtat);
}

let nom = 'StopCheck';
try {
  nom = (await lireJson(path.join(racine, 'source', 'produit.json'))).nom || nom;
} catch {
  // Sans ce fichier, le nom par défaut convient.
}
let pages = [];
try {
  pages = (await readdir(path.join(racine, 'pages'))).filter((f) => f.endsWith('.html')).sort();
} catch {
  // Pas de pages à publier à côté de la liste.
}

await rm(dossierSortie, { recursive: true, force: true });
await mkdir(dossierSortie, { recursive: true });
await writeFile(path.join(dossierSortie, 'listes.json'), JSON.stringify(publiees) + '\n');
for (const page of pages) await copyFile(path.join(racine, 'pages', page), path.join(dossierSortie, page));
const nbPubliees = adressesDe(publiees).length;
await writeFile(
  path.join(dossierSortie, 'index.html'),
  pageEtat({
    nom,
    version: publiees.version,
    dernierControle: etat.dernierControle,
    bilan: etat.bilan,
    nbAdresses: nbPubliees,
    retraits: etat.retraits,
    pages,
  }),
);

const bilanFinal =
  `Liste publiée : version ${publiees.version}, ${nbPubliees} adresses sur ${adresses.length}, ` +
  `${publiees.marques.length} marques, ${etat.retraits.length} adresse(s) retirée(s) en tout.`;
console.log(bilanFinal);

// Sur GitHub, le résumé s'affiche sur la page du passage du robot.
if (process.env.GITHUB_STEP_SUMMARY) {
  const lignes = [`### Entretien des listes du ${aujourdhui}`, '', bilanFinal, '', ...resume.map((l) => `- ${l}`)];
  await appendFile(process.env.GITHUB_STEP_SUMMARY, lignes.join('\n') + '\n');
}
