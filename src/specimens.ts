// What each brass nameplate says. Every claim checked against the linked Wikipedia
// article on the day this was built (see README sources); the math line is the
// distance estimator the shader actually runs.

export type Specimen = {
  name: string;
  plate: string;
  short: string;
  foundBy: string;
  year: string;
  math: string;
  wiki: string;
  shapeLabel: string;
  shapeMin: number;
  shapeMax: number;
  shapeStep: number;
};

export const specimens: Specimen[] = [
  {
    name: 'Mandelbulb',
    plate: 'Mandelbulb',
    short: 'Mandelbulb',
    foundBy: 'Daniel White & Paul Nylander',
    year: '2009',
    math: 'z<sub>n+1</sub> = z<sub>n</sub><sup>8</sup> + c, raised to the 8th power in spherical (triplex) coordinates; the surface comes from the running derivative, d = &frac12;&thinsp;r&thinsp;log r&thinsp;/&thinsp;|z&prime;|.',
    wiki: 'https://en.wikipedia.org/wiki/Mandelbulb',
    shapeLabel: 'Power',
    shapeMin: 4,
    shapeMax: 12,
    shapeStep: 0.1,
  },
  {
    name: 'Julia bulb',
    plate: 'Julia bulb',
    short: 'Julia',
    foundBy: 'Gaston Julia (3D slice)',
    year: '1918',
    math: 'z &rarr; z&#8310; + c over triples with c held constant &mdash; a 3D slice of the Julia family; the surface from the DEM/J estimate &delta; = &frac12;&thinsp;log r&thinsp;&middot;&thinsp;r&thinsp;/&thinsp;|z&prime;|. The slider walks c around a circle.',
    wiki: 'https://en.wikipedia.org/wiki/Julia_set',
    shapeLabel: 'Constant c',
    shapeMin: 0.6,
    shapeMax: 2.6,
    shapeStep: 0.01,
  },
  {
    name: 'Menger sponge',
    plate: 'Menger sponge',
    short: 'Menger',
    foundBy: 'Karl Menger',
    year: '1926',
    math: 'M = &#8901;&#8102;<sub>n</sub> M<sub>n</sub>, where M<sub>n+1</sub> keeps the 20 of 27 sub-cubes at scale &#8531; (the seven face- and body-centre cubes go). Hausdorff dimension log 20&thinsp;/&thinsp;log 3 &asymp; 2.727.',
    wiki: 'https://en.wikipedia.org/wiki/Menger_sponge',
    shapeLabel: 'Twist',
    shapeMin: 0,
    shapeMax: 3.14,
    shapeStep: 0.01,
  },
  {
    name: 'L-system tree',
    plate: 'L-system tree',
    short: 'L-system',
    foundBy: 'Aristid Lindenmayer',
    year: '1968',
    math: 'A bracketed L-system: axiom F, rule F &rarr; F[+F][&minus;F]F, drawn as capsules whose tips only fork once the season&rsquo;s growth front passes them &mdash; growth is a law over time, not a picture.',
    wiki: 'https://en.wikipedia.org/wiki/L-system',
    shapeLabel: 'Fork angle',
    shapeMin: 0.3,
    shapeMax: 1.2,
    shapeStep: 0.01,
  },
  {
    name: 'Fern, in crozier',
    plate: 'Fern',
    short: 'Fern',
    foundBy: 'the fossil record',
    year: '~360 Mya',
    math: 'Circinate vernation: the rachis follows an arc &theta;(s) = &kappa;s and each pinna lengthens as &ell;<sub>n</sub> = (L&#8320; &minus; &delta;n)&thinsp;g(n), swinging open as its growth g(n) rises &mdash; the fiddlehead&rsquo;s unfurling, segment by segment.',
    wiki: 'https://en.wikipedia.org/wiki/Fern',
    shapeLabel: 'Pinna spread',
    shapeMin: 0.6,
    shapeMax: 1.5,
    shapeStep: 0.01,
  },
];

// Colour schemes a pot can wear; the season cross-fades toward senescence on top.
export type Scheme = { name: string; a: [number, number, number]; b: [number, number, number]; c: [number, number, number] };

export const schemes: Scheme[] = [
  { name: 'Spring', a: [0.1, 0.26, 0.14], b: [0.32, 0.58, 0.26], c: [0.72, 0.88, 0.42] },
  { name: 'Summer', a: [0.08, 0.22, 0.1], b: [0.2, 0.45, 0.18], c: [0.55, 0.8, 0.3] },
  { name: 'Autumn', a: [0.3, 0.14, 0.05], b: [0.72, 0.4, 0.12], c: [0.95, 0.75, 0.3] },
  { name: 'Ember', a: [0.25, 0.06, 0.05], b: [0.7, 0.22, 0.1], c: [1.0, 0.6, 0.2] },
  { name: 'Moonlit', a: [0.1, 0.14, 0.22], b: [0.4, 0.5, 0.68], c: [0.8, 0.88, 1.0] },
];