const demoUrl = 'https://candidat.francetravail.fr/offres/recherche';
const baseDate = Date.parse('2026-12-07T12:00:00Z');

// Synthetic examples only. They are never presented as real vacancies.
export const demoJobs = [
  { id: 'demo-pharma', title: 'Préparateur / Préparatrice en pharmacie', company: 'Pharmacie des Arts', location: 'Villejuif, Val-de-Marne', contract: 'CDD · Temps plein', salary: '1 900–2 200 € brut / mois', description: 'Accueil des patients, préparation et délivrance des médicaments sous la responsabilité du pharmacien. Diplôme de préparateur en pharmacie requis.', keywords: 'pharmacie préparateur préparatrice santé médicament officine', date: '2026-12-06T09:00:00Z' },
  { id: 'demo-dev', title: 'Développeur / Développeuse web', company: 'Atelier Numérique', location: 'Paris, Île-de-France', contract: 'CDI · Temps plein', salary: '38 000–46 000 € brut / an', description: 'Conception de fonctionnalités web, intégration d’interfaces et maintenance d’applications JavaScript au sein d’une équipe produit.', keywords: 'développeur développeuse développeur web informatique logiciel javascript programmation frontend backend react', date: '2026-12-07T08:30:00Z' },
  { id: 'demo-data', title: 'Analyste de données', company: 'Data & Territoires', location: 'Lyon, Rhône', contract: 'CDI · Temps plein', salary: '36 000–43 000 € brut / an', description: 'Analyse de données, création de tableaux de bord et présentation d’indicateurs aux équipes métier. SQL et outils de visualisation appréciés.', keywords: 'data analyste données sql bi statistiques informatique tableau bord', date: '2026-12-06T14:00:00Z' },
  { id: 'demo-infirmier', title: 'Infirmier / Infirmière en service hospitalier', company: 'Centre hospitalier des Rives', location: 'Lille, Nord', contract: 'CDD · 6 mois', salary: 'Selon grille hospitalière', description: 'Soins, suivi des patients et coordination avec l’équipe médicale. Diplôme d’État infirmier requis.', keywords: 'infirmier infirmière santé soin hôpital aide-soignant médical', date: '2026-12-05T10:00:00Z' },
  { id: 'demo-vente', title: 'Conseiller / Conseillère de vente', company: 'Maison des Passages', location: 'Bordeaux, Gironde', contract: 'CDI · Temps plein', salary: '1 850–2 050 € brut / mois', description: 'Accueil, conseil des clients, mise en rayon et participation à la bonne tenue de la boutique.', keywords: 'vente vendeur vendeuse commerce magasin boutique conseiller clientèle retail', date: '2026-12-07T07:45:00Z' },
  { id: 'demo-cuisine', title: 'Cuisinier / Cuisinière', company: 'La Table du Marché', location: 'Nantes, Loire-Atlantique', contract: 'CDD · 4 mois', salary: '2 000 € brut / mois', description: 'Préparation des plats, mise en place et respect des règles d’hygiène dans une cuisine de restaurant.', keywords: 'cuisine cuisinier cuisinière restaurant restauration chef commis horeca', date: '2026-12-04T09:00:00Z' },
  { id: 'demo-logistique', title: 'Préparateur / Préparatrice de commandes', company: 'Entrepôts du Sud', location: 'Rungis, Val-de-Marne', contract: 'Intérim · 3 mois', salary: '1 900 € brut / mois', description: 'Préparation et contrôle des commandes, rangement des produits et suivi des expéditions en équipe.', keywords: 'logistique préparateur préparatrice commandes entrepôt magasinier livraison stock', date: '2026-12-06T11:00:00Z' },
  { id: 'demo-compta', title: 'Assistant / Assistante comptable', company: 'Cabinet Rivoli', location: 'Toulouse, Haute-Garonne', contract: 'CDI · Temps plein', salary: '29 000–33 000 € brut / an', description: 'Saisie des pièces, rapprochements bancaires et préparation des dossiers de clôture avec l’équipe comptable.', keywords: 'comptabilité comptable assistant assistante finance gestion paie administratif', date: '2026-12-03T08:15:00Z' },
  { id: 'demo-marketing', title: 'Chargé / Chargée de communication digitale', company: 'Studio Clair', location: 'Montpellier, Hérault', contract: 'Alternance · 12 mois', salary: 'Selon âge et grille légale', description: 'Animation des réseaux sociaux, création de contenus et suivi des campagnes de communication en ligne.', keywords: 'marketing communication digitale réseaux sociaux community manager contenu publicité', date: '2026-12-05T13:00:00Z' },
  { id: 'demo-electricien', title: 'Électricien / Électricienne bâtiment', company: 'Énergies Urbaines', location: 'Strasbourg, Bas-Rhin', contract: 'CDI · Temps plein', salary: '2 100–2 500 € brut / mois', description: 'Installation et dépannage électrique sur des chantiers de rénovation et de construction.', keywords: 'électricien électricienne bâtiment chantier artisan maintenance technicien électricité', date: '2026-12-02T09:00:00Z' },
  { id: 'demo-chauffeur', title: 'Chauffeur-livreur / Chauffeuse-livreuse', company: 'Colis & Co', location: 'Nice, Alpes-Maritimes', contract: 'CDD · 6 mois', salary: '1 950 € brut / mois', description: 'Livraison de colis auprès de clients professionnels et particuliers, préparation de tournée et suivi des livraisons.', keywords: 'chauffeur livreur livraison conducteur transport permis route', date: '2026-12-01T07:30:00Z' },
  { id: 'demo-pharma-log', title: 'Agent logistique en pharmacie', company: 'SantéLog Île-de-France', location: 'Rungis, Val-de-Marne', contract: 'CDD · 6 mois', salary: '1 850 € brut / mois', description: 'Réception et rangement des produits pharmaceutiques, préparation des commandes et contrôle des stocks.', keywords: 'pharmacie logistique santé médicament commandes stock préparateur', date: '2026-11-30T14:00:00Z' },
];

