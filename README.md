# StopCheck — entretien des listes

Ce dépôt sert à une seule chose : tenir à jour la liste d'adresses officielles utilisée par
l'extension de navigateur « StopCheck ». Cette extension prévient quand un site n'est pas
le site officiel d'une marque ou d'une administration.

## Ce que l'on trouve ici

| Dossier | Contenu |
| --- | --- |
| `source/listes.json` | La liste, vérifiée à la main : chaque entrée porte la date de vérification et l'adresse de la preuve. |
| `robot/` | Le robot d'entretien. `decisions.mjs` contient ses règles. |
| `etat/etat.json` | Ce que le robot a noté : la date du dernier contrôle, les adresses sous surveillance, les adresses retirées. |
| `pages/` | La politique de confidentialité de l'extension. |
| `.github/workflows/entretien.yml` | Le rendez-vous hebdomadaire du robot. |

Le site publié contient la liste que les extensions téléchargent (`listes.json`), la politique
de confidentialité, et une page qui dit où en est l'entretien.

## Ce que fait le robot

Chaque lundi, pour chaque adresse de la liste, il pose deux questions :

1. à l'annuaire d'Internet (DNS) : ce nom de site existe-t-il encore ?
2. au registre des noms de sites (RDAP) : quand ce nom a-t-il été enregistré ?

Il retire une adresse de la liste publiée dans deux cas seulement :

- son nom n'existe plus, à trois contrôles de suite et depuis au moins quatorze jours ;
- son nom a été enregistré de nouveau après notre vérification : il a pu changer de mains.

Une adresse retirée n'est pas jugée : elle n'est simplement plus vérifiée. Elle revient quand
une personne l'a vérifiée de nouveau, ou toute seule si son nom réapparaît sans avoir été
enregistré de nouveau.

## Ce qu'il ne fait pas

- Il n'ajoute jamais d'adresse : une adresse n'entre dans la liste qu'après vérification par une personne.
- Il n'ouvre aucun site, et ne retire pas une adresse parce qu'un site est lent ou en panne.
- S'il devait retirer beaucoup d'adresses d'un coup, il s'arrête sans rien changer.
- Tous les registres ne répondent pas : pour certaines extensions d'adresse (« .be », « .it »,
  « .de », « .es »…), il ne peut voir qu'une disparition, pas un nouvel enregistrement.

## Droits

© 2026 Adrien VÉDIS. Tous droits réservés. La liste et le code de ce dépôt sont publiés
pour être consultés ; ils ne peuvent pas être réutilisés sans accord écrit.

`robot/moteur.genere.mjs` inclut la bibliothèque tldts, sous licence MIT
(voir `robot/LICENCES-TIERS.txt`).

## Une erreur dans la liste ?

Écrire à adrien.vedis@adve-info.fr.

Cette extension est indépendante. Elle n'est liée à aucune marque ni à aucune administration,
et ce n'est pas un service de l'État.
