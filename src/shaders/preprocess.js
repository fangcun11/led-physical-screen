export const PRE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform float uThr;
uniform float uKnee;
out vec4 outColor;
void main(){
  ivec2 ip = ivec2(gl_FragCoord.xy) * 2;
  vec3 c = 0.25 * (
    texelFetch(uSrc, ip, 0).rgb +
    texelFetch(uSrc, ip + ivec2(1, 0), 0).rgb +
    texelFetch(uSrc, ip + ivec2(0, 1), 0).rgb +
    texelFetch(uSrc, ip + ivec2(1, 1), 0).rgb
  );
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  float k = smoothstep(uThr, uThr + uKnee, lum);
  outColor = vec4(c * k, 1.0);
}`;

export const DOWN_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
out vec4 outColor;
void main(){
  ivec2 ip = ivec2(gl_FragCoord.xy) * 2;
  vec3 c = 0.25 * (
    texelFetch(uSrc, ip, 0).rgb +
    texelFetch(uSrc, ip + ivec2(1, 0), 0).rgb +
    texelFetch(uSrc, ip + ivec2(0, 1), 0).rgb +
    texelFetch(uSrc, ip + ivec2(1, 1), 0).rgb
  );
  outColor = vec4(c, 1.0);
}`;

export const BLUR_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uSrc;
uniform ivec2 uDir;
uniform ivec2 uSize;
out vec4 outColor;
vec3 T(ivec2 p){
  ivec2 q = min(max(p, ivec2(0)), uSize - ivec2(1));
  return texelFetch(uSrc, q, 0).rgb;
}
void main(){
  ivec2 ip = ivec2(gl_FragCoord.xy);
  vec3 c = T(ip) * 0.227027;
  c += (T(ip + uDir) + T(ip - uDir)) * 0.1945946;
  c += (T(ip + uDir * 2) + T(ip - uDir * 2)) * 0.1216216;
  c += (T(ip + uDir * 3) + T(ip - uDir * 3)) * 0.054054;
  c += (T(ip + uDir * 4) + T(ip - uDir * 4)) * 0.016216;
  outColor = vec4(c, 1.0);
}`;
