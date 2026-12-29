import { describe, expect, it } from 'vitest';
import { FRAGMENT, VERTEX } from '@/features/home/github/engine/shaders';
import * as source from '@/features/home/github/engine/shaders.source';
import { minifyGlsl } from '../codegen/minify-glsl';

const VERSION = '#version 300 es\n';

const minified = (body: string): string | undefined => minifyGlsl([`${VERSION}${body}`])[0];

describe('the shader minifier', () => {
  it('keeps the version line first and joins every other line', () => {
    expect(minified('out vec4 o;\nvoid main(){\no=vec4(1);\n}')).toBe(
      `${VERSION}out vec4 o;void main(){o=vec4(1);}`,
    );
  });

  it('writes each define where its name was used', () => {
    expect(minified('#define TIME U[2].w\n#define VIEW U[2].xy\nfloat t=TIME*VIEW.x+VIEW.y;')).toBe(
      `${VERSION}float t=U[2].w*U[2].x+U[2].y;`,
    );
  });

  it('shortens the names of its table and leaves members that share a spelling', () => {
    expect(minified('float fog=a.fog+fogOf(color);')).toBe(`${VERSION}float fg=a.fog+G(co);`);
  });

  it('renames one name the same way in every stage, so the stages still link', () => {
    expect(minifyGlsl(['out vec2 vP;', 'in vec2 vP;'])).toEqual(['out vec2 f;', 'in vec2 f;']);
  });

  it('refuses a short name that a source already uses', () => {
    expect(() => minifyGlsl(['float fog;', 'float fg;'])).toThrow('glsl name already in use: fg');
  });

  it('refuses a line that cannot be joined to the next one', () => {
    expect(() => minified('float a=1.\n+2.;')).toThrow('glsl line cannot be joined: float a=1.');
  });
});

describe('the shaders the city compiles', () => {
  it('are the readable source, minified', () => {
    expect([VERTEX, FRAGMENT]).toEqual(minifyGlsl([source.VERTEX, source.FRAGMENT]));
  });
});
