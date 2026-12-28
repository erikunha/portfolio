import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FirstScript } from '@/app/_composition/FirstScript.client';
import { keepModuleSizesScript } from '@/lib/dom/module-sizes';
import { UNMARK_FAILED_ADDRESS_SCRIPT } from '@/lib/errors/failed-address';
import { motionBootstrapScript } from '@/lib/motion/motion-bootstrap';

describe('the first script of the document', () => {
  it('is in the server markup, in the order its parts depend on', () => {
    expect(renderToString(createElement(FirstScript))).toBe(
      `<script>${UNMARK_FAILED_ADDRESS_SCRIPT}${keepModuleSizesScript()}${motionBootstrapScript()}</script>`,
    );
  });
});
