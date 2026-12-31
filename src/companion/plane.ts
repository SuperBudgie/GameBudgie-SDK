// Orthographic 3D renderer. Each ellipsoid is intersected in camera space.
// Depth testing keeps the propeller and wings correctly occluded during turns.
/** Draw the toy into a reusable sprite without allocating another WebGL context. */
export function renderPlane(pixels: Uint8ClampedArray, w: number, h: number) {
  const depth = new Float32Array(w * h),
    scale = w / 3.4;
  const frame = (parent: number[] | null, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0) => {
    const a = Math.cos(yaw),
      b = Math.sin(yaw),
      c = Math.cos(pitch),
      d = Math.sin(pitch),
      e = Math.cos(roll),
      f = Math.sin(roll);
    const m = [
      e * a - f * d * b,
      -f * c,
      e * b + f * d * a,
      x,
      f * a + e * d * b,
      e * c,
      f * b - e * d * a,
      y,
      -c * b,
      d,
      c * a,
      z,
    ];
    if (!parent) return m;
    const out: number[] = [];
    for (let i = 0; i < 12; i += 4)
      for (let j = 0; j < 4; j++)
        out.push(
          parent[i]! * m[j]! +
            parent[i + 1]! * m[j + 4]! +
            parent[i + 2]! * m[j + 8]! +
            (j === 3 ? parent[i + 3]! : 0),
        );
    return out;
  };
  function ellipsoid(
    p: number[],
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    color: number,
    roll = 0,
    gloss = 0.1,
    pitch = 0,
    yaw = 0,
  ) {
    const m = frame(p, x, y, z, yaw, pitch, roll);
    const cx = w / 2 + m[3]! * scale,
      cy = h / 2 - m[7]! * scale,
      cz = m[11]!;
    const sx = scale * Math.hypot(m[0]! * rx, m[1]! * ry, m[2]! * rz),
      sy = scale * Math.hypot(m[4]! * rx, m[5]! * ry, m[6]! * rz);
    const xx = 1 / (rx * rx),
      yy = 1 / (ry * ry),
      zz = 1 / (rz * rz);
    const dot = (i: number, j: number) =>
      m[i]! * m[j]! * xx + m[i + 1]! * m[j + 1]! * yy + m[i + 2]! * m[j + 2]! * zz;
    const A = dot(0, 0),
      B = dot(0, 4),
      C = dot(4, 4),
      D = dot(0, 8),
      E = dot(4, 8),
      F = dot(8, 8);
    const r = color >> 16,
      g = (color >> 8) & 255,
      b = color & 255;
    const x0 = Math.max(0, Math.floor(cx - sx)),
      x1 = Math.min(w, Math.ceil(cx + sx));
    const y1 = Math.min(h, Math.ceil(cy + sy));
    for (let j = Math.max(0, Math.floor(cy - sy)); j < y1; j++) {
      const v = (cy - j) / scale;
      for (let i = x0; i < x1; i++) {
        const u = (i - cx) / scale,
          k = D * u + E * v,
          q = k * k - F * (A * u * u + 2 * B * u * v + C * v * v - 1);
        if (q <= 0) continue;
        const t = Math.sqrt(q),
          l = (t - k) / F,
          idx = j * w + i;
        if (depth[idx]! >= l + cz) continue;
        depth[idx] = l + cz;
        const nx = A * u + B * v + D * l,
          ny = B * u + C * v + E * l,
          inv = 1 / Math.sqrt(nx * nx + ny * ny + t * t);
        const light = 0.74 + 0.3 * (-0.46 * nx + 0.76 * ny + 0.46 * t) * inv;
        const rim = (1 - t * inv) ** 3,
          shine = Math.max(0, (-0.26 * nx + 0.42 * ny + 0.869 * t) * inv);
        const s2 = shine * shine,
          s4 = s2 * s2,
          s8 = s4 * s4,
          s16 = s8 * s8;
        const spec = gloss * 205 * s16 * s8 * s4 * s2,
          offset = idx * 4;
        pixels[offset] = r * light + spec + rim * 68;
        pixels[offset + 1] = g * (0.16 + 0.84 * light) + spec + rim * 52;
        pixels[offset + 2] = b * (0.35 + 0.65 * light) + spec + rim * 45;
        pixels[offset + 3] = 255;
      }
    }
  }
  return (yaw: number, pitch: number, bank: number, t: number) => {
    depth.fill(-10);
    pixels.fill(0);
    const p = frame(null, 0, 0, 0, yaw, pitch, bank);
    ellipsoid(p, 0, -0.04, -0.12, 0.45, 0.43, 1.26, 0xd72d15, 0, 0.36);
    ellipsoid(p, 0, 0.28, -0.21, 0.324, 0.309, 0.5, 0x2871cc, 0, 0.85);
    ellipsoid(p, 0, 0.04, -1.09, 0.083, 0.524, 0.258, 0xffb51a, 0, 0.3, -0.3);
    ellipsoid(p, 0, 0, -1.1, 0.72, 0.064, 0.25, 0xfba21c);
    for (const s of [-1, 1]) {
      ellipsoid(p, s * 0.804, -0.12, 0.12, 0.767, 0.094, 0.382, 0xffac19, s * 0.084, 0.38);
      ellipsoid(p, s * 1.33, -0.066, 0.12, 0.202, 0.084, 0.261, 0xd52919, s * 0.084, 0.32);
      ellipsoid(p, s * 0.32, -0.442, 0.43, 0.046, 0.265, 0.046, 0x542418, s * 0.25);
      ellipsoid(p, s * 0.41, -0.664, 0.43, 0.086, 0.181, 0.18, 0x30202a);
      ellipsoid(p, s * 0.486, -0.664, 0.43, 0.027, 0.094, 0.094, 0xffb321);
    }
    ellipsoid(p, 0, -0.022, 0.618, 0.397, 0.375, 0.106, 0xffe5a0);
    ellipsoid(p, 0, -0.022, 0.79, 0.351, 0.338, 0.19, 0xc91b14, 0, 0.42);
    ellipsoid(p, 0, -0.022, 0.95, 0.29, 0.278, 0.14, 0xffb122);
    ellipsoid(p, 0, -0.022, 1.11, 0.091, 0.719, 0.054, 0xffcc42, t * 23, 0.4);
    ellipsoid(p, 0, -0.022, 1.19, 0.148, 0.148, 0.115, 0x714233, 0, 0.76);
  };
}
