// Periodic table data for all 118 elements plus educational isotope examples.
//
// Row format:  Z|Symbol|Name|StandardAtomicWeight|category|group|period|isotopes
//   - weight in [brackets] = mass number of the longest-lived isotope (no stable isotopes)
//   - group 0 = f-block (lanthanide/actinide rows)
//   - isotope tokens (first token = default isotope):
//       "12"            stable isotope, mass number 12
//       "14:b-:5730y"   radioactive: mass number : decay mode : half-life
//       "99m:it:6.01h"  nuclear isomer (metastable state)
//   Decay modes: a (alpha), b- (beta minus), b+ (beta plus), ec (electron capture),
//                it (isomeric transition, gamma), n (neutron emission), p (proton emission),
//                2a (break-up into two alphas), sf (spontaneous fission).
//   A trailing "g" on a mode (e.g. b-g) means the decay is followed by gamma emission.
//   Half-life units: ys zs as fs ps ns us ms s m h d y.
//   Half-lives are rounded literature values for teaching; superheavy values are approximate.

const RAW = `
1|H|Hydrogen|1.008|nonmetal|1|1|1 2 3:b-:12.32y
2|He|Helium|4.0026|noble|18|1|4 3 5:n:7e-22s 6:b-:0.807s
3|Li|Lithium|6.94|alkali|1|2|7 6 8:b-:0.839s
4|Be|Beryllium|9.0122|alkaline|2|2|9 7:ec:53.2d 8:2a:8.2e-17s 10:b-:1.39e6y
5|B|Boron|10.81|metalloid|13|2|11 10 8:b+:0.77s
6|C|Carbon|12.011|nonmetal|14|2|12 13 14:b-:5730y 11:b+:20.36m
7|N|Nitrogen|14.007|nonmetal|15|2|14 15 13:b+:9.965m 16:b-g:7.13s
8|O|Oxygen|15.999|nonmetal|16|2|16 17 18 15:b+:122.2s
9|F|Fluorine|18.998|halogen|17|2|19 18:b+:109.8m
10|Ne|Neon|20.180|noble|18|2|20 21 22
11|Na|Sodium|22.990|alkali|1|3|23 22:b+g:2.602y 24:b-g:14.96h
12|Mg|Magnesium|24.305|alkaline|2|3|24 25 26
13|Al|Aluminium|26.982|post|13|3|27 26:b+g:7.17e5y
14|Si|Silicon|28.085|metalloid|14|3|28 29 30 32:b-:153y
15|P|Phosphorus|30.974|nonmetal|15|3|31 32:b-:14.27d
16|S|Sulfur|32.06|nonmetal|16|3|32 33 34 35:b-:87.4d
17|Cl|Chlorine|35.45|halogen|17|3|35 37 36:b-:3.01e5y
18|Ar|Argon|39.948|noble|18|3|40 36 38 39:b-:269y
19|K|Potassium|39.098|alkali|1|4|39 41 40:b-:1.248e9y
20|Ca|Calcium|40.078|alkaline|2|4|40 42 44 48 41:ec:9.94e4y
21|Sc|Scandium|44.956|transition|3|4|45 46:b-g:83.8d
22|Ti|Titanium|47.867|transition|4|4|48 46 47 49 50 44:ec:60y
23|V|Vanadium|50.942|transition|5|4|51 50
24|Cr|Chromium|51.996|transition|6|4|52 50 53 54 51:ec:27.7d
25|Mn|Manganese|54.938|transition|7|4|55 54:ec:312d 53:ec:3.7e6y
26|Fe|Iron|55.845|transition|8|4|56 54 57 58 55:ec:2.74y 59:b-g:44.5d 60:b-:2.6e6y
27|Co|Cobalt|58.933|transition|9|4|59 60:b-g:5.271y 57:ec:271.7d
28|Ni|Nickel|58.693|transition|10|4|58 60 61 62 64 63:b-:101.2y 56:ec:6.08d
29|Cu|Copper|63.546|transition|11|4|63 65 64:b+:12.7h
30|Zn|Zinc|65.38|transition|12|4|64 66 67 68 70 65:ec:244d
31|Ga|Gallium|69.723|post|13|4|69 71 67:ec:3.26d
32|Ge|Germanium|72.630|metalloid|14|4|74 70 72 73 76 68:ec:271d
33|As|Arsenic|74.922|metalloid|15|4|75 74:b+:17.8d
34|Se|Selenium|78.971|nonmetal|16|4|80 76 77 78 82 75:ec:119.8d
35|Br|Bromine|79.904|halogen|17|4|79 81 82:b-g:35.3h
36|Kr|Krypton|83.798|noble|18|4|84 78 80 82 83 86 85:b-:10.74y 89:b-:3.15m 92:b-:1.84s
37|Rb|Rubidium|85.468|alkali|1|5|85 87:b-:4.97e10y
38|Sr|Strontium|87.62|alkaline|2|5|88 84 86 87 90:b-:28.8y 94:b-:75.3s
39|Y|Yttrium|88.906|transition|3|5|89 90:b-:64h
40|Zr|Zirconium|91.224|transition|4|5|90 91 92 94 96 93:b-:1.61e6y
41|Nb|Niobium|92.906|transition|5|5|93 94:b-:2.03e4y
42|Mo|Molybdenum|95.95|transition|6|5|98 92 94 95 96 97 100 99:b-:65.9h
43|Tc|Technetium|[98]|transition|7|5|99m:it:6.01h 99:b-:2.11e5y 98:b-:4.2e6y 97:ec:4.21e6y
44|Ru|Ruthenium|101.07|transition|8|5|102 96 98 99 100 101 104 106:b-:371.8d
45|Rh|Rhodium|102.91|transition|9|5|103
46|Pd|Palladium|106.42|transition|10|5|106 102 104 105 108 110 107:b-:6.5e6y
47|Ag|Silver|107.87|transition|11|5|107 109 111:b-:7.45d
48|Cd|Cadmium|112.41|transition|12|5|114 106 108 110 111 112 113 116 109:ec:461.4d
49|In|Indium|114.82|post|13|5|115 113 111:ec:2.80d
50|Sn|Tin|118.71|post|14|5|120 112 114 115 116 117 118 119 122 124 126:b-:2.3e5y
51|Sb|Antimony|121.76|metalloid|15|5|121 123 125:b-:2.76y
52|Te|Tellurium|127.60|metalloid|16|5|130 120 122 123 124 125 126 128
53|I|Iodine|126.90|halogen|17|5|127 131:b-g:8.02d 129:b-:1.57e7y 125:ec:59.4d
54|Xe|Xenon|131.29|noble|18|5|132 124 126 128 129 130 131 134 136 133:b-:5.25d 135:b-:9.14h 140:b-:13.6s
55|Cs|Caesium|132.91|alkali|1|6|133 137:b-g:30.17y 134:b-:2.065y
56|Ba|Barium|137.33|alkaline|2|6|138 130 132 134 135 136 137 133:ec:10.5y 141:b-:18.27m 144:b-:11.5s
57|La|Lanthanum|138.91|lanthanide|0|6|139 138 140:b-:1.68d
58|Ce|Cerium|140.12|lanthanide|0|6|140 136 138 142 144:b-:284.9d
59|Pr|Praseodymium|140.91|lanthanide|0|6|141 143:b-:13.57d
60|Nd|Neodymium|144.24|lanthanide|0|6|142 143 144 145 146 148 150 147:b-:10.98d
61|Pm|Promethium|[145]|lanthanide|0|6|147:b-:2.62y 145:ec:17.7y
62|Sm|Samarium|150.36|lanthanide|0|6|152 144 148 149 150 154 147:a:1.06e11y 151:b-:90y 153:b-:46.3h
63|Eu|Europium|151.96|lanthanide|0|6|153 151 152:ec:13.5y 155:b-:4.76y
64|Gd|Gadolinium|157.25|lanthanide|0|6|158 152 154 155 156 157 160 153:ec:240d
65|Tb|Terbium|158.93|lanthanide|0|6|159 160:b-:72.3d
66|Dy|Dysprosium|162.50|lanthanide|0|6|164 156 158 160 161 162 163
67|Ho|Holmium|164.93|lanthanide|0|6|165 166:b-:26.8h
68|Er|Erbium|167.26|lanthanide|0|6|166 162 164 167 168 170 169:b-:9.4d
69|Tm|Thulium|168.93|lanthanide|0|6|169 170:b-:128.6d
70|Yb|Ytterbium|173.05|lanthanide|0|6|174 168 170 171 172 173 176 169:ec:32d
71|Lu|Lutetium|174.97|lanthanide|0|6|175 176:b-:3.76e10y 177:b-:6.65d
72|Hf|Hafnium|178.49|transition|4|6|180 174 176 177 178 179 182:b-:8.9e6y
73|Ta|Tantalum|180.95|transition|5|6|181 182:b-:114.7d
74|W|Tungsten|183.84|transition|6|6|184 180 182 183 186 188:b-:69.8d
75|Re|Rhenium|186.21|transition|7|6|187:b-:4.12e10y 185 186:b-:3.72d
76|Os|Osmium|190.23|transition|8|6|192 184 186 187 188 189 190 191:b-:15.4d
77|Ir|Iridium|192.22|transition|9|6|193 191 192:b-g:73.8d
78|Pt|Platinum|195.08|transition|10|6|195 192 194 196 198 190:a:6.5e11y
79|Au|Gold|196.97|transition|11|6|197 198:b-:2.695d
80|Hg|Mercury|200.59|transition|12|6|202 196 198 199 200 201 204 203:b-:46.6d
81|Tl|Thallium|204.38|post|13|6|205 203 201:ec:72.9h 204:b-:3.78y
82|Pb|Lead|207.2|post|14|6|208 204 206 207 210:b-:22.2y 212:b-:10.64h 214:b-:26.8m
83|Bi|Bismuth|208.98|post|15|6|209:a:2.01e19y 210:b-:5.012d 214:b-:19.9m
84|Po|Polonium|[209]|post|16|6|210:a:138.4d 209:a:124y 214:a:164us 218:a:3.10m
85|At|Astatine|[210]|halogen|17|6|211:a:7.21h 210:ec:8.1h
86|Rn|Radon|[222]|noble|18|6|222:a:3.8235d 220:a:55.6s
87|Fr|Francium|[223]|alkali|1|7|223:b-:22.0m 221:a:4.8m
88|Ra|Radium|[226]|alkaline|2|7|226:a:1600y 223:a:11.43d 228:b-:5.75y
89|Ac|Actinium|[227]|actinide|0|7|227:b-:21.77y 225:a:9.92d
90|Th|Thorium|232.04|actinide|0|7|232:a:1.405e10y 229:a:7880y 230:a:7.54e4y 233:b-:21.83m 234:b-:24.1d
91|Pa|Protactinium|231.04|actinide|0|7|231:a:3.276e4y 233:b-:26.98d 234:b-:6.70h
92|U|Uranium|238.03|actinide|0|7|235:a:7.04e8y 238:a:4.468e9y 233:a:1.592e5y 234:a:2.455e5y 236:a:2.342e7y 239:b-:23.45m
93|Np|Neptunium|[237]|actinide|0|7|237:a:2.144e6y 239:b-:2.356d
94|Pu|Plutonium|[244]|actinide|0|7|239:a:2.411e4y 238:a:87.7y 240:a:6561y 241:b-:14.3y 244:a:8.0e7y
95|Am|Americium|[243]|actinide|0|7|241:a:432.2y 243:a:7370y
96|Cm|Curium|[247]|actinide|0|7|244:a:18.1y 242:a:162.8d 247:a:1.56e7y
97|Bk|Berkelium|[247]|actinide|0|7|247:a:1380y 249:b-:330d
98|Cf|Californium|[251]|actinide|0|7|252:a:2.645y 249:a:351y 251:a:898y
99|Es|Einsteinium|[252]|actinide|0|7|252:a:471.7d 253:a:20.47d 254:a:275.7d
100|Fm|Fermium|[257]|actinide|0|7|257:a:100.5d 255:a:20.07h 253:ec:3.0d
101|Md|Mendelevium|[258]|actinide|0|7|258:a:51.5d 256:ec:77.7m
102|No|Nobelium|[259]|actinide|0|7|259:a:58m 255:a:3.1m
103|Lr|Lawrencium|[266]|actinide|0|7|266:sf:11h 260:a:2.7m
104|Rf|Rutherfordium|[267]|transition|4|7|267:sf:1.3h
105|Db|Dubnium|[268]|transition|5|7|268:sf:28h
106|Sg|Seaborgium|[269]|transition|6|7|269:a:14m 271:a:1.9m
107|Bh|Bohrium|[270]|transition|7|7|270:a:61s
108|Hs|Hassium|[269]|transition|8|7|269:a:9.7s 270:a:7.6s
109|Mt|Meitnerium|[278]|unknown|9|7|278:a:4.5s
110|Ds|Darmstadtium|[281]|unknown|10|7|281:sf:12.7s
111|Rg|Roentgenium|[282]|unknown|11|7|282:a:100s
112|Cn|Copernicium|[285]|unknown|12|7|285:a:28s
113|Nh|Nihonium|[286]|unknown|13|7|286:a:9.5s
114|Fl|Flerovium|[289]|unknown|14|7|289:a:1.9s
115|Mc|Moscovium|[290]|unknown|15|7|290:a:0.65s
116|Lv|Livermorium|[293]|unknown|16|7|293:a:57ms
117|Ts|Tennessine|[294]|unknown|17|7|294:a:51ms 293:a:22ms
118|Og|Oganesson|[294]|unknown|18|7|294:a:0.69ms
`;