const stopWords = new Set('je cherche recherche trouver emploi poste travail job un une des de du la le les en au aux a autour pres pour avec dans comme qui et ou suis disponible rapidement experience secteur cdi cdd mis stage alternance interim paris lyon lille bordeaux nantes toulouse nice strasbourg montpellier villejuif rungis'.split(' '));
const aliases = new Map([
  ['dev', 'développeur'], ['développeuse', 'développeur'], ['programmeur', 'développeur'], ['programmeuse', 'développeur'],
  ['web', 'développeur'], ['frontend', 'développeur'], ['backend', 'développeur'], ['javascript', 'développeur'], ['react', 'développeur'],
  ['infirmière', 'infirmier'], ['soins', 'santé'], ['hôpital', 'santé'], ['pharmacien', 'pharmacie'], ['pharmacienne', 'pharmacie'],
  ['vendeur', 'vente'], ['vendeuse', 'vente'], ['commercial', 'vente'], ['commerciale', 'vente'], ['magasin', 'vente'],
  ['cuisinière', 'cuisine'], ['restaurant', 'restauration'], ['commis', 'cuisine'],
  ['comptable', 'comptabilité'], ['comptabilité', 'comptabilité'], ['finance', 'comptabilité'], ['paie', 'comptabilité'],
  ['livreur', 'livraison'], ['livreuse', 'livraison'], ['chauffeur', 'livraison'], ['conducteur', 'livraison'],
  ['électricienne', 'électricien'], ['électricité', 'électricien'], ['plombier', 'bâtiment'], ['plombière', 'bâtiment'], ['chantier', 'bâtiment'],
  ['data', 'données'], ['analyste', 'données'], ['sql', 'données'], ['marketing', 'communication'], ['community', 'communication'],
  ['commandes', 'logistique'], ['entrepôt', 'logistique'], ['magasinier', 'logistique'], ['stock', 'logistique'],
]);
const normalize = (value) => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const tokens = (value) => normalize(value).match(/[a-z0-9]+/g) || [];

function queryTerms(query) {
  return [...new Set(tokens(query).filter((word) => word.length > 2 && !stopWords.has(word)).map((word) => aliases.get(word) || word))];
}

export function searchDemoJobs({ description = '', city = '', contract = '' } = {}) {
  const terms = queryTerms(description);
  const cityNeedle = normalize(city).trim();
  const contractTerm = normalize(contract).trim();
  if (!terms.length) return [];

  const ranked = demoJobs.map((job) => {
    const searchable = new Set(tokens(`${job.title} ${job.description} ${job.keywords}`).map((word) => aliases.get(word) || word));
    const roleTerms = terms.filter((term) => searchable.has(term));
    const match = roleTerms.length / terms.length;
    const cityMatch = !cityNeedle || normalize(job.location).includes(cityNeedle);
    const contractMatch = !contractTerm || normalize(job.contract).includes(contractTerm);
    const score = Math.round(68 + match * 30 + (contractMatch && contractTerm ? 2 : 0));
    return { ...job, match, cityMatch, contractMatch, score, demo: true, source: 'Démonstration', url: demoUrl };
  });

  return ranked
    .filter((job) => job.match >= 0.34 && job.cityMatch && job.contractMatch)
    .sort((a, b) => b.match - a.match || b.score - a.score || Date.parse(b.date) - Date.parse(a.date))
    .slice(0, 20)
    .map(({ match, cityMatch, contractMatch, keywords, ...job }) => job);
}
