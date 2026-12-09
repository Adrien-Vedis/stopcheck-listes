// Les décisions du robot d'entretien des listes.
//
// Ce fichier ne touche ni au réseau ni aux fichiers : on lui donne les listes, ce que le robot
// avait noté la fois d'avant et ce qu'il vient d'observer, et il rend ce qu'il faut retirer.
// Tout se teste donc hors ligne.
//
// Deux faits, et deux seulement, font retirer une adresse :
//   1. « absent » : son nom n'existe plus dans l'annuaire d'Internet (DNS), à plusieurs
//      contrôles de suite étalés sur plusieurs jours ;
//   2. « reenregistre » : le registre des noms dit qu'il a été enregistré de nouveau après
//      notre vérification. Il a pu changer de mains.
// Un site lent, en panne, qui refuse les robots ou qui renvoie ailleurs n'est jamais retiré.
// Le robot n'ajoute jamais rien : une adresse n'entre dans les listes qu'après vérification
// par une personne.

export const REGLAGES = Object.freeze({
  /** Un nom absent doit l'être à au moins 3 contrôles, faits des jours différents… */
  absencesAvantRetrait: 3,
  /** …et depuis au moins 14 jours. */
  joursAvantRetrait: 14,
  /** Au-delà de ce nombre de retraits en une fois, ce n'est plus de l'entretien : on s'arrête. */
  retraitsMaxMinimum: 5,
  retraitsMaxPart: 0.02,
  /** Si l'annuaire ne répond pas pour plus de 30 % des noms, le contrôle ne vaut rien. */
  partSansReponseMax: 0.3,
  /** Marge pour les fuseaux horaires, entre la date du registre et la date de vérification. */
  margeJours: 1,
});

const JOUR_MS = 86_400_000;

export const estJour = (v) =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** Nombre de jours de `debut` à `fin` (deux dates « AAAA-MM-JJ »). */
export const joursEntre = (debut, fin) => Math.round((Date.parse(fin) - Date.parse(debut)) / JOUR_MS);

/** `a` est-elle plus tardive que `b`, de plus de `marge` jours ? */
const apres = (a, b, marge = 0) => joursEntre(b, a) > marge;

export function retraitsMax(nbAdresses, reglages = REGLAGES) {
  return Math.max(reglages.retraitsMaxMinimum, Math.ceil(nbAdresses * reglages.retraitsMaxPart));
}

// ------------------------------------------------------------------ registre des noms

/**
 * Lit la date d'enregistrement d'un nom dans la réponse d'un registre (protocole RDAP).
 * Rend « AAAA-MM-JJ », ou `null` si la date manque ou est invraisemblable.
 */
export function lireCreation(reponse, aujourdhui) {
  if (typeof reponse !== 'object' || reponse === null || !Array.isArray(reponse.events)) return null;
  for (const e of reponse.events) {
    if (typeof e !== 'object' || e === null) continue;
    if (typeof e.eventAction !== 'string' || e.eventAction.trim().toLowerCase() !== 'registration') continue;
    if (typeof e.eventDate !== 'string') return null;
    const date = Date.parse(e.eventDate);
    if (Number.isNaN(date)) return null;
    if (date > Date.parse(aujourdhui) + 2 * JOUR_MS || date < Date.UTC(1985, 0, 1)) return null;
    return new Date(date).toISOString().slice(0, 10);
  }
  return null;
}

// ------------------------------------------------------------------ ce que le robot retient

export function etatVide() {
  return { format: 1, dernierControle: null, domaines: {}, retraits: [] };
}

/**
 * Contrôle le fichier d'état relu. Un état abîmé n'est jamais remplacé par un état vide :
 * le robot oublierait ce qu'il a retiré. Il s'arrête, et quelqu'un doit regarder.
 */
