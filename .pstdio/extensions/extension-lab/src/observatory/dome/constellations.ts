type Star = [ra: number, dec: number, magnitude: number];
interface Constellation {
  name: string;
  stars: Record<string, Star>;
  /** Paths through the stars, by key. */
  lines: string[];
}

/** Real positions and brightness of the stars that draw the northern winter and spring sky. */
export const constellations: Constellation[] = [
  {
    name: "Orion",
    stars: {
      betelgeuse: [5.919, 7.41, 0.5],
      rigel: [5.242, -8.2, 0.1],
      bellatrix: [5.419, 6.35, 1.6],
      mintaka: [5.533, -0.3, 2.2],
      alnilam: [5.604, -1.2, 1.7],
      alnitak: [5.679, -1.94, 1.8],
      saiph: [5.796, -9.67, 2.1],
      meissa: [5.585, 9.93, 3.4],
      hatysa: [5.59, -5.91, 2.8],
    },
    lines: [
      "meissa betelgeuse alnitak saiph rigel mintaka bellatrix meissa",
      "betelgeuse bellatrix",
      "mintaka alnilam alnitak",
    ],
  },
  {
    name: "Taurus",
    stars: {
      aldebaran: [4.599, 16.51, 0.9],
      elnath: [5.438, 28.61, 1.7],
      zeta: [5.627, 21.14, 3],
      gamma: [4.33, 15.63, 3.6],
      delta: [4.382, 17.54, 3.8],
      epsilon: [4.477, 19.18, 3.5],
      lambda: [4.011, 12.49, 3.4],
      alcyone: [3.791, 24.11, 2.9],
      atlas: [3.819, 24.05, 3.6],
      electra: [3.748, 24.11, 3.7],
    },
    lines: ["zeta aldebaran gamma delta epsilon elnath", "gamma lambda"],
  },
  {
    name: "Gemini",
    stars: {
      castor: [7.577, 31.89, 1.6],
      pollux: [7.755, 28.03, 1.1],
      alhena: [6.629, 16.4, 1.9],
      tejat: [6.383, 22.51, 2.9],
      propus: [6.248, 22.51, 3.3],
      mebsuta: [6.732, 25.13, 3],
      wasat: [7.335, 21.98, 3.5],
      mekbuda: [7.068, 20.57, 3.8],
    },
    lines: ["propus tejat mebsuta castor pollux wasat mekbuda alhena"],
  },
  {
    name: "Auriga",
    stars: {
      capella: [5.278, 46, 0.1],
      menkalinan: [5.992, 44.95, 1.9],
      theta: [5.995, 37.21, 2.6],
      hassaleh: [4.95, 33.17, 2.7],
      almaaz: [5.033, 43.82, 3],
      foot: [5.438, 28.61, 9],
    },
    lines: ["capella menkalinan theta foot hassaleh almaaz capella"],
  },
  {
    name: "Canis Major",
    stars: {
      sirius: [6.752, -16.72, -1.5],
      mirzam: [6.378, -17.96, 2],
      wezen: [7.14, -26.39, 1.8],
      adhara: [6.977, -28.97, 1.5],
      aludra: [7.402, -29.3, 2.4],
    },
    lines: ["mirzam sirius wezen adhara", "wezen aludra"],
  },
  {
    name: "Canis Minor",
    stars: { procyon: [7.655, 5.22, 0.4], gomeisa: [7.453, 8.29, 2.9] },
    lines: ["procyon gomeisa"],
  },
  {
    name: "Perseus",
    stars: {
      mirfak: [3.405, 49.86, 1.8],
      algol: [3.136, 40.96, 2.1],
      gamma: [3.08, 53.51, 2.9],
      delta: [3.715, 47.79, 3],
      epsilon: [3.964, 40.01, 2.9],
      zeta: [3.902, 31.88, 2.9],
      eta: [2.845, 55.9, 3.8],
    },
    lines: ["eta gamma mirfak delta epsilon zeta", "mirfak algol"],
  },
  {
    name: "Cassiopeia",
    stars: {
      caph: [0.153, 59.15, 2.3],
      schedar: [0.675, 56.54, 2.2],
      gamma: [0.945, 60.72, 2.4],
      ruchbah: [1.43, 60.24, 2.7],
      segin: [1.907, 63.67, 3.4],
    },
    lines: ["caph schedar gamma ruchbah segin"],
  },
  {
    name: "Andromeda",
    stars: {
      alpheratz: [0.14, 29.09, 2.1],
      delta: [0.655, 30.86, 3.3],
      mirach: [1.162, 35.62, 2.1],
      almach: [2.065, 42.33, 2.1],
      mu: [0.946, 38.5, 3.9],
      nu: [0.83, 41.08, 4.5],
    },
    lines: ["alpheratz delta mirach almach", "mirach mu nu"],
  },
  {
    name: "Pegasus",
    stars: {
      corner: [0.14, 29.09, 9],
      markab: [23.079, 15.21, 2.5],
      scheat: [23.063, 28.08, 2.4],
      algenib: [0.221, 15.18, 2.8],
      homam: [22.691, 10.83, 3.4],
      biham: [22.17, 6.2, 3.5],
      enif: [21.736, 9.88, 2.4],
      matar: [22.717, 30.22, 2.9],
    },
    lines: ["corner scheat markab algenib corner", "markab homam biham enif", "scheat matar"],
  },
  {
    name: "Aries",
    stars: { hamal: [2.12, 23.46, 2], sheratan: [1.911, 20.81, 2.6], mesarthim: [1.892, 19.29, 3.9] },
    lines: ["hamal sheratan mesarthim"],
  },
  {
    name: "Cygnus",
    stars: {
      deneb: [20.69, 45.28, 1.3],
      sadr: [20.37, 40.26, 2.2],
      gienah: [20.77, 33.97, 2.5],
      delta: [19.75, 45.13, 2.9],
      albireo: [19.512, 27.96, 3.1],
    },
    lines: ["deneb sadr albireo", "gienah sadr delta"],
  },
  {
    name: "Lyra",
    stars: { vega: [18.616, 38.78, 0], sheliak: [18.835, 33.36, 3.5], sulafat: [18.982, 32.69, 3.2] },
    lines: ["vega sheliak sulafat vega"],
  },
  {
    name: "Ursa Major",
    stars: {
      dubhe: [11.062, 61.75, 1.8],
      merak: [11.031, 56.38, 2.4],
      phecda: [11.897, 53.69, 2.4],
      megrez: [12.257, 57.03, 3.3],
      alioth: [12.9, 55.96, 1.8],
      mizar: [13.399, 54.93, 2.2],
      alkaid: [13.792, 49.31, 1.9],
    },
    lines: ["alkaid mizar alioth megrez dubhe merak phecda megrez"],
  },
  {
    name: "Ursa Minor",
    stars: {
      polaris: [2.53, 89.26, 2],
      yildun: [17.537, 86.59, 4.4],
      epsilon: [16.766, 82.04, 4.2],
      zeta: [15.734, 77.79, 4.3],
      kochab: [14.845, 74.16, 2.1],
      pherkad: [15.345, 71.83, 3],
      eta: [16.292, 75.76, 4.9],
    },
    lines: ["polaris yildun epsilon zeta kochab pherkad eta zeta"],
  },
  {
    name: "Cepheus",
    stars: {
      alderamin: [21.31, 62.59, 2.5],
      alfirk: [21.478, 70.56, 3.2],
      errai: [23.656, 77.63, 3.2],
      iota: [22.828, 66.2, 3.5],
      zeta: [22.181, 58.2, 3.4],
    },
    lines: ["alderamin alfirk errai iota zeta alderamin", "alfirk iota"],
  },
  {
    name: "Leo",
    stars: {
      regulus: [10.14, 11.97, 1.4],
      eta: [10.122, 16.76, 3.5],
      algieba: [10.333, 19.84, 2],
      zeta: [10.278, 23.42, 3.4],
      mu: [9.879, 26.01, 3.9],
      epsilon: [9.764, 23.77, 3],
      denebola: [11.818, 14.57, 2.1],
      zosma: [11.235, 20.52, 2.6],
      chertan: [11.237, 15.43, 3.3],
    },
    lines: ["epsilon mu zeta algieba eta regulus chertan denebola zosma algieba", "zosma chertan"],
  },
  {
    name: "Boötes",
    stars: {
      arcturus: [14.261, 19.18, 0],
      izar: [14.75, 27.07, 2.4],
      delta: [15.258, 33.31, 3.5],
      nekkar: [15.032, 40.39, 3.5],
      seginus: [14.535, 38.31, 3],
      muphrid: [13.911, 18.4, 2.7],
    },
    lines: ["muphrid arcturus izar delta nekkar seginus arcturus"],
  },
  {
    name: "Canes Venatici",
    stars: { corCaroli: [12.934, 38.32, 2.9], chara: [12.562, 41.36, 4.2] },
    lines: ["corCaroli chara"],
  },
  {
    name: "Hercules",
    stars: {
      kornephoros: [16.504, 21.49, 2.8],
      zeta: [16.688, 31.6, 2.8],
      eta: [16.715, 38.92, 3.5],
      pi: [17.251, 36.81, 3.2],
      epsilon: [17.005, 30.93, 3.9],
      delta: [17.251, 24.84, 3.1],
    },
    lines: ["kornephoros zeta eta pi epsilon delta", "zeta epsilon"],
  },
  {
    name: "Corona Borealis",
    stars: {
      alphecca: [15.578, 26.71, 2.2],
      beta: [15.464, 29.11, 3.7],
      theta: [15.549, 31.36, 4.1],
      gamma: [15.712, 26.3, 3.8],
      epsilon: [15.96, 26.88, 4.1],
    },
    lines: ["theta beta alphecca gamma epsilon"],
  },
];