// Decays with more than one important branch (overrides the single mode above).
const BRANCHES = {
  '98-252': [{ mode: 'a', p: 0.969 }, { mode: 'sf', p: 0.031 }],
  '19-40': [{ mode: 'b-', p: 0.893 }, { mode: 'ec', p: 0.107 }],
  '85-211': [{ mode: 'ec', p: 0.58 }, { mode: 'a', p: 0.42 }],
  '29-64': [{ mode: 'b+', p: 0.61 }, { mode: 'b-', p: 0.39 }],
};

const UNIT = { ys: 1e-24, zs: 1e-21, as: 1e-18, fs: 1e-15, ps: 1e-12, ns: 1e-9, us: 1e-6, ms: 1e-3, s: 1, m: 60, h: 3600, d: 86400, y: 31557600 };

function parseHalfLife(str) {
  const m = /^([0-9.]+(?:e[+-]?[0-9]+)?)(ys|zs|as|fs|ps|ns|us|ms|s|m|h|d|y)$/.exec(str);
  if (!m) throw new Error('Bad half-life: ' + str);
  return parseFloat(m[1]) * UNIT[m[2]];
}

export const CATEGORY_LABELS = {
  alkali: 'Alkali metal',
  alkaline: 'Alkaline earth metal',
  transition: 'Transition metal',
  post: 'Post-transition metal',
  metalloid: 'Metalloid',
  nonmetal: 'Reactive nonmetal',
  halogen: 'Halogen',
  noble: 'Noble gas',
  lanthanide: 'Lanthanide',
  actinide: 'Actinide',
  unknown: 'Unknown properties',
};

