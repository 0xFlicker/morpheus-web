import type { ShaderMaterialParameters } from 'three'

// Match the original 24-frame panorama projection used by the Metal player.
// The CPU supplies a wrapped 1024-pixel chunk of the 3072-pixel panorama,
// with all animated and controlled layers composed in source coordinates.
const pano: ShaderMaterialParameters = {
  uniforms: {
    panoTexture: { value: null },
    yaw: { value: 0 },
    pitch: { value: 0 },
    chunkStart: { value: 0 },
  },
  vertexShader: `
    varying vec2 screen;
    void main() {
      gl_Position = vec4(position.xy, 0.0, 1.0);
      screen = vec2(uv.x, 1.0 - uv.y);
    }
  `,
  fragmentShader: `
    uniform sampler2D panoTexture;
    uniform float yaw;
    uniform float pitch;
    uniform float chunkStart;
    varying vec2 screen;

    void main() {
      const float unitsPerRadian = 1800.0 / 3.141592653589793;
      const float focal = 486.0;
      vec2 stage = (screen - 0.5) * vec2(640.0, 400.0);
      float ray = atan(stage.x, focal) * unitsPerRadian;
      float frame = floor((yaw + ray + 375.0) / 150.0);
      float theta = (frame * 150.0 - 300.0 - yaw) / unitsPerRadian;
      float scale = focal / (focal * cos(theta) + stage.x * sin(theta));
      float column = (stage.x * cos(theta) - focal * sin(theta)) * scale;
      float x = frame * 128.0 + 64.0 + clamp(column, -64.0, 63.0);
      float y = 256.0 + (stage.y + pitch) * scale;
      vec2 source = vec2(mod(x - chunkStart, 3072.0), y);
      gl_FragColor = texture2D(panoTexture, source / vec2(1024.0, 512.0));
    }
  `,
}

export default pano
