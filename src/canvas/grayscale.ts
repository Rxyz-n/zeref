import {
  compileHighShaderGlProgram,
  compileHighShaderGpuProgram,
  localUniformBit,
  localUniformBitGl,
  Matrix,
  roundPixelsBit,
  roundPixelsBitGl,
  Shader,
  Texture,
  textureBit,
  textureBitGl,
} from "pixi.js";

// Black and white keeps each color's perceived lightness (CIELAB L*). L*
// depends on relative luminance Y alone, so a gray with the color's Y has
// its L*: decode sRGB to linear, take Y, encode it back. Luma on encoded
// values, as most grayscale filters do, gets saturated colors wrong.
// Texture colors are premultiplied by alpha.
const grayscaleBit = {
  name: "grayscale-bit",
  fragment: {
    header: /* wgsl */ `
      fn srgbToLinear(c: vec3<f32>) -> vec3<f32> {
        return select(pow((c + 0.055) / 1.055, vec3<f32>(2.4)), c / 12.92, c <= vec3<f32>(0.04045));
      }
      fn linearToSrgb(y: f32) -> f32 {
        return select(1.055 * pow(y, 1.0 / 2.4) - 0.055, y * 12.92, y <= 0.0031308);
      }
    `,
    main: /* wgsl */ `
      if (outColor.a > 0.0) {
        let rgb = srgbToLinear(clamp(outColor.rgb / outColor.a, vec3<f32>(0.0), vec3<f32>(1.0)));
        let gray = linearToSrgb(dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722)));
        outColor = vec4<f32>(vec3<f32>(gray * outColor.a), outColor.a);
      }
    `,
  },
};

const grayscaleBitGl = {
  name: "grayscale-bit",
  fragment: {
    header: /* glsl */ `
      vec3 srgbToLinear(vec3 c) {
        return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, step(c, vec3(0.04045)));
      }
      float linearToSrgb(float y) {
        return y <= 0.0031308 ? y * 12.92 : 1.055 * pow(y, 1.0 / 2.4) - 0.055;
      }
    `,
    main: /* glsl */ `
      if (outColor.a > 0.0) {
        vec3 rgb = srgbToLinear(clamp(outColor.rgb / outColor.a, 0.0, 1.0));
        float gray = linearToSrgb(dot(rgb, vec3(0.2126, 0.7152, 0.0722)));
        outColor.rgb = vec3(gray * outColor.a);
      }
    `,
  },
};

// Pixi's own mesh shader plus the bit above, so it draws like a plain mesh.
// Compiled once, on first use.
let programs:
  | {
      glProgram: ReturnType<typeof compileHighShaderGlProgram>;
      gpuProgram: ReturnType<typeof compileHighShaderGpuProgram>;
    }
  | undefined;

// A mesh shader that draws its texture in black and white. One per mesh:
// the texture is a resource of the shader. Set it with `setShaderTexture`.
export function createGrayscaleShader() {
  programs ??= {
    glProgram: compileHighShaderGlProgram({
      name: "grayscale-mesh",
      bits: [localUniformBitGl, textureBitGl, roundPixelsBitGl, grayscaleBitGl],
    }),
    gpuProgram: compileHighShaderGpuProgram({
      name: "grayscale-mesh",
      bits: [localUniformBit, textureBit, roundPixelsBit, grayscaleBit],
    }),
  };
  const shader = new Shader({
    ...programs,
    resources: {
      uTexture: Texture.EMPTY.source,
      uSampler: Texture.EMPTY.source.style,
      textureUniforms: {
        uTextureMatrix: { type: "mat3x3<f32>", value: new Matrix() },
      },
    },
  });
  // Mesh writes its texture here; the draw reads the resources above.
  return Object.assign(shader, { texture: Texture.EMPTY });
}

// What Pixi's mesh pipe does for its default shader.
export function setShaderTexture(shader: Shader, texture: Texture) {
  shader.resources.uTexture = texture.source;
  shader.resources.uSampler = texture.source.style;
  shader.resources.textureUniforms.uniforms.uTextureMatrix =
    texture.textureMatrix.mapCoord;
}
