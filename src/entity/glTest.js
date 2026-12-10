/* WebGL2 三步法的第 1 步：写死屏幕坐标的纯色四边形
 * 目的只有一个——确认管线本身能出像素（VAO / 属性 / 视口 / 清屏）。
 */
//    GitHub@StarsailsClover
const cv = document.getElementById('c');
const gl = cv.getContext('webgl2', { preserveDrawingBuffer: true });
const VS = `#version 300 es
in vec2 aPos; in vec3 aCol; out vec3 vCol;
void main(){ vCol = aCol; gl_Position = vec4(aPos, 0.0, 1.0); }`;
const FS = `#version 300 es
precision mediump float; in vec3 vCol; out vec4 o;
void main(){ o = vec4(vCol, 1.0); }`;
const mk = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); return s; };
const p = gl.createProgram();
gl.attachShader(p, mk(gl.VERTEX_SHADER, VS));
gl.attachShader(p, mk(gl.FRAGMENT_SHADER, FS));
gl.linkProgram(p); gl.useProgram(p);

const vao = gl.createVertexArray();
gl.bindVertexArray(vao);
gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
  -0.6, -0.6, 1, 0, 0,   0.6, -0.6, 1, 0, 0,
  -0.6,  0.6, 1, 0, 0,   0.6,  0.6, 1, 0, 0,
]), gl.STATIC_DRAW);
gl.enableVertexAttribArray(0);
gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 20, 0);
gl.enableVertexAttribArray(1);
gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 20, 8);

gl.clearColor(0.05, 0.05, 0.08, 1);
gl.clear(gl.COLOR_BUFFER_BIT);
gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

/* 供无头检查：取画布中心的像素 */
window.__probe = () => {
  const px = new Uint8Array(4);
  gl.readPixels(cv.width >> 1, cv.height >> 1, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  return [...px];
};
window.__glErr = gl.getError();
