import { scriptLiteral } from '../discovery/script-literal';
import { DEFERRED_CLASS } from './defer-props';

const KEY_LITERAL = scriptLiteral('erik.module-sizes:');
const DEFERRED_LITERAL = scriptLiteral(`.${DEFERRED_CLASS}`);

export const KEEP_MODULE_SIZES_SCRIPT = `(function(){try{var w=innerWidth,k=${KEY_LITERAL}+w+location.pathname,n=performance.getEntriesByType("navigation")[0],s=n&&n.type!=="navigate"&&sessionStorage.getItem(k);if(s){var c=new CSSStyleSheet;c.replaceSync(s);document.adoptedStyleSheets=[c];addEventListener("resize",function(){innerWidth!==w&&(document.adoptedStyleSheets=[])})}addEventListener("pagehide",function(){try{var r="";document.querySelectorAll(${DEFERRED_LITERAL}).forEach(function(m){r+="#"+m.id+"{--module-estimate:"+m.clientHeight+"px}"});sessionStorage.setItem(k,r)}catch(e){}})}catch(e){}})();`;

export const RELEASE_FRAGMENT_SCRIPT = `(function(){var n=performance.getEntriesByType("navigation")[0],f=location.hash;if(f&&n&&n.type!=="navigate"){var u=location.pathname+location.search;history.replaceState(history.state,"",u);addEventListener("load",function(){history.replaceState(history.state,"",u+f)},{once:true})}})();`;
