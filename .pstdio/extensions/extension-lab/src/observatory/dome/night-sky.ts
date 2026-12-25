import * as THREE from "three";
import { horizontal, latitude, type SkyPoint, siderealAt, sun } from "../sky";
import { constellations } from "./constellations";
import { cloudNoise, seededRandom } from "./noise";

export const skyRadius = 400;
const radians = Math.PI / 180;

/** A direction in the sky's own frame, whose third axis points at the celestial pole. */
export const skyDirection = ({ ra, dec }: SkyPoint) => {
  const across = Math.cos(dec * radians);
  return new THREE.Vector3(
    across * Math.cos(ra * 15 * radians),
    across * Math.sin(ra * 15 * radians),
    Math.sin(dec * radians),
  );
};
/** A direction for someone on the ground: x is east, y is up and -z is north. */
export const groundDirection = ({ altitude, azimuth }: { altitude: number; azimuth: number }) => {
  const across = Math.cos(altitude * radians);
  return new THREE.Vector3(
    across * Math.sin(azimuth * radians),
    Math.sin(altitude * radians),
    -across * Math.cos(azimuth * radians),
  );
};

const starColors = ["#9fbfff", "#c9d8ff", "#f4f6ff", "#fff3dc", "#ffd9a8", "#ffb98a"];
const warmStars = new Set(["betelgeuse", "aldebaran", "arcturus", "pollux", "kochab", "dubhe", "schedar", "almach"]);

interface PointOnSky {
  direction: THREE.Vector3;
  size: number;
  color: THREE.Color;
}

const namedStars = (): PointOnSky[] =>
  constellations.flatMap(({ stars }) =>
    Object.entries(stars)
      // Two figures borrow a star from their neighbour. It is drawn once, with its owner.
      .filter(([, [, , magnitude]]) => magnitude < 6)
      .map(([name, [ra, dec, magnitude]]) => ({
        direction: skyDirection({ ra, dec }),
        size: 5 + (4.5 - magnitude) * 3.4,
        color: new THREE.Color(warmStars.has(name) ? "#ffc48f" : "#dfe8ff"),
      })),
  );

const galacticPole = skyDirection({ ra: 12.857, dec: 27.13 });
const galacticCentre = skyDirection({ ra: 17.761, dec: -28.94 });
const galacticSide = new THREE.Vector3().crossVectors(galacticPole, galacticCentre).normalize();

const faintStars = (): PointOnSky[] => {
  const random = seededRandom(7);
  const star = (direction: THREE.Vector3, size: number) => ({
    direction,
    size,
    color: new THREE.Color(starColors[Math.floor(random() * starColors.length)]),
  });
  const everywhere = Array.from({ length: 3600 }, () => {
    const height = random() * 2 - 1;
    const turn = random() * Math.PI * 2;
    const across = Math.sqrt(1 - height * height);
    return star(new THREE.Vector3(across * Math.cos(turn), across * Math.sin(turn), height), 3.2 + random() ** 7 * 8);
  });
  // Most stars we see are in our own galaxy's disc, so they crowd towards the Milky Way.
  const alongTheMilkyWay = Array.from({ length: 9000 }, () => {
    const turn = random() * Math.PI * 2;
    const height = (random() + random() + random() - 1.5) * 0.24;
    const direction = galacticCentre
      .clone()
      .multiplyScalar(Math.cos(turn))
      .addScaledVector(galacticSide, Math.sin(turn))
      .addScaledVector(galacticPole, height)
      .normalize();
    return star(direction, 2.3 + random() ** 4 * 2.8);
  });
  return [...everywhere, ...alongTheMilkyWay];
};

const createStars = () => {
  const stars = [...faintStars(), ...namedStars()];
  const geometry = new THREE.BufferGeometry().setFromPoints(
    stars.map(({ direction }) => direction.clone().multiplyScalar(skyRadius)),
  );
  geometry.setAttribute(
    "tint",
    new THREE.Float32BufferAttribute(
      stars.flatMap(({ color }) => color.toArray()),
      3,
    ),
  );
  geometry.setAttribute(
    "size",
    new THREE.Float32BufferAttribute(
      stars.map(({ size }) => size),
      1,
    ),
  );
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { time: { value: 0 }, scale: { value: 1 }, night: { value: 1 } },
    vertexShader: `
      attribute vec3 tint;
      attribute float size;
      uniform float time;
      uniform float scale;
      uniform float night;
      varying vec3 color;
      void main() {
        // Air scatters light, so stars fade and twinkle more towards the horizon.
        float up = normalize((modelMatrix * vec4(position, 0.0)).xyz).y;
        float twinkle = 1.0 + 0.32 * (1.15 - up) * sin(time * (1.5 + fract(position.x) * 3.0) + position.y);
        color = tint * smoothstep(-0.02, 0.3, up) * night * twinkle;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * scale;
      }`,
    fragmentShader: `
      varying vec3 color;
      void main() {
        float distance = length(gl_PointCoord - 0.5) * 2.0;
        float core = exp(-distance * distance * 14.0) + 0.16 * exp(-distance * distance * 3.5);
        gl_FragColor = vec4(color * core * (1.0 - smoothstep(0.8, 1.0, distance)), 1.0);
      }`,
  });
  return new THREE.Points(geometry, material);
};

