import mesh from "../assets/companion/budgie.gz";
import plumage from "../assets/companion/plumage.webp";
import poseShader from "../assets/companion/pose.glsl";
import coatShader from "../assets/companion/coat.glsl";

/** Upload the Blender mesh and return a pose renderer for this WebGL context. */
export async function loadBudgie(gl: WebGL2RenderingContext, signal: AbortSignal) {
  const map = new Image();
  map.src = plumage;
  const stream = new Blob([mesh]).stream();
  const bytes = await new Response(stream.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  const header = new Uint32Array(bytes, 0, 2);
  const vertices = header[0]!,
    count = header[1]!;
  await map.decode();
  if (signal.aborted || gl.isContextLost()) return;
  const program = gl.createProgram()!;
  function compile(type: number, source: string) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader) ?? "Shader compilation failed");
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  compile(gl.VERTEX_SHADER, poseShader);
  compile(gl.FRAGMENT_SHADER, coatShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS))
    throw Error(gl.getProgramInfoLog(program) ?? "Shader link failed");
  gl.useProgram(program);
  gl.enable(gl.DEPTH_TEST);
  const offset = 8 + vertices * 14;
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(bytes, 8, offset - 8), gl.STATIC_DRAW);
  // Each vertex packs position, normal, tint, rig group and occlusion into 14 bytes.
  const attributes = [
    [3, gl.SHORT, false, 0],
    [3, gl.BYTE, true, 6],
    [3, gl.UNSIGNED_BYTE, true, 9],
    [1, gl.UNSIGNED_BYTE, false, 12],
    [1, gl.UNSIGNED_BYTE, true, 13],
  ] as const;
  attributes.forEach(([size, type, norm, off], i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, size, type, norm, 14, off);
  });
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(bytes, offset), gl.STATIC_DRAW);
  const pose = gl.getUniformLocation(program, "pose");
  const controls = gl.getUniformLocation(program, "controls");

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, map);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  let previous: number[] = [];
  return (x: number, y: number, jump: number, blink = 0, bank = x, lift = y, tap = 0) => {
    const next = [x, y, jump, blink, bank, lift, tap];
    if (next.every((v, i) => Math.abs(v - previous[i]!) < 0.001)) return;
    previous = next;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform4f(pose, x, y, jump, blink);
    gl.uniform3f(controls, bank, lift, tap);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
  };
}
