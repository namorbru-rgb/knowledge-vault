// Körperstellen: Erkennung im Satz, Formulierung im Titel, Platz auf der Körperfigur.
// Koordinaten gelten für die Figur in BodyMap.jsx (100 × 220, Ansicht von vorn).
export const bodyRegions = {
  Kopf: { match: /^(kopf|köpf|stirn|schläfe)/, phrase: 'am Kopf', at: [50, 10] },
  Auge: { match: /^auge/, phrase: 'am Auge', at: [45, 13], parent: 'Kopf' },
  Ohr: { match: /^ohr/, phrase: 'am Ohr', at: [39, 15], parent: 'Kopf' },
  Nase: { match: /^nase/, phrase: 'an der Nase', at: [50, 16], parent: 'Kopf' },
  Lippe: { match: /^lippe/, phrase: 'an der Lippe', at: [50, 21], parent: 'Kopf' },
  Mund: { match: /^(mund|zunge|gaumen)/, phrase: 'im Mund', at: [50, 21], parent: 'Kopf' },
  Zahn: { match: /^(zahn|zähne)/, phrase: 'am Zahn', at: [50, 21], parent: 'Kopf' },
  Hals: { match: /^(hals|rachen|kehle)/, phrase: 'im Hals', at: [50, 31] },
  Nacken: { match: /^(nacken|genick)/, phrase: 'im Nacken', at: [50, 34] },
  Schulter: { match: /^schulter/, phrase: 'in der Schulter', at: [31, 42] },
  Brust: { match: /^(brust|herz(?!lich)|rippe)/, phrase: 'in der Brust', at: [50, 52] },
  'Unterer Rücken': { match: /^(unterrücken|kreuz|lende|steissbein|ischias)/, phrase: 'im unteren Rücken', at: [50, 86], parent: 'Rücken' },
  Rücken: { match: /^(rücken|wirbel)/, phrase: 'im Rücken', at: [50, 64] },
  Bauch: { match: /^(bauch|magen|unterbauch|oberbauch|darm)/, phrase: 'im Bauch', at: [50, 76] },
  Niere: { match: /^(niere|flanke)/, phrase: 'in der Nierengegend', at: [40, 74] },
  Blase: { match: /^blase/, phrase: 'in der Blase', at: [50, 95] },
  Arm: { match: /^(arm|oberarm|unterarm|ellbogen|ellenbogen)/, phrase: 'im Arm', at: [21, 72] },
  Handgelenk: { match: /^handgelenk/, phrase: 'im Handgelenk', at: [16, 96], parent: 'Hand' },
  Finger: { match: /^(finger|daumen)/, phrase: 'am Finger', at: [12, 109], parent: 'Hand' },
  Hand: { match: /^(hand(?!y|el|l)|hände)/, phrase: 'an der Hand', at: [14, 103] },
  Hüfte: { match: /^(hüft|leiste)/, phrase: 'in der Hüfte', at: [37, 98] },
  Becken: { match: /^(becken|gesäss|po$)/, phrase: 'im Becken', at: [50, 101] },
  Knie: { match: /^knie/, phrase: 'im Knie', at: [40, 151] },
  Bein: { match: /^(bein(?!ah)|oberschenkel|unterschenkel|wade|schienbein)/, phrase: 'im Bein', at: [40, 128] },
  Sprunggelenk: { match: /^(sprunggelenk|knöchel)/, phrase: 'am Sprunggelenk', at: [40, 194], parent: 'Fuss' },
  Ferse: { match: /^ferse/, phrase: 'an der Ferse', at: [40, 201], parent: 'Fuss' },
  Zehe: { match: /^(zeh|grosszeh)/, phrase: 'an der Zehe', at: [35, 209], parent: 'Fuss' },
  Fuss: { match: /^(fuss|füsse|füssen)/, phrase: 'am Fuss', at: [38, 204] },
  Haut: { match: /^haut/, phrase: 'an der Haut', at: null },
}

export const findRegion = word => Object.keys(bodyRegions).find(name => bodyRegions[name].match.test(word)) || null
// «Ferse» und «Fuss» gehören zusammen, wenn es um denselben Vorfall geht.
export const regionGroup = name => bodyRegions[name]?.parent || name || null