/** The glow of the Milky Way, baked into the corners of a fine sphere. Dust lanes darken its middle. */
const createMilkyWay = () => {
  const geometry = new THREE.SphereGeometry(skyRadius + 20, 256, 128);
  const position = geometry.getAttribute("position");
  const direction = new THREE.Vector3();
  const [warm, cool] = [new THREE.Color("#a88f86"), new THREE.Color("#5f7fc4")];
  const colors: number[] = [];
  for (let index = 0; index < position.count; index += 1) {
    direction.fromBufferAttribute(position, index).normalize();
    const height = direction.dot(galacticPole);
    const towardsCentre = (direction.dot(galacticCentre) + 1) / 2;
    const cloud = cloudNoise(direction.x * 5 + 9, direction.y * 5 + 9, direction.z * 5 + 9);
    const dust = cloudNoise(direction.x * 9 + 31, direction.y * 9 + 31, direction.z * 9 + 31);
    const band = Math.exp(-((height / (0.15 + 0.07 * towardsCentre)) ** 2)) * cloud * 1.25;
    const lane = Math.exp(-(((height + (cloud - 0.5) * 0.12) / 0.045) ** 2)) * Math.max(0, dust - 0.32) * 2.2;
    const light = Math.max(0, band - lane * 0.8) ** 1.7 * (0.2 + 0.3 * towardsCentre);
    const color = cool.clone().lerp(warm, Math.min(1, Math.exp(-((height / 0.09) ** 2)) * 0.9));
    colors.push(color.r * light, color.g * light, color.b * light);
  }
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(
    geometry,
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
};

const createFigures = () => {
  const points = constellations.flatMap(({ stars, lines }) =>
    lines.flatMap((line) => {
      const path = line.split(" ").map((name) => {
        const [ra, dec] = stars[name]!;
        return skyDirection({ ra, dec });
      });
      return path.slice(1).flatMap((end, index) => {
        const start = path[index]!;
        // The line stops short of both stars, the way star charts draw it.
        const gap = Math.min(0.3, 0.018 / start.distanceTo(end));
        return [start.clone().lerp(end, gap), end.clone().lerp(start, gap)].map((point) =>
          point.normalize().multiplyScalar(skyRadius - 2),
        );
      });
    }),
  );
  return new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({ color: "#7fc8f8", transparent: true, opacity: 0.3, depthWrite: false }),
  );
};

/** The air: nearly black overhead, a faint glow at the horizon, and twilight where the sun is just below it. */
const createAir = () =>
  new THREE.Mesh(
    new THREE.SphereGeometry(900, 64, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: { sun: { value: new THREE.Vector3() }, twilight: { value: 0 } },
      vertexShader: `
        varying vec3 direction;
        void main() {
          direction = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 sun;
        uniform float twilight;
        varying vec3 direction;
        void main() {
          vec3 view = normalize(direction);
          float up = max(view.y, 0.0);
          vec3 color = mix(vec3(0.016, 0.030, 0.066), vec3(0.0016, 0.0030, 0.0100), smoothstep(0.0, 0.5, up));
          color += vec3(0.006, 0.020, 0.022) * exp(-up * 9.0);
          float towardsSun = max(dot(normalize(vec3(view.x, 0.0, view.z)), normalize(vec3(sun.x, 0.0, sun.z))), 0.0);
          float glow = twilight * pow(towardsSun, 3.0);
          color += glow * (vec3(0.95, 0.42, 0.16) * exp(-up * 11.0) + vec3(0.20, 0.24, 0.46) * exp(-up * 3.2));
          color += twilight * vec3(0.020, 0.034, 0.075);
          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );

export const createNightSky = () => {
  const air = createAir();
  const stars = createStars();
  const milkyWay = createMilkyWay();
  const figures = createFigures();
  // The sky turns around the pole, and the pole stands as high as the observatory's latitude.
  const turning = new THREE.Group();
  turning.add(milkyWay, stars, figures);
  const tilted = new THREE.Group();
  const [sin, cos] = [Math.sin(latitude * radians), Math.cos(latitude * radians)];
  tilted.quaternion.setFromRotationMatrix(
    new THREE.Matrix4().set(0, 1, 0, 0, cos, 0, sin, 0, sin, 0, -cos, 0, 0, 0, 0, 1),
  );
  tilted.add(turning);
  const root = new THREE.Group();
  root.add(air, tilted);
  return {
    root,
    /** Anything added here moves with the stars. */
    turning,
    setHour(hour: number) {
      turning.rotation.z = -siderealAt(hour) * 15 * radians;
      const place = horizontal(sun, hour);
      const twilight = THREE.MathUtils.smoothstep(place.altitude, -17, -5);
      air.material.uniforms.sun!.value.copy(groundDirection(place));
      air.material.uniforms.twilight!.value = twilight;
      stars.material.uniforms.night!.value = 1 - twilight * 0.75;
      milkyWay.material.opacity = 1 - twilight;
    },
    setTime(seconds: number, pixelScale: number) {
      stars.material.uniforms.time!.value = seconds;
      stars.material.uniforms.scale!.value = pixelScale;
    },
  };
};
