import { scriptLiteral } from '../discovery/script-literal';
import { MOTION_BODY_STATE, MOTION_CHOICE, MOTION_STORAGE_KEY } from './motion-change';

export function motionBootstrapScript(): string {
  const key = scriptLiteral(MOTION_STORAGE_KEY);
  const off = scriptLiteral(MOTION_CHOICE.off);
  const full = scriptLiteral(MOTION_BODY_STATE.full);
  const reduce = scriptLiteral(MOTION_BODY_STATE.reduce);
  return `(function(){try{document.body.dataset.motion=localStorage.getItem(${key})===${off}?${reduce}:${full}}catch(e){document.body.dataset.motion=${full}}})();`;
}