export function lireEtat(brut) {
  const defaut = (message) => new Error(`Fichier d'état illisible : ${message}`);
  if (typeof brut !== 'object' || brut === null || Array.isArray(brut)) throw defaut('ce n\'est pas un objet');
  if (brut.format !== 1) throw defaut('format inconnu');
  if (brut.dernierControle !== null && !estJour(brut.dernierControle)) throw defaut('« dernierControle »');
  if (typeof brut.domaines !== 'object' || brut.domaines === null || Array.isArray(brut.domaines)) throw defaut('« domaines »');
  for (const [domaine, fiche] of Object.entries(brut.domaines)) {
    if (typeof fiche !== 'object' || fiche === null) throw defaut(`fiche de « ${domaine} »`);
    for (const cle of ['cree', 'absentDepuis', 'dernierConstat']) {
      if (fiche[cle] !== undefined && !estJour(fiche[cle])) throw defaut(`« ${cle} » de « ${domaine} »`);
    }
    if (fiche.absences !== undefined && !(Number.isInteger(fiche.absences) && fiche.absences > 0)) {
      throw defaut(`« absences » de « ${domaine} »`);
    }
  }
  if (!Array.isArray(brut.retraits)) throw defaut('« retraits »');
  for (const r of brut.retraits) {
    const bon =
      typeof r === 'object' && r !== null && typeof r.domaine === 'string' && r.domaine !== '' &&
      estJour(r.le) && (r.motif === 'absent' || r.motif === 'reenregistre') &&
      (r.cree === undefined || estJour(r.cree)) && (r.creeDeNouveau === undefined || estJour(r.creeDeNouveau));
    if (!bon) throw defaut(`retrait mal écrit (${JSON.stringify(r).slice(0, 80)})`);
  }
  if (brut.bilan !== undefined) {
    const nombres = ['adresses', 'presentes', 'absentes', 'sansReponse', 'dates'];
    const bon =
      typeof brut.bilan === 'object' && brut.bilan !== null &&
      nombres.every((cle) => Number.isInteger(brut.bilan[cle]) && brut.bilan[cle] >= 0);
    if (!bon) throw defaut('« bilan »');
  }
  return ranger(brut);
}

