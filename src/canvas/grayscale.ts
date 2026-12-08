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

// A "#rrggbb" color in black and white, as the shader turns textures: a
// gray with the color's relative luminance, so its L*.
export function grayscaleColor(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  const hex = Math.round(grayOf(r, g, b) * 255)
    .toString(16)
    .padStart(2, "0");
  return `#${hex}${hex}${hex}`;
}

// Gray, 0 to 1, that sRGB channels 0 to 255 turn into, as the shader turns
// them: their relative luminance, encoded back.
export function grayOf(r: number, g: number, b: number) {
  const [lr, lg, lb] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const y = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
  return y <= 0.0031308 ? y * 12.92 : 1.055 * y ** (1 / 2.4) - 0.055;
}