export const ELEMENTS = [];
export const ISOTOPES = new Map(); // key "Z-A" or "Z-Am" -> isotope record

for (const line of RAW.trim().split('\n')) {
  const [z, symbol, name, weight, category, group, period, iso] = line.split('|');
  const Z = +z;
  const synthetic = weight.startsWith('[');
  const el = {
    Z,
    symbol,
    name,
    weight: parseFloat(weight.replace(/[[\]]/g, '')),
    weightLabel: weight,
    synthetic,
    category,
    group: +group,
    period: +period,
    isotopes: [],
  };
  // Table layout position (column, row). f-block goes to rows 9/10.
  if (category === 'lanthanide') { el.col = 3 + (Z - 57); el.row = 9; }
  else if (category === 'actinide') { el.col = 3 + (Z - 89); el.row = 10; }
  else { el.col = el.group; el.row = el.period; }

  for (const tok of iso.trim().split(/\s+/)) {
    const parts = tok.split(':');
    const isomer = parts[0].endsWith('m');
    const A = parseInt(parts[0], 10);
    const rec = {
      Z, A, N: A - Z, isomer, symbol,
      key: `${Z}-${A}${isomer ? 'm' : ''}`,
      stable: parts.length === 1,
      modes: null,
      halfLife: Infinity,
      gamma: false,
    };
    if (!rec.stable) {
      let mode = parts[1];
      if (mode.length > 1 && mode.endsWith('g')) { rec.gamma = true; mode = mode.slice(0, -1); }
      rec.halfLife = parseHalfLife(parts[2]);
      rec.modes = BRANCHES[rec.key] || [{ mode, p: 1 }];
    }
    el.isotopes.push(rec);
    ISOTOPES.set(rec.key, rec);
  }
  ELEMENTS.push(el);
}