/** Toujours le même ordre : le fichier d'état ne change que si son contenu change. */
function ranger(etat) {
  const domaines = Object.fromEntries(
    Object.entries(etat.domaines)
      .filter(([, fiche]) => Object.keys(fiche).length > 0)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const retraits = [...etat.retraits].sort((a, b) => (a.le + a.domaine < b.le + b.domaine ? -1 : 1));
  return {
    format: 1,
    dernierControle: etat.dernierControle,
    ...(etat.bilan ? { bilan: etat.bilan } : {}),
    domaines,
    retraits,
  };
}

// ------------------------------------------------------------------ les adresses à surveiller

/**
 * Toutes les adresses des listes, une fois chacune.
 * `verifieLe` : le jour où une personne a vérifié l'adresse (les sites connus n'en ont pas).
 */
export function adressesDe(listes) {
  const vues = new Map();
  const ajouter = (domaine, groupe, qui, verifieLe) => {
    if (vues.has(domaine)) return;
    vues.set(domaine, { domaine, groupe, qui, ...(estJour(verifieLe) ? { verifieLe } : {}) });
  };
  for (const m of listes.marques) for (const d of m.domaines) ajouter(d, 'marque', m.nom, m.verifieLe);
  for (const d of listes.etat.domaines) ajouter(d.domaine, 'etat', d.nom, d.verifieLe);
  for (const d of listes.sitesConnus) ajouter(d, 'connu', d);
  return [...vues.values()];
}

/**
 * Remet l'état d'accord avec les listes telles qu'elles sont aujourd'hui :
 * - un retrait tombe quand une personne a vérifié l'adresse de nouveau, après le retrait ;
 * - ce qui concerne une adresse sortie des listes est oublié.
 */
export function reconcilier(etat, adresses) {
  const parDomaine = new Map(adresses.map((a) => [a.domaine, a]));
  const leves = [];
  const oublies = [];
  const retraits = [];
  for (const r of etat.retraits) {
    const adresse = parDomaine.get(r.domaine);
    if (!adresse) oublies.push(r);
    else if (adresse.verifieLe && apres(adresse.verifieLe, r.le)) leves.push(r);
    else retraits.push(r);
  }
  const repartis = new Set(leves.map((r) => r.domaine));
  const domaines = Object.fromEntries(
    Object.entries(etat.domaines).filter(([d]) => parDomaine.has(d) && !repartis.has(d)),
  );
  return { etat: ranger({ ...etat, domaines, retraits }), leves, oublies };
}

// ------------------------------------------------------------------ la décision

/**
 * @param adresses      rendu de `adressesDe`
 * @param etat          état réconcilié
 * @param observations  Map : domaine -> { dns: 'present' | 'absent' | 'sans_reponse', cree: 'AAAA-MM-JJ' | null }
 * @param aujourdhui    « AAAA-MM-JJ »
 * @returns `{ alerte, detail }` si le robot doit s'arrêter sans rien changer, sinon
 *          `{ etat, nouveaux, retablis, requalifies, surveilles }`.
 */
export function decider({ adresses, etat, observations, aujourdhui, reglages = REGLAGES }) {
  const vu = (domaine) => observations.get(domaine) ?? { dns: 'sans_reponse', cree: null };

  const muets = adresses.filter((a) => vu(a.domaine).dns === 'sans_reponse').length;
  if (adresses.length && muets / adresses.length > reglages.partSansReponseMax) {
    return {
      alerte: 'controle_peu_fiable',
      detail: `l'annuaire d'Internet n'a pas répondu pour ${muets} adresses sur ${adresses.length}`,
    };
  }

  const dejaRetires = new Map(etat.retraits.map((r) => [r.domaine, r]));
  const domaines = {};
  const retraits = [];
  const nouveaux = [];
  const retablis = [];
  const requalifies = [];
  const surveilles = [];

  for (const adresse of adresses) {
    const { domaine, verifieLe } = adresse;
    const obs = vu(domaine);
    const ancien = dejaRetires.get(domaine);

    // --- Adresse déjà retirée : peut-elle revenir toute seule ?
    if (ancien) {
      const memeEnregistrement = ancien.cree !== undefined && obs.cree === ancien.cree;
      if (ancien.motif === 'absent' && obs.dns === 'present' && memeEnregistrement) {
        // Le nom est revenu sans avoir été enregistré de nouveau : il n'a pas changé de mains.
        retablis.push(ancien);
        domaines[domaine] = { cree: obs.cree };
        continue;
      }
      const reference = ancien.cree ?? ancien.le;
      if (ancien.motif === 'absent' && obs.cree && apres(obs.cree, reference, reglages.margeJours)) {
        const precise = { ...ancien, motif: 'reenregistre', creeDeNouveau: obs.cree };
        requalifies.push(precise);
        retraits.push(precise);
        continue;
      }
      retraits.push(ancien);
      continue;
    }

    const fiche = { ...(etat.domaines[domaine] ?? {}) };
    const retirer = (motif, plus = {}) => {
      const retrait = { domaine, le: aujourdhui, motif, ...(fiche.cree ? { cree: fiche.cree } : {}), ...plus };
      nouveaux.push({ ...retrait, qui: adresse.qui, groupe: adresse.groupe });
      retraits.push(retrait);
    };

    // --- 1. Le nom a-t-il été enregistré de nouveau ?
    if (obs.cree) {
      // Une personne a vérifié l'adresse après ce nouvel enregistrement : il est connu.
      const verifieDepuis = verifieLe !== undefined && !apres(obs.cree, verifieLe, reglages.margeJours);
      const reference = fiche.cree ?? verifieLe;
      if (reference !== undefined && apres(obs.cree, reference, reglages.margeJours) && !verifieDepuis) {
        retirer('reenregistre', { creeDeNouveau: obs.cree });
        continue;
      }
      fiche.cree = obs.cree;
    }

    // --- 2. Le nom existe-t-il encore ?
    if (obs.dns === 'absent') {
      if (fiche.dernierConstat !== aujourdhui) {
        fiche.absences = (fiche.absences ?? 0) + 1;
        fiche.dernierConstat = aujourdhui;
      }
      fiche.absentDepuis ??= aujourdhui;
      const assezDeFois = fiche.absences >= reglages.absencesAvantRetrait;
      const assezLongtemps = joursEntre(fiche.absentDepuis, aujourdhui) >= reglages.joursAvantRetrait;
      if (assezDeFois && assezLongtemps) {
        retirer('absent');
        continue;
      }
      surveilles.push({ domaine, qui: adresse.qui, absentDepuis: fiche.absentDepuis, absences: fiche.absences });
    } else if (obs.dns === 'present') {
      delete fiche.absences;
      delete fiche.absentDepuis;
      delete fiche.dernierConstat;
    } else if (fiche.absences) {
      // Pas de réponse cette fois : on ne compte rien, mais on n'oublie rien non plus.
      surveilles.push({ domaine, qui: adresse.qui, absentDepuis: fiche.absentDepuis, absences: fiche.absences });
    }
    domaines[domaine] = fiche;
  }

  const plafond = retraitsMax(adresses.length, reglages);
  if (nouveaux.length > plafond) {
    return {
      alerte: 'trop_de_retraits',
      detail:
        `${nouveaux.length} adresses seraient retirées d'un coup (au plus ${plafond} par passage) : ` +
        nouveaux.map((r) => `${r.domaine} (${r.motif})`).join(', '),
    };
  }

  // Ce que le contrôle a réellement vu : si les registres cessent de répondre, cela se lit ici.
  const compter = (test) => adresses.filter((a) => test(vu(a.domaine))).length;
  const bilan = {
    adresses: adresses.length,
    presentes: compter((o) => o.dns === 'present'),
    absentes: compter((o) => o.dns === 'absent'),
    sansReponse: muets,
    dates: compter((o) => Boolean(o.cree)),
  };

  return {
    etat: ranger({ format: 1, dernierControle: aujourdhui, bilan, domaines, retraits }),
    nouveaux,
    retablis,
    requalifies,
    surveilles,
  };
}

// ------------------------------------------------------------------ la liste à publier

const hoteDe = (url) => new URL(url).hostname.toLowerCase().replace(/^www\./, '');
const sous = (hote, domaines) => domaines.some((d) => hote === d || hote.endsWith(`.${d}`));
const finitPar = (hote, extensions) => extensions.some((e) => hote.endsWith(`.${e}`));

/**
 * Enlève des listes les adresses retirées, et ce qui ne tient plus debout sans elles :
 * une marque dont le site proposé n'est plus couvert, une marque vendue par une marque
 * enlevée, une démarche dont le site officiel n'est plus dans les listes.
 * Sans retrait, la liste rendue est exactement celle reçue.
 */
export function appliquerRetraits(listes, retraits) {
  const retires = new Set(retraits.map((r) => r.domaine));
  const bilan = { adresses: [], marques: [], sitesPublics: [], demarches: [] };
  if (!retires.size) return { listes, bilan };

  // --- Marques
  let marques = listes.marques.map((m) => {
    const perdus = m.domaines.filter((d) => retires.has(d));
    bilan.adresses.push(...perdus);
    return perdus.length ? { ...m, domaines: m.domaines.filter((d) => !retires.has(d)) } : m;
  });
  for (let change = true; change; ) {
    const parId = new Map(marques.map((m) => [m.id, m]));
    const gardees = marques.filter((m) => {
      if (m.fermee) return true;
      let tient;
      if (m.venduePar !== undefined) {
        const proprietaire = parId.get(m.venduePar);
        tient =
          proprietaire !== undefined && !proprietaire.fermee && typeof m.siteOfficiel === 'string' &&
          (sous(hoteDe(m.siteOfficiel), [...proprietaire.domaines, ...m.domaines]) ||
            finitPar(hoteDe(m.siteOfficiel), [...(proprietaire.extensions ?? []), ...(m.extensions ?? [])]));
      } else {
        tient =
          m.domaines.length > 0 && typeof m.siteOfficiel === 'string' &&
          (sous(hoteDe(m.siteOfficiel), m.domaines) || finitPar(hoteDe(m.siteOfficiel), m.extensions ?? []));
      }
      if (!tient) bilan.marques.push(m.nom);
      return tient;
    });
    change = gardees.length !== marques.length;
    marques = gardees;
  }

  // --- Sites publics
  let publics = listes.etat.domaines.filter((d) => {
    if (retires.has(d.domaine)) bilan.adresses.push(d.domaine);
    return !retires.has(d.domaine);
  });
  const chezLEtat = (hote, liste) =>
    sous(hote, liste.map((d) => d.domaine)) ||
    listes.etat.suffixes.some((s) => hote === s || hote.endsWith(`.${s}`));
  for (let change = true; change; ) {
    const gardes = publics.filter((d) => {
      const tient = d.siteOfficiel === undefined || chezLEtat(hoteDe(d.siteOfficiel), publics);
      if (!tient) bilan.sitesPublics.push(d.nom);
      return tient;
    });
    change = gardes.length !== publics.length;
    publics = gardes;
  }

  // --- Démarches : on ne renvoie jamais vers un site sorti des listes.
  const domainesMarques = marques.flatMap((m) => m.domaines);
  const extensionsMarques = marques.flatMap((m) => m.extensions ?? []);
  const demarches = listes.demarches.filter((d) => {
    const hote = hoteDe(d.siteOfficiel.url);
    const tient = chezLEtat(hote, publics) || sous(hote, domainesMarques) || finitPar(hote, extensionsMarques);
    if (!tient) bilan.demarches.push(d.nom);
    return tient;
  });

  // --- Sites connus
  const sitesConnus = listes.sitesConnus.filter((d) => {
    if (retires.has(d)) bilan.adresses.push(d);
    return !retires.has(d);
  });

  // La version suit le dernier changement : la date des listes, ou celle du dernier retrait.
  const dernierRetrait = retraits
    .filter((r) => bilan.adresses.includes(r.domaine))
    .map((r) => r.le)
    .sort()
    .at(-1);
  const version =
    dernierRetrait !== undefined && dernierRetrait > listes.version.slice(0, 10) ? dernierRetrait : listes.version;

  return {
    listes: { ...listes, version, etat: { ...listes.etat, domaines: publics }, demarches, marques, sitesConnus },
    bilan,
  };
}
