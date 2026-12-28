import { scriptLiteral } from '../discovery/script-literal';
import { DEFERRED_CLASS } from './defer-props';

const UNREVEALED_CONTENT = 'template[id^="B:"]';
const LATE_CONTENT_MS = 3000;
const MOVED_PX = 2;

export function keepModuleSizesScript(): string {
  const key = scriptLiteral('erik.module-sizes:');
  const deferred = scriptLiteral(`.${DEFERRED_CLASS}`);
  const takeover = scriptLiteral('wheel touchstart keydown pointerdown click');
  const unrevealed = scriptLiteral(UNREVEALED_CONTENT);
  return `(function(){try{var n=performance.getEntriesByType("navigation")[0],w=innerWidth,off=1,held,p,key=function(){return ${key}+innerWidth+location.pathname},at=function(){var c=window.navigation&&navigation.currentEntry;return c&&key()+" "+c.key},away=function(){var e=p[0]&&document.getElementById(p[0]);return e?e.getBoundingClientRect().top-p[1]:p[2]-scrollY},go=function(){off||scrollTo({top:scrollY+away(),behavior:"instant"})},late=function(){return document.querySelector(${unrevealed})},end=function(){off=1;history.scrollRestoration="auto"};addEventListener("pagehide",function(){try{if(!off){end();if(!held)return}var r="",i="",y=0,a=at(),h=location.hash.slice(1),shown=function(m){return m.getClientRects().length};document.querySelectorAll(${deferred}).forEach(function(m){shown(m)&&(r+="#"+m.id+"{--module-estimate:"+m.clientHeight+"px}")});r&&sessionStorage.setItem(key(),r);if(!a)return;if(h&&!document.getElementById(h))return sessionStorage.removeItem(a);document.querySelectorAll("main section[id]").forEach(function(m){var t=m.getBoundingClientRect().top;if(t<=innerHeight/3&&shown(m)){i=m.id;y=t}});sessionStorage.setItem(a,JSON.stringify([i,y,scrollY]))}catch(e){}});if(!n||n.type==="navigate")return;try{var s=sessionStorage.getItem(key());if(s){var c=new CSSStyleSheet;c.replaceSync(s);document.adoptedStyleSheets=[c];addEventListener("resize",function(){innerWidth!==w&&(document.adoptedStyleSheets=[])})}}catch(e){}var a=at();p=a&&JSON.parse(sessionStorage.getItem(a));if(!p)return;off=0;history.scrollRestoration="manual";${takeover}.split(" ").forEach(function(t){addEventListener(t,end,{once:true,passive:true})});document.addEventListener("DOMContentLoaded",go);addEventListener("load",function(){go();setTimeout(function(){go();held=1;if(!late())return end();var y=scrollY,o=new ResizeObserver(function(){if(off||Math.abs(scrollY-y)>${MOVED_PX}&&Math.abs(away())>${MOVED_PX})return o.disconnect(),end();go();y=scrollY;late()||(o.disconnect(),end())});o.observe(document.body);setTimeout(end,${LATE_CONTENT_MS})})})}catch(e){}})();`;
}