export const ELEMENT_BY_Z = ELEMENTS.reduce((m, e) => { m[e.Z] = e; return m; }, [null]);

export function elementSymbol(Z) {
  if (Z === 0) return 'n';
  return ELEMENT_BY_Z[Z] ? ELEMENT_BY_Z[Z].symbol : `E${Z}`;
}

export function elementName(Z) {
  if (Z === 0) return 'Neutron';
  return ELEMENT_BY_Z[Z] ? ELEMENT_BY_Z[Z].name : `Element ${Z}`;
}

const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', m: 'ᵐ', '+': '⁺', '-': '⁻' };
export function superscript(s) { return String(s).split('').map((c) => SUP[c] || c).join(''); }

/** "²³⁵U" style label. */
export function nuclideLabel(Z, A, isomer = false) {
  if (Z === 0 && A === 1) return 'n';
  if (Z === 1 && A === 1) return '¹H';
  return superscript(`${A}${isomer ? 'm' : ''}`) + elementSymbol(Z);
}

/** "U-235" style label. */
export function nuclideName(Z, A, isomer = false) {
  if (Z === 0) return 'neutron';
  return `${elementSymbol(Z)}-${A}${isomer ? 'm' : ''}`;
}

export function formatHalfLife(seconds) {
  if (!isFinite(seconds)) return 'stable';
  const y = UNIT.y;
  if (seconds >= y * 1e6) return `${(seconds / y).toExponential(2)} y`;
  if (seconds >= y) return `${+(seconds / y).toPrecision(4)} y`;
  if (seconds >= 86400) return `${+(seconds / 86400).toPrecision(4)} d`;
  if (seconds >= 3600) return `${+(seconds / 3600).toPrecision(4)} h`;
  if (seconds >= 60) return `${+(seconds / 60).toPrecision(4)} min`;
  if (seconds >= 1) return `${+seconds.toPrecision(4)} s`;
  if (seconds >= 1e-3) return `${+(seconds * 1e3).toPrecision(3)} ms`;
  if (seconds >= 1e-6) return `${+(seconds * 1e6).toPrecision(3)} µs`;
  return `${seconds.toExponential(1)} s`;
}

export const MODE_LABELS = {
  a: 'α decay',
  'b-': 'β⁻ decay',
  'b+': 'β⁺ decay',
  ec: 'electron capture',
  it: 'γ (isomeric transition)',
  n: 'neutron emission',
  p: 'proton emission',
  '2a': 'break-up into 2 α',
  sf: 'spontaneous fission',
};
